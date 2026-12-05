"""Community authorization helpers shared by community API routes."""

from .errors import ApiError
from .extensions import db
from .models import CommunityGroupMembership, CommunityModerationAction


def resident_county_id(user):
    """Return the signed-in resident's county or a profile-completion response."""
    if user.role != 'resident':
        raise ApiError('forbidden', 'Community publishing is available to residents only', 403)
    if user.county_id is None:
        raise ApiError(
            'county_profile_required',
            'Complete your county profile before accessing CivicPulse Communities.',
            403,
            {'action': 'update_profile', 'endpoint': '/users/me/profile'},
        )
    return user.county_id


def publication_county_for_resident(user, requested_county_id=None):
    """Resolve a resident publication's county from their account, never the client."""
    county_id = resident_county_id(user)
    if requested_county_id is not None and requested_county_id != county_id:
        raise ApiError('forbidden', 'You can publish only in your registered county.', 403)
    return county_id


def resident_can_access_county(user, county_id):
    return user.role == 'resident' and user.county_id is not None and user.county_id == county_id


def is_active_group_member(user, group):
    """Membership is valid only while the user remains in the group's county."""
    if not resident_can_access_county(user, group.county_id):
        return False
    return CommunityGroupMembership.query.filter_by(
        group_id=group.id, user_id=user.id, status='active',
    ).first() is not None


def can_access_publication(user, publication):
    if publication.hidden_at is not None or publication.deleted_at is not None:
        return False
    if not resident_can_access_county(user, publication.county_id):
        return False
    if publication.group_id is None:
        return True
    if publication.group is None or publication.group.county_id != publication.county_id:
        return False
    if publication.group.hidden_at is not None:
        return False
    return is_active_group_member(user, publication.group)


def can_manage_publication(user, publication):
    return (
        publication.hidden_at is None
        and publication.deleted_at is None
        and resident_can_access_county(user, publication.county_id)
        and publication.author_id == user.id
    )


def can_access_comment(user, comment):
    return (
        comment.hidden_at is None
        and comment.deleted_at is None
        and can_access_publication(user, comment.publication)
    )


def can_moderate_group(user, group):
    """Allow the county admin or an active creator/moderator of this group."""
    if user.role == 'admin':
        return user.county_id is not None and user.county_id == group.county_id
    if not is_active_group_member(user, group):
        return False
    membership = CommunityGroupMembership.query.filter_by(
        group_id=group.id, user_id=user.id, status='active',
    ).first()
    return group.creator_id == user.id or (membership is not None and membership.role == 'moderator')


def can_moderate_county(user, county_id):
    """National admins can review flags platform-wide; county admins stay scoped."""
    return user.role == 'admin' and (user.county_id is None or user.county_id == county_id)


def can_reassign_group_ownership(user, group, new_owner=None):
    """County admins may transfer ownership only to an active resident member."""
    if user.role != 'admin' or user.county_id is None or user.county_id != group.county_id:
        return False
    if new_owner is None:
        return True
    return (
        new_owner.role == 'resident'
        and new_owner.county_id == group.county_id
        and new_owner.id != group.creator_id
        and is_active_group_member(new_owner, group)
    )


def ensure_group_creator_membership(group, creator):
    """Require a same-county resident creator and ensure they have active membership."""
    if (
        group.creator_id != creator.id
        or creator.role != 'resident'
        or creator.county_id != group.county_id
    ):
        raise ApiError('forbidden', 'A group creator must be a resident of the group county.', 403)
    membership = CommunityGroupMembership.query.filter_by(
        group_id=group.id, user_id=creator.id,
    ).one_or_none()
    if membership is None:
        membership = CommunityGroupMembership(group=group, user=creator, role='member', status='active')
        db.session.add(membership)
    else:
        membership.status = 'active'
        membership.left_at = None
    return membership


def reassign_group_ownership(actor, group, new_owner):
    """Transfer a group to an eligible active member and record the moderation audit."""
    if not can_reassign_group_ownership(actor, group, new_owner):
        raise ApiError(
            'forbidden',
            'Group ownership can be reassigned only to an active resident member of this county.',
            403,
        )
    group.creator_id = new_owner.id
    db.session.add(CommunityModerationAction(
        county_id=group.county_id,
        actor_id=actor.id,
        group_id=group.id,
        action='ownership_reassigned',
        new_owner_id=new_owner.id,
        reason='Group ownership reassigned by county administrator.',
    ))
    return group


def require_publication_access(user, publication):
    if publication.hidden_at is not None or publication.deleted_at is not None:
        raise ApiError('not_found', 'Community publication not found', 404)
    if not resident_county_id(user):
        return
    if not can_access_publication(user, publication):
        # Do not reveal whether another county or a private group publication exists.
        raise ApiError('not_found', 'Community publication not found', 404)


def require_group_access(user, group):
    if not resident_county_id(user):
        return
    if group.county_id != user.county_id or group.hidden_at is not None or not is_active_group_member(user, group):
        raise ApiError('not_found', 'Community group not found', 404)
