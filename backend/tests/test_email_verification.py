import hashlib
from datetime import datetime, timedelta, timezone

from flask_jwt_extended import create_access_token

from app.errors import ApiError
from app.extensions import db
from app.models import EmailVerificationToken, User


def _register(client, monkeypatch, email='resident@example.test'):
    queued = []
    monkeypatch.setattr('app.api.auth.enqueue', lambda func, *args: queued.append((func, args)))
    response = client.post('/api/v1/auth/register', json={
        'name': 'Resident', 'email': email, 'password': 'secure-password-1',
    })
    return response, queued


def test_registration_duplicate_and_role_spoofing(client, app, monkeypatch):
    response, queued = _register(client, monkeypatch)
    assert response.status_code == 202 and 'token' not in response.json
    assert len(queued) == 1
    raw = queued[0][1][1]
    with app.app_context():
        user = User.query.filter_by(email='resident@example.test').one()
        token = EmailVerificationToken.query.filter_by(user_id=user.id).one()
        assert user.role == 'resident' and user.email_verified is False
        assert token.token_hash == hashlib.sha256(raw.encode()).hexdigest()
        assert raw not in token.token_hash
    duplicate = client.post('/api/v1/auth/register', json={
        'name': 'Another', 'email': 'RESIDENT@example.test', 'password': 'secure-password-1', 'role': 'admin',
    })
    assert duplicate.status_code == 409
    for role, address, county_id in (('authority', 'authority@example.test', 1),
                                     ('admin', 'county-admin@example.test', 1),
                                     ('admin', 'national-admin@example.test', None),
                                     ('verifier', 'verifier@example.test', 1)):
        assert client.post('/api/v1/auth/register', json={
            'name': 'Privileged', 'email': address, 'password': 'secure-password-1',
            'role': role, 'county_id': county_id,
        }).status_code == 202
    with app.app_context():
        assert all(User.query.filter_by(email=address).one().role == 'resident'
                   for address in ('authority@example.test', 'county-admin@example.test',
                                   'national-admin@example.test', 'verifier@example.test'))


def test_registration_handles_email_queue_failure_without_leaking_details(client, monkeypatch):
    monkeypatch.setattr('app.api.auth.enqueue', lambda *args: (_ for _ in ()).throw(RuntimeError('secret detail')))
    response = client.post('/api/v1/auth/register', json={
        'name': 'Resident', 'email': 'queue-failure@example.test', 'password': 'secure-password-1',
    })
    assert response.status_code == 202
    assert response.json['email_status'] == 'unavailable'
    assert 'secret' not in response.get_data(as_text=True)


def test_verify_success_reuse_and_verified_login(client, app, monkeypatch):
    _, queued = _register(client, monkeypatch)
    raw = queued[0][1][1]
    verified = client.post('/api/v1/auth/verify-email', json={'token': raw})
    assert verified.status_code == 200 and verified.json['status'] == 'verified'
    repeated = client.post('/api/v1/auth/verify-email', json={'token': raw})
    assert repeated.status_code == 200 and repeated.json['status'] == 'already_verified'
    login = client.post('/api/v1/auth/login', json={'email': 'resident@example.test', 'password': 'secure-password-1'})
    assert login.status_code == 200 and login.json.get('token')


def test_invalid_used_and_expired_verification_tokens(client, app, monkeypatch):
    _, queued = _register(client, monkeypatch, 'expired@example.test')
    expired_raw = queued[0][1][1]
    with app.app_context():
        token = EmailVerificationToken.query.one()
        token.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.session.commit()
    expired = client.post('/api/v1/auth/verify-email', json={'token': expired_raw})
    assert expired.status_code == 400 and expired.json['error']['code'] == 'verification_token_expired'
    invalid = client.post('/api/v1/auth/verify-email', json={'token': 'not-a-real-token'})
    assert invalid.status_code == 400

    with app.app_context():
        token = EmailVerificationToken.query.one()
        token.expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
        token.used_at = datetime.now(timezone.utc)
        db.session.commit()
    reused = client.post('/api/v1/auth/verify-email', json={'token': expired_raw})
    assert reused.status_code == 409 and reused.json['error']['code'] == 'verification_token_used'


def test_resend_is_generic_rotates_and_rate_limits(client, app, monkeypatch):
    _, queued = _register(client, monkeypatch, 'resend@example.test')
    old_raw = queued[0][1][1]
    monkeypatch.setattr('app.api.auth._require_rate', lambda *args: None)
    response = client.post('/api/v1/auth/resend-verification', json={'email': 'resend@example.test'})
    assert response.status_code == 200
    new_raw = queued[1][1][1]
    with app.app_context():
        records = EmailVerificationToken.query.order_by(EmailVerificationToken.id).all()
        assert records[0].used_at is not None and records[1].used_at is None
        assert records[1].token_hash == hashlib.sha256(new_raw.encode()).hexdigest()
    unknown = client.post('/api/v1/auth/resend-verification', json={'email': 'unknown@example.test'})
    assert unknown.status_code == response.status_code and unknown.json == response.json
    monkeypatch.setattr('app.api.auth._require_rate', lambda *args: (_ for _ in ()).throw(
        ApiError('rate_limited', 'Too many attempts.', 429)))
    limited = client.post('/api/v1/auth/resend-verification', json={'email': 'resend@example.test'})
    assert limited.status_code == 429
    assert old_raw != new_raw


def test_unverified_resident_cannot_login_or_use_existing_jwt(client, app, monkeypatch):
    _, _ = _register(client, monkeypatch, 'blocked@example.test')
    login = client.post('/api/v1/auth/login', json={'email': 'blocked@example.test', 'password': 'secure-password-1'})
    assert login.status_code == 403 and login.json['error']['code'] == 'email_not_verified'
    with app.app_context():
        user = User.query.filter_by(email='blocked@example.test').one()
        token = create_access_token(identity=str(user.id), additional_claims={'token_version': user.token_version})
    response = client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {token}'})
    assert response.status_code == 403 and response.json['error']['code'] == 'email_not_verified'


def test_existing_verified_user_remains_able_to_sign_in(client, make_user):
    email, password = make_user('resident')
    assert client.post('/api/v1/auth/login', json={'email': email, 'password': password}).status_code == 200


def test_verification_email_job_skips_token_belonging_to_another_resident(
    app, make_user, monkeypatch,
):
    from app.jobs import send_resident_verification_email

    first_email, _ = make_user('resident')
    other_email, _ = make_user('resident')
    sent = []
    monkeypatch.setattr('app.jobs.send_email_verification', lambda *args: sent.append(args))
    raw_token = 'valid-token-for-another-resident'
    with app.app_context():
        first = User.query.filter_by(email=first_email).one()
        other = User.query.filter_by(email=other_email).one()
        token = EmailVerificationToken(
            user_id=other.id,
            token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )
        db.session.add(token)
        db.session.commit()
        first_id = first.id

    result = send_resident_verification_email(first_id, raw_token)

    assert result == {'skipped': 'verification no longer active'}
    assert sent == []
