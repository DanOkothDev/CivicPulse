import hashlib
from datetime import datetime, timedelta, timezone

import pytest
from geoalchemy2.elements import WKTElement

from app.extensions import db
from app.models import (
    Category, CommunityFeedbackComment, CommunityFeedbackFollow,
    CommunityFeedbackModerationAction, CommunityFeedbackResponse,
    CommunityFeedbackStatusEvent, CommunityPublicFeedback, CommunityPublication,
    CommunityComment, CommunityGroup, CommunityGroupMembership, Department,
    DepartmentCommunity, DepartmentCommunityAudit, DepartmentCommunityMembership,
    EmailVerificationToken, Follow, Notification, PasswordResetToken, QuarterlyAnalyticsBatch,
    QuarterlyAnalyticsDigest, Report, StatusEvent, User,
)


CONFIRMATION = 'DELETE MY ACCOUNT'
PASSWORD = 'resident-current-password'


def _auth_header(client, email, password=PASSWORD):
    response = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    assert response.status_code == 200
    return {'Authorization': f"Bearer {response.json['token']}"}


@pytest.fixture(autouse=True)
def cleanup_account_deletion_test_users(app):
    yield
    with app.app_context():
        deleted_users = User.query.filter(
            User.name.in_({
                'Deleted Resident', 'Resident before rollback', 'Private Resident Name',
            }),
        ).all()
        user_ids = [user.id for user in deleted_users]
        if not user_ids:
            return
        for model, field in (
            (CommunityFeedbackModerationAction, CommunityFeedbackModerationAction.actor_id),
            (CommunityFeedbackStatusEvent, CommunityFeedbackStatusEvent.actor_id),
            (CommunityFeedbackResponse, CommunityFeedbackResponse.author_id),
            (CommunityFeedbackComment, CommunityFeedbackComment.author_id),
            (CommunityFeedbackFollow, CommunityFeedbackFollow.user_id),
            (DepartmentCommunityAudit, DepartmentCommunityAudit.actor_id),
            (CommunityComment, CommunityComment.author_id),
            (CommunityPublication, CommunityPublication.author_id),
            (StatusEvent, StatusEvent.changed_by),
            (Follow, Follow.user_id),
            (Notification, Notification.user_id),
            (QuarterlyAnalyticsDigest, QuarterlyAnalyticsDigest.recipient_id),
            (EmailVerificationToken, EmailVerificationToken.user_id),
            (PasswordResetToken, PasswordResetToken.user_id),
            (CommunityPublicFeedback, CommunityPublicFeedback.author_id),
            (Report, Report.created_by),
        ):
            db.session.query(model).filter(field.in_(user_ids)).delete(synchronize_session=False)
        db.session.query(QuarterlyAnalyticsBatch).filter(
            QuarterlyAnalyticsBatch.sent_by.in_(user_ids),
        ).delete(synchronize_session=False)
        test_groups = CommunityGroup.query.filter(
            CommunityGroup.creator_id.in_(user_ids),
            CommunityGroup.name.in_({f'Account deletion test group {user_id}' for user_id in user_ids}),
        ).all()
        for group in test_groups:
            db.session.delete(group)
        for user in deleted_users:
            db.session.delete(user)
        db.session.commit()


def _seed_civic_history(app, user_id):
    with app.app_context():
        user = db.session.get(User, user_id)
        county_id = user.county_id
        department = Department.query.filter_by(county_id=county_id).order_by(Department.id).first()
        community = DepartmentCommunity.query.filter_by(department_id=department.id).one()
        group = CommunityGroup(
            county_id=county_id, creator_id=user.id,
            name=f'Account deletion test group {user.id}',
        )
        db.session.add(group)
        db.session.flush()
        group_membership = CommunityGroupMembership(
            group_id=group.id, user_id=user.id, role='member', status='active', left_at=None,
        )
        department_membership = DepartmentCommunityMembership(
            community_id=community.id, user_id=user.id, left_at=None,
        )
        db.session.add_all([group_membership, department_membership])
        category = Category.query.order_by(Category.id).first()
        report = Report(
            category_id=category.id, description='Resident civic report',
            location=WKTElement('POINT(36.8 -1.3)', srid=4326), photo_path='resident.jpg',
            created_by=user.id, county_id=county_id, department_id=department.id,
        )
        publication = CommunityPublication(
            county_id=county_id, author_id=user.id, content_type='post', body='Resident contribution',
        )
        db.session.add_all([report, publication])
        db.session.flush()
        report_event = StatusEvent(report_id=report.id, status='reported', changed_by=user.id)
        feedback = CommunityPublicFeedback(
            community_id=community.id, county_id=county_id, department_id=department.id,
            author_id=user.id, category='suggestion', title='Resident feedback', body='Feedback body',
        )
        db.session.add(feedback)
        db.session.flush()
        response = CommunityFeedbackResponse(
            public_feedback_id=feedback.id, author_id=user.id, body='Feedback response', is_official=False,
        )
        feedback_comment = CommunityFeedbackComment(
            feedback_id=feedback.id, community_id=community.id, county_id=county_id,
            author_id=user.id, body='Feedback comment',
        )
        feedback_event = CommunityFeedbackStatusEvent(
            public_feedback_id=feedback.id, actor_id=user.id, new_status='submitted',
        )
        audit = DepartmentCommunityAudit(
            community_id=community.id, county_id=county_id, actor_id=user.id,
            action='resident_contribution', details={'source': 'test'},
        )
        moderation = CommunityFeedbackModerationAction(
            county_id=county_id, public_feedback_id=feedback.id, actor_id=user.id,
            action='hidden', reason='Preserved moderation record',
        )
        comment = CommunityComment(
            publication_id=publication.id, county_id=county_id,
            author_id=user.id, body='Publication comment',
        )
        verification = EmailVerificationToken(
            user_id=user.id, token_hash=hashlib.sha256(b'pending-verification').hexdigest(),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=2),
        )
        reset = PasswordResetToken(
            user_id=user.id, token_hash=hashlib.sha256(b'pending-reset').hexdigest(),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        batch = QuarterlyAnalyticsBatch(
            period_start=datetime.now(timezone.utc).date(),
            period_end=datetime.now(timezone.utc).date(), sent_by=user.id,
        )
        db.session.add_all([
            report_event, response, feedback_comment, feedback_event, audit,
            moderation, comment, verification, reset, batch,
        ])
        db.session.flush()
        digest = QuarterlyAnalyticsDigest(
            batch_id=batch.id, recipient_id=user.id, recipient_county_id=county_id,
            snapshot={'summary': 'private delivery'},
        )
        follow = Follow(user_id=user.id, report_id=report.id)
        notification = Notification(user_id=user.id, report_id=report.id, message='Private notification')
        feedback_follow = CommunityFeedbackFollow(feedback_id=feedback.id, user_id=user.id)
        db.session.add_all([digest, follow, notification, feedback_follow])
        db.session.commit()
        return {
            'report_id': report.id,
            'feedback_id': feedback.id,
            'publication_id': publication.id,
            'comment_id': comment.id,
            'response_id': response.id,
            'feedback_comment_id': feedback_comment.id,
            'event_id': report_event.id,
            'feedback_event_id': feedback_event.id,
            'audit_id': audit.id,
            'moderation_id': moderation.id,
            'verification_token_id': verification.id,
            'verification_expires_at': verification.expires_at,
            'reset_token_id': reset.id,
            'reset_expires_at': reset.expires_at,
            'digest_id': digest.id,
            'follow_report_id': follow.report_id,
            'notification_id': notification.id,
            'feedback_follow_id': feedback_follow.id,
            'group_id': group.id,
            'group_membership_id': group_membership.id,
            'department_membership_id': department_membership.id,
        }


def test_resident_deletion_pseudonymizes_and_preserves_civic_history(client, app, make_user):
    email, password = make_user('resident', county_id=1)
    with app.app_context():
        resident = User.query.filter_by(email=email).one()
        resident.name = 'Private Resident Name'
        resident.area_id = 1
        resident.product_tour_enabled = True
        resident.feature_tips_enabled = True
        db.session.commit()
        user_id = resident.id
    history = _seed_civic_history(app, user_id)
    headers = _auth_header(client, email, password)

    response = client.delete('/api/v1/users/me/account', headers=headers, json={
        'current_password': password, 'confirmation': CONFIRMATION,
    })
    assert response.status_code == 200
    assert 'Private Resident Name' not in response.get_data(as_text=True)
    assert email not in response.get_data(as_text=True)
    assert client.post('/api/v1/auth/login', json={
        'email': email, 'password': password,
    }).status_code == 401

    with app.app_context():
        user = db.session.get(User, user_id)
        assert user is not None
        assert user.name == 'Deleted Resident'
        assert user.email != email and user.email.endswith('@deleted.invalid')
        assert user.password_hash != password
        assert user.is_active is False and user.token_version == 1
        assert user.email_verified is False and user.email_verified_at is None
        assert user.area_id is user.county_id is user.department_id is None
        assert user.onboarding_completed_at is None
        assert not user.product_tour_enabled and not user.feature_tips_enabled
        assert PasswordResetToken.query.filter_by(user_id=user_id, used_at=None).count() == 0
        assert EmailVerificationToken.query.filter_by(user_id=user_id, used_at=None).count() == 0
        assert Report.query.filter_by(id=history['report_id'], created_by=user_id).count() == 1
        assert StatusEvent.query.filter_by(id=history['event_id'], changed_by=user_id).count() == 1
        assert CommunityPublicFeedback.query.filter_by(id=history['feedback_id'], author_id=user_id).count() == 1
        assert CommunityFeedbackResponse.query.filter_by(id=history['response_id'], author_id=user_id).count() == 1
        assert CommunityFeedbackComment.query.filter_by(id=history['feedback_comment_id'], author_id=user_id).count() == 1
        assert CommunityFeedbackStatusEvent.query.filter_by(id=history['feedback_event_id'], actor_id=user_id).count() == 1
        assert DepartmentCommunityAudit.query.filter_by(id=history['audit_id'], actor_id=user_id).count() == 1
        assert CommunityFeedbackModerationAction.query.filter_by(id=history['moderation_id'], actor_id=user_id).count() == 1
        assert CommunityPublication.query.filter_by(id=history['publication_id'], author_id=user_id).count() == 1
        assert CommunityComment.query.filter_by(id=history['comment_id'], author_id=user_id).count() == 1
        assert Follow.query.filter_by(user_id=user_id).count() == 0
        assert Notification.query.filter_by(user_id=user_id).count() == 0
        assert QuarterlyAnalyticsDigest.query.filter_by(recipient_id=user_id).count() == 0
        assert CommunityFeedbackFollow.query.filter_by(user_id=user_id).count() == 0
        department_membership = db.session.get(
            DepartmentCommunityMembership, history['department_membership_id'],
        )
        group_membership = db.session.get(
            CommunityGroupMembership, history['group_membership_id'],
        )
        assert department_membership is not None and department_membership.left_at is not None
        assert group_membership is not None
        assert group_membership.status == 'left' and group_membership.left_at is not None
        assert department_membership.left_at == group_membership.left_at
        assert department_membership.left_at is not None
        assert group_membership.status != 'active'
        assert 'Deleted Resident' == db.session.get(
            CommunityPublicFeedback, history['feedback_id'],
        ).author.name
        assert 'Deleted Resident' == db.session.get(
            CommunityComment, history['comment_id'],
        ).author.name
        assert User.query.filter_by(email=email).count() == 0
        replacement = User(
            name='New account owner', email=email, role='resident',
            password_hash='temporary-hash',
        )
        db.session.add(replacement)
        db.session.commit()

    assert client.get('/api/v1/auth/me', headers=headers).status_code == 401


@pytest.mark.parametrize('body', [
    {'current_password': 'wrong-password', 'confirmation': CONFIRMATION},
    {'current_password': PASSWORD, 'confirmation': ''},
    {'current_password': PASSWORD, 'confirmation': 'delete my account'},
    {'current_password': PASSWORD, 'confirmation': CONFIRMATION, 'user_id': 99},
])
def test_deletion_requires_correct_password_and_exact_confirmation(client, make_user, body):
    email, password = make_user('resident')
    headers = _auth_header(client, email, password)
    response = client.delete('/api/v1/users/me/account', headers=headers, json=body)
    assert response.status_code in {401, 422}


def test_deletion_requires_authentication_and_rejects_official_accounts(client, make_user):
    assert client.delete('/api/v1/users/me/account', json={
        'current_password': PASSWORD, 'confirmation': CONFIRMATION,
    }).status_code == 401
    email, password = make_user('authority', county_id=1)
    headers = _auth_header(client, email, password)
    rejected = client.delete('/api/v1/users/me/account', headers=headers, json={
        'current_password': password, 'confirmation': CONFIRMATION,
    })
    assert rejected.status_code == 403
    with client.application.app_context():
        assert User.query.filter_by(email=email).one().is_active is True


def test_deletion_rolls_back_all_changes_on_transaction_failure(client, app, make_user, monkeypatch):
    from app.api import users as users_api

    email, password = make_user('resident')
    with app.app_context():
        user = User.query.filter_by(email=email).one()
        user.name = 'Resident before rollback'
        user.email_verified = True
        user.email_verified_at = datetime(2025, 4, 3, 12, 30, tzinfo=timezone.utc)
        user_id = user.id
        db.session.commit()
    history = _seed_civic_history(app, user_id)
    headers = _auth_header(client, email, password)

    pseudonymize_resident = users_api._pseudonymize_resident

    def fail_after_pseudonymization(user, timestamp):
        pseudonymize_resident(user, timestamp)
        raise RuntimeError('injected transaction failure')

    monkeypatch.setattr(users_api, '_pseudonymize_resident', fail_after_pseudonymization)
    response = client.delete('/api/v1/users/me/account', headers=headers, json={
        'current_password': password, 'confirmation': CONFIRMATION,
    })
    assert response.status_code == 503
    with app.app_context():
        user = db.session.get(User, user_id)
        assert user.name == 'Resident before rollback'
        assert user.email == email
        assert user.is_active is True
        assert user.token_version == 0
        assert user.email_verified is True
        assert user.email_verified_at == datetime(2025, 4, 3, 12, 30, tzinfo=timezone.utc)

        verification = db.session.get(EmailVerificationToken, history['verification_token_id'])
        assert verification.user_id == user_id
        assert verification.token_hash == hashlib.sha256(b'pending-verification').hexdigest()
        assert verification.expires_at == history['verification_expires_at']
        assert verification.used_at is None
        reset = db.session.get(PasswordResetToken, history['reset_token_id'])
        assert reset.user_id == user_id
        assert reset.token_hash == hashlib.sha256(b'pending-reset').hexdigest()
        assert reset.expires_at == history['reset_expires_at']
        assert reset.used_at is None

        assert Notification.query.filter_by(
            id=history['notification_id'], user_id=user_id,
        ).count() == 1
        assert Follow.query.filter_by(
            user_id=user_id, report_id=history['follow_report_id'],
        ).count() == 1
        assert QuarterlyAnalyticsDigest.query.filter_by(
            id=history['digest_id'], recipient_id=user_id,
        ).count() == 1
        assert CommunityFeedbackFollow.query.filter_by(
            id=history['feedback_follow_id'], user_id=user_id,
        ).count() == 1
        department_membership = db.session.get(
            DepartmentCommunityMembership, history['department_membership_id'],
        )
        group_membership = db.session.get(
            CommunityGroupMembership, history['group_membership_id'],
        )
        assert department_membership is not None and department_membership.left_at is None
        assert group_membership is not None
        assert group_membership.status == 'active' and group_membership.left_at is None

        report = db.session.get(Report, history['report_id'])
        assert report.created_by == user_id
        assert report.description == 'Resident civic report'
        assert db.session.get(StatusEvent, history['event_id']).changed_by == user_id
        feedback = db.session.get(CommunityPublicFeedback, history['feedback_id'])
        assert feedback.author_id == user_id and feedback.body == 'Feedback body'
        assert db.session.get(CommunityFeedbackResponse, history['response_id']).author_id == user_id
        feedback_comment = db.session.get(
            CommunityFeedbackComment, history['feedback_comment_id'],
        )
        assert feedback_comment.author_id == user_id and feedback_comment.body == 'Feedback comment'
        assert db.session.get(
            CommunityFeedbackStatusEvent, history['feedback_event_id'],
        ).actor_id == user_id
        assert db.session.get(DepartmentCommunityAudit, history['audit_id']).actor_id == user_id
        assert db.session.get(
            CommunityFeedbackModerationAction, history['moderation_id'],
        ).actor_id == user_id
        assert db.session.get(
            CommunityPublication, history['publication_id'],
        ).author_id == user_id
        comment = db.session.get(CommunityComment, history['comment_id'])
        assert comment.author_id == user_id and comment.body == 'Publication comment'

    login = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    assert login.status_code == 200
    assert client.get('/api/v1/auth/me', headers=headers).status_code == 200
