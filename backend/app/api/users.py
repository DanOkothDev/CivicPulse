import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone

from werkzeug.security import check_password_hash, generate_password_hash

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt

from ..auth_utils import current_user, login_required, roles_required, serialize_user
from ..constants import ROLES
from ..errors import ApiError
from ..extensions import db
from ..jobqueue import enqueue_background
from ..jobs import send_staff_temporary_password
from ..models import (
    County, Department, CommunityInvitation, CommunityGroupMembership,
    DepartmentCommunityMembership, EmailVerificationToken, Follow,
    Notification, PasswordResetToken, QuarterlyAnalyticsDigest, CommunityFeedbackFollow,
    User, now,
)
from ..email_service import send_account_invitation
from .auth import _client_ip, _rate_key, _require_rate

bp = Blueprint('users', __name__)
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


@bp.post('/users/invitations')
@roles_required('admin')
def invite_account():
    admin = current_user()
    _require_rate([_rate_key('invite-admin', str(admin.id)), _rate_key('ip', _client_ip())], [20, 40])
    data = request.get_json(silent=True)
    return _create_invitation(admin, data)


def _create_invitation(admin, data, allowed_roles=None):
    _require_national_admin(admin)
    allowed = {'name', 'email', 'role', 'county_id', 'department_id'}
    if not isinstance(data, dict) or set(data) - allowed:
        raise ApiError('validation_error', 'Send valid account invitation details', 422)
    name, email, role = data.get('name'), data.get('email'), data.get('role')
    county_id = data.get('county_id', admin.county_id)
    department_id = data.get('department_id')
    errors = {}
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
        errors['name'] = 'Enter a name of 1 to 120 characters'
    if not isinstance(email, str) or len(email.strip()) > 255 or not EMAIL_RE.fullmatch(email.strip()):
        errors['email'] = 'Enter a valid email address'
    if not isinstance(role, str) or role not in {'resident', 'verifier', 'authority', 'admin'}:
        errors['role'] = 'Choose a valid account role'
    if allowed_roles is not None and role not in allowed_roles:
        errors['role'] = 'Choose an account role supported by this onboarding route'
    if not isinstance(county_id, int) or isinstance(county_id, bool) or db.session.get(County, county_id) is None:
        errors['county_id'] = 'Choose a valid county'
    department = None
    if role == 'authority':
        department = db.session.get(Department, department_id) if isinstance(department_id, int) and not isinstance(department_id, bool) else None
        if department is None or department.county_id != county_id:
            errors['department_id'] = 'Choose a department in the invited account county'
    elif department_id is not None:
        errors['department_id'] = 'Only authority accounts can have a department'
    if errors:
        raise ApiError('validation_error', 'Please fix the highlighted fields', 422, errors)
    email = email.strip().lower()
    if User.query.filter(db.func.lower(User.email) == email).first():
        raise ApiError('email_taken', 'An account with this email already exists', 409)
    CommunityInvitation.query.filter(
        db.func.lower(CommunityInvitation.email) == email,
        CommunityInvitation.used_at.is_(None),
    ).update({'used_at': now()}, synchronize_session=False)
    token = secrets.token_urlsafe(32)
    invitation = CommunityInvitation(
        email=email, name=name.strip(), role=role, county_id=county_id,
        department_id=department.id if department else None,
        token_hash=hashlib.sha256(token.encode()).hexdigest(), invited_by_id=admin.id,
        expires_at=now() + timedelta(hours=24),
    )
    db.session.add(invitation)
    db.session.commit()
    activation_url = f"{current_app.config['FRONTEND_BASE_URL'].rstrip('/')}/activate#token={token}"
    try:
        send_account_invitation(email, name.strip(), activation_url)
    except Exception as error:
        current_app.logger.warning('Account invitation email failed for invitation_id=%s (%s)', invitation.id, type(error).__name__)
        raise ApiError('service_unavailable', 'The invitation could not be delivered. Retry to issue a fresh invitation.', 503)
    return jsonify(id=invitation.id, email=email, role=role, county_id=county_id,
                   expires_at=invitation.expires_at.isoformat(), status='sent'), 202


def _require_national_admin(admin):
    if admin.role != 'admin' or admin.county_id is not None:
        raise ApiError('forbidden', 'Only national administrators can create account invitations', 403)


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _onboarding_preferences(user):
    return {
        'onboarding_completed': bool(user.onboarding_completed),
        'product_tour_enabled': bool(user.product_tour_enabled),
        'feature_tips_enabled': bool(user.feature_tips_enabled),
        'onboarding_completed_at': (
            user.onboarding_completed_at.isoformat() if user.onboarding_completed_at else None
        ),
    }


@bp.get('/users')
@roles_required('verifier', 'authority', 'admin')
def list_users():
    """County admins see active users in their county; national admins see active staff.

    Verifiers and authorities can only list authority users for assignment dropdowns.
    """
    me = current_user()
    role = request.args.get('role')
    if role and role not in ROLES:
        raise ApiError('validation_error', 'Unknown role', 422, {'allowed': list(ROLES)})
    if me.role != 'admin':
        if role not in (None, 'authority'):
            raise ApiError('forbidden', 'Your role cannot list these users', 403)
        role = 'authority'
    elif me.county_id is None:
        if role == 'resident':
            raise ApiError('forbidden', 'National administrators do not manage resident accounts', 403)

    page, per_page = _int(request.args.get('page', 1)), _int(request.args.get('per_page', 50))
    if page is None or per_page is None:
        raise ApiError('validation_error', 'page and per_page must be numbers', 422)
    page, per_page = max(page, 1), min(max(per_page, 1), 200)

    q = User.query.filter(User.is_active.is_(True))
    if me.role == 'admin' and me.county_id is None:
        q = q.filter(User.county_id.isnot(None))
        if role is None:
            q = q.filter(User.role.in_({'admin', 'authority', 'verifier'}))
    if me.role == 'admin' and me.county_id is not None:
        q = q.filter(User.county_id == me.county_id)
    elif me.role in {'verifier', 'authority'}:
        if me.county_id is None:
            q = q.filter(User.id == -1)
        else:
            q = q.filter(User.county_id == me.county_id)
    if role:
        q = q.filter(User.role == role)
    users = q.order_by(User.name, User.id).offset((page - 1) * per_page).limit(per_page).all()
    items = [serialize_user(u) for u in users]
    if me.role != 'admin':
        for item in items:
            item.pop('email')
    return jsonify(items)


@bp.post('/users/staff')
@roles_required('admin')
def create_staff_user():
    """Compatibility route that provisions staff through secure activation invitations."""
    admin = current_user()
    _require_national_admin(admin)
    data = request.get_json(silent=True)
    _require_rate([_rate_key('invite-admin', str(admin.id)), _rate_key('ip', _client_ip())], [20, 40])
    return _create_invitation(admin, data, allowed_roles={'admin', 'verifier', 'authority'})


@bp.post('/users/<int:user_id>/staff-email/retry')
@roles_required('admin')
def retry_staff_email(user_id):
    if current_user().county_id is not None:
        raise ApiError('forbidden', 'Only national admins can retry staff onboarding emails', 403)
    user = db.session.get(User, user_id)
    if user is None or user.role not in {'admin', 'verifier', 'authority'} or user.county_id is None:
        raise ApiError('not_found', 'County staff account not found', 404)
    if not user.is_active:
        raise ApiError('validation_error', 'Revoked accounts cannot receive onboarding emails', 422)
    if user.temporary_password_email_status != 'failed':
        raise ApiError('validation_error', 'Only failed onboarding emails can be retried', 422)
    if not user.must_change_password:
        raise ApiError('validation_error', 'Only incomplete legacy staff onboarding can be retried', 422)

    temporary_password = secrets.token_urlsafe(18)
    user.password_hash = generate_password_hash(temporary_password)
    user.must_change_password = True
    user.temporary_password_email_status = 'pending'
    db.session.commit()
    user_id = user.id
    try:
        enqueue_background(send_staff_temporary_password, user_id, temporary_password)
    except Exception as error:
        db.session.rollback()
        user = db.session.get(User, user_id)
        user.temporary_password_email_status = 'failed'
        db.session.commit()
        current_app.logger.warning('Could not queue staff onboarding email for user_id=%s (%s)', user_id, type(error).__name__)
    return jsonify(serialize_user(user)), 202


@bp.delete('/users/<int:user_id>/staff')
@roles_required('admin')
def revoke_staff_user(user_id):
    admin = current_user()
    if admin.county_id is not None:
        raise ApiError('forbidden', 'Only national admins can revoke staff accounts', 403)
    user = db.session.get(User, user_id)
    if user is None:
        raise ApiError('not_found', 'Staff account not found', 404)
    if user.id == admin.id or user.role != 'admin' or user.county_id is None:
        _account_not_found()
    user.is_active = False
    user.token_version += 1
    db.session.commit()
    return jsonify(serialize_user(user))


@bp.delete('/users/<int:user_id>/account')
@roles_required('admin')
def deactivate_account(user_id):
    admin = current_user()
    user = db.session.get(User, user_id)
    if user is None:
        _account_not_found()
    if user.id == admin.id:
        raise ApiError('forbidden', 'Administrators cannot deactivate their own account', 403)
    if admin.county_id is None:
        # National oversight covers county-admin accounts; routine resident and
        # department-staff lifecycle is managed by the county administrator.
        if user.role != 'admin' or user.county_id is None:
            _account_not_found()
    elif user.county_id != admin.county_id or user.role == 'admin':
        _account_not_found()
    user.is_active = False
    user.token_version += 1
    db.session.commit()
    return jsonify(serialize_user(user))


def _deleted_resident_email(user_id):
    while True:
        address = f'deleted-resident-{user_id}-{secrets.token_hex(16)}@deleted.invalid'
        if not db.session.query(User.id).filter_by(email=address).first():
            return address


def _pseudonymize_resident(user, timestamp):
    user.name = 'Deleted Resident'
    user.email = _deleted_resident_email(user.id)
    user.password_hash = generate_password_hash(secrets.token_urlsafe(64))
    user.area_id = None
    user.county_id = None
    user.department_id = None
    user.is_active = False
    user.email_verified = False
    user.email_verified_at = None
    user.must_change_password = False
    user.temporary_password_email_status = None
    user.token_version += 1
    user.onboarding_completed = False
    user.onboarding_completed_at = None
    user.product_tour_enabled = False
    user.feature_tips_enabled = False

    PasswordResetToken.query.filter_by(user_id=user.id, used_at=None).update(
        {'used_at': timestamp}, synchronize_session=False,
    )
    EmailVerificationToken.query.filter_by(user_id=user.id, used_at=None).update(
        {'used_at': timestamp}, synchronize_session=False,
    )

    # Remove private subscriptions and delivery records. Civic contributions,
    # memberships, reactions, flags, and audit history remain attached to the
    # pseudonymous user row so they retain their history and attribution.
    Follow.query.filter_by(user_id=user.id).delete(synchronize_session=False)
    Notification.query.filter_by(user_id=user.id).delete(synchronize_session=False)
    QuarterlyAnalyticsDigest.query.filter_by(recipient_id=user.id).delete(synchronize_session=False)
    CommunityFeedbackFollow.query.filter_by(user_id=user.id).delete(synchronize_session=False)
    DepartmentCommunityMembership.query.filter_by(user_id=user.id, left_at=None).update(
        {'left_at': timestamp}, synchronize_session=False,
    )
    CommunityGroupMembership.query.filter_by(user_id=user.id, status='active').update(
        {'status': 'left', 'left_at': timestamp}, synchronize_session=False,
    )
    db.session.flush()


@bp.delete('/users/me/account')
@login_required
def delete_my_account():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) != {'current_password', 'confirmation'}:
        raise ApiError('validation_error', 'Send current_password and confirmation', 422, {
            'allowed': ['current_password', 'confirmation'],
        })
    current_password = data.get('current_password')
    confirmation = data.get('confirmation')
    if not isinstance(current_password, str) or not current_password:
        raise ApiError('validation_error', 'Enter your current password', 422)
    if confirmation != 'DELETE MY ACCOUNT':
        raise ApiError('confirmation_required', 'Type DELETE MY ACCOUNT to confirm account deletion.', 422)

    authenticated_user = current_user()
    if authenticated_user.role != 'resident':
        raise ApiError('forbidden', 'Only residents can delete their own accounts.', 403)

    try:
        # Refresh under a row lock so concurrent requests cannot both complete
        # with stale account state or leave a partially anonymized account.
        user = (User.query.filter_by(id=authenticated_user.id)
                .populate_existing().with_for_update().one_or_none())
        if (user is None or not user.is_active
                or get_jwt().get('token_version') != user.token_version):
            raise ApiError('unauthorized', 'This session is no longer valid.', 401)
        if user.role != 'resident':
            raise ApiError('forbidden', 'Only residents can delete their own accounts.', 403)
        if not check_password_hash(user.password_hash, current_password):
            raise ApiError('invalid_credentials', 'Current password is incorrect.', 401)

        _pseudonymize_resident(user, datetime.now(timezone.utc))
        db.session.commit()
    except ApiError:
        db.session.rollback()
        raise
    except Exception as error:
        db.session.rollback()
        current_app.logger.warning('Resident account deletion rolled back (%s)', type(error).__name__)
        raise ApiError('service_unavailable', 'Account deletion could not be completed. Please try again.', 503)

    return jsonify(message='Your account has been deactivated and your identity pseudonymized.'), 200


def _account_not_found():
    raise ApiError('not_found','Account not found',404)


@bp.get('/users/me/preferences')
@login_required
def get_my_preferences():
    return jsonify(_onboarding_preferences(current_user()))


@bp.patch('/users/me/profile')
@login_required
def update_my_profile():
    user = current_user()
    if user.role != 'resident':
        raise ApiError('forbidden', 'Only residents can update their registered county', 403)

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError('validation_error', 'Send a JSON body', 422)
    if set(data) != {'county_id'}:
        raise ApiError('validation_error', 'Only county_id can be updated', 422, {
            'allowed': ['county_id'],
        })

    county_id = data['county_id']
    if (not isinstance(county_id, int) or isinstance(county_id, bool)
            or db.session.get(County, county_id) is None):
        raise ApiError('validation_error', 'Choose a valid county', 422, {
            'county_id': 'Choose a valid county',
        })

    user.county_id = county_id
    db.session.commit()
    return jsonify(serialize_user(user))


@bp.patch('/users/me/preferences')
@login_required
def update_my_preferences():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError('validation_error', 'Send a JSON body', 422)
    if not data:
        raise ApiError('validation_error', 'Send at least one onboarding preference', 422)

    user = current_user()
    allowed = {
        'onboarding_completed',
        'product_tour_enabled',
        'feature_tips_enabled',
    }
    unknown = sorted(set(data) - allowed)
    if unknown:
        raise ApiError('validation_error', 'Unknown onboarding preference', 422, {'allowed': sorted(allowed)})

    for key in allowed.intersection(data):
        if not isinstance(data[key], bool):
            raise ApiError('validation_error', f'{key} must be a boolean', 422)

    if 'onboarding_completed' in data:
        user.onboarding_completed = data['onboarding_completed']
        if data['onboarding_completed']:
            user.onboarding_completed_at = now()
        else:
            user.onboarding_completed_at = None

    if 'product_tour_enabled' in data:
        user.product_tour_enabled = data['product_tour_enabled']

    if 'feature_tips_enabled' in data:
        user.feature_tips_enabled = data['feature_tips_enabled']

    db.session.commit()
    return jsonify(_onboarding_preferences(user))


@bp.patch('/users/<int:user_id>/role')
@roles_required('admin')
def update_user_role(user_id):
    data = request.get_json(silent=True)
    role = data.get('role') if isinstance(data, dict) else None
    if role not in ROLES:
        raise ApiError('validation_error', 'Choose a valid role', 422, {
            'role': f'Allowed roles: {", ".join(ROLES)}',
        })

    user = db.session.get(User, user_id)
    if user is None:
        raise ApiError('not_found', 'User not found', 404)
    admin = current_user()
    if user.id == admin.id:
        raise ApiError('forbidden', 'Administrators cannot change their own account role', 403)
    if isinstance(data, dict) and set(data) - {'role', 'county_id', 'department_id'}:
        raise ApiError('validation_error', 'Only role, county_id, and department_id can be sent', 422, {
            'allowed': ['role', 'county_id', 'department_id'],
        })
    county_id = data.get('county_id', user.county_id) if isinstance(data, dict) else user.county_id
    department_id = data.get('department_id', user.department_id) if isinstance(data, dict) else user.department_id
    if admin.county_id is not None:
        if admin.county_id != user.county_id:
            _account_not_found()
        if user.role == 'admin':
            _account_not_found()
        if role != user.role and role != 'resident':
            raise ApiError('forbidden', 'County administrators cannot assign official account roles', 403)
    else:
        # Official roles are provisioned only by invitation and activation. National
        # admins cannot use this endpoint to convert residents or reclassify staff.
        if user.role == 'resident':
            raise ApiError('forbidden', 'Residents must use the official invitation workflow for account-role changes.', 403)
        if role != user.role:
            _account_not_found()

    if county_id != user.county_id:
        raise ApiError('validation_error', 'Account county assignments cannot be changed through role updates.', 422, {
            'county_id': 'Use an authorized onboarding or county assignment operation',
        })
    if department_id != user.department_id:
        # Department reassignment has its own scoped endpoint. An explicit null is
        # accepted only as part of atomically demoting an authority to resident.
        if not (role == 'resident' and department_id is None and user.department_id is not None):
            raise ApiError('validation_error', 'Department assignments must be updated through the department endpoint.', 422, {
                'department_id': 'Use the authorized department assignment operation',
            })
    if county_id is not None and (
        not isinstance(county_id, int) or isinstance(county_id, bool)
        or db.session.get(County, county_id) is None
    ):
        raise ApiError('validation_error', 'Choose a valid county', 422, {
            'county_id': 'Choose a valid county',
        })
    if role in {'admin', 'verifier', 'authority'} and county_id is None:
        raise ApiError('validation_error', 'Staff accounts must be assigned to a county', 422, {
            'county_id': 'Choose a county for this staff role',
        })
    if user.department_id is not None:
        existing_department = db.session.get(Department, user.department_id)
        if existing_department is None or existing_department.county_id != user.county_id:
            raise ApiError('invalid_assignment', 'The account has an inconsistent department assignment; resolve it before changing roles.', 409)
    if role == 'authority':
        if (not isinstance(department_id, int) or isinstance(department_id, bool)
                or user.county_id is None):
            raise ApiError('validation_error', 'Authorities must have a county-scoped department assignment.', 422, {
                'department_id': 'Choose a department in the account county',
            })
        department = db.session.get(Department, department_id)
        if department is None or department.county_id != county_id:
            raise ApiError('validation_error', 'Department must belong to the authority user county', 422, {
                'department_id': 'Choose a department in the account county',
            })
    elif department_id is not None:
        raise ApiError('validation_error', 'Verifiers are county-scoped and do not have a department assignment.', 422, {
            'department_id': 'Only authority accounts may have department assignments',
        })
    user.role = role
    if role == 'resident' and 'department_id' in data:
        user.department_id = None
    db.session.commit()
    return jsonify(serialize_user(user))


@bp.patch('/users/<int:user_id>/department')
@roles_required('admin')
def update_user_department(user_id):
    user = db.session.get(User, user_id)
    if user is None:
        raise ApiError('not_found', 'User not found', 404)

    admin = current_user()
    if admin.county_id is None:
        raise ApiError('forbidden', 'National administrators provision official accounts; county administrators manage department assignments.', 403)
    if admin.county_id != user.county_id:
        _account_not_found()
    if user.role != 'authority':
        raise ApiError('validation_error', 'Only authority users can be assigned a department', 422, {
            'department_id': 'The user must have the authority role',
        })

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) != {'department_id'}:
        raise ApiError('validation_error', 'Send only department_id', 422, {
            'allowed': ['department_id'],
        })
    department_id = data['department_id']
    if not isinstance(department_id, int) or isinstance(department_id, bool):
        raise ApiError('validation_error', 'Choose a valid department', 422, {
            'department_id': 'An authority must remain assigned to a department',
        })
    else:
        department = db.session.get(Department, department_id)
        if department is None:
            raise ApiError('validation_error', 'Choose a valid department', 422, {
                'department_id': 'Unknown department',
            })
        if user.county_id is None or department.county_id != user.county_id:
            raise ApiError('validation_error', 'Department must belong to the authority user county', 422, {
                'department_id': 'Department must belong to the authority user county',
            })
        user.department_id = department.id

    db.session.commit()
    return jsonify(serialize_user(user))
