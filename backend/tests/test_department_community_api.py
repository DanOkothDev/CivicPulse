"""Security and workflow coverage for official department communities."""
import hashlib
import uuid
from datetime import timedelta
from urllib.parse import urlsplit, parse_qs

import pytest

from app.extensions import db
from app.models import (
    CommunityAnnouncement, CommunityFeedbackComment, CommunityFeedbackFollow,
    CommunityFeedbackResponse, CommunityFeedbackStatusEvent,
    CommunityFeedbackVerification, CommunityInvitation, CommunityPrivateFeedback,
    CommunityPublicFeedback, Department, DepartmentCommunity,
    DepartmentCommunityAudit, DepartmentCommunityMembership, User, now,
)


@pytest.fixture(autouse=True)
def cleanup_department_community_rows(app):
    yield
    with app.app_context():
        for model in (DepartmentCommunityAudit, CommunityFeedbackVerification,
                      CommunityFeedbackStatusEvent, CommunityFeedbackResponse,
                      CommunityFeedbackFollow, CommunityFeedbackComment,
                      CommunityAnnouncement, CommunityPrivateFeedback,
                      CommunityPublicFeedback, DepartmentCommunityMembership,
                      CommunityInvitation, DepartmentCommunity):
            db.session.query(model).delete(synchronize_session=False)
        db.session.commit()


def _headers(client, make_user, role='resident', county_id=None):
    email, password = make_user(role, county_id=county_id)
    response = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    assert response.status_code == 200
    return {'Authorization': f"Bearer {response.json['token']}"}


def _community(app, county_id=None, department_id=None):
    with app.app_context():
        department = Department.query.filter_by(county_id=county_id).order_by(Department.id).first()
        if department_id is not None:
            department = Department.query.get(department_id)
        community = DepartmentCommunity.query.filter_by(department_id=department.id).one()
        return community.id, department.id, department.county_id


def test_department_community_provision_is_idempotent_and_scoped(app, client, make_user):
    with app.app_context():
        county = Department.query.order_by(Department.county_id).first().county_id
    admin = _headers(client, make_user, role='admin', county_id=county)
    first = client.post('/api/v1/community/admin/provision', json={'county_id': county}, headers=admin)
    again = client.post('/api/v1/community/admin/provision', json={'county_id': county}, headers=admin)
    assert first.status_code == again.status_code == 201
    assert again.json['created'] == 0
    with app.app_context():
        assert DepartmentCommunity.query.filter_by(county_id=county).count() == Department.query.filter_by(county_id=county).count()


def test_national_admin_cannot_access_or_manage_county_communities(app, client, make_user):
    community_id, _, county_id = _community(app, county_id=1)
    resident = _headers(client, make_user, county_id=county_id)
    national_admin = _headers(client, make_user, role='admin')
    public_payload = {'community_id': community_id, 'category': 'suggestion', 'title': 'Public feedback', 'body': 'A public suggestion.'}
    private_payload = {'community_id': community_id, 'category': 'complaint', 'title': 'Private feedback', 'body': 'A confidential concern.'}
    assert client.post(f'/api/v1/community/communities/{community_id}/membership', headers=resident).status_code == 200
    public_item = client.post('/api/v1/community/public-feedback', json=public_payload, headers=resident)
    private_item = client.post('/api/v1/community/private-feedback', json=private_payload, headers=resident)
    assert public_item.status_code == private_item.status_code == 201

    assert client.get('/api/v1/community/communities', headers=national_admin).status_code == 403
    assert client.get(f'/api/v1/community/communities/{community_id}', headers=national_admin).status_code == 404
    assert client.get('/api/v1/community/private-feedback', headers=national_admin).status_code == 403
    assert client.get(f"/api/v1/community/private-feedback/{private_item.json['id']}", headers=national_admin).status_code == 404
    assert client.post('/api/v1/community/public-feedback', json=public_payload, headers=national_admin).status_code == 403
    assert client.post('/api/v1/community/private-feedback', json=private_payload, headers=national_admin).status_code == 403
    assert client.post('/api/v1/community/admin/provision', json={'county_id': county_id}, headers=national_admin).status_code == 403
    assert client.get('/api/v1/community/admin/audit', headers=national_admin).status_code == 403
    assert client.get('/api/v1/community/admin/moderation', headers=national_admin).status_code == 403
    assert client.get(f'/api/v1/community/admin/communities/{community_id}/memberships', headers=national_admin).status_code == 404
    assert client.post(f"/api/v1/community/private-feedback/{private_item.json['id']}/responses", json={'body': 'Reply'}, headers=national_admin).status_code == 404
    assert client.post(f"/api/v1/community/public-feedback/{public_item.json['id']}/responses", json={'body': 'Reply'}, headers=national_admin).status_code == 404
    assert client.patch(f"/api/v1/community/public-feedback/{public_item.json['id']}/status", json={'status': 'under_review'}, headers=national_admin).status_code == 404
    assert client.post(f'/api/v1/community/communities/{community_id}/announcements', json={'title': 'Notice', 'body': 'Update'}, headers=national_admin).status_code == 404


def test_public_feedback_membership_follow_discussion_and_county_isolation(app, client, make_user):
    county_id, other_county_id = 1, 2
    community_id, department_id, county_id = _community(app, county_id=county_id)
    resident = _headers(client, make_user, county_id=county_id)
    outsider = _headers(client, make_user, county_id=other_county_id)
    payload = {'community_id': community_id, 'category': 'suggestion', 'title': 'Safer crossing', 'body': 'Please add a crossing.'}
    denied = client.post('/api/v1/community/public-feedback', json=payload, headers=resident)
    assert denied.status_code == 403
    assert client.post(f'/api/v1/community/communities/{community_id}/membership', headers=resident).status_code == 200
    created = client.post('/api/v1/community/public-feedback', json=payload, headers=resident)
    assert created.status_code == 201
    feedback_id = created.json['id']
    assert client.get(f'/api/v1/community/public-feedback/{feedback_id}', headers=outsider).status_code == 404
    assert client.post(f'/api/v1/community/public-feedback/{feedback_id}/follow', headers=resident).json['is_following'] is True
    assert client.post(f'/api/v1/community/public-feedback/{feedback_id}/comments', json={'body': 'Agreed'}, headers=resident).status_code == 201
    with app.app_context():
        assert CommunityFeedbackFollow.query.filter_by(feedback_id=feedback_id).count() == 1
        assert CommunityFeedbackComment.query.filter_by(feedback_id=feedback_id).count() == 1


def test_private_feedback_is_author_and_department_only(app, client, make_user):
    community_id, department_id, county_id = _community(app, county_id=1)
    author = _headers(client, make_user, county_id=county_id)
    other_resident = _headers(client, make_user, county_id=county_id)
    authority = _headers(client, make_user, role='authority', county_id=county_id)
    other_county_authority = _headers(client, make_user, role='authority', county_id=2)
    verifier = _headers(client, make_user, role='verifier', county_id=county_id)
    payload = {'community_id': community_id, 'category': 'complaint', 'title': 'Private concern', 'body': 'Please contact me.'}
    created = client.post('/api/v1/community/private-feedback', json=payload, headers=author)
    assert created.status_code == 201
    feedback_id = created.json['id']
    assert client.get(f'/api/v1/community/private-feedback/{feedback_id}', headers=other_resident).status_code == 404
    assert client.get(f'/api/v1/community/private-feedback/{feedback_id}', headers=verifier).status_code == 404
    assert client.get(f'/api/v1/community/private-feedback/{feedback_id}', headers=other_county_authority).status_code == 404
    assert client.get(f'/api/v1/community/private-feedback/{feedback_id}', headers=authority).status_code == 200
    response = client.post(f'/api/v1/community/private-feedback/{feedback_id}/responses', json={'body':'We are reviewing this.'}, headers=authority)
    assert response.status_code == 201 and response.json['is_official'] is True
    change = client.patch(f'/api/v1/community/private-feedback/{feedback_id}/status', json={'status':'awaiting_clarification','note':'Please share the location.'}, headers=authority)
    assert change.status_code == 200
    clarification = client.post(f'/api/v1/community/private-feedback/{feedback_id}/clarification', json={'body':'Near the market.'}, headers=author)
    assert clarification.status_code == 201 and clarification.json['is_official'] is False
    assert client.get(f'/api/v1/community/private-feedback/{feedback_id}', headers=author).json['status'] == 'under_review'
    with app.app_context():
        assert CommunityFeedbackStatusEvent.query.filter_by(private_feedback_id=feedback_id).count() == 3


def test_authority_announcements_and_feedback_updates_are_department_scoped(app, client, make_user):
    community_id, department_id, county_id = _community(app, county_id=1)
    authority = _headers(client, make_user, role='authority', county_id=county_id)
    other_county_authority = _headers(client, make_user, role='authority', county_id=2)
    resident = _headers(client, make_user, county_id=county_id)
    assert client.post(f'/api/v1/community/communities/{community_id}/announcements', json={'title':'Water service','body':'Service interruption tomorrow.'}, headers=other_county_authority).status_code == 404
    announcement = client.post(f'/api/v1/community/communities/{community_id}/announcements', json={'title':'Water service','body':'Service interruption tomorrow.'}, headers=authority)
    assert announcement.status_code == 201
    assert client.get(f'/api/v1/community/communities/{community_id}/announcements', headers=resident).status_code == 404
    client.post(f'/api/v1/community/communities/{community_id}/membership', headers=resident)
    assert client.get(f'/api/v1/community/communities/{community_id}/announcements', headers=resident).json['items'][0]['author_id']
    feedback = client.post('/api/v1/community/public-feedback', json={'community_id':community_id,'category':'general','title':'Feedback','body':'Details'}, headers=resident)
    # Membership was just established; create must succeed and remain department scoped.
    assert feedback.status_code == 201
    assert client.patch(f"/api/v1/community/public-feedback/{feedback.json['id']}/status", json={'status':'resolved'}, headers=other_county_authority).status_code == 404
    changed = client.patch(f"/api/v1/community/public-feedback/{feedback.json['id']}/status", json={'status':'under_review','note':'Assigned for review'}, headers=authority)
    assert changed.status_code == 200
    invalid = client.patch(f"/api/v1/community/public-feedback/{feedback.json['id']}/status", json={'status':'submitted'}, headers=authority)
    assert invalid.status_code == 409
    assert client.post(f"/api/v1/community/public-feedback/{feedback.json['id']}/responses", json={'body':'Official update'}, headers=authority).status_code == 201


def test_verifier_only_sees_explicitly_assigned_feedback(app, client, make_user):
    community_id, department_id, county_id = _community(app, county_id=1)
    resident = _headers(client, make_user, county_id=county_id)
    authority = _headers(client, make_user, role='authority', county_id=county_id)
    verifier_email, verifier_password = make_user('verifier', county_id=county_id)
    verifier_login=client.post('/api/v1/auth/login',json={'email':verifier_email,'password':verifier_password})
    verifier={'Authorization':f"Bearer {verifier_login.json['token']}"}
    with app.app_context():
        verifier_id=User.query.filter_by(email=verifier_email).one().id
    client.post(f'/api/v1/community/communities/{community_id}/membership', headers=resident)
    feedback = client.post('/api/v1/community/public-feedback', json={'community_id':community_id,'category':'general','title':'Verify me','body':'Supporting information'}, headers=resident)
    fid=feedback.json['id']
    assert client.get('/api/v1/community/verifications', headers=verifier).json['items']==[]
    assigned=client.post(f'/api/v1/community/public-feedback/{fid}/verification', json={'verifier_id':verifier_id}, headers=authority)
    assert assigned.status_code==201
    queue=client.get('/api/v1/community/verifications',headers=verifier)
    assert len(queue.json['items'])==1 and queue.json['items'][0]['feedback']['id']==fid
    result=client.post(f"/api/v1/community/verifications/{assigned.json['id']}",json={'outcome':'verified','notes':'Evidence matched the department.'},headers=verifier)
    assert result.status_code==200
    assert client.get('/api/v1/community/verifications',headers=verifier).json['items']==[]


def test_public_resident_registration_and_invitation_is_single_use(app, client, make_user, monkeypatch):
    from app.api import auth as auth_api
    from app.api import users as users_api
    monkeypatch.setattr(auth_api, '_require_rate', lambda *args: None)
    monkeypatch.setattr(auth_api, 'enqueue', lambda *args: None)
    monkeypatch.setattr(users_api, '_require_rate', lambda *args: None)
    delivered={}
    monkeypatch.setattr(users_api, 'send_account_invitation', lambda email,name,url: delivered.update(url=url))
    registration = client.post('/api/v1/auth/register', json={'name':'Open','email':'open@example.test','password':'password123'})
    assert registration.status_code == 202 and 'token' not in registration.json
    with app.app_context():
        assert User.query.filter_by(email='open@example.test').one().role == 'resident'
    national_admin=_headers(client,make_user,role='admin',county_id=None)
    county_id=1
    invited=client.post('/api/v1/users/invitations',json={'name':'Invited Resident','email':f'{uuid.uuid4().hex}@test.civicpulse','role':'resident','county_id':county_id},headers=national_admin)
    assert invited.status_code==202 and delivered.get('url')
    token=parse_qs(urlsplit(delivered['url']).fragment).get('token',[None])[0]
    activated=client.post('/api/v1/auth/activate-invitation',json={'token':token,'password':'secure-test-password-22'})
    assert activated.status_code==201
    replay=client.post('/api/v1/auth/activate-invitation',json={'token':token,'password':'secure-test-password-22'})
    assert replay.status_code==400
    with app.app_context():
        row=CommunityInvitation.query.filter_by(id=invited.json['id']).one()
        assert row.token_hash==hashlib.sha256(token.encode()).hexdigest()
        assert row.used_at is not None


def test_county_admin_cannot_create_invitations(app,client,make_user,monkeypatch):
    from app.api import users as users_api
    monkeypatch.setattr(users_api,'_require_rate',lambda *args:None)
    monkeypatch.setattr(users_api,'send_account_invitation',lambda *args:None)
    admin=_headers(client,make_user,role='admin',county_id=1)
    for role in ('resident','admin','authority','verifier'):
        forbidden=client.post('/api/v1/users/invitations',headers=admin,json={
            'name':'Official account','email':f'{uuid.uuid4().hex}@test.civicpulse','role':role,'county_id':1,
        })
        assert forbidden.status_code==403


def test_county_admin_account_deactivation_is_scoped_and_revokes_sessions(app,client,make_user):
    local_email,_=make_user('resident',county_id=1)
    external_email,_=make_user('resident',county_id=2)
    county_admin=_headers(client,make_user,role='admin',county_id=1)
    with app.app_context():
        local=User.query.filter_by(email=local_email).one();external=User.query.filter_by(email=external_email).one()
        local_id,external_id=local.id,external.id
    assert client.delete(f'/api/v1/users/{external_id}/account',headers=county_admin).status_code==404
    revoked=client.delete(f'/api/v1/users/{local_id}/account',headers=county_admin)
    assert revoked.status_code==200 and revoked.json['is_active'] is False
    with app.app_context():
        assert User.query.get(local_id).token_version==1
