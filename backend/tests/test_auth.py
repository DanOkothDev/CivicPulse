import uuid

DOMAIN = '@test.civicpulse'


def new_email():
    return f'{uuid.uuid4().hex[:10]}{DOMAIN}'


def test_public_registration_creates_only_unverified_residents(client, app, monkeypatch):
    from app.models import User
    monkeypatch.setattr('app.api.auth.enqueue', lambda *args: None)
    email = new_email().upper()
    response = client.post('/api/v1/auth/register', json={
        'name': 'Public', 'email': email, 'password': 'password1234', 'role': 'admin',
    })
    assert response.status_code == 202 and 'token' not in response.json
    with app.app_context():
        user = User.query.filter_by(email=email.lower()).one()
        assert user.role == 'resident' and not user.email_verified
        from werkzeug.security import check_password_hash
        assert check_password_hash(user.password_hash, 'password1234')


def test_login_success_and_case_insensitive_email(client, make_user):
    email, password = make_user('resident')
    r = client.post('/api/v1/auth/login', json={'email': email.upper(), 'password': password})
    assert r.status_code == 200 and r.json['token']


def test_login_wrong_password_and_unknown_email_look_the_same(client, make_user):
    email, _ = make_user('resident')
    wrong = client.post('/api/v1/auth/login', json={'email': email, 'password': 'nope-nope'})
    unknown = client.post('/api/v1/auth/login', json={'email': new_email(), 'password': 'password123'})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json == unknown.json


def test_revoked_account_notice_requires_valid_password(client, app, make_user):
    email, password = make_user('resident')
    from app.extensions import db
    from app.models import User

    with app.app_context():
        user = User.query.filter_by(email=email).one()
        user.is_active = False
        db.session.commit()

    revoked = client.post('/api/v1/auth/login', json={'email': email, 'password': password})
    wrong_password = client.post('/api/v1/auth/login', json={'email': email, 'password': 'not-the-password'})

    assert revoked.status_code == 403
    assert revoked.json['error']['code'] == 'account_revoked'
    assert 'token' not in revoked.json
    assert wrong_password.status_code == 401
    assert wrong_password.json['error']['code'] == 'invalid_credentials'


def test_me_with_token(client, make_user):
    email,password=make_user('resident')
    r=client.post('/api/v1/auth/login',json={'email':email,'password':password})
    me = client.get('/api/v1/auth/me', headers={'Authorization': 'Bearer ' + r.json['token']})
    assert me.status_code == 200 and me.json['email'] == email


def test_me_without_or_bad_token(client):
    none = client.get('/api/v1/auth/me')
    bad = client.get('/api/v1/auth/me', headers={'Authorization': 'Bearer garbage'})
    for r in (none, bad):
        assert r.status_code == 401
        assert 'code' in r.json['error'] and 'message' in r.json['error']


def test_roles_required(client, token_for):
    url = '/api/v1/_test/verifier-only'
    assert client.get(url).status_code == 401
    resident = client.get(url, headers={'Authorization': 'Bearer ' + token_for('resident')})
    assert resident.status_code == 403 and resident.json['error']['code'] == 'forbidden'
    for role in ('verifier', 'admin'):
        ok = client.get(url, headers={'Authorization': 'Bearer ' + token_for(role)})
        assert ok.status_code == 200


def test_registration_area_county_validation(client, app, monkeypatch):
    from app.extensions import db
    from app.models import Area, County, User

    monkeypatch.setattr('app.api.auth.enqueue', lambda *args: None)

    with app.app_context():
        counties = County.query.order_by(County.id).limit(2).all()
        county_a_id, county_b_id = counties[0].id, counties[1].id
        area_a = Area(name=f'Area A {uuid.uuid4().hex}', county_id=county_a_id)
        area_b = Area(name=f'Area B {uuid.uuid4().hex}', county_id=county_b_id)
        area_null = Area(name=f'Area Null {uuid.uuid4().hex}', county_id=None)
        db.session.add_all([area_a, area_b, area_null])
        db.session.commit()
        area_a_id, area_b_id, area_null_id = area_a.id, area_b.id, area_null.id

    # Valid area belonging to the submitted county is accepted.
    valid_email = new_email()
    valid = client.post('/api/v1/auth/register', json={
        'name': 'Valid Area', 'email': valid_email, 'password': 'password1234',
        'county_id': county_a_id, 'area_id': area_a_id,
    })
    assert valid.status_code == 202
    with app.app_context():
        user = User.query.filter_by(email=valid_email).one()
        assert user.county_id == county_a_id
        assert user.area_id == area_a_id

    # County-only registration without area_id remains accepted.
    county_only_email = new_email()
    county_only = client.post('/api/v1/auth/register', json={
        'name': 'County Only', 'email': county_only_email, 'password': 'password1234',
        'county_id': county_a_id,
    })
    assert county_only.status_code == 202
    with app.app_context():
        user = User.query.filter_by(email=county_only_email).one()
        assert user.county_id == county_a_id
        assert user.area_id is None

    # Area belonging to another county is rejected.
    mismatch = client.post('/api/v1/auth/register', json={
        'name': 'Wrong County', 'email': new_email(), 'password': 'password1234',
        'county_id': county_a_id, 'area_id': area_b_id,
    })
    assert mismatch.status_code == 422
    assert mismatch.json['error']['code'] == 'validation_error'
    assert 'area_id' in mismatch.json['error']['details']

    # Area with null county_id is rejected.
    null_county = client.post('/api/v1/auth/register', json={
        'name': 'Null County Area', 'email': new_email(), 'password': 'password1234',
        'county_id': county_a_id, 'area_id': area_null_id,
    })
    assert null_county.status_code == 422
    assert null_county.json['error']['code'] == 'validation_error'
    assert 'area_id' in null_county.json['error']['details']

    # Area provided without a county is rejected on area_id.
    missing_county = client.post('/api/v1/auth/register', json={
        'name': 'No County', 'email': new_email(), 'password': 'password1234',
        'area_id': area_a_id,
    })
    assert missing_county.status_code == 422
    assert missing_county.json['error']['code'] == 'validation_error'
    assert 'area_id' in missing_county.json['error']['details']

    # Area provided with an unknown county is rejected on area_id and county_id.
    unknown_county = client.post('/api/v1/auth/register', json={
        'name': 'Unknown County', 'email': new_email(), 'password': 'password1234',
        'county_id': 999999, 'area_id': area_a_id,
    })
    assert unknown_county.status_code == 422
    assert unknown_county.json['error']['code'] == 'validation_error'
    assert 'area_id' in unknown_county.json['error']['details']
    assert 'county_id' in unknown_county.json['error']['details']

    # Unknown area ID remains rejected.
    unknown_area = client.post('/api/v1/auth/register', json={
        'name': 'Unknown Area', 'email': new_email(), 'password': 'password1234',
        'county_id': county_a_id, 'area_id': 999999,
    })
    assert unknown_area.status_code == 422
    assert unknown_area.json['error']['code'] == 'validation_error'
    assert 'area_id' in unknown_area.json['error']['details']
