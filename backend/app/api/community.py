"""Resident-facing county community and group discussion API."""
from flask import Blueprint, jsonify, request
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import joinedload

from ..auth_utils import current_user, roles_required
from ..community_access import (
    can_manage_publication,
    can_access_comment,
    ensure_group_creator_membership,
    is_active_group_member,
    publication_county_for_resident,
    require_group_access,
    require_publication_access,
    resident_county_id,
)
from ..errors import ApiError
from ..extensions import db
from ..models import (
    Category,
    CommunityComment,
    CommunityGroup,
    CommunityGroupMembership,
    CommunityPublication,
    now,
)


bp = Blueprint('community', __name__)
_GROUP_FIELDS = {'name', 'description'}
_PUBLICATION_FIELDS = {'content_type', 'title', 'body', 'category_id'}
_COMMENT_FIELDS = {'body', 'parent_comment_id'}
_MAX_PAGE_SIZE = 100


def _json_object(allowed_fields, message):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - allowed_fields:
        raise ApiError('validation_error', message, 422)
    return data


def _pagination():
    def parse(name, default):
        value = request.args.get(name, str(default))
        try:
            if not value or value.strip() != value:
                raise ValueError
            return int(value)
        except (TypeError, ValueError):
            raise ApiError('validation_error', f'{name} must be a number', 422)

    page = parse('page', 1)
    per_page = parse('per_page', 20)
    if page < 1 or per_page < 1:
        raise ApiError('validation_error', 'page and per_page must be positive integers', 422)
    return page, min(per_page, _MAX_PAGE_SIZE)


def _page(items, page, per_page, total):
    return jsonify(items=items, page=page, per_page=per_page, total=total)


def _group_json(group, user, member_count=None, is_member=None):
    data = {
        'id': group.id,
        'name': group.name,
        'description': group.description,
        'county_id': group.county_id,
        'creator_id': group.creator_id,
        'is_member': is_active_group_member(user, group) if is_member is None else is_member,
        'created_at': group.created_at.isoformat(),
    }
    if member_count is not None:
        data['member_count'] = int(member_count)
    return data


def _publication_json(publication):
    category = publication.category
    author = publication.author
    return {
        'id': publication.id,
        'county_id': publication.county_id,
        'group_id': publication.group_id,
        'content_type': publication.content_type,
        'title': publication.title,
        'body': publication.body,
        'category': {'id': category.id, 'name': category.name} if category else None,
        'author_id': author.id,
        'author_name': author.name,
        'created_at': publication.created_at.isoformat(),
        'updated_at': publication.updated_at.isoformat(),
    }


def _comment_json(comment):
    return {
        'id': comment.id,
        'publication_id': comment.publication_id,
        'parent_comment_id': comment.parent_comment_id,
        'author_id': comment.author.id,
        'author_name': comment.author.name,
        'body': comment.body,
        'created_at': comment.created_at.isoformat(),
        'updated_at': comment.updated_at.isoformat(),
    }


def _resident_group(group_id, user):
    county_id = resident_county_id(user)
    group = CommunityGroup.query.filter_by(
        id=group_id, county_id=county_id, hidden_at=None,
    ).first()
    if group is None:
        raise ApiError('not_found', 'Community group not found', 404)
    return group


def _visible_publication(publication_id, user):
    publication = db.session.get(CommunityPublication, publication_id)
    if publication is None:
        raise ApiError('not_found', 'Community publication not found', 404)
    require_publication_access(user, publication)
    return publication


@bp.get('/community/groups')
@roles_required('resident')
def list_groups():
    user = current_user()
    county_id = resident_county_id(user)
    page, per_page = _pagination()
    query = CommunityGroup.query.filter_by(county_id=county_id, hidden_at=None)
    search = (request.args.get('search') or '').strip()
    if len(search) > 120:
        raise ApiError('validation_error', 'search must be 120 characters or fewer', 422)
    if search:
        pattern = f'%{search}%'
        query = query.filter(or_(CommunityGroup.name.ilike(pattern), CommunityGroup.description.ilike(pattern)))

    total = query.count()
    active_count = (
        select(func.count(CommunityGroupMembership.id))
        .where(
            CommunityGroupMembership.group_id == CommunityGroup.id,
            CommunityGroupMembership.status == 'active',
        )
        .correlate(CommunityGroup)
        .scalar_subquery()
    )
    rows = (
        query.add_columns(active_count.label('member_count'))
        .order_by(CommunityGroup.created_at.desc(), CommunityGroup.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    group_ids = [group.id for group, _ in rows]
    memberships = set()
    if group_ids:
        memberships = {
            row.group_id for row in CommunityGroupMembership.query.filter(
                CommunityGroupMembership.user_id == user.id,
                CommunityGroupMembership.status == 'active',
                CommunityGroupMembership.group_id.in_(group_ids),
            ).all()
        }
    items = [
        _group_json(group, user, count, group.id in memberships)
        for group, count in rows
    ]
    return _page(items, page, per_page, total)


@bp.get('/community/groups/<int:group_id>')
@roles_required('resident')
def get_group(group_id):
    user = current_user()
    group = _resident_group(group_id, user)
    member_count = CommunityGroupMembership.query.filter_by(group_id=group.id, status='active').count()
    return jsonify(_group_json(group, user, member_count))


@bp.post('/community/groups')
@roles_required('resident')
def create_group():
    raise ApiError('legacy_community_retired', 'Resident-created groups have been replaced by official department communities.', 410)
    user = current_user()
    county_id = publication_county_for_resident(user)
    data = _json_object(_GROUP_FIELDS, 'Send only valid group fields')
    name = data.get('name')
    description = data.get('description', '')
    errors = {}
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 120:
        errors['name'] = 'Enter a group name of 1 to 120 characters'
    if not isinstance(description, str) or len(description.strip()) > 1000:
        errors['description'] = 'Description must be 1000 characters or fewer'
    if errors:
        raise ApiError('validation_error', 'Please fix the highlighted fields', 422, errors)

    group = CommunityGroup(
        county_id=county_id,
        creator_id=user.id,
        name=name.strip(),
        description=description.strip(),
    )
    try:
        db.session.add(group)
        db.session.flush()
        ensure_group_creator_membership(group, user)
        db.session.commit()
    except IntegrityError as error:
        db.session.rollback()
        if 'uq_community_group_county_name' in str(error):
            raise ApiError('group_exists', 'A group with this name already exists in your county.', 409)
        raise
    except Exception:
        db.session.rollback()
        raise
    return jsonify(_group_json(group, user, 1)), 201


@bp.post('/community/groups/<int:group_id>/join')
@roles_required('resident')
def join_group(group_id):
    raise ApiError('legacy_community_retired', 'Join an official department community instead.', 410)
    user = current_user()
    group = _resident_group(group_id, user)
    membership = CommunityGroupMembership.query.filter_by(group_id=group.id, user_id=user.id).one_or_none()
    try:
        if membership is None:
            membership = CommunityGroupMembership(group_id=group.id, user_id=user.id)
            db.session.add(membership)
        elif membership.status != 'active':
            membership.status = 'active'
            membership.left_at = None
            membership.joined_at = now()
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        # A concurrent join may have inserted the unique membership row.
        membership = CommunityGroupMembership.query.filter_by(group_id=group.id, user_id=user.id).one_or_none()
        if membership is None or membership.status != 'active':
            raise ApiError('conflict', 'Unable to join this group right now.', 409)
    except Exception:
        db.session.rollback()
        raise
    return jsonify(_group_json(group, user))


@bp.delete('/community/groups/<int:group_id>/membership')
@roles_required('resident')
def leave_group(group_id):
    raise ApiError('legacy_community_retired', 'Department community memberships are managed through the official community directory.', 410)
    user = current_user()
    group = _resident_group(group_id, user)
    if group.creator_id == user.id:
        raise ApiError('ownership_transfer_required', 'Transfer group ownership before leaving.', 409)
    membership = CommunityGroupMembership.query.filter_by(
        group_id=group.id, user_id=user.id, status='active',
    ).one_or_none()
    if membership is None:
        return '', 204
    try:
        membership.status = 'left'
        membership.left_at = now()
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    return '', 204


@bp.get('/community/groups/<int:group_id>/publications')
@roles_required('resident')
def list_group_publications(group_id):
    user = current_user()
    group = _resident_group(group_id, user)
    require_group_access(user, group)
    page, per_page = _pagination()
    query = CommunityPublication.query.filter(
        CommunityPublication.group_id == group.id,
        CommunityPublication.county_id == group.county_id,
        CommunityPublication.hidden_at.is_(None),
        CommunityPublication.deleted_at.is_(None),
    )
    total = query.count()
    publications = (
        query.options(joinedload(CommunityPublication.author), joinedload(CommunityPublication.category))
        .order_by(CommunityPublication.created_at.desc(), CommunityPublication.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    return _page([_publication_json(item) for item in publications], page, per_page, total)


@bp.post('/community/groups/<int:group_id>/publications')
@roles_required('resident')
def create_group_publication(group_id):
    raise ApiError('legacy_community_retired', 'Submit feedback to an official department community.', 410)
    user = current_user()
    group = _resident_group(group_id, user)
    require_group_access(user, group)
    county_id = publication_county_for_resident(user)
    data = _json_object(_PUBLICATION_FIELDS, 'Send only valid publication fields')
    publication = _build_publication(data, user, county_id, group.id)
    try:
        db.session.add(publication)
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    return jsonify(_publication_json(publication)), 201


def _build_publication(data, user, county_id, group_id=None):
    content_type = data.get('content_type')
    title = data.get('title')
    body = data.get('body')
    category_id = data.get('category_id')
    errors = {}
    if content_type not in ('post', 'claim'):
        errors['content_type'] = 'Choose post or claim'
    if not isinstance(body, str) or not body.strip() or len(body.strip()) > 10000:
        errors['body'] = 'Enter publication content of 1 to 10000 characters'
    if title is not None:
        if not isinstance(title, str) or len(title.strip()) > 180:
            errors['title'] = 'Title must be 180 characters or fewer'
        else:
            title = title.strip() or None
    if content_type == 'claim' and title is None:
        errors['title'] = 'A title is required for claims'
    if category_id is not None and (
        not isinstance(category_id, int) or isinstance(category_id, bool)
        or db.session.get(Category, category_id) is None
    ):
        errors['category_id'] = 'Choose a valid category'
    if content_type == 'claim' and category_id is None:
        errors['category_id'] = 'A category is required for claims'
    if errors:
        raise ApiError('validation_error', 'Please fix the highlighted fields', 422, errors)
    return CommunityPublication(
        county_id=county_id,
        author_id=user.id,
        group_id=group_id,
        content_type=content_type,
        title=title,
        body=body.strip(),
        category_id=category_id,
    )


@bp.get('/community/publications/<int:publication_id>')
@roles_required('resident')
def get_publication(publication_id):
    user = current_user()
    publication = _visible_publication(publication_id, user)
    publication = (
        CommunityPublication.query.options(
            joinedload(CommunityPublication.author), joinedload(CommunityPublication.category),
        ).filter_by(id=publication.id).one()
    )
    return jsonify(_publication_json(publication))


@bp.delete('/community/publications/<int:publication_id>')
@roles_required('resident')
def delete_publication(publication_id):
    raise ApiError('legacy_community_retired', 'Legacy discussion records are preserved as read-only history.', 410)
    user = current_user()
    publication = _visible_publication(publication_id, user)
    if not can_manage_publication(user, publication):
        raise ApiError('not_found', 'Community publication not found', 404)
    try:
        publication.deleted_at = now()
        publication.updated_at = now()
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    return '', 204


@bp.get('/community/publications/<int:publication_id>/comments')
@roles_required('resident')
def list_comments(publication_id):
    user = current_user()
    publication = _visible_publication(publication_id, user)
    page, per_page = _pagination()
    query = CommunityComment.query.filter(
        CommunityComment.publication_id == publication.id,
        CommunityComment.hidden_at.is_(None),
        CommunityComment.deleted_at.is_(None),
    )
    total = query.count()
    comments = (
        query.options(joinedload(CommunityComment.author))
        .order_by(CommunityComment.created_at.asc(), CommunityComment.id.asc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    return _page([_comment_json(comment) for comment in comments], page, per_page, total)


@bp.post('/community/publications/<int:publication_id>/comments')
@roles_required('resident')
def create_comment(publication_id):
    raise ApiError('legacy_community_retired', 'Legacy discussion is read-only.', 410)
    user = current_user()
    publication = _visible_publication(publication_id, user)
    data = _json_object(_COMMENT_FIELDS, 'Send only valid comment fields')
    body = data.get('body')
    errors = {}
    if not isinstance(body, str) or not body.strip() or len(body.strip()) > 2000:
        errors['body'] = 'Enter comment content of 1 to 2000 characters'
    parent_id = data.get('parent_comment_id')
    parent = None
    if parent_id is not None:
        if not isinstance(parent_id, int) or isinstance(parent_id, bool):
            errors['parent_comment_id'] = 'Parent comment id must be an integer'
        else:
            parent = CommunityComment.query.filter_by(
                id=parent_id,
                publication_id=publication.id,
                hidden_at=None,
                deleted_at=None,
            ).first()
            if parent is None:
                errors['parent_comment_id'] = 'Choose a visible comment from this publication'
    if errors:
        raise ApiError('validation_error', 'Please fix the highlighted fields', 422, errors)

    comment = CommunityComment(
        publication_id=publication.id,
        county_id=publication.county_id,
        author_id=user.id,
        parent_comment_id=parent.id if parent else None,
        body=body.strip(),
    )
    try:
        db.session.add(comment)
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise ApiError('validation_error', 'The comment could not be added to this publication.', 422)
    except Exception:
        db.session.rollback()
        raise
    comment = CommunityComment.query.options(joinedload(CommunityComment.author)).filter_by(id=comment.id).one()
    return jsonify(_comment_json(comment)), 201


@bp.delete('/community/comments/<int:comment_id>')
@roles_required('resident')
def delete_comment(comment_id):
    raise ApiError('legacy_community_retired', 'Legacy discussion records are preserved as read-only history.', 410)
    user = current_user()
    comment = db.session.get(CommunityComment, comment_id)
    if comment is None or not can_access_comment(user, comment):
        raise ApiError('not_found', 'Community comment not found', 404)
    if comment.author_id != user.id:
        raise ApiError('not_found', 'Community comment not found', 404)
    try:
        comment.deleted_at = now()
        comment.updated_at = now()
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    return '', 204
