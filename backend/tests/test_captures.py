import io
import uuid
import threading
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

import pytest

from app.extensions import db
from app.models import (
    Category, ClassificationFeedback, CapturePhoto, Report, ReportDraft, StatusEvent, User,
)

JPEG = b'\xff\xd8\xff\xe0' + b'capture-test-bytes'
PNG = b'\x89PNG\r\n\x1a\n' + b'capture-test-png'


@pytest.fixture
def resident_auth(token_for):
    return {'Authorization': 'Bearer ' + token_for('resident')}


def upload(client, headers, **overrides):
    data = {
        'capture_id': str(uuid.uuid4()),
        'captured_at': '2026-12-19T14:25:30+03:00',
        'latitude': '10.25',
        'longitude': '10.5',
        'accuracy': '4.5',
        'photo': (io.BytesIO(JPEG), 'capture.jpg'),
    }
    data.update(overrides)
    data = {key: value for key, value in data.items() if value is not None}
    return client.post('/api/v1/captures', data=data, headers=headers,
                       content_type='multipart/form-data')


def post_report(client, headers):
    data = {
        'category_id': '1',
        'lat': '10.0',
        'lon': '10.0',
        'description': 'Report for media access test',
        'photo': (io.BytesIO(JPEG), 'report.jpg'),
    }
    return client.post('/api/v1/reports', data=data, headers=headers,
                       content_type='multipart/form-data')


def jobs_process_in_app(app, jobs, capture_id):
    with app.app_context():
        return jobs.process_new_capture(capture_id)


def test_upload_capture_and_retrieve_without_exposing_path(client, app, resident_auth):
    response = upload(client, resident_auth)
    assert response.status_code == 201
    assert response.json['capture_id']
    assert response.json['draft_id'] > 0
    assert response.json['draft_expires_at']
    assert 'photo_path' not in response.json
    assert client.get('/api/v1/captures/' + response.json['capture_id'], headers=resident_auth).json == response.json
    capture_list = client.get('/api/v1/captures', headers=resident_auth)
    assert capture_list.status_code == 200
    listed_capture = capture_list.json['items'][0]
    assert listed_capture['draft_id'] == response.json['draft_id']
    assert listed_capture['draft_expires_at'] == response.json['draft_expires_at']
    with app.app_context():
        capture = CapturePhoto.query.one()
        assert capture.resident_id
        assert capture.photo_path.startswith('captures/')
        draft = ReportDraft.query.one()
        assert response.json['draft_id'] == draft.id
        response_expiry = datetime.fromisoformat(response.json['draft_expires_at'])
        assert response_expiry.tzinfo is not None
        created_at = draft.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        else:
            created_at = created_at.astimezone(timezone.utc)
        assert abs((
            response_expiry - created_at - timedelta(hours=48)
        ).total_seconds()) <= 1
        assert draft.capture_id == capture.id
        assert draft.resident_id == capture.resident_id
        assert draft.status == 'reviewable'
        assert draft.expires_at - capture.created_at == timedelta(hours=48)
        expected = datetime.fromisoformat('2026-12-19T14:25:30+03:00')
        assert capture.captured_at.tzinfo is not None
        assert capture.captured_at == expected.astimezone(timezone.utc)
        assert not hasattr(capture, 'report_id')


def test_capture_draft_is_visible_to_its_owner_until_expiry(client, app, resident_auth):
    created = upload(client, resident_auth)
    assert created.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.one()
        ai_category = Category.query.order_by(Category.id).first()
        capture.ai_category_id = ai_category.id
        capture.ai_class_name = 'road_damage'
        capture.ai_confidence = 0.91
        ai_category_id = ai_category.id
        ai_category_name = ai_category.name
        db.session.commit()

    response = client.get('/api/v1/captures/drafts', headers=resident_auth)
    assert response.status_code == 200
    assert len(response.json['items']) == 1
    assert response.json['items'][0]['capture_id'] == created.json['capture_id']
    assert response.json['items'][0]['expires_at']
    assert response.json['items'][0]['accuracy'] == 4.5
    assert response.json['items'][0]['ai_category'] == {
        'id': ai_category_id, 'name': ai_category_name,
    }
    assert response.json['items'][0]['ai_class_name'] == 'road_damage'
    assert response.json['items'][0]['ai_confidence'] == 0.91

    draft_id = response.json['items'][0]['id']
    assert client.get(
        f'/api/v1/captures/drafts/{draft_id}', headers=resident_auth,
    ).status_code == 200

    with app.app_context():
        draft = db.session.get(ReportDraft, draft_id)
        from app.capture_service import get_resident_capture_draft
        from app.errors import ApiError

        draft.expires_at = datetime.now(timezone.utc)
        with pytest.raises(ApiError):
            get_resident_capture_draft(
                draft.resident_id, draft_id, now=draft.expires_at,
            )
        db.session.commit()

    assert client.get(
        '/api/v1/captures/drafts', headers=resident_auth,
    ).json['items'] == []
    assert client.get(
        f'/api/v1/captures/drafts/{draft_id}', headers=resident_auth,
    ).status_code == 404


def test_capture_draft_is_private_to_its_resident(client, token_for, resident_auth):
    created = upload(client, resident_auth)
    draft = client.get('/api/v1/captures/drafts', headers=resident_auth).json['items'][0]
    other = {'Authorization': 'Bearer ' + token_for('resident')}

    assert client.get(
        f"/api/v1/captures/drafts/{draft['id']}", headers=other,
    ).status_code == 404
    assert client.get('/api/v1/captures/drafts', headers=other).json['items'] == []
    assert client.get(
        '/api/v1/captures/' + created.json['capture_id'], headers=other,
    ).status_code == 404


def test_expired_capture_draft_cannot_be_submitted(client, app, resident_auth):
    upload(client, resident_auth)
    with app.app_context():
        draft = ReportDraft.query.one()
        draft.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        draft_id = draft.id
        db.session.commit()

    response = client.post(
        f'/api/v1/reports/drafts/{draft_id}/submit',
        json={'category_id': 1, 'lat': 10, 'lon': 10},
        headers=resident_auth,
    )
    assert response.status_code == 410
    assert response.json['error']['code'] == 'draft_expired'
    with app.app_context():
        assert Report.query.count() == 0
        assert db.session.get(ReportDraft, draft_id).status == 'expired'


def test_submitting_capture_draft_uses_existing_report_workflow_and_is_idempotent(
    client, app, resident_auth, monkeypatch,
):
    from app.api import reports as reports_api

    monkeypatch.setattr(reports_api, 'enqueue', lambda *args, **kwargs: None)
    created = upload(client, resident_auth)
    with app.app_context():
        capture = CapturePhoto.query.one()
        capture_path = capture.photo_path
        capture_file = Path(app.config['UPLOAD_FOLDER']) / capture_path
        draft = ReportDraft.query.one()
        draft_id = draft.id

    payload = {
        'category_id': 1,
        'lat': 10.0,
        'lon': 10.0,
        'description': 'Camera draft report',
        'address': 'Main Street',
    }
    response = client.post(
        f'/api/v1/reports/drafts/{draft_id}/submit',
        json=payload,
        headers=resident_auth,
    )
    assert response.status_code == 201
    assert response.json['description'] == payload['description']
    assert response.json['address'] == payload['address']
    assert client.get(urlparse(response.json['photo_url']).path).status_code == 200

    retry = client.post(
        f'/api/v1/reports/drafts/{draft_id}/submit',
        json=payload,
        headers=resident_auth,
    )
    assert retry.status_code == 200
    assert retry.json['id'] == response.json['id']

    with app.app_context():
        capture = CapturePhoto.query.one()
        draft = db.session.get(ReportDraft, draft_id)
        report = db.session.get(Report, response.json['id'])
        assert capture.photo_path == capture_path
        assert capture_file.exists()
        assert Path(app.config['UPLOAD_FOLDER'], report.photo_path).exists()
        assert draft.status == 'submitted'
        assert draft.report_id == report.id
        assert Report.query.count() == 1
        assert StatusEvent.query.filter_by(
            report_id=report.id, status='reported',
        ).count() == 1


def test_expire_capture_drafts_cli_is_repeatable_and_retains_capture_photo(
    client, app, resident_auth,
):
    created = upload(client, resident_auth)
    with app.app_context():
        capture = CapturePhoto.query.filter_by(
            capture_uuid=created.json['capture_id'],
        ).one()
        capture_path = capture.photo_path
        photo_file = Path(app.config['UPLOAD_FOLDER']) / capture_path
        draft = ReportDraft.query.one()
        draft.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.session.commit()

    runner = app.test_cli_runner()
    first = runner.invoke(args=['expire-capture-drafts'])
    second = runner.invoke(args=['expire-capture-drafts'])
    assert first.exit_code == 0
    assert first.output.strip() == 'Expired 1 capture draft(s).'
    assert second.exit_code == 0
    assert second.output.strip() == 'Expired 0 capture draft(s).'

    with app.app_context():
        draft = ReportDraft.query.one()
        assert draft.status == 'expired'
        assert CapturePhoto.query.count() == 1
        assert photo_file.exists()


@pytest.mark.parametrize(
    'photo,filename,content_type',
    [
        (JPEG, 'capture.jpg', 'image/jpeg'),
        (PNG, 'capture.png', 'image/png'),
    ],
)
def test_owner_capture_photo_preview(client, app, resident_auth, photo, filename, content_type):
    created = upload(
        client,
        resident_auth,
        photo=(io.BytesIO(photo), filename),
    )
    assert created.status_code == 201

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=resident_auth,
    )

    assert response.status_code == 200
    assert response.data == photo
    assert response.content_type == content_type
    assert response.headers['Cache-Control'] == 'private, no-store'
    assert response.headers['X-Content-Type-Options'] == 'nosniff'


def test_capture_photo_preview_requires_login(client, resident_auth):
    created = upload(client, resident_auth)
    assert created.status_code == 201

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
    )
    assert response.status_code == 401


def test_capture_photo_preview_requires_resident_role(client, token_for):
    resident_headers = {'Authorization': 'Bearer ' + token_for('resident')}
    created = upload(client, resident_headers)
    admin_headers = {'Authorization': 'Bearer ' + token_for('admin')}

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=admin_headers,
    )
    assert response.status_code == 403


def test_capture_photo_preview_cross_resident_denied(client, token_for, resident_auth):
    created = upload(client, resident_auth)
    other = {'Authorization': 'Bearer ' + token_for('resident')}

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=other,
    )
    assert response.status_code == 404
    assert response.json['error']['code'] == 'not_found'


def test_capture_photo_preview_invalid_uuid(client, resident_auth):
    response = client.get(
        '/api/v1/captures/not-a-uuid/photo',
        headers=resident_auth,
    )
    assert response.status_code == 422
    assert response.json['error']['code'] == 'validation_error'


def test_capture_photo_preview_missing_file(client, app, resident_auth):
    created = upload(client, resident_auth)

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        photo_path = capture.photo_path
        full_path = Path(app.config['UPLOAD_FOLDER']) / photo_path

    full_path.unlink()

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=resident_auth,
    )
    assert response.status_code == 404
    assert response.json['error']['code'] == 'not_found'


def test_capture_photo_preview_storage_failure_is_500(
    client, app, resident_auth, monkeypatch,
):
    created = upload(client, resident_auth)
    assert created.status_code == 201

    from app import capture_service
    monkeypatch.setattr(
        capture_service,
        'read_photo',
        lambda *args, **kwargs: (_ for _ in ()).throw(
            OSError('storage unavailable')
        ),
    )

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=resident_auth,
    )
    assert response.status_code == 500
    assert response.json['error']['code'] == 'server_error'


@pytest.mark.parametrize(
    'content,stored_type',
    [
        (b'not-an-image', 'image/jpeg'),
        (PNG, 'image/jpeg'),
    ],
)
def test_capture_photo_preview_rejects_unknown_or_mismatched_signature(
    client, resident_auth, monkeypatch, content, stored_type,
):
    created = upload(client, resident_auth)
    assert created.status_code == 201

    from app import capture_service
    monkeypatch.setattr(
        capture_service,
        'read_photo',
        lambda *args, **kwargs: (content, stored_type),
    )

    response = client.get(
        '/api/v1/captures/' + created.json['capture_id'] + '/photo',
        headers=resident_auth,
    )
    assert response.status_code == 500
    assert response.json['error']['code'] == 'server_error'


def test_public_capture_path_is_denied(client, app, resident_auth):
    created = upload(client, resident_auth)
    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        photo_path = capture.photo_path

    response = client.get('/uploads/' + photo_path)
    assert response.status_code == 404


def test_legacy_capture_preview_is_denied(client, app, make_user):
    capture_uuid = str(uuid.uuid4())
    photo_path = 'reports/legacy-capture.jpg'

    owner_email, owner_password = make_user('resident')
    login = client.post(
        '/api/v1/auth/login',
        json={'email': owner_email, 'password': owner_password},
    )
    assert login.status_code == 200
    owner_headers = {'Authorization': 'Bearer ' + login.json['token']}

    with app.app_context():
        owner = User.query.filter_by(email=owner_email).one()
        capture = CapturePhoto(
            resident_id=owner.id,
            capture_uuid=capture_uuid,
            photo_path=photo_path,
            captured_at=datetime.now(timezone.utc),
        )
        db.session.add(capture)
        db.session.commit()
        capture_id = capture.id

        full_path = Path(app.config['UPLOAD_FOLDER']) / photo_path
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(JPEG)

    with app.app_context():
        assert db.session.get(CapturePhoto, capture_id) is not None
        assert (Path(app.config['UPLOAD_FOLDER']) / photo_path).exists()

    preview = client.get(
        '/api/v1/captures/' + capture_uuid + '/photo',
        headers=owner_headers,
    )
    assert preview.status_code == 404
    assert preview.json['error']['code'] == 'not_found'

    public = client.get('/uploads/' + photo_path)
    assert public.status_code == 404

    with app.app_context():
        preserved = db.session.get(CapturePhoto, capture_id)
        assert preserved is not None
        assert preserved.capture_uuid == capture_uuid
        assert preserved.photo_path == photo_path
        assert (Path(app.config['UPLOAD_FOLDER']) / photo_path).exists()


@pytest.mark.parametrize('report_status', ['reported', 'resolved'])
def test_shared_legacy_path_is_public_only_as_report_media(
    client, app, resident_auth, report_status,
):
    report_response = post_report(client, resident_auth)
    assert report_response.status_code == 201

    capture_uuid = str(uuid.uuid4())
    with app.app_context():
        report = Report.query.filter_by(id=report_response.json['id']).one()
        owner = User.query.filter_by(role='resident').order_by(User.id).first()
        report.status = report_status
        db.session.add(
            CapturePhoto(
                resident_id=owner.id,
                capture_uuid=capture_uuid,
                photo_path=report.photo_path,
                captured_at=datetime.now(timezone.utc),
            )
        )
        db.session.commit()
        photo_path = report.photo_path

    preview = client.get(
        '/api/v1/captures/' + capture_uuid + '/photo',
        headers=resident_auth,
    )
    assert preview.status_code == 404

    public = client.get('/uploads/' + photo_path)
    assert public.status_code == 200
    assert public.data.startswith(b'\xff\xd8\xff')


def test_published_report_media_without_capture_record(client, resident_auth):
    report_response = post_report(client, resident_auth)
    assert report_response.status_code == 201

    photo_url = report_response.json['photo_url']
    public = client.get(urlparse(photo_url).path)
    assert public.status_code == 200
    assert public.data.startswith(b'\xff\xd8\xff')


def test_public_report_media_storage_failure_is_500(
    client, resident_auth, monkeypatch,
):
    report_response = post_report(client, resident_auth)
    assert report_response.status_code == 201

    import app.api.media as media_module
    monkeypatch.setattr(
        media_module,
        'read_photo',
        lambda *args, **kwargs: (_ for _ in ()).throw(
            OSError('storage unavailable')
        ),
    )

    photo_url = report_response.json['photo_url']
    public = client.get(urlparse(photo_url).path)
    assert public.status_code == 500


def test_orphan_report_media_is_denied(client, app):
    photo_path = 'reports/orphan-test.jpg'
    with app.app_context():
        full_path = Path(app.config['UPLOAD_FOLDER']) / photo_path
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(JPEG)

    response = client.get('/uploads/' + photo_path)
    assert response.status_code == 404


@pytest.mark.parametrize(
    'photo_path',
    [
        'reports/nested/photo.jpg',
        'reports/photo name.jpg',
        'reports/photo:name.jpg',
        'reports/photo%09name.jpg',
        'other/photo.jpg',
    ],
)
def test_invalid_public_media_paths_are_rejected(client, photo_path):
    response = client.get('/uploads/' + photo_path)
    assert response.status_code == 400


@pytest.mark.parametrize(
    'photo_path',
    [
        'captures/photo.jpg',
        'captures/nested/photo.jpg',
        'captures/bad name.jpg',
        'captures/../photo.jpg',
    ],
)
def test_capture_shaped_public_media_is_denied_before_database_or_storage(
    client, monkeypatch, photo_path,
):
    import app.api.media as media_module

    def unexpected_report_lookup(*args, **kwargs):
        raise AssertionError('Report database lookup must not occur')

    def unexpected_storage_read(*args, **kwargs):
        raise AssertionError('Storage read must not occur')

    monkeypatch.setattr(
        media_module.db.session,
        'query',
        unexpected_report_lookup,
    )
    monkeypatch.setattr(media_module, 'read_photo', unexpected_storage_read)

    response = client.get('/uploads/' + photo_path)
    assert response.status_code == 404


def test_upload_capture_without_gps(client, app, resident_auth):
    response = upload(client, resident_auth, latitude=None, longitude=None, accuracy=None)
    assert response.status_code == 201
    assert response.json['latitude'] is None
    assert response.json['longitude'] is None
    assert response.json['accuracy'] is None


@pytest.mark.parametrize('overrides,field', [
    ({'capture_id': 'invalid'}, 'capture_id'),
    ({'photo': (io.BytesIO(b'not image'), 'bad.jpg')}, 'photo'),
    ({'latitude': '91'}, 'latitude'),
    ({'longitude': '-181'}, 'longitude'),
    ({'accuracy': '-0.01'}, 'accuracy'),
])
def test_capture_validation(client, resident_auth, overrides, field):
    response = upload(client, resident_auth, **overrides)
    assert response.status_code == 422
    assert field in response.json['error']['details']


def test_capture_requires_login(client):
    assert upload(client, {}).status_code == 401


@pytest.mark.parametrize('field,value,status', [
    ('email_verified', False, 403),
    ('is_active', False, 401),
])
def test_capture_requires_active_verified_resident(client, app, token_for, field, value, status):
    token = token_for('resident')
    with app.app_context():
        user = User.query.filter_by(role='resident').one()
        setattr(user, field, value)
        db.session.commit()
    assert upload(client, {'Authorization': 'Bearer ' + token}).status_code == status


def test_duplicate_capture_retry_returns_existing_and_stores_once(client, app, resident_auth):
    capture_uuid = str(uuid.uuid4())
    first = upload(client, resident_auth, capture_id=capture_uuid)
    second = upload(client, resident_auth, capture_id=capture_uuid)
    assert first.status_code == 201 and second.status_code == 200
    assert second.json == first.json
    assert second.json['draft_id'] > 0
    assert second.json['draft_expires_at'] == first.json['draft_expires_at']
    with app.app_context():
        assert CapturePhoto.query.count() == 1
        draft = ReportDraft.query.one()
        assert draft.id == second.json['draft_id']
        stored_expiry = draft.expires_at
        if stored_expiry.tzinfo is None:
            stored_expiry = stored_expiry.replace(tzinfo=timezone.utc)
        else:
            stored_expiry = stored_expiry.astimezone(timezone.utc)
        assert datetime.fromisoformat(second.json['draft_expires_at']) == stored_expiry
        assert len(list(__import__('pathlib').Path(app.config['UPLOAD_FOLDER']).rglob('*.jpg'))) == 1


def test_duplicate_capture_retry_repairs_missing_draft(client, app, resident_auth):
    capture_uuid = str(uuid.uuid4())
    first = upload(client, resident_auth, capture_id=capture_uuid)
    assert first.status_code == 201

    with app.app_context():
        draft = ReportDraft.query.one()
        db.session.delete(draft)
        db.session.commit()

    second = upload(client, resident_auth, capture_id=capture_uuid)
    assert second.status_code == 200
    assert second.json['capture_id'] == first.json['capture_id']
    assert second.json['draft_id'] > 0
    assert second.json['draft_expires_at'] == first.json['draft_expires_at']

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=capture_uuid).one()
        draft = ReportDraft.query.filter_by(capture_id=capture.id).one()
        assert second.json['draft_id'] == draft.id
        assert draft.resident_id == capture.resident_id
        assert draft.status == 'reviewable'
        assert draft.expires_at - capture.created_at == timedelta(hours=48)

def test_duplicate_capture_recovery_failure_rolls_back_session(
    client, app, resident_auth, monkeypatch,
):
    from app import capture_service

    capture_uuid = str(uuid.uuid4())
    first = upload(client, resident_auth, capture_id=capture_uuid)
    assert first.status_code == 201

    original_recovery = capture_service._recover_existing_capture_draft

    def failing_recovery(capture):
        raise RuntimeError('simulated draft recovery failure')

    monkeypatch.setattr(
        capture_service,
        '_recover_existing_capture_draft',
        failing_recovery,
    )

    failed = upload(client, resident_auth, capture_id=capture_uuid)
    assert failed.status_code == 500

    with app.app_context():
        assert CapturePhoto.query.filter_by(capture_uuid=capture_uuid).count()  == 1

    monkeypatch.setattr(
        capture_service,
        '_recover_existing_capture_draft',
        original_recovery,
    )

    recovered = upload(client, resident_auth, capture_id=capture_uuid)
    assert recovered.status_code == 200

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=capture_uuid).one()
        assert ReportDraft.query.filter_by(capture_id=capture.id).count() == 1

def test_concurrent_missing_draft_recovery_creates_one_draft(
    client, app, resident_auth, monkeypatch,
):
    capture_uuid = str(uuid.uuid4())
    first = upload(client, resident_auth, capture_id=capture_uuid)
    assert first.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=capture_uuid).one()
        draft = ReportDraft.query.filter_by(capture_id=capture.id).one()
        db.session.delete(draft)
        db.session.commit()
        capture_id = capture.id
        original_photo_path = capture.photo_path

    barrier = threading.Barrier(2)
    from app import capture_service
    real_recover = capture_service._recover_existing_capture_draft

    def synchronized_recover(existing_capture):
        barrier.wait(timeout=10)
        return real_recover(existing_capture)

    monkeypatch.setattr(
        capture_service,
        '_recover_existing_capture_draft',
        synchronized_recover,
    )

    def retry(_):
        thread_client = app.test_client()
        return upload(
            thread_client,
            resident_auth,
            capture_id=capture_uuid,
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(retry, range(2)))

    assert all(response.status_code == 200 for response in responses)
    with app.app_context():
        assert CapturePhoto.query.filter_by(capture_uuid=capture_uuid).count() == 1
        capture = db.session.get(CapturePhoto, capture_id)
        assert capture.photo_path == original_photo_path
        assert ReportDraft.query.filter_by(capture_id=capture_id).count() == 1
        assert len(list(Path(app.config['UPLOAD_FOLDER']).rglob('*.jpg'))) == 1


def test_capture_integrity_recovery_reads_postgresql_constraint_name():
    from app import capture_service

    exc = SimpleNamespace(
        orig=SimpleNamespace(
            diag=SimpleNamespace(constraint_name='uq_report_draft_capture')
        )
    )
    assert capture_service._integrity_constraint_name(exc) == 'uq_report_draft_capture'


def test_concurrent_capture_upload_creates_one_capture_and_draft(
    client, app, resident_auth, monkeypatch,
):
    capture_uuid = str(uuid.uuid4())
    barrier = threading.Barrier(2)
    from app import capture_service
    real_save_photo = capture_service.save_photo

    def synchronized_save(photo, ext, namespace='reports'):
        barrier.wait(timeout=10)
        return real_save_photo(photo, ext, namespace=namespace)

    monkeypatch.setattr(capture_service, 'save_photo', synchronized_save)

    def upload_concurrently(_):
        thread_client = app.test_client()
        return upload(
            thread_client,
            resident_auth,
            capture_id=capture_uuid,
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(upload_concurrently, range(2)))

    assert sorted(response.status_code for response in responses) == [200, 201]
    with app.app_context():
        assert CapturePhoto.query.filter_by(capture_uuid=capture_uuid).count() == 1
        capture = CapturePhoto.query.filter_by(capture_uuid=capture_uuid).one()
        assert ReportDraft.query.filter_by(capture_id=capture.id).count() == 1
        assert list(Path(app.config['UPLOAD_FOLDER']).rglob('*.jpg')).__len__() == 1


def test_same_gps_different_capture_uuid_uploads_stay_separate(
    client, app, resident_auth,
):
    first = upload(client, resident_auth)
    second = upload(client, resident_auth)
    assert first.status_code == 201
    assert second.status_code == 201

    with app.app_context():
        captures = CapturePhoto.query.order_by(CapturePhoto.id).all()
        assert len(captures) == 2
        assert len({capture.capture_uuid for capture in captures}) == 2
        assert len({capture.photo_path for capture in captures}) == 2
        assert ReportDraft.query.count() == 2
        assert captures[0].latitude == captures[1].latitude
        assert captures[0].longitude == captures[1].longitude


def test_successful_capture_enqueues_private_ai(client, app, resident_auth, monkeypatch):
    from app.api import captures as captures_api

    calls = []
    monkeypatch.setattr(
        captures_api,
        'enqueue',
        lambda func, capture_id, **options: calls.append((func, capture_id, options)),
    )

    created = upload(client, resident_auth)
    assert created.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture_id = capture.id

    assert len(calls) == 1
    assert calls[0][0].__name__ == 'process_new_capture'
    assert calls[0][1] == capture_id
    assert calls[0][2]['job_id'].startswith(f'capture:{capture_id}:')


def test_each_capture_enqueue_attempt_has_unique_job_id(
    client, app, resident_auth, monkeypatch,
):
    from app.api import captures as captures_api

    calls = []
    monkeypatch.setattr(
        captures_api,
        'enqueue',
        lambda func, capture_id, **options: calls.append(options['job_id']),
    )

    first = upload(client, resident_auth)
    second = upload(client, resident_auth)
    assert first.status_code == 201
    assert second.status_code == 201

    assert len(calls) == 2
    assert len(set(calls)) == 2


def test_private_capture_ai_stores_results_without_report(client, app, resident_auth, monkeypatch):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    def classify(photo_path):
        assert Path(photo_path).exists()
        return {'category_id': 3, 'confidence': 0.91, 'class_name': 'drainage'}

    monkeypatch.setattr(jobs, 'load_hook', lambda key: classify if key == 'AI_CLASSIFIER' else None)

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = 'pending'
        capture.processing_attempts = 0
        capture.processing_error = None
        capture.processed_at = None
        capture.ai_category_id = None
        capture.ai_confidence = None
        capture.ai_class_name = None
        db.session.commit()
        outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert capture.ai_category_id == 3
        assert capture.ai_confidence == 0.91
        assert capture.ai_class_name == 'drainage'
        assert capture.processing_status == 'processed'
        assert capture.processing_started_at is None
        assert capture.processing_token is None
        assert Report.query.count() == 0

    assert outcome == {'classifier': 'saved'}


@pytest.mark.parametrize('initial_status', ['pending', 'failed'])
def test_capture_processing_claims_pending_and_failed(
    client, app, resident_auth, monkeypatch, initial_status,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201
    monkeypatch.setattr(
        jobs,
        'load_hook',
        lambda key: (lambda path: {'category_id': 3, 'confidence': 0.8})
        if key == 'AI_CLASSIFIER' else None,
    )

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = initial_status
        capture.processing_attempts = 0
        capture.processing_error = 'previous failure' if initial_status == 'failed' else None
        capture.processing_started_at = None
        capture.processing_token = None
        capture.processed_at = None
        db.session.commit()

        outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert outcome == {'classifier': 'saved'}
        assert capture.processing_status == 'processed'
        assert capture.processing_attempts == 1
        assert capture.processing_started_at is None
        assert capture.processing_token is None
        assert capture.processing_error is None


def test_valid_processing_lease_prevents_claim_and_expired_lease_allows_claim(
    client, app, resident_auth, monkeypatch,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201
    monkeypatch.setattr(
        jobs,
        'load_hook',
        lambda key: (lambda path: {'category_id': 3, 'confidence': 0.8})
        if key == 'AI_CLASSIFIER' else None,
    )

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = 'processing'
        capture.processing_started_at = datetime.now(timezone.utc)
        capture.processing_token = str(uuid.uuid4())
        capture.processing_attempts = 1
        db.session.commit()
        valid_outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert valid_outcome['skipped'].startswith('already')
        assert capture.processing_attempts == 1
        assert capture.processing_token

        capture.processing_started_at = datetime.now(timezone.utc) - timedelta(minutes=11)
        db.session.commit()
        expired_outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert expired_outcome == {'classifier': 'saved'}
        assert capture.processing_attempts == 2


def test_private_capture_ai_failure_never_creates_report(client, app, resident_auth, monkeypatch):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    def classify(photo_path):
        raise RuntimeError('capture model crashed')

    monkeypatch.setattr(jobs, 'load_hook', lambda key: classify if key == 'AI_CLASSIFIER' else None)

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        with pytest.raises(RuntimeError, match='capture model crashed'):
            jobs.process_new_capture(capture.id)
        db.session.expire_all()
        db.session.refresh(capture)
        assert capture.processing_status == 'failed'
        assert capture.processing_error == 'capture model crashed'
        assert capture.processing_started_at is None
        assert capture.processing_token is None
        assert capture.processed_at is not None
        assert Report.query.count() == 0
        assert ClassificationFeedback.query.count() == 0


def test_concurrent_private_capture_ai_only_one_worker_claims(
    client, app, resident_auth, monkeypatch,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    monkeypatch.setattr(
        jobs,
        'load_hook',
        lambda key: (lambda path: {'category_id': 3, 'confidence': 0.75})
        if key == 'AI_CLASSIFIER' else None,
    )

    with app.app_context():
        capture = CapturePhoto.query.filter_by(
            capture_uuid=created.json['capture_id']
        ).one()
        capture.processing_status = 'pending'
        capture.processing_attempts = 0
        capture.processing_error = None
        capture.processed_at = None
        capture.ai_category_id = None
        capture.ai_confidence = None
        capture.ai_class_name = None
        db.session.commit()
        capture_id = capture.id

    def process_in_thread(_):
        with app.app_context():
            return jobs.process_new_capture(capture_id)

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(process_in_thread, range(2)))

    with app.app_context():
        capture = db.session.get(CapturePhoto, capture_id)
        assert capture.processing_status == 'processed'
        assert capture.processing_attempts == 1
        assert capture.ai_category_id == 3

    assert sorted(str(outcome) for outcome in outcomes).count("{'classifier': 'saved'}") == 1


@pytest.mark.parametrize('worker_a_raises', [False, True])
def test_stale_worker_cannot_overwrite_reclaimed_capture(
    client, app, resident_auth, monkeypatch, worker_a_raises,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = 'pending'
        capture.processing_attempts = 0
        capture.processing_error = None
        capture.processing_started_at = None
        capture.processing_token = None
        capture.processed_at = None
        db.session.commit()
        capture_id = capture.id

    worker_a_started = threading.Event()
    worker_a_release = threading.Event()
    classify_lock = threading.Lock()
    classify_calls = {'count': 0}

    def classify_a(path):
        with classify_lock:
            classify_calls['count'] += 1
            call_number = classify_calls['count']
        if call_number == 1:
            worker_a_started.set()
            worker_a_release.wait(timeout=5)
            if worker_a_raises:
                raise RuntimeError('stale worker failure')
            return {'category_id': 2, 'confidence': 0.6}
        return {'category_id': 3, 'confidence': 0.9}

    monkeypatch.setattr(jobs, 'load_hook', lambda key: classify_a if key == 'AI_CLASSIFIER' else None)

    def worker_a():
        with app.app_context():
            return jobs.process_new_capture(capture_id)

    with ThreadPoolExecutor(max_workers=2) as pool:
        future_a = pool.submit(worker_a)
        assert worker_a_started.wait(timeout=5)

        with app.app_context():
            capture = db.session.get(CapturePhoto, capture_id)
            capture.processing_started_at = datetime.now(timezone.utc) - timedelta(minutes=11)
            db.session.commit()

        worker_b = list(pool.map(lambda _: jobs_process_in_app(app, jobs, capture_id), [0]))[0]

        worker_a_release.set()
        if worker_a_raises:
            with pytest.raises(RuntimeError, match='stale worker failure'):
                future_a.result(timeout=5)
        else:
            assert future_a.result(timeout=5) == {'skipped': 'processing lease lost'}

    assert worker_b == {'classifier': 'saved'}
    with app.app_context():
        capture = db.session.get(CapturePhoto, capture_id)
        assert capture.processing_status == 'processed'
        assert capture.ai_category_id == 3
        assert capture.ai_confidence == 0.9
        assert capture.processing_error is None


def test_missing_capture_classifier_is_observably_failed(
    client, app, resident_auth, monkeypatch,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    monkeypatch.setattr(jobs, 'load_hook', lambda key: None)

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert outcome == {'note': 'no AI functions configured'}
        assert capture.processing_status == 'failed'
        assert capture.processing_error == 'AI_CLASSIFIER is not configured'
        assert capture.processing_started_at is None
        assert capture.processing_token is None


def test_permanent_invalid_capture_classifier_result_is_processed(
    client, app, resident_auth, monkeypatch,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    monkeypatch.setattr(
        jobs,
        'load_hook',
        lambda key: (lambda path: {'category_id': 999, 'confidence': 0.75})
        if key == 'AI_CLASSIFIER' else None,
    )

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)
        assert outcome == {'classifier': 'ignored: out of range'}
        assert capture.processing_status == 'processed'
        assert capture.ai_category_id is None
        assert capture.ai_confidence is None
        assert capture.processing_started_at is None
        assert capture.processing_token is None
        assert ClassificationFeedback.query.count() == 0
        assert Report.query.count() == 0


def test_malformed_capture_classifier_clears_previous_ai_values(
    client, app, resident_auth, monkeypatch,
):
    from app import jobs

    created = upload(client, resident_auth)
    assert created.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = 'pending'
        capture.processing_attempts = 0
        capture.processing_error = None
        capture.processing_started_at = None
        capture.processing_token = None
        capture.processed_at = None
        capture.ai_category_id = 3
        capture.ai_confidence = 0.91
        capture.ai_class_name = 'old-class'
        db.session.commit()

        monkeypatch.setattr(
            jobs,
            'load_hook',
            lambda key: (lambda path: {'category_id': 3})
            if key == 'AI_CLASSIFIER' else None,
        )

        outcome = jobs.process_new_capture(capture.id)
        db.session.refresh(capture)

        assert outcome == {'classifier': 'ignored: unusable result'}
        assert capture.processing_status == 'processed'
        assert capture.ai_category_id is None
        assert capture.ai_confidence is None
        assert capture.ai_class_name is None
        assert capture.processing_started_at is None
        assert capture.processing_token is None
        assert capture.processing_error is None
        assert Report.query.count() == 0
        assert ClassificationFeedback.query.count() == 0


def test_redis_capture_enqueue_failure_is_not_synchronous(
    client, app, resident_auth, monkeypatch,
):
    from app.api import captures as captures_api

    app.config['QUEUE_MODE'] = 'redis'

    def queue_failure(*args, **kwargs):
        raise ConnectionError('Redis unavailable')

    def unexpected_sync(*args, **kwargs):
        raise AssertionError('Synchronous capture inference must not run')

    monkeypatch.setattr(captures_api, 'enqueue', queue_failure)
    monkeypatch.setattr(captures_api, 'process_new_capture', unexpected_sync)

    created = upload(client, resident_auth)
    assert created.status_code == 201

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        assert capture.processing_status == 'pending'


def test_process_captures_cli_recovers_persisted_pending_capture(
    client, app, resident_auth, monkeypatch,
):
    created = upload(client, resident_auth)
    assert created.status_code == 201

    from app import cli as cli_module

    calls = []
    monkeypatch.setattr(
        cli_module,
        'enqueue',
        lambda func, capture_id, **options: calls.append((func, capture_id, options)),
    )

    with app.app_context():
        capture = CapturePhoto.query.filter_by(capture_uuid=created.json['capture_id']).one()
        capture.processing_status = 'pending'
        db.session.commit()
        capture_id = capture.id

    result = app.test_cli_runner().invoke(args=['process-captures', '--all-pending'])
    assert result.exit_code == 0
    assert len(calls) == 1
    assert calls[0][0].__name__ == 'process_new_capture'
    assert calls[0][1] == capture_id
    assert calls[0][2]['job_id'].startswith(f'capture:{capture_id}:')


def test_process_captures_cli_all_pending_includes_only_recoverable(
    client, app, resident_auth, monkeypatch,
):
    created = [upload(client, resident_auth) for _ in range(4)]
    assert all(response.status_code == 201 for response in created)

    from app import cli as cli_module

    calls = []
    monkeypatch.setattr(
        cli_module,
        'enqueue',
        lambda func, capture_id, **options: calls.append((capture_id, options['job_id'])),
    )

    with app.app_context():
        captures = CapturePhoto.query.order_by(CapturePhoto.id).all()
        now = datetime.now(timezone.utc)
        captures[0].processing_status = 'pending'
        captures[1].processing_status = 'failed'
        captures[2].processing_status = 'processing'
        captures[2].processing_started_at = now - timedelta(minutes=11)
        captures[2].processing_token = str(uuid.uuid4())
        captures[3].processing_status = 'processing'
        captures[3].processing_started_at = now
        captures[3].processing_token = str(uuid.uuid4())
        db.session.commit()
        recoverable_ids = {captures[0].id, captures[1].id, captures[2].id}
        valid_id = captures[3].id

    result = app.test_cli_runner().invoke(args=['process-captures', '--all-pending'])
    assert result.exit_code == 0
    queued_ids = {capture_id for capture_id, _ in calls}
    assert queued_ids == recoverable_ids
    assert valid_id not in queued_ids
    assert all(job_id.startswith(f'capture:{capture_id}:') for capture_id, job_id in calls)


def test_capture_ownership_isolation(client, token_for, resident_auth):
    created = upload(client, resident_auth)
    other = {'Authorization': 'Bearer ' + token_for('resident')}
    response = client.get('/api/v1/captures/' + created.json['capture_id'], headers=other)
    assert response.status_code == 404
    assert response.json['error']['code'] == 'not_found'


def test_storage_failure_does_not_create_record(client, app, resident_auth, monkeypatch):
    from app import capture_service
    monkeypatch.setattr(
        capture_service,
        'save_photo',
        lambda *args, **kwargs: (_ for _ in ()).throw(OSError('storage down')),
    )
    response = upload(client, resident_auth)
    assert response.status_code == 500
    with app.app_context():
        assert CapturePhoto.query.count() == 0
        assert ReportDraft.query.count() == 0


def test_database_failure_cleans_up_uploaded_photo(client, app, resident_auth, monkeypatch):
    from app import capture_service
    real_commit = db.session.commit
    monkeypatch.setattr(db.session, 'commit', lambda: (_ for _ in ()).throw(RuntimeError('db down')))
    response = upload(client, resident_auth)
    monkeypatch.setattr(db.session, 'commit', real_commit)
    assert response.status_code == 500
    with app.app_context():
        assert CapturePhoto.query.count() == 0
        assert ReportDraft.query.count() == 0
        assert list(__import__('pathlib').Path(app.config['UPLOAD_FOLDER']).rglob('*.jpg')) == []


def test_capture_cleanup_failure_does_not_mask_database_exception(
    client, app, resident_auth, monkeypatch,
):
    from app import capture_service

    real_commit = db.session.commit
    monkeypatch.setattr(
        db.session,
        'commit',
        lambda: (_ for _ in ()).throw(RuntimeError('original database failure')),
    )
    monkeypatch.setattr(
        capture_service,
        'delete_photo',
        lambda path: (_ for _ in ()).throw(OSError('cleanup unavailable')),
    )

    response = upload(client, resident_auth)
    monkeypatch.setattr(db.session, 'commit', real_commit)

    assert response.status_code == 500
    assert response.json['error']['code'] == 'server_error'
