from datetime import datetime, timezone
import uuid

import pytest
from sqlalchemy.exc import IntegrityError
from werkzeug.security import generate_password_hash

from app.community_access import (
    can_access_publication,
    can_manage_publication,
    can_moderate_county,
    can_moderate_group,
    can_reassign_group_ownership,
    can_access_comment,
    ensure_group_creator_membership,
    is_active_group_member,
    publication_county_for_resident,
    reassign_group_ownership,
    resident_can_access_county,
    resident_county_id,
    require_group_access,
    require_publication_access,
)
from app.errors import ApiError
from app.extensions import db
from app.models import (
    Category,
    CommunityAttachment,
    CommunityComment,
    CommunityContentFlag,
    CommunityGroup,
    CommunityGroupMembership,
    CommunityModerationAction,
    CommunityPublication,
    CommunityReaction,
    County,
    User,
)


def _make_user(make_user, role, county_id=None):
    email, _ = make_user(role, county_id=county_id)
    return User.query.filter_by(email=email).one()


def _county_ids():
    counties = County.query.order_by(County.id).limit(2).all()
    return counties[0].id, counties[1].id


@pytest.fixture(autouse=True)
def cleanup_community_rows(app):
    yield
    with app.app_context():
        for model in (
            CommunityModerationAction,
            CommunityContentFlag,
            CommunityReaction,
            CommunityAttachment,
            CommunityComment,
            CommunityPublication,
            CommunityGroupMembership,
            CommunityGroup,
        ):
            db.session.query(model).delete(synchronize_session=False)
        db.session.commit()


def test_community_models_persist_relationships_and_enforce_constraints(app, make_user):
    with app.app_context():
        county_id, _ = _county_ids()
        author = _make_user(make_user, 'resident', county_id)
        member = _make_user(make_user, 'resident', county_id)
        category = Category.query.order_by(Category.id).first()
        group = CommunityGroup(county_id=county_id, creator=author, name='Road safety')
        creator_membership = CommunityGroupMembership(group=group, user=author)
        member_membership = CommunityGroupMembership(group=group, user=member)
        publication = CommunityPublication(
            county_id=county_id,
            author=author,
            group=group,
            content_type='claim',
            title='Unsafe crossing',
            body='Residents report a dangerous crossing.',
            category=category,
        )
        root = CommunityComment(publication=publication, county_id=county_id, author=member, body='I saw this too.')
        reply = CommunityComment(publication=publication, county_id=county_id, author=author, parent=root, body='Thank you.')
        attachment = CommunityAttachment(
            publication=publication,
            uploaded_by=author,
            storage_key='community/test-image.jpg',
            original_name='crossing.jpg',
            content_type='image/jpeg',
            size_bytes=1024,
        )
        reaction = CommunityReaction(publication=publication, user=member, reaction='support')
        db.session.add_all([
            group, creator_membership, member_membership, publication, root, reply, attachment, reaction,
        ])
        db.session.commit()

        assert group.county_id == publication.county_id == county_id
        assert publication.author.id == author.id
        assert publication.group.id == group.id
        assert publication.comments[0].replies[0].body == 'Thank you.'
        assert publication.attachments[0].uploaded_by.id == author.id
        assert publication.reactions[0].reaction == 'support'

        duplicate = CommunityReaction(publication_id=publication.id, user_id=member.id, reaction='disagree')
        db.session.add(duplicate)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()

        invalid_flag = CommunityContentFlag(
            county_id=county_id, reporter_id=member.id, reason='spam', status='open',
        )
        db.session.add(invalid_flag)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()

        invalid_claim = CommunityPublication(
            county_id=county_id, author_id=author.id, content_type='claim', body='Missing title/category',
        )
        db.session.add(invalid_claim)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()

        _, other_county_id = _county_ids()
        mismatched_group_publication = CommunityPublication(
            county_id=other_county_id, author_id=author.id, group_id=group.id,
            content_type='post', body='County mismatch must not persist',
        )
        db.session.add(mismatched_group_publication)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()


def test_access_helpers_enforce_current_county_and_active_group_membership(app, make_user):
    with app.app_context():
        county_id, other_county_id = _county_ids()
        creator = _make_user(make_user, 'resident', county_id)
        moderator = _make_user(make_user, 'resident', county_id)
        member = _make_user(make_user, 'resident', county_id)
        left_member = _make_user(make_user, 'resident', county_id)
        outsider = _make_user(make_user, 'resident', other_county_id)
        no_county = User(
            name='No County', email=f'{uuid.uuid4().hex}@test.civicpulse',
            password_hash=generate_password_hash('password123'), role='resident',
        )
        db.session.add(no_county)
        db.session.commit()
        county_admin = _make_user(make_user, 'admin', county_id)
        other_admin = _make_user(make_user, 'admin', other_county_id)
        national_admin = _make_user(make_user, 'admin')

        group = CommunityGroup(county_id=county_id, creator=creator, name='Juja residents')
        creator_link = CommunityGroupMembership(group=group, user=creator)
        moderator_link = CommunityGroupMembership(group=group, user=moderator, role='moderator')
        member_link = CommunityGroupMembership(group=group, user=member)
        left_link = CommunityGroupMembership(
            group=group, user=left_member,
            status='left', left_at=datetime.now(timezone.utc),
        )
        county_publication = CommunityPublication(
            county_id=county_id, author=creator, content_type='post', body='County discussion',
        )
        group_publication = CommunityPublication(
            county_id=county_id, author=creator, group=group,
            content_type='post', body='Member-only discussion',
        )
        db.session.add_all([
            group, creator_link, moderator_link, member_link, left_link,
            county_publication, group_publication,
        ])
        db.session.commit()

        assert resident_county_id(creator) == county_id
        assert resident_can_access_county(member, county_id)
        assert not resident_can_access_county(outsider, county_id)
        assert can_access_publication(member, county_publication)
        assert can_access_publication(member, group_publication)
        assert not can_access_publication(outsider, group_publication)
        assert not can_access_publication(left_link.user, group_publication)
        assert not can_access_publication(county_admin, group_publication)
        assert can_manage_publication(creator, county_publication)
        assert not can_manage_publication(member, county_publication)
        assert not can_manage_publication(outsider, county_publication)
        assert is_active_group_member(creator, group)
        assert can_moderate_group(creator, group)
        assert can_moderate_group(moderator, group)
        assert not can_moderate_group(member, group)
        assert can_moderate_group(county_admin, group)
        assert not can_moderate_group(other_admin, group)
        assert can_reassign_group_ownership(county_admin, group)
        assert not can_reassign_group_ownership(national_admin, group)
        assert can_moderate_county(national_admin, county_id)
        assert not can_moderate_county(other_admin, county_id)

        with pytest.raises(ApiError) as county_error:
            resident_county_id(no_county)
        assert county_error.value.code == 'county_profile_required'
        assert county_error.value.details['endpoint'] == '/users/me/profile'

        require_group_access(member, group)
        with pytest.raises(ApiError) as group_error:
            require_group_access(left_link.user, group)
        assert group_error.value.code == 'not_found'


def test_publication_county_is_derived_from_resident_account(app, make_user):
    with app.app_context():
        county_id, other_county_id = _county_ids()
        resident = _make_user(make_user, 'resident', county_id)
        assert publication_county_for_resident(resident) == county_id
        with pytest.raises(ApiError) as mismatch:
            publication_county_for_resident(resident, other_county_id)
        assert mismatch.value.status == 403


def test_comment_replies_must_belong_to_same_publication(app, make_user):
    with app.app_context():
        county_id, _ = _county_ids()
        author = _make_user(make_user, 'resident', county_id)
        first = CommunityPublication(county_id=county_id, author=author, content_type='post', body='First')
        second = CommunityPublication(county_id=county_id, author=author, content_type='post', body='Second')
        db.session.add_all([first, second])
        db.session.flush()
        parent = CommunityComment(publication=first, county_id=county_id, author=author, body='Parent')
        db.session.add(parent)
        db.session.flush()
        reply = CommunityComment(
            publication=second, county_id=county_id, author=author, parent=parent, body='Wrong publication',
        )
        db.session.add(reply)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()


def test_flags_and_moderation_actions_must_match_target_county(app, make_user):
    with app.app_context():
        county_id, other_county_id = _county_ids()
        author = _make_user(make_user, 'resident', county_id)
        reporter = _make_user(make_user, 'resident', county_id)
        admin = _make_user(make_user, 'admin', county_id)
        publication = CommunityPublication(county_id=county_id, author=author, content_type='post', body='Post')
        group = CommunityGroup(county_id=county_id, creator=author, name='Local group')
        db.session.add_all([publication, group])
        db.session.flush()
        comment = CommunityComment(publication=publication, county_id=county_id, author=author, body='Comment')
        db.session.add(comment)
        db.session.commit()

        for target in ({'publication_id': publication.id}, {'comment_id': comment.id}):
            db.session.add(CommunityContentFlag(
                county_id=other_county_id, reporter_id=reporter.id, reason='spam', status='open', **target,
            ))
            with pytest.raises(IntegrityError):
                db.session.commit()
            db.session.rollback()

        valid_flag = CommunityContentFlag(
            county_id=county_id,
            reporter_id=reporter.id,
            publication_id=publication.id,
            reason='spam',
            status='open',
        )
        db.session.add(valid_flag)
        db.session.commit()

        targets = (
            {'flag_id': valid_flag.id},
            {'publication_id': publication.id},
            {'comment_id': comment.id},
            {'group_id': group.id},
        )
        for target in targets:
            db.session.add(CommunityModerationAction(
                county_id=other_county_id, actor_id=admin.id, action='hidden', **target,
            ))
            with pytest.raises(IntegrityError):
                db.session.commit()
            db.session.rollback()


def test_group_creator_membership_and_ownership_transfer_are_validated(app, make_user):
    with app.app_context():
        county_id, other_county_id = _county_ids()
        creator = _make_user(make_user, 'resident', county_id)
        new_owner = _make_user(make_user, 'resident', county_id)
        outsider = _make_user(make_user, 'resident', county_id)
        out_of_county = _make_user(make_user, 'resident', other_county_id)
        admin = _make_user(make_user, 'admin', county_id)
        group = CommunityGroup(county_id=county_id, creator=creator, name='Ownership rules')
        db.session.add(group)
        db.session.flush()
        ensure_group_creator_membership(group, creator)
        with pytest.raises(ApiError):
            ensure_group_creator_membership(group, outsider)
        db.session.add(CommunityGroupMembership(group=group, user=new_owner))
        db.session.commit()

        assert can_reassign_group_ownership(admin, group, new_owner)
        assert not can_reassign_group_ownership(admin, group, outsider)
        assert not can_reassign_group_ownership(admin, group, out_of_county)
        with pytest.raises(ApiError):
            reassign_group_ownership(admin, group, outsider)
        reassign_group_ownership(admin, group, new_owner)
        db.session.commit()
        audit = CommunityModerationAction.query.filter_by(group_id=group.id).one()
        assert group.creator_id == new_owner.id
        assert audit.action == 'ownership_reassigned'
        assert audit.new_owner_id == new_owner.id


def test_hidden_or_deleted_publications_and_comments_are_not_accessible(app, make_user):
    with app.app_context():
        county_id, _ = _county_ids()
        author = _make_user(make_user, 'resident', county_id)
        publication = CommunityPublication(county_id=county_id, author=author, content_type='post', body='Private')
        db.session.add(publication)
        db.session.flush()
        comment = CommunityComment(publication=publication, county_id=county_id, author=author, body='Comment')
        db.session.add(comment)
        db.session.commit()

        publication.hidden_at = datetime.now(timezone.utc)
        assert not can_access_publication(author, publication)
        assert not can_manage_publication(author, publication)
        assert not can_access_comment(author, comment)
        with pytest.raises(ApiError) as hidden:
            require_publication_access(author, publication)
        assert hidden.value.code == 'not_found'

        publication.hidden_at = None
        publication.deleted_at = datetime.now(timezone.utc)
        assert not can_access_publication(author, publication)
        with pytest.raises(ApiError) as deleted:
            require_publication_access(author, publication)
        assert deleted.value.code == 'not_found'


@pytest.mark.parametrize(('content_type', 'size_bytes'), [
    ('image/gif', 1024),
    ('image/jpeg', 5 * 1024 * 1024 + 1),
    ('image/png', 0),
])
def test_attachments_reject_invalid_type_and_size(app, make_user, content_type, size_bytes):
    with app.app_context():
        county_id, _ = _county_ids()
        author = _make_user(make_user, 'resident', county_id)
        publication = CommunityPublication(county_id=county_id, author=author, content_type='post', body='Post')
        db.session.add(publication)
        db.session.flush()
        db.session.add(CommunityAttachment(
            publication=publication,
            uploaded_by=author,
            storage_key=f'community/invalid-{uuid.uuid4().hex}',
            original_name='invalid.bin',
            content_type=content_type,
            size_bytes=size_bytes,
        ))
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()
