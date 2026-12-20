"""Persistence helpers for resident camera captures."""
import math
import uuid
import logging
from datetime import datetime, timedelta, timezone

from azure.core.exceptions import ResourceNotFoundError
from sqlalchemy.exc import IntegrityError

from .errors import ApiError
from .extensions import db
from .models import CapturePhoto, ReportDraft
from .storage import delete_photo, photo_extension, read_photo, save_photo

logger = logging.getLogger(__name__)


def _cleanup_capture_photo(photo_path):
    """Best-effort cleanup that never masks the original capture exception."""
    try:
        delete_photo(photo_path)
    except Exception:
        logger.exception('Failed to clean up capture photo path=%s', photo_path)


def _number(value, field, minimum, maximum=None):
    if value in (None, ''):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ApiError('validation_error', f'{field} must be a number', 422, {field: 'Enter a valid number'})
    if not math.isfinite(number) or number < minimum or (maximum is not None and number > maximum):
        rule = f'{minimum} to {maximum}' if maximum is not None else f'at least {minimum}'
        raise ApiError('validation_error', f'{field} must be {rule}', 422, {field: f'Enter a value {rule}'})
    return number


def _timestamp(value):
    if not isinstance(value, str) or not value.strip():
        raise ApiError('validation_error', 'captured_at must be an ISO 8601 timestamp', 422,
                       {'captured_at': 'Enter an ISO 8601 timestamp'})
    try:
        parsed = datetime.fromisoformat(value.strip().replace('Z', '+00:00'))
    except ValueError:
        raise ApiError('validation_error', 'captured_at must be an ISO 8601 timestamp', 422,
                       {'captured_at': 'Enter an ISO 8601 timestamp'})
    # Treat a timezone-free device timestamp as UTC; otherwise retain its instant.
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def serialize_capture(capture):
    """Public capture representation; never return the private storage path."""
    return {
        'capture_id': capture.capture_uuid,
        'captured_at': capture.captured_at.isoformat(),
        'latitude': capture.latitude,
        'longitude': capture.longitude,
        'accuracy': capture.accuracy,
        'created_at': capture.created_at.isoformat(),
    }


def _ensure_capture_draft(capture):
    existing = ReportDraft.query.filter_by(capture_id=capture.id).first()
    if existing is not None:
        return existing

    capture_created_at = capture.created_at or datetime.now(timezone.utc)
    draft = ReportDraft(
        resident_id=capture.resident_id,
        capture_id=capture.id,
        status='reviewable',
        created_at=capture_created_at,
        expires_at=capture_created_at + timedelta(hours=48),
    )
    db.session.add(draft)
    return draft


def _integrity_constraint_name(exc):
    orig = getattr(exc, 'orig', None)
    diag = getattr(orig, 'diag', None)
    return getattr(diag, 'constraint_name', None)


def _recover_existing_capture_draft(capture):
    draft = ReportDraft.query.filter_by(capture_id=capture.id).first()
    if draft is not None:
        return draft
    draft = _ensure_capture_draft(capture)
    db.session.flush()
    db.session.commit()
    return draft


def create_capture(resident_id, form, photo):
    raw_uuid = form.get('capture_id')
    try:
        capture_uuid = str(uuid.UUID(raw_uuid))
    except (ValueError, TypeError, AttributeError):
        raise ApiError('validation_error', 'capture_id must be a UUID', 422,
                       {'capture_id': 'Enter a valid UUID'})

    captured_at = _timestamp(form.get('captured_at'))
    latitude = _number(form.get('latitude'), 'latitude', -90, 90)
    longitude = _number(form.get('longitude'), 'longitude', -180, 180)
    accuracy = _number(form.get('accuracy'), 'accuracy', 0)

    # The database constraint provides final integrity; this avoids saving files
    # for an invalid partial coordinate pair.
    if (latitude is None) != (longitude is None):
        raise ApiError('validation_error', 'Send both latitude and longitude, or neither', 422,
                       {'latitude': 'Coordinates must be provided together',
                        'longitude': 'Coordinates must be provided together'})

    if photo is None or not photo.filename:
        raise ApiError('validation_error', 'A photo is required', 422, {'photo': 'A photo is required'})
    extension = photo_extension(photo)
    if extension is None:
        raise ApiError('validation_error', 'Upload a JPEG or PNG image', 422,
                       {'photo': 'Upload a JPEG or PNG image'})

    existing = CapturePhoto.query.filter_by(resident_id=resident_id, capture_uuid=capture_uuid).first()
    if existing:
        try:
            _recover_existing_capture_draft(existing)
        except IntegrityError as exc:
            db.session.rollback()
            if _integrity_constraint_name(exc) == 'uq_report_draft_capture':
                existing_draft = ReportDraft.query.filter_by(capture_id=existing.id).first()
                if existing_draft is not None:
                    return existing, False
            raise
        except Exception:
            db.session.rollback()
            raise
        return existing, False

    photo_path = save_photo(photo, extension, namespace='captures')
    try:
        capture_created_at = datetime.now(timezone.utc)
        capture = CapturePhoto(
            resident_id=resident_id, capture_uuid=capture_uuid, photo_path=photo_path,
            captured_at=captured_at, latitude=latitude, longitude=longitude, accuracy=accuracy,
            created_at=capture_created_at,
        )
        db.session.add(capture)
        db.session.flush()
        db.session.add(ReportDraft(
            resident_id=resident_id,
            capture_id=capture.id,
            status='reviewable',
            created_at=capture_created_at,
            expires_at=capture_created_at + timedelta(hours=48),
        ))
        db.session.commit()
        return capture, True
    except IntegrityError as exc:
        db.session.rollback()
        # A concurrent request can win the resident/UUID unique constraint.
        existing = CapturePhoto.query.filter_by(resident_id=resident_id, capture_uuid=capture_uuid).first()
        if existing:
            constraint_name = _integrity_constraint_name(exc)
            if constraint_name not in {'uq_capture_resident_uuid', 'uq_report_draft_capture'}:
                _cleanup_capture_photo(photo_path)
                raise
            try:
                _recover_existing_capture_draft(existing)
            except IntegrityError as draft_exc:
                db.session.rollback()
                if _integrity_constraint_name(draft_exc) == 'uq_report_draft_capture':
                    existing_draft = ReportDraft.query.filter_by(capture_id=existing.id).first()
                    if existing_draft is not None:
                        _cleanup_capture_photo(photo_path)
                        return existing, False
                _cleanup_capture_photo(photo_path)
                raise
            _cleanup_capture_photo(photo_path)
            return existing, False
        _cleanup_capture_photo(photo_path)
        raise
    except Exception:
        db.session.rollback()
        _cleanup_capture_photo(photo_path)
        raise


def get_resident_capture(resident_id, capture_uuid):
    try:
        canonical_uuid = str(uuid.UUID(capture_uuid))
    except (ValueError, TypeError, AttributeError):
        raise ApiError('validation_error', 'capture_id must be a UUID', 422,
                       {'capture_id': 'Enter a valid UUID'})
    capture = CapturePhoto.query.filter_by(
        resident_id=resident_id, capture_uuid=canonical_uuid,
    ).first()
    if capture is None:
        raise ApiError('not_found', 'Capture not found', 404)
    return capture


def get_resident_capture_photo(resident_id, capture_uuid):
    capture = get_resident_capture(resident_id, capture_uuid)

    if not capture.photo_path.startswith('captures/'):
        raise ApiError('not_found', 'Capture photo not found', 404)

    try:
        content, content_type = read_photo(capture.photo_path)
    except (FileNotFoundError, ResourceNotFoundError):
        raise ApiError('not_found', 'Capture photo not found', 404)

    if content.startswith(b'\xff\xd8\xff'):
        detected_type = 'image/jpeg'
    elif content.startswith(b'\x89PNG\r\n\x1a\n'):
        detected_type = 'image/png'
    else:
        raise ApiError('server_error', 'Capture photo content type unavailable.', 500)

    if content_type not in ('image/jpeg', 'image/png'):
        raise ApiError('server_error', 'Capture photo content type unavailable.', 500)
    if detected_type != content_type:
        raise ApiError('server_error', 'Capture photo content type unavailable.', 500)

    return content, detected_type
