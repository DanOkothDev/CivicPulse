import uuid

from werkzeug.security import check_password_hash, generate_password_hash

from app import jobs
from app.extensions import db
from app.models import CommunityInvitation, County, Department, User


def register(client):
    """Create a resident directly for preference tests; public signup is closed."""
    with client.application.app_context():
        county = County.query.order_by(County.id).first()
        email = f'{uuid.uuid4().hex[:10]}@test.civicpulse'
        user = User(name='Ada', email=email, role='resident', county_id=county.id,
                    password_hash=generate_password_hash('password123'))
        db.session.add(user)
        db.session.commit()
    response = client.post('/api/v1/auth/login', json={'email': email, 'password': 'password123'})
    assert response.status_code == 200
    return response.json


def headers(auth):
    return {'Authorization': f"Bearer {auth['token']}"}


def test_registration_and_me_include_onboarding_defaults(client):
    auth = register(client)
    expected = {
        'onboarding_completed': False,
        'product_tour_enabled': True,
        'feature_tips_enabled': True,
        'onboarding_completed_at': None,
    }
    assert {key: auth['user'][key] for key in expected} == expected

    me = client.get('/api/v1/auth/me', headers=headers(auth))
    assert me.status_code == 200
    assert {key: me.json[key] for key in expected} == expected


def test_preferences_are_persisted_and_completion_timestamp_is_server_controlled(client):
    auth = register(client)
    response = client.patch(
        '/api/v1/users/me/preferences',
        headers=headers(auth),
        json={
            'product_tour_enabled': False,
            'feature_tips_enabled': False,
            'onboarding_completed': True,
        },
    )
    assert response.status_code == 200
    assert response.json['product_tour_enabled'] is False
    assert response.json['feature_tips_enabled'] is False
    assert response.json['onboarding_completed'] is True
    assert response.json['onboarding_completed_at'] is not None

    persisted = client.get('/api/v1/users/me/preferences', headers=headers(auth))
    assert persisted.status_code == 200
    assert persisted.json == {
        'onboarding_completed': True,
        'product_tour_enabled': False,
        'feature_tips_enabled': False,
        'onboarding_completed_at': response.json['onboarding_completed_at'],
    }

    replay = client.patch(
        '/api/v1/users/me/preferences',
        headers=headers(auth),
        json={'onboarding_completed': False},
    )
    assert replay.status_code == 200
    assert replay.json['onboarding_completed'] is False
    assert replay.json['onboarding_completed_at'] is None


def test_completion_timestamp_cannot_be_set_by_client(client):
    auth = register(client)
    for value in ('2026-01-01T00:00:00Z', 123, [], {}, None):
        response = client.patch(
            '/api/v1/users/me/preferences',
            headers=headers(auth),
            json={'onboarding_completed_at': value},
        )
        assert response.status_code == 422


def test_preference_values_must_be_booleans(client):
    auth = register(client)
    for key in ('onboarding_completed', 'product_tour_enabled', 'feature_tips_enabled'):
        for value in ('true', 1, None):
            response = client.patch(
                '/api/v1/users/me/preferences',
                headers=headers(auth),
                json={key: value},
            )
            assert response.status_code == 422


def test_preferences_are_scoped_to_the_authenticated_user(client):
    first = register(client)
    second = register(client)

    update = client.patch(
        '/api/v1/users/me/preferences',
        headers=headers(first),
        json={'feature_tips_enabled': False},
    )
    assert update.status_code == 200

    first_preferences = client.get('/api/v1/users/me/preferences', headers=headers(first))
    second_preferences = client.get('/api/v1/users/me/preferences', headers=headers(second))
    assert first_preferences.json['feature_tips_enabled'] is False
    assert second_preferences.json['feature_tips_enabled'] is True

    forged_target = client.patch(
        '/api/v1/users/me/preferences',
        headers=headers(first),
        json={'user_id': second['user']['id'], 'product_tour_enabled': False},
    )
    assert forged_target.status_code == 422
    assert client.get('/api/v1/users/me/preferences', headers=headers(second)).json[
        'product_tour_enabled'
    ] is True


def test_user_list_does_not_expose_onboarding_preferences(client, token_for, make_user):
    make_user('authority', county_id=1)
    auth = {'Authorization': f'Bearer {token_for("admin")}'}
    response = client.get('/api/v1/users', headers=auth)
    assert response.status_code == 200
    assert response.json
    assert all(
        not {
            'onboarding_completed',
            'product_tour_enabled',
            'feature_tips_enabled',
            'onboarding_completed_at',
        }.intersection(user)
        for user in response.json
    )


def test_preferences_require_authentication(client):
    assert client.get('/api/v1/users/me/preferences').status_code == 401
    assert client.patch('/api/v1/users/me/preferences', json={
        'product_tour_enabled': False,
    }).status_code == 401


def test_preference_update_requires_at_least_one_setting(client):
    auth = register(client)
    response = client.patch(
        '/api/v1/users/me/preferences',
        headers=headers(auth),
        json={},
    )
    assert response.status_code == 422


def _create_staff(client, token_for, monkeypatch, sender=None, role='verifier'):
    captured = {}
    monkeypatch.setattr('app.api.users._require_rate', lambda *args: None)
    monkeypatch.setattr('app.api.users.send_account_invitation', sender or (lambda email, name, url: captured.update(url=url)))
    with client.application.app_context():
        county_id = County.query.order_by(County.id).first().id
        department_id = Department.query.filter_by(county_id=county_id).first().id
    response = client.post('/api/v1/users/staff', headers={
        'Authorization': f'Bearer {token_for("admin")}',
    }, json={
        'name': 'New Official', 'email': f'{uuid.uuid4().hex}@test.civicpulse',
        'role': role, 'county_id': county_id,
        **({'department_id': department_id} if role == 'authority' else {}),
    })
    return response, captured


def test_staff_creation_uses_hashed_activation_invitation(client, token_for, app, monkeypatch):
    response, captured = _create_staff(client, token_for, monkeypatch)
    assert response.status_code == 202
    assert response.json['status'] == 'sent'
    token = captured['url'].split('#token=', 1)[1]
    with app.app_context():
        invitation = db.session.get(CommunityInvitation, response.json['id'])
        assert invitation.token_hash == __import__('hashlib').sha256(token.encode()).hexdigest()
        assert User.query.filter_by(email=invitation.email).count() == 0
    activated = client.post('/api/v1/auth/activate-invitation', json={
        'token': token, 'password': 'secure-test-password-23',
    })
    assert activated.status_code == 201
    assert activated.json['user']['role'] == 'verifier'
    with app.app_context():
        invitation = db.session.get(CommunityInvitation, response.json['id'])
        assert invitation.used_at is not None
        activated_user = User.query.filter_by(email=invitation.email).one()
        assert activated_user.must_change_password is False
        assert activated_user.email_verified is True


def test_staff_invitation_delivery_failure_does_not_create_account(client, token_for, app, monkeypatch):
    def unavailable(*args): raise ConnectionError('smtp credential detail')
    response, _ = _create_staff(client, token_for, monkeypatch, sender=unavailable)
    assert response.status_code == 503
    assert 'smtp credential detail' not in response.get_data(as_text=True)
    with app.app_context():
        assert User.query.filter_by(role='verifier', name='New Official').count() == 0


def _legacy_staff(app, county_id, status='pending', password='old-password'):
    with app.app_context():
        user = User(name='Legacy Staff', email=f'{uuid.uuid4().hex}@test.civicpulse', role='verifier',
                    county_id=county_id, password_hash=generate_password_hash(password),
                    must_change_password=True, temporary_password_email_status=status)
        db.session.add(user); db.session.commit()
        return user.id


def test_final_rq_failure_callback_marks_legacy_onboarding_failed(app):
    with app.app_context(): county_id = County.query.first().id
    user_id = _legacy_staff(app, county_id)
    class Job:
        args = (user_id, 'generated-password')
    with app.app_context():
        jobs.mark_staff_temporary_password_failed(Job(), None, RuntimeError, RuntimeError(), None)
        assert db.session.get(User, user_id).temporary_password_email_status == 'failed'


def test_failed_background_attempt_stays_pending_until_retries_are_exhausted(
    client, token_for, app, monkeypatch,
):
    with app.app_context(): county_id = County.query.first().id
    password = 'legacy-temp-password'
    user_id = _legacy_staff(app, county_id, password=password)
    monkeypatch.setattr(jobs, 'send_temporary_password', lambda *args: (_ for _ in ()).throw(
        RuntimeError('sensitive SMTP detail')
    ))
    with app.app_context():
        try:
            jobs.send_staff_temporary_password(user_id, password)
        except RuntimeError as error:
            assert 'sensitive SMTP detail' in str(error)
        else:
            raise AssertionError('the failed SMTP attempt must be retried by RQ')
        assert db.session.get(User, user_id).temporary_password_email_status == 'pending'
        class Job:
            args = (user_id, password)
        jobs.mark_staff_temporary_password_failed(Job(), None, RuntimeError, RuntimeError(), None)
        assert db.session.get(User, user_id).temporary_password_email_status == 'failed'


def test_retry_rotates_password_and_revoked_user_cannot_receive_email(client, token_for, app, monkeypatch):
    with app.app_context(): county_id = County.query.first().id
    user_id = _legacy_staff(app, county_id, status='failed')
    old_password = 'old-password'
    retried, retry_job = _create_retry(client, token_for, monkeypatch, user_id)
    assert retried.status_code == 202
    assert retried.json['temporary_password_email_status'] == 'pending'
    new_password = retry_job['args'][1]
    assert new_password != old_password
    with app.app_context():
        user = db.session.get(User, user_id)
        assert not check_password_hash(user.password_hash, old_password)
        assert check_password_hash(user.password_hash, new_password)
        user.is_active = False
        db.session.commit()
        assert jobs.send_staff_temporary_password(user_id, new_password) == {'skipped': 'account unavailable'}


def _create_retry(client, token_for, monkeypatch, user_id):
    captured = {}
    monkeypatch.setattr(
        'app.api.users.enqueue_background',
        lambda fn, *args: captured.update(fn=fn, args=args),
    )
    response = client.post(
        f'/api/v1/users/{user_id}/staff-email/retry',
        headers={'Authorization': f'Bearer {token_for("admin")}'},
    )
    return response, captured
