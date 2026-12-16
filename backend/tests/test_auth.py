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
