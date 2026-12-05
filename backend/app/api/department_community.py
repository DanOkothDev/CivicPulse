"""County and department scoped civic communities and feedback workflows."""
import hashlib
from datetime import timedelta

from flask import Blueprint, jsonify, request
from sqlalchemy.exc import IntegrityError

from ..auth_utils import current_user, roles_required
from ..errors import ApiError
from ..extensions import db
from ..models import (
    CommunityAnnouncement, CommunityFeedbackComment, CommunityFeedbackResponse,
    CommunityFeedbackFollow, CommunityFeedbackModerationAction, CommunityFeedbackStatusEvent, CommunityFeedbackVerification,
    CommunityPrivateFeedback, CommunityPublicFeedback, CommunityInvitation,
    Department, DepartmentCommunity, DepartmentCommunityAudit, DepartmentCommunityMembership, User, now,
)

bp = Blueprint('department_community', __name__)
STATUSES = {'submitted', 'under_review', 'awaiting_clarification', 'in_progress', 'resolved', 'rejected', 'closed'}
TRANSITIONS = {
    'submitted': {'under_review', 'awaiting_clarification', 'rejected', 'closed'},
    'under_review': {'awaiting_clarification', 'in_progress', 'resolved', 'rejected', 'closed'},
    'awaiting_clarification': {'under_review', 'in_progress', 'closed'},
    'in_progress': {'awaiting_clarification', 'resolved', 'closed'},
    'resolved': {'under_review', 'closed'}, 'rejected': {'under_review', 'closed'}, 'closed': set(),
}
CATEGORIES = {'complaint', 'suggestion', 'positive', 'general'}


def _not_found():
    raise ApiError('not_found', 'Community item not found', 404)


def _community(cid):
    item = DepartmentCommunity.query.filter_by(id=cid, archived_at=None).first()
    if item is None:
        _not_found()
    return item


def _is_admin_for(user, county_id):
    return user.role == 'admin' and user.county_id is not None and user.county_id == county_id


def _require_county_admin(user):
    if user.role != 'admin' or user.county_id is None:
        raise ApiError('forbidden', 'Department Community administration is limited to County Administrators.', 403)


def _authority_for(user, community):
    return (user.role == 'authority' and user.county_id == community.county_id
            and user.department_id == community.department_id)


def _member(user, community):
    return DepartmentCommunityMembership.query.filter_by(
        community_id=community.id, user_id=user.id, left_at=None,
    ).first() is not None


def _audit(community, actor, action, target_user_id=None, details=None):
    db.session.add(DepartmentCommunityAudit(
        community_id=community.id, county_id=community.county_id,
        actor_id=actor.id, target_user_id=target_user_id, action=action, details=details,
    ))


def _can_review(user, item):
    community = item.community
    return _authority_for(user, community) or _is_admin_for(user, community.county_id)


def _can_read_public(user, item):
    community = item.community
    if item.hidden_at is not None and user.role == 'resident':
        return False
    if user.role == 'resident':
        return user.county_id == item.county_id and _member(user, community)
    if _authority_for(user, community) or _is_admin_for(user, item.county_id):
        return True
    return user.role == 'verifier' and item.assigned_verifier_id == user.id and user.county_id == item.county_id


def _can_read_private(user, item):
    if user.role == 'resident':
        return item.author_id == user.id
    if _can_review(user, item):
        return True
    return user.role == 'verifier' and item.assigned_verifier_id == user.id and user.county_id == item.county_id


def _feedback_json(item, private=False, detail=False, user=None):
    result = {
        'id': item.id, 'community_id': item.community_id, 'department_id': item.department_id,
        'category': item.category, 'title': item.title, 'body': item.body,
        'status': item.status, 'author_id': item.author_id, 'author_name': item.author.name,
        'department': item.community.department.name,
        'created_at': item.created_at.isoformat(), 'updated_at': item.updated_at.isoformat(),
        'channel': 'private' if private else 'public',
        'is_hidden': item.hidden_at is not None,
    }
    if detail:
        result['responses'] = [_response_json(x) for x in CommunityFeedbackResponse.query.filter_by(
            private_feedback_id=item.id if private else None,
            public_feedback_id=None if private else item.id,
        ).order_by(CommunityFeedbackResponse.created_at).all()]
        result['status_history'] = [_history_json(x) for x in CommunityFeedbackStatusEvent.query.filter_by(
            private_feedback_id=item.id if private else None,
            public_feedback_id=None if private else item.id,
        ).order_by(CommunityFeedbackStatusEvent.created_at).all()]
        if not private:
            result['comments'] = [_comment_json(x) for x in CommunityFeedbackComment.query.filter_by(
                feedback_id=item.id, deleted_at=None, hidden_at=None).order_by(CommunityFeedbackComment.created_at).all()]
    if user is not None and not private and user.role == 'resident':
        result['is_following'] = CommunityFeedbackFollow.query.filter_by(feedback_id=item.id, user_id=user.id).first() is not None
    return result


def _response_json(item):
    return {'id': item.id, 'body': item.body, 'is_official': item.is_official,
            'author_id': item.author_id, 'author_name': item.author.name, 'created_at': item.created_at.isoformat()}


def _history_json(item):
    return {'id': item.id, 'old_status': item.old_status, 'new_status': item.new_status,
            'note': item.note, 'actor_id': item.actor_id, 'actor_name': item.actor.name,
            'created_at': item.created_at.isoformat()}


def _comment_json(item):
    return {'id': item.id, 'feedback_id': item.feedback_id, 'author_id': item.author_id,
            'author_name': item.author.name, 'body': item.body, 'created_at': item.created_at.isoformat()}


def _json_fields(fields):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - fields:
        raise ApiError('validation_error', 'Send valid fields', 422)
    return data


def _create_feedback(model, user):
    data = _json_fields({'community_id', 'category', 'title', 'body'})
    cid = data.get('community_id')
    if not isinstance(cid, int) or isinstance(cid, bool):
        raise ApiError('validation_error', 'Choose a department community', 422)
    community = _community(cid)
    if user.role != 'resident' or user.county_id != community.county_id:
        _not_found()
    if model is CommunityPublicFeedback and not _member(user, community):
        raise ApiError('membership_required', 'Join this department community before posting public feedback.', 403)
    category, title, body = data.get('category'), data.get('title'), data.get('body')
    errors = {}
    if not isinstance(category, str) or category not in CATEGORIES:
        errors['category'] = 'Choose a valid feedback category'
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 180:
        errors['title'] = 'Enter a title of 1 to 180 characters'
    if not isinstance(body, str) or not body.strip() or len(body.strip()) > 10000:
        errors['body'] = 'Enter feedback of 1 to 10000 characters'
    if errors:
        raise ApiError('validation_error', 'Please fix the highlighted fields', 422, errors)
    item = model(community_id=community.id, county_id=community.county_id,
                 department_id=community.department_id, author_id=user.id,
                 category=category, title=title.strip(), body=body.strip())
    db.session.add(item)
    db.session.flush()
    db.session.add(CommunityFeedbackStatusEvent(
        private_feedback_id=item.id if model is CommunityPrivateFeedback else None,
        public_feedback_id=None if model is CommunityPrivateFeedback else item.id,
        actor_id=user.id, old_status=None, new_status='submitted', note='Feedback submitted.',
    ))
    db.session.commit()
    return item


def _load_feedback(model, fid, user):
    item = db.session.get(model, fid)
    if item is None or (model is CommunityPublicFeedback and not _can_read_public(user, item)):
        _not_found()
    if model is CommunityPrivateFeedback and not _can_read_private(user, item):
        _not_found()
    return item


def _add_response(item, private, user, body):
    if not isinstance(body, str) or not body.strip() or len(body.strip()) > 10000:
        raise ApiError('validation_error', 'Enter a response of 1 to 10000 characters', 422)
    response = CommunityFeedbackResponse(
        private_feedback_id=item.id if private else None,
        public_feedback_id=None if private else item.id,
        author_id=user.id, body=body.strip(), is_official=True,
    )
    db.session.add(response)
    db.session.commit()
    return response


@bp.post('/community/private-feedback/<int:feedback_id>/clarification')
@roles_required('resident')
def add_private_clarification(feedback_id):
    user=current_user();item=db.session.get(CommunityPrivateFeedback,feedback_id)
    if item is None or item.author_id!=user.id:_not_found()
    if item.status!='awaiting_clarification':
        raise ApiError('invalid_transition','The department has not requested clarification.',409)
    body=_json_fields({'body'}).get('body')
    if not isinstance(body,str) or not body.strip() or len(body.strip())>10000:
        raise ApiError('validation_error','Enter clarification of 1 to 10000 characters',422)
    response=CommunityFeedbackResponse(private_feedback_id=item.id,author_id=user.id,body=body.strip(),is_official=False)
    db.session.add(response)
    old=item.status;item.status='under_review';item.updated_at=now()
    db.session.add(CommunityFeedbackStatusEvent(private_feedback_id=item.id,actor_id=user.id,
        old_status=old,new_status='under_review',note='Resident provided requested clarification.'))
    db.session.commit()
    return jsonify(_response_json(response)),201


@bp.get('/community/communities')
@roles_required('resident', 'authority', 'verifier', 'admin')
def list_communities():
    user = current_user()
    if user.role == 'admin' and user.county_id is None:
        _require_county_admin(user)
    query = DepartmentCommunity.query.filter_by(archived_at=None)
    if user.role == 'resident':
        if user.county_id is None: _not_found()
        query = query.filter_by(county_id=user.county_id)
    elif user.role == 'authority':
        if user.county_id is None or user.department_id is None: _not_found()
        query = query.filter_by(county_id=user.county_id, department_id=user.department_id)
    elif user.role == 'verifier':
        assigned_public = db.session.query(CommunityPublicFeedback.community_id).filter_by(assigned_verifier_id=user.id)
        assigned_private = db.session.query(CommunityPrivateFeedback.community_id).filter_by(assigned_verifier_id=user.id)
        query = query.filter(DepartmentCommunity.id.in_(assigned_public.union(assigned_private)))
    elif user.county_id is not None:
        query = query.filter_by(county_id=user.county_id)
    rows = query.order_by(DepartmentCommunity.county_id, DepartmentCommunity.id).all()
    return jsonify(items=[{'id': x.id, 'department_id': x.department_id, 'department': x.department.name,
                           'county_id': x.county_id,
                           'is_member': _member(user, x) if user.role == 'resident' else None}
                          for x in rows])


@bp.get('/community/communities/<int:community_id>')
@roles_required('resident', 'authority', 'verifier', 'admin')
def get_community(community_id):
    user = current_user(); community = _community(community_id)
    if user.role == 'resident' and user.county_id != community.county_id: _not_found()
    if user.role == 'authority' and not _authority_for(user, community): _not_found()
    if user.role == 'admin' and not _is_admin_for(user, community.county_id): _not_found()
    if user.role == 'verifier':
        assigned_public = db.session.query(CommunityPublicFeedback.id).join(
            CommunityFeedbackVerification,
            CommunityFeedbackVerification.public_feedback_id == CommunityPublicFeedback.id,
        ).filter(CommunityFeedbackVerification.verifier_id == user.id,
                 CommunityPublicFeedback.community_id == community.id,
                 CommunityPublicFeedback.assigned_verifier_id == user.id).first()
        assigned_private = db.session.query(CommunityPrivateFeedback.id).join(
            CommunityFeedbackVerification,
            CommunityFeedbackVerification.private_feedback_id == CommunityPrivateFeedback.id,
        ).filter(CommunityFeedbackVerification.verifier_id == user.id,
                 CommunityPrivateFeedback.community_id == community.id,
                 CommunityPrivateFeedback.assigned_verifier_id == user.id).first()
        if assigned_public is None and assigned_private is None: _not_found()
    return jsonify(id=community.id, county_id=community.county_id, department_id=community.department_id,
                   department=community.department.name, is_member=_member(user, community) if user.role == 'resident' else None)


@bp.post('/community/communities/<int:community_id>/membership')
@roles_required('resident')
def join_community(community_id):
    user = current_user(); community = _community(community_id)
    if user.county_id != community.county_id: _not_found()
    membership = DepartmentCommunityMembership.query.filter_by(community_id=community.id, user_id=user.id).first()
    if membership is None:
        db.session.add(DepartmentCommunityMembership(community_id=community.id, user_id=user.id))
    else:
        membership.left_at = None
        membership.joined_at = now()
    db.session.commit()
    return jsonify(community_id=community.id, is_member=True), 200


@bp.delete('/community/communities/<int:community_id>/membership')
@roles_required('resident')
def leave_community(community_id):
    user = current_user(); community = _community(community_id)
    if user.county_id != community.county_id: _not_found()
    membership = DepartmentCommunityMembership.query.filter_by(community_id=community.id, user_id=user.id, left_at=None).first()
    if membership:
        membership.left_at = now(); db.session.commit()
    return '', 204


@bp.get('/community/public-feedback')
@roles_required('resident', 'authority', 'verifier', 'admin')
def list_public_feedback():
    user = current_user(); query = CommunityPublicFeedback.query
    if user.role == 'resident':
        ids = db.session.query(DepartmentCommunityMembership.community_id).join(DepartmentCommunity).filter(
            DepartmentCommunityMembership.user_id == user.id, DepartmentCommunityMembership.left_at.is_(None),
            DepartmentCommunity.county_id == user.county_id)
        query = query.filter(CommunityPublicFeedback.community_id.in_(ids), CommunityPublicFeedback.hidden_at.is_(None))
    elif user.role == 'authority': query = query.filter_by(county_id=user.county_id, department_id=user.department_id)
    elif user.role == 'admin':
        if user.county_id is None: _require_county_admin(user)
        query = query.filter_by(county_id=user.county_id)
    elif user.role == 'verifier': query = query.filter_by(assigned_verifier_id=user.id)
    page = max(1, request.args.get('page', 1, type=int)); per_page = min(100, max(1, request.args.get('per_page', 20, type=int)))
    rows = query.order_by(CommunityPublicFeedback.created_at.desc()).offset((page-1)*per_page).limit(per_page).all()
    return jsonify(items=[_feedback_json(x, detail=True, user=user) for x in rows], page=page, per_page=per_page, total=query.count())


@bp.post('/community/public-feedback')
@roles_required('resident')
def create_public_feedback():
    item = _create_feedback(CommunityPublicFeedback, current_user())
    return jsonify(_feedback_json(item, detail=True)), 201


@bp.get('/community/public-feedback/<int:feedback_id>')
@roles_required('resident', 'authority', 'verifier', 'admin')
def get_public_feedback(feedback_id):
    user=current_user()
    return jsonify(_feedback_json(_load_feedback(CommunityPublicFeedback, feedback_id, user), detail=True, user=user))


@bp.post('/community/public-feedback/<int:feedback_id>/follow')
@roles_required('resident')
def follow_public_feedback(feedback_id):
    user=current_user();item=_load_feedback(CommunityPublicFeedback,feedback_id,user)
    if not _member(user,item.community):_not_found()
    row=CommunityFeedbackFollow.query.filter_by(feedback_id=item.id,user_id=user.id).first()
    if row is None:db.session.add(CommunityFeedbackFollow(feedback_id=item.id,user_id=user.id));db.session.commit()
    return jsonify(feedback_id=item.id,is_following=True)


@bp.delete('/community/public-feedback/<int:feedback_id>/follow')
@roles_required('resident')
def unfollow_public_feedback(feedback_id):
    user=current_user();item=_load_feedback(CommunityPublicFeedback,feedback_id,user)
    row=CommunityFeedbackFollow.query.filter_by(feedback_id=item.id,user_id=user.id).first()
    if row:db.session.delete(row);db.session.commit()
    return '',204


@bp.get('/community/public-feedback/<int:feedback_id>/comments')
@roles_required('resident', 'authority', 'verifier', 'admin')
def list_feedback_comments(feedback_id):
    item = _load_feedback(CommunityPublicFeedback, feedback_id, current_user())
    return jsonify(items=[_comment_json(x) for x in CommunityFeedbackComment.query.filter_by(
        feedback_id=item.id, deleted_at=None).order_by(CommunityFeedbackComment.created_at).all()])


@bp.post('/community/public-feedback/<int:feedback_id>/comments')
@roles_required('resident')
def create_feedback_comment(feedback_id):
    user=current_user(); item=_load_feedback(CommunityPublicFeedback, feedback_id, user)
    if user.county_id != item.county_id or not _member(user, item.community): _not_found()
    data=_json_fields({'body'}); body=data.get('body')
    if not isinstance(body,str) or not body.strip() or len(body.strip())>2000:
        raise ApiError('validation_error','Enter a comment of 1 to 2000 characters',422)
    row=CommunityFeedbackComment(feedback_id=item.id, community_id=item.community_id,
                                 county_id=item.county_id, author_id=user.id, body=body.strip())
    db.session.add(row); db.session.commit()
    return jsonify(_comment_json(row)),201


@bp.post('/community/public-feedback/<int:feedback_id>/responses')
@roles_required('authority', 'admin')
def respond_public_feedback(feedback_id):
    user=current_user(); item=db.session.get(CommunityPublicFeedback, feedback_id)
    if item is None or not _can_review(user,item): _not_found()
    row=_add_response(item,False,user,_json_fields({'body'}).get('body'))
    return jsonify(_response_json(row)),201


@bp.get('/community/private-feedback')
@roles_required('resident', 'authority', 'verifier', 'admin')
def list_private_feedback():
    user=current_user(); query=CommunityPrivateFeedback.query
    if user.role == 'resident': query=query.filter_by(author_id=user.id)
    elif user.role == 'authority': query=query.filter_by(county_id=user.county_id,department_id=user.department_id)
    elif user.role == 'admin':
        if user.county_id is None: _require_county_admin(user)
        query=query.filter_by(county_id=user.county_id)
    elif user.role == 'verifier': query=query.filter_by(assigned_verifier_id=user.id)
    rows=query.order_by(CommunityPrivateFeedback.created_at.desc()).all()
    return jsonify(items=[_feedback_json(x,private=True,detail=True) for x in rows])


@bp.post('/community/private-feedback')
@roles_required('resident')
def create_private_feedback():
    item=_create_feedback(CommunityPrivateFeedback,current_user())
    return jsonify(_feedback_json(item,private=True,detail=True)),201


@bp.get('/community/private-feedback/<int:feedback_id>')
@roles_required('resident', 'authority', 'verifier', 'admin')
def get_private_feedback(feedback_id):
    return jsonify(_feedback_json(_load_feedback(CommunityPrivateFeedback,feedback_id,current_user()),private=True,detail=True))


@bp.post('/community/private-feedback/<int:feedback_id>/responses')
@roles_required('authority', 'admin')
def respond_private_feedback(feedback_id):
    user=current_user(); item=db.session.get(CommunityPrivateFeedback,feedback_id)
    if item is None or not _can_review(user,item): _not_found()
    row=_add_response(item,True,user,_json_fields({'body'}).get('body'))
    return jsonify(_response_json(row)),201


def _update_status(model, item, user, data):
    if not _can_review(user,item): _not_found()
    target=data.get('status'); note=data.get('note')
    if not isinstance(target, str) or target not in STATUSES or target not in TRANSITIONS[item.status]:
        raise ApiError('invalid_transition','This feedback status transition is not allowed.',409,{'current_status':item.status,'allowed':sorted(TRANSITIONS[item.status])})
    if note is not None and (not isinstance(note,str) or len(note)>2000):
        raise ApiError('validation_error','Note must be 2000 characters or fewer',422)
    old=item.status; item.status=target; item.updated_at=now()
    db.session.add(CommunityFeedbackStatusEvent(
        public_feedback_id=item.id if model is CommunityPublicFeedback else None,
        private_feedback_id=item.id if model is CommunityPrivateFeedback else None,
        actor_id=user.id,old_status=old,new_status=target,note=note.strip() if note else None))
    db.session.commit()
    return jsonify(_feedback_json(item,private=model is CommunityPrivateFeedback))


@bp.patch('/community/public-feedback/<int:feedback_id>/status')
@roles_required('authority','admin')
def update_public_status(feedback_id):
    item=db.session.get(CommunityPublicFeedback,feedback_id)
    if item is None: _not_found()
    return _update_status(CommunityPublicFeedback,item,current_user(),_json_fields({'status','note'}))


@bp.patch('/community/private-feedback/<int:feedback_id>/status')
@roles_required('authority','admin')
def update_private_status(feedback_id):
    item=db.session.get(CommunityPrivateFeedback,feedback_id)
    if item is None: _not_found()
    return _update_status(CommunityPrivateFeedback,item,current_user(),_json_fields({'status','note'}))


def _assign_verifier(model, item, user, verifier_id):
    community=item.community
    if not (_is_admin_for(user,community.county_id) or _authority_for(user,community)):
        _not_found()
    verifier=db.session.get(User,verifier_id) if isinstance(verifier_id,int) and not isinstance(verifier_id,bool) else None
    if verifier is None or verifier.role!='verifier' or verifier.county_id!=item.county_id:
        raise ApiError('validation_error','Choose a verifier assigned to this county.',422)
    existing=CommunityFeedbackVerification.query.filter_by(
        public_feedback_id=item.id if model is CommunityPublicFeedback else None,
        private_feedback_id=item.id if model is CommunityPrivateFeedback else None,
        verifier_id=verifier.id).first()
    if existing is None:
        existing=CommunityFeedbackVerification(
            public_feedback_id=item.id if model is CommunityPublicFeedback else None,
            private_feedback_id=item.id if model is CommunityPrivateFeedback else None,
            verifier_id=verifier.id,assigned_by_id=user.id)
        db.session.add(existing)
    item.assigned_verifier_id=verifier.id; db.session.commit()
    return jsonify(id=existing.id,verifier_id=verifier.id),201


@bp.post('/community/public-feedback/<int:feedback_id>/verification')
@roles_required('authority','admin')
def assign_public_verification(feedback_id):
    item=db.session.get(CommunityPublicFeedback,feedback_id)
    if item is None:_not_found()
    return _assign_verifier(CommunityPublicFeedback,item,current_user(),_json_fields({'verifier_id'}).get('verifier_id'))


@bp.post('/community/private-feedback/<int:feedback_id>/verification')
@roles_required('authority','admin')
def assign_private_verification(feedback_id):
    item=db.session.get(CommunityPrivateFeedback,feedback_id)
    if item is None:_not_found()
    return _assign_verifier(CommunityPrivateFeedback,item,current_user(),_json_fields({'verifier_id'}).get('verifier_id'))


@bp.get('/community/verifiers')
@roles_required('authority','admin')
def list_community_verifiers():
    user=current_user(); county_id=request.args.get('county_id',type=int)
    if user.role=='authority': county_id=user.county_id
    elif user.county_id is not None: county_id=user.county_id
    else: _require_county_admin(user)
    if county_id is None:
        return jsonify(items=[])
    rows=User.query.filter_by(role='verifier',county_id=county_id,is_active=True).order_by(User.name).all()
    return jsonify(items=[{'id':x.id,'name':x.name,'county_id':x.county_id} for x in rows])


@bp.get('/community/<string:channel>-feedback/<int:feedback_id>/verification-results')
@roles_required('authority','admin')
def get_feedback_verification_results(channel,feedback_id):
    model=CommunityPublicFeedback if channel=='public' else CommunityPrivateFeedback if channel=='private' else None
    if model is None:_not_found()
    item=db.session.get(model,feedback_id);user=current_user()
    if item is None or not _can_review(user,item):_not_found()
    filters={'public_feedback_id':item.id} if model is CommunityPublicFeedback else {'private_feedback_id':item.id}
    rows=CommunityFeedbackVerification.query.filter_by(**filters).order_by(CommunityFeedbackVerification.created_at.desc()).all()
    return jsonify(items=[{'id':x.id,'verifier_id':x.verifier_id,'verifier_name':x.verifier.name,
                           'outcome':x.outcome,'notes':x.notes,'completed_at':x.completed_at.isoformat() if x.completed_at else None}
                          for x in rows])


@bp.get('/community/verifications')
@roles_required('verifier')
def list_verifications():
    user = current_user()
    rows=CommunityFeedbackVerification.query.filter_by(verifier_id=user.id,completed_at=None).order_by(CommunityFeedbackVerification.created_at).all()
    out=[]
    for row in rows:
        item=db.session.get(CommunityPublicFeedback,row.public_feedback_id) if row.public_feedback_id else db.session.get(CommunityPrivateFeedback,row.private_feedback_id)
        if item is None or item.assigned_verifier_id != user.id: continue
        out.append({'id':row.id,'channel':'private' if row.private_feedback_id else 'public',
                    'feedback':_feedback_json(item,private=bool(row.private_feedback_id),detail=True)})
    return jsonify(items=out)


@bp.post('/community/verifications/<int:verification_id>')
@roles_required('verifier')
def complete_verification(verification_id):
    user=current_user(); row=db.session.get(CommunityFeedbackVerification,verification_id)
    if row is None or row.verifier_id!=user.id or row.completed_at is not None:_not_found()
    item=db.session.get(CommunityPublicFeedback,row.public_feedback_id) if row.public_feedback_id else db.session.get(CommunityPrivateFeedback,row.private_feedback_id)
    if item is None or item.assigned_verifier_id != user.id:_not_found()
    data=_json_fields({'outcome','notes'}); outcome=data.get('outcome'); notes=data.get('notes')
    if not isinstance(outcome,str) or outcome not in {'verified','not_verified','needs_clarification'} or (notes is not None and (not isinstance(notes,str) or len(notes)>2000)):
        raise ApiError('validation_error','Provide a valid verification outcome and notes.',422)
    row.outcome=outcome; row.notes=notes; row.completed_at=now(); db.session.commit()
    return jsonify(id=row.id,outcome=row.outcome,completed_at=row.completed_at.isoformat()),200


@bp.get('/community/communities/<int:community_id>/announcements')
@roles_required('resident','authority','admin')
def list_announcements(community_id):
    user=current_user(); community=_community(community_id)
    if user.role=='resident' and (user.county_id!=community.county_id or not _member(user,community)):_not_found()
    if user.role=='authority' and not _authority_for(user,community):_not_found()
    if user.role=='admin' and not _is_admin_for(user,community.county_id):_not_found()
    rows=CommunityAnnouncement.query.filter_by(community_id=community.id,archived_at=None).order_by(CommunityAnnouncement.created_at.desc()).all()
    return jsonify(items=[{'id':x.id,'community_id':x.community_id,'department_id':x.department_id,'department':community.department.name,
                           'title':x.title,'body':x.body,'author_id':x.author_id,'author_name':x.author.name,'created_at':x.created_at.isoformat()} for x in rows])


@bp.post('/community/communities/<int:community_id>/announcements')
@roles_required('authority','admin')
def create_announcement(community_id):
    user=current_user(); community=_community(community_id)
    if not (_authority_for(user,community) or _is_admin_for(user,community.county_id)):_not_found()
    data=_json_fields({'title','body'}); title=data.get('title'); body=data.get('body')
    if not isinstance(title,str) or not title.strip() or len(title.strip())>180 or not isinstance(body,str) or not body.strip() or len(body.strip())>10000:
        raise ApiError('validation_error','Enter a title and announcement body.',422)
    item=CommunityAnnouncement(community_id=community.id,county_id=community.county_id,department_id=community.department_id,
                              author_id=user.id,title=title.strip(),body=body.strip())
    db.session.add(item);db.session.commit()
    return jsonify(id=item.id,title=item.title,body=item.body,department_id=item.department_id,author_id=item.author_id,created_at=item.created_at.isoformat()),201


@bp.patch('/community/announcements/<int:announcement_id>')
@roles_required('authority','admin')
def update_announcement(announcement_id):
    user=current_user(); item=db.session.get(CommunityAnnouncement,announcement_id)
    if item is None:_not_found()
    community=DepartmentCommunity.query.get(item.community_id)
    if not (_authority_for(user,community) or _is_admin_for(user,community.county_id)):_not_found()
    data=_json_fields({'title','body','archive'}); errors={}
    if 'title' in data:
        if not isinstance(data['title'],str) or not data['title'].strip() or len(data['title'].strip())>180:errors['title']='Enter a title of 1 to 180 characters'
        else:item.title=data['title'].strip()
    if 'body' in data:
        if not isinstance(data['body'],str) or not data['body'].strip() or len(data['body'].strip())>10000:errors['body']='Enter announcement content'
        else:item.body=data['body'].strip()
    if 'archive' in data:
        if not isinstance(data['archive'],bool):errors['archive']='Must be true or false'
        else:item.archived_at=now() if data['archive'] else None
    if errors:raise ApiError('validation_error','Please fix the highlighted fields',422,errors)
    item.updated_at=now();db.session.commit()
    return jsonify(id=item.id,archived=item.archived_at is not None,updated_at=item.updated_at.isoformat())


@bp.post('/community/admin/provision')
@roles_required('admin')
def provision_communities():
    user=current_user(); _require_county_admin(user)
    data=_json_fields({'county_id'}); county_id=user.county_id
    if county_id is not None and (not isinstance(county_id,int) or isinstance(county_id,bool)):_not_found()
    departments=Department.query.filter_by(county_id=county_id).all() if county_id is not None else Department.query.all()
    created=0
    for department in departments:
        existing=DepartmentCommunity.query.filter_by(department_id=department.id).first()
        if existing is None:
            community=DepartmentCommunity(department_id=department.id,county_id=department.county_id)
            db.session.add(community);db.session.flush();_audit(community,user,'provisioned');created+=1
    db.session.commit()
    return jsonify(created=created,total=len(departments)),201


@bp.get('/community/admin/audit')
@roles_required('admin')
def list_community_audit():
    user=current_user(); _require_county_admin(user)
    query=DepartmentCommunityAudit.query.filter_by(county_id=user.county_id)
    rows=query.order_by(DepartmentCommunityAudit.created_at.desc()).limit(200).all()
    return jsonify(items=[{'id':x.id,'community_id':x.community_id,'county_id':x.county_id,
                           'action':x.action,'actor_id':x.actor_id,'actor_name':x.actor.name,
                           'target_user_id':x.target_user_id,'details':x.details,
                           'created_at':x.created_at.isoformat()} for x in rows])


@bp.get('/community/admin/communities/<int:community_id>/memberships')
@roles_required('admin')
def list_community_memberships(community_id):
    user=current_user();community=_community(community_id)
    if not _is_admin_for(user,community.county_id):_not_found()
    rows=DepartmentCommunityMembership.query.filter_by(community_id=community.id,left_at=None).all()
    return jsonify(items=[{'user_id':x.user_id,'name':x.user.name,'joined_at':x.joined_at.isoformat()} for x in rows])


@bp.post('/community/admin/communities/<int:community_id>/memberships')
@roles_required('admin')
def add_community_membership(community_id):
    user=current_user();community=_community(community_id)
    if not _is_admin_for(user,community.county_id):_not_found()
    target_id=_json_fields({'user_id'}).get('user_id')
    target=db.session.get(User,target_id) if isinstance(target_id,int) and not isinstance(target_id,bool) else None
    if target is None or target.role!='resident' or target.county_id!=community.county_id:
        raise ApiError('validation_error','Choose a resident in this community county.',422)
    membership=DepartmentCommunityMembership.query.filter_by(community_id=community.id,user_id=target.id).first()
    if membership is None:
        membership=DepartmentCommunityMembership(community_id=community.id,user_id=target.id);db.session.add(membership)
    elif membership.left_at is not None:
        membership.left_at=None;membership.joined_at=now()
    _audit(community,user,'membership_added',target.id)
    db.session.commit()
    return jsonify(community_id=community.id,user_id=target.id,is_member=True),201


@bp.delete('/community/admin/communities/<int:community_id>/memberships/<int:target_user_id>')
@roles_required('admin')
def remove_community_membership(community_id,target_user_id):
    user=current_user();community=_community(community_id)
    if not _is_admin_for(user,community.county_id):_not_found()
    membership=DepartmentCommunityMembership.query.filter_by(community_id=community.id,user_id=target_user_id,left_at=None).first()
    if membership:
        membership.left_at=now();_audit(community,user,'membership_removed',target_user_id);db.session.commit()
    return '',204


@bp.post('/community/admin/feedback/<string:channel>/<int:feedback_id>/moderate')
@roles_required('admin')
def moderate_feedback(channel, feedback_id):
    user=current_user(); model=CommunityPublicFeedback if channel=='public' else CommunityPrivateFeedback if channel=='private' else None
    if model is None: _not_found()
    item=db.session.get(model,feedback_id)
    if item is None or not _is_admin_for(user,item.county_id):_not_found()
    data=_json_fields({'status','note'})
    return _update_status(model,item,user,data)


def _record_moderation(user,county_id,action,reason,public_feedback_id=None,comment_id=None):
    if not isinstance(action,str) or action not in {'hidden','restored'}:
        raise ApiError('validation_error','Choose hidden or restored.',422)
    if reason is not None and (not isinstance(reason,str) or len(reason)>1000):
        raise ApiError('validation_error','Moderation reason must be 1000 characters or fewer.',422)
    row=CommunityFeedbackModerationAction(
        county_id=county_id,public_feedback_id=public_feedback_id,comment_id=comment_id,
        actor_id=user.id,action=action,reason=reason.strip() if reason else None,
    )
    db.session.add(row);db.session.commit()
    return jsonify(id=row.id,action=row.action,created_at=row.created_at.isoformat()),201


@bp.post('/community/admin/public-feedback/<int:feedback_id>/moderation')
@roles_required('admin')
def moderate_public_feedback(feedback_id):
    user=current_user();item=db.session.get(CommunityPublicFeedback,feedback_id)
    if item is None or not _is_admin_for(user,item.county_id):_not_found()
    data=_json_fields({'action','reason'});action=data.get('action')
    if not isinstance(action,str) or action not in {'hidden','restored'}:
        raise ApiError('validation_error','Choose hidden or restored.',422)
    item.hidden_at=now() if action=='hidden' else None
    item.updated_at=now()
    db.session.flush()
    return _record_moderation(user,item.county_id,action,data.get('reason'),public_feedback_id=item.id)


@bp.post('/community/admin/comments/<int:comment_id>/moderation')
@roles_required('admin')
def moderate_feedback_comment(comment_id):
    user=current_user();item=db.session.get(CommunityFeedbackComment,comment_id)
    if item is None or not _is_admin_for(user,item.county_id):_not_found()
    data=_json_fields({'action','reason'});action=data.get('action')
    if not isinstance(action,str) or action not in {'hidden','restored'}:
        raise ApiError('validation_error','Choose hidden or restored.',422)
    item.hidden_at=now() if action=='hidden' else None
    return _record_moderation(user,item.county_id,action,data.get('reason'),comment_id=item.id)


@bp.get('/community/admin/moderation')
@roles_required('admin')
def list_feedback_moderation():
    user=current_user(); _require_county_admin(user)
    query=CommunityFeedbackModerationAction.query.filter_by(county_id=user.county_id)
    rows=query.order_by(CommunityFeedbackModerationAction.created_at.desc()).limit(200).all()
    return jsonify(items=[{'id':x.id,'county_id':x.county_id,'public_feedback_id':x.public_feedback_id,
        'comment_id':x.comment_id,'actor_id':x.actor_id,'actor_name':x.actor.name,'action':x.action,
        'reason':x.reason,'created_at':x.created_at.isoformat()} for x in rows])

