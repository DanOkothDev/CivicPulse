import uuid

from app.extensions import db
from app.models import Department, User


def _login(client, make_user, role, county_id=None):
    email, password = make_user(role, county_id=county_id)
    result = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    assert result.status_code == 200
    return {'Authorization': f"Bearer {result.json['token']}"}


def _department(app, county_id):
    with app.app_context():
        return Department.query.filter_by(county_id=county_id).order_by(Department.id).first().id


def test_county_admin_cannot_create_any_invitation(client, make_user, monkeypatch):
    from app.api import users as users_api
    monkeypatch.setattr(users_api, '_require_rate', lambda *args: None)
    monkeypatch.setattr(users_api, 'send_account_invitation', lambda *args: None)
    county_admin = _login(client, make_user, 'admin', county_id=1)

    for role in ('resident', 'admin', 'authority', 'verifier'):
        response = client.post('/api/v1/users/invitations', headers=county_admin, json={
            'name': 'Official', 'email': f'{uuid.uuid4().hex}@test.civicpulse',
            'role': role, 'county_id': 1,
        })
        assert response.status_code == 403
        alternate = client.post('/api/v1/users/staff', headers=county_admin, json={
            'name': 'Direct staff', 'email': f'{uuid.uuid4().hex}@test.civicpulse',
            'role': role, 'county_id': 1,
        })
        assert alternate.status_code == 403


def test_national_admin_can_invite_official_roles(client, make_user, monkeypatch):
    from app.api import users as users_api
    monkeypatch.setattr(users_api, '_require_rate', lambda *args: None)
    monkeypatch.setattr(users_api, 'send_account_invitation', lambda *args: None)
    national_admin = _login(client, make_user, 'admin')
    dept_id = _department(client.application, 1)

    for role in ('admin', 'authority', 'verifier'):
        payload = {
            'name': 'Official', 'email': f'{uuid.uuid4().hex}@test.civicpulse',
            'role': role, 'county_id': 1,
        }
        if role == 'authority':
            payload['department_id'] = dept_id
        response = client.post('/api/v1/users/invitations', headers=national_admin, json=payload)
        assert response.status_code == 202
        assert response.json['role'] == role


def test_county_admin_cannot_promote_resident_to_official(client, app, make_user):
    county_admin = _login(client, make_user, 'admin', county_id=1)
    email, _ = make_user('resident', county_id=1)
    dept_id = _department(app, 1)
    with app.app_context():
        target = User.query.filter_by(email=email).one()
        target_id = target.id

    for role in ('admin', 'authority', 'verifier'):
        response = client.patch(f'/api/v1/users/{target_id}/role', headers=county_admin, json={
            'role': role, 'county_id': 1, 'department_id': dept_id if role == 'authority' else None,
        })
        assert response.status_code == 403
    with app.app_context():
        assert db.session.get(User, target_id).role == 'resident'


def test_national_admin_cannot_provision_official_roles_by_role_update(client, app, make_user):
    national_admin = _login(client, make_user, 'admin')
    email, _ = make_user('resident', county_id=1)
    department_id = _department(app, 1)
    other_department_id = _department(app, 2)
    with app.app_context():
        target_id = User.query.filter_by(email=email).one().id

    path = f'/api/v1/users/{target_id}/role'
    for role, department in (
        ('admin', None), ('authority', department_id), ('authority', other_department_id),
        ('authority', None), ('verifier', None),
    ):
        payload = {'role': role, 'county_id': 1}
        if department is not None:
            payload['department_id'] = department
        response = client.patch(path, headers=national_admin, json=payload)
        assert response.status_code == 403
    with app.app_context():
        assert db.session.get(User, target_id).role == 'resident'


def test_national_role_assignment_does_not_reassign_or_manage_existing_accounts(client, app, make_user):
    national_admin = _login(client, make_user, 'admin')
    resident_email, _ = make_user('resident', county_id=1)
    authority_email, _ = make_user('authority', county_id=1)
    with app.app_context():
        resident_id = User.query.filter_by(email=resident_email).one().id
        authority_id = User.query.filter_by(email=authority_email).one().id

    assert client.get('/api/v1/users?role=resident', headers=national_admin).status_code == 403
    assert client.patch(f'/api/v1/users/{resident_id}/role', headers=national_admin, json={
        'role': 'authority', 'county_id': 2, 'department_id': _department(app, 2),
    }).status_code == 403
    assert client.patch(f'/api/v1/users/{authority_id}/role', headers=national_admin, json={
        'role': 'verifier', 'county_id': 1,
    }).status_code == 404
    assert client.delete(f'/api/v1/users/{resident_id}/account', headers=national_admin).status_code == 404
    assert client.delete(f'/api/v1/users/{authority_id}/account', headers=national_admin).status_code == 404


def test_county_account_list_and_department_updates_are_scoped(client, app, make_user):
    county_admin = _login(client, make_user, 'admin', county_id=1)
    other_admin = _login(client, make_user, 'admin', county_id=2)
    local_email, _ = make_user('authority', county_id=1)
    other_email, _ = make_user('authority', county_id=2)
    with app.app_context():
        local_id = User.query.filter_by(email=local_email).one().id
        other_id = User.query.filter_by(email=other_email).one().id
        local_dept = Department.query.filter_by(county_id=1).order_by(Department.id).first().id
        other_dept = Department.query.filter_by(county_id=2).order_by(Department.id).first().id

    county_users = client.get('/api/v1/users', headers=county_admin).json
    assert all(user['county_id'] == 1 for user in county_users)
    assert other_id not in {user['id'] for user in county_users}
    assert client.patch(f'/api/v1/users/{other_id}/department', headers=county_admin,
                        json={'department_id': local_dept}).status_code == 404
    assert client.patch(f'/api/v1/users/{local_id}/department', headers=other_admin,
                        json={'department_id': other_dept}).status_code == 404
    assert client.patch(f'/api/v1/users/{local_id}/department', headers=county_admin,
                        json={'department_id': other_dept}).status_code == 422
    assert client.patch(f'/api/v1/users/{local_id}/department', headers=county_admin,
                        json={'department_id': local_dept}).status_code == 200


def test_national_admin_can_deactivate_county_admin_but_not_residents(client, app, make_user):
    national_admin = _login(client, make_user, 'admin')
    county_admin_email, _ = make_user('admin', county_id=1)
    resident_email, _ = make_user('resident', county_id=1)
    with app.app_context():
        county_admin_id = User.query.filter_by(email=county_admin_email).one().id
        resident_id = User.query.filter_by(email=resident_email).one().id

    assert client.delete(f'/api/v1/users/{resident_id}/account', headers=national_admin).status_code == 404
    response = client.delete(f'/api/v1/users/{county_admin_id}/account', headers=national_admin)
    assert response.status_code == 200
    assert response.json['is_active'] is False


def test_authority_assignment_cannot_be_silently_removed_or_reassigned(client, app, make_user):
    national_admin = _login(client, make_user, 'admin')
    county_admin = _login(client, make_user, 'admin', county_id=1)
    authority_email, _ = make_user('authority', county_id=1)
    department_id = _department(app, 1)
    with app.app_context():
        user_id = User.query.filter_by(email=authority_email).one().id

    path = f'/api/v1/users/{user_id}/role'
    assert client.patch(f'/api/v1/users/{user_id}/department', headers=county_admin, json={
        'department_id': _department(app, 2),
    }).status_code == 422
    assert client.patch(f'/api/v1/users/{user_id}/department', headers=national_admin, json={
        'department_id': department_id,
    }).status_code == 403
    omitted_clear = client.patch(path, headers=county_admin, json={'role': 'resident'})
    assert omitted_clear.status_code == 422
    explicit_clear_and_demote = client.patch(path, headers=county_admin, json={
        'role': 'resident', 'department_id': None,
    })
    assert explicit_clear_and_demote.status_code == 200
    assert explicit_clear_and_demote.json['department_id'] is None


def test_national_admin_cannot_change_department_as_routine_staff_management(client, app, make_user):
    national_admin = _login(client, make_user, 'admin')
    authority_email, _ = make_user('authority', county_id=1)
    with app.app_context():
        user_id = User.query.filter_by(email=authority_email).one().id
    assert client.patch(f'/api/v1/users/{user_id}/department', headers=national_admin,
                        json={'department_id': _department(app, 1)}).status_code == 403
