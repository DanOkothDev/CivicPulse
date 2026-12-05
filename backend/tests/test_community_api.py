"""The resident-created group API is retired; historical rows remain stored."""
import uuid

import pytest

from app.extensions import db
from app.models import CommunityGroup, CommunityGroupMembership, County, User


def _headers(client, make_user, role='resident', county_id=None):
    email, password = make_user(role, county_id=county_id)
    response = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    return {'Authorization': f"Bearer {response.json['token']}"}


def _county_id(app):
    with app.app_context():
        return County.query.order_by(County.id).first().id


@pytest.fixture(autouse=True)
def cleanup_legacy_group_rows(app):
    yield
    with app.app_context():
        db.session.query(CommunityGroupMembership).delete(synchronize_session=False)
        db.session.query(CommunityGroup).delete(synchronize_session=False)
        db.session.commit()


def test_residents_cannot_create_arbitrary_legacy_groups(client, app, make_user):
    county_id=_county_id(app)
    headers=_headers(client,make_user,county_id=county_id)
    with app.app_context(): before=CommunityGroup.query.count()
    response=client.post('/api/v1/community/groups',json={'name':'Arbitrary group','description':'legacy'},headers=headers)
    assert response.status_code==410
    with app.app_context(): assert CommunityGroup.query.count()==before


def test_legacy_membership_and_discussion_writes_are_retired(client, app, make_user):
    county_id=_county_id(app)
    email,_=make_user('resident',county_id=county_id)
    headers=_headers(client,make_user,county_id=county_id)
    with app.app_context():
        author=User.query.filter_by(email=email).one()
        group=CommunityGroup(county_id=county_id,creator_id=author.id,name=f'Legacy {uuid.uuid4().hex[:8]}')
        db.session.add(group);db.session.flush()
        db.session.add(CommunityGroupMembership(group_id=group.id,user_id=author.id));db.session.commit()
        group_id=group.id
    assert client.post(f'/api/v1/community/groups/{group_id}/join',headers=headers).status_code==410
    assert client.post(f'/api/v1/community/groups/{group_id}/publications',json={'content_type':'post','body':'new'},headers=headers).status_code==410


@pytest.mark.parametrize('role',['verifier','authority','admin'])
def test_legacy_community_routes_remain_resident_restricted(client,make_user,role):
    response=client.get('/api/v1/community/groups',headers=_headers(client,make_user,role=role))
    assert response.status_code==403
