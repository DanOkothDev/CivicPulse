from io import BytesIO
import uuid

from flask import Blueprint, current_app, jsonify, request, send_file

from ..auth_utils import current_user, roles_required
from ..extensions import db
from ..capture_service import (
    create_capture,
    get_resident_capture_draft,
    get_resident_capture,
    get_resident_capture_photo,
    list_resident_capture_drafts,
    serialize_capture,
)
from ..models import Category, CapturePhoto
from ..jobqueue import enqueue
from ..jobs import process_new_capture

bp = Blueprint('captures', __name__)


@bp.post('/captures')
@roles_required('resident')
def upload_capture():
    capture, created = create_capture(
        current_user().id, request.form, request.files.get('photo'),
    )
    if created:
        try:
            enqueue(
                process_new_capture,
                capture.id,
                job_id=f'capture:{capture.id}:{uuid.uuid4().hex}',
            )
        except Exception:
            current_app.logger.exception(
                'Could not queue private capture processing for capture %s',
                capture.id,
            )
    return jsonify(serialize_capture(capture)), 201 if created else 200


@bp.get('/captures')
@roles_required('resident')
def list_captures():
    captures = CapturePhoto.query.filter_by(resident_id=current_user().id).order_by(
        CapturePhoto.created_at.desc(), CapturePhoto.id.desc(),
    ).all()
    return jsonify(items=[serialize_capture(capture) for capture in captures])


def _draft_json(draft):
    capture = draft.capture
    category = draft.category
    ai_category = (
        db.session.get(Category, capture.ai_category_id)
        if capture.ai_category_id is not None else None
    )
    return {
        'id': draft.id,
        'capture_id': capture.capture_uuid,
        'created_at': draft.created_at.isoformat(),
        'expires_at': draft.expires_at.isoformat(),
        'captured_at': capture.captured_at.isoformat(),
        'latitude': capture.latitude,
        'longitude': capture.longitude,
        'accuracy': capture.accuracy,
        'ai_category': (
            {'id': ai_category.id, 'name': ai_category.name}
            if ai_category else None
        ),
        'ai_class_name': capture.ai_class_name,
        'ai_confidence': capture.ai_confidence,
        'category': {'id': category.id, 'name': category.name} if category else None,
        'description': draft.description,
        'address': draft.address,
        'landmark': draft.landmark,
    }


@bp.get('/captures/drafts')
@roles_required('resident')
def list_capture_drafts():
    drafts = list_resident_capture_drafts(current_user().id)
    return jsonify(items=[_draft_json(draft) for draft in drafts])


@bp.get('/captures/drafts/<int:draft_id>')
@roles_required('resident')
def get_capture_draft(draft_id):
    draft = get_resident_capture_draft(current_user().id, draft_id)
    return jsonify(_draft_json(draft))


@bp.get('/captures/<capture_uuid>')
@roles_required('resident')
def get_capture(capture_uuid):
    capture = get_resident_capture(current_user().id, capture_uuid)
    return jsonify(serialize_capture(capture))


@bp.get('/captures/<capture_uuid>/photo')
@roles_required('resident')
def get_capture_photo(capture_uuid):
    content, content_type = get_resident_capture_photo(current_user().id, capture_uuid)
    response = send_file(
        BytesIO(content),
        mimetype=content_type,
        download_name=None,
    )
    response.headers['Cache-Control'] = 'private, no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response
