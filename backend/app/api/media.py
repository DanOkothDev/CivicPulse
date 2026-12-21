from flask import Blueprint, current_app, jsonify, send_file
from io import BytesIO

from ..extensions import db
from ..models import Report
from ..storage import read_photo, validate_photo_path
from azure.core.exceptions import ResourceNotFoundError

bp = Blueprint('media', __name__)


@bp.get('/uploads/<path:filename>')
def uploaded_file(filename):
    """Serves saved photos from local storage or Azure Blob Storage."""
    if filename == 'captures' or filename.startswith('captures/'):
        return jsonify({'error': 'Photo not found.'}), 404

    try:
        validate_photo_path(filename, allowed_namespaces=('reports',))
    except ValueError:
        try:
            validate_photo_path(filename, allowed_namespaces=('captures',))
        except ValueError:
            pass
        else:
            return jsonify({'error': 'Photo not found.'}), 404
        return jsonify({'error': 'Invalid photo path.'}), 400

    if db.session.query(Report.id).filter_by(photo_path=filename).first() is None:
        return jsonify({'error': 'Photo not found.'}), 404

    try:
        content, content_type = read_photo(filename)
    except (FileNotFoundError, ResourceNotFoundError):
        return jsonify({'error': 'Photo not found.'}), 404

    if not content_type:
        current_app.logger.error('Missing content type for photo: %s', filename)
        return jsonify({'error': 'Photo content type unavailable.'}), 500

    return send_file(
        BytesIO(content),
        mimetype=content_type,
        max_age=3600,
    )