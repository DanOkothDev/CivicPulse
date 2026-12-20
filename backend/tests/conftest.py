import os
import uuid
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy.engine import make_url

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def configure_pytest_database_environment(env_file=None):
    """Load the dedicated test connection before importing application config."""
    settings = dotenv_values(env_file or BACKEND_ROOT / '.env')
    test_url = os.environ.get('CIVICPULSE_TEST_DATABASE_URL') or settings.get(
        'CIVICPULSE_TEST_DATABASE_URL'
    )
    test_database = os.environ.get('CIVICPULSE_TEST_DATABASE') or settings.get(
        'CIVICPULSE_TEST_DATABASE'
    )
    if not test_database:
        return False
    if test_url:
        try:
            resolved_test_url = make_url(test_url).set(database=test_database)
            test_url = resolved_test_url.render_as_string(hide_password=False)
        except Exception:
            return False
        # This override exists only in pytest's process. Normal app startup still
        # reads DATABASE_URL directly from its regular environment.
        os.environ['DATABASE_URL'] = test_url
    if test_database:
        os.environ['CIVICPULSE_TEST_DATABASE'] = test_database
    return bool(test_url and test_database)


PYTEST_DATABASE_CONFIGURED = configure_pytest_database_environment()

import pytest
from flask import jsonify
from geoalchemy2.elements import WKTElement
from sqlalchemy.engine import make_url
from werkzeug.security import generate_password_hash

from app import create_app
from app.auth_utils import roles_required
from app.config import Config
from app.extensions import db
from app.models import (
    Area,
    Category,
    CommunityInvitation,
    CapturePhoto,
    County,
    Department,
    QuarterlyAnalyticsBatch,
    Report,
    ReportDraft,
    User,
)

DOMAIN = '@test.civicpulse'


def resolve_test_database_uri(test_database, base_database_url, production_database_urls=()):
    """Validate and construct the effective disposable PostgreSQL test URL."""
    if not test_database or not test_database.strip():
        raise RuntimeError('Set CIVICPULSE_TEST_DATABASE to a dedicated disposable database; the test fixture recreates its schema.')
    try:
        base_url = make_url(base_database_url)
        target_url = base_url.set(database=test_database.strip())
        production_urls = [make_url(value) for value in production_database_urls if value]
    except Exception:
        raise RuntimeError('The test database configuration is invalid.') from None
    if target_url.get_backend_name() != 'postgresql' or not target_url.host or not target_url.database:
        raise RuntimeError('Backend tests require a PostgreSQL test database URL with a host and database name.')
    target_name = target_url.database.casefold()
    base_name = (base_url.database or '').casefold()
    target_endpoint = (target_url.host.casefold(), target_url.port or 5432)
    production_names = {url.database.casefold() for url in production_urls if url.database}
    production_endpoints = {
        (url.host.casefold(), url.port or 5432)
        for url in production_urls if url.host
    }
    name_parts = set(target_name.replace('-', '_').split('_'))
    if (target_name == base_name or target_name in production_names
            or target_endpoint in production_endpoints
            or target_name == 'civicpulse'
            or name_parts.intersection({'prod', 'production', 'dev', 'development'})
            or not name_parts.intersection({'test', 'testing', 'pytest', 'tmp'})):
        raise RuntimeError('CIVICPULSE_TEST_DATABASE must be distinct from development/production databases and have a disposable test name.')
    return target_url.render_as_string(hide_password=False)


@pytest.fixture
def app(tmp_path):
    test_database = os.environ.get('CIVICPULSE_TEST_DATABASE')
    if not test_database:
        raise RuntimeError(
            'Set CIVICPULSE_TEST_DATABASE to a dedicated disposable test database; '
            'the test fixture recreates its schema.'
        )
    base_test_url = (
        os.environ.get('CIVICPULSE_TEST_DATABASE_URL')
        or Config.SQLALCHEMY_DATABASE_URI
    )
    test_database_uri = resolve_test_database_uri(
        test_database, base_test_url,
        (os.environ.get('PRODUCTION_DATABASE_URL'),
         os.environ.get('CIVICPULSE_PRODUCTION_DATABASE_URL')),
    )

    app = create_app({
        'TESTING': True,
        'CIVICPULSE_ENV': 'test',
        'SQLALCHEMY_DATABASE_URI': test_database_uri,
        'UPLOAD_FOLDER': str(tmp_path),
        'STORAGE_BACKEND': 'local',
        'QUEUE_MODE': 'inline',
        'AI_CLASSIFIER': '',
        'AI_DUPLICATES': '',
        'HOTSPOT_REFRESH_MINUTES': 0
    })
    with app.app_context():
        db.drop_all()
        db.create_all()
        Area.ensure_default()
        Category.ensure_seed()
        County.ensure_seed()
        Department.ensure_seed()
        default_county = County.query.order_by(County.id).first()
        default_county.boundary = WKTElement(
            'MULTIPOLYGON(((9 9, 13 9, 13 13, 9 13, 9 9)), '
            '((36.7 -1.4, 36.9 -1.4, 36.9 -1.2, 36.7 -1.2, 36.7 -1.4)), '
            '((39 39, 42 39, 42 42, 39 42, 39 39)))',
            srid=4326,
        )
        db.session.commit()

    @app.get('/api/v1/_test/verifier-only')
    @roles_required('verifier', 'admin')
    def verifier_only():
        return jsonify(ok=True)

    yield app

    with app.app_context():
        ids = [
            u.id
            for u in User.query.filter(
                User.email.like('%' + DOMAIN)
            ).all()
        ]

        if ids:
            ReportDraft.query.filter(
                ReportDraft.resident_id.in_(ids)
            ).delete(synchronize_session=False)

            CapturePhoto.query.filter(
                CapturePhoto.resident_id.in_(ids)
            ).delete(synchronize_session=False)

            Report.query.filter(
                Report.created_by.in_(ids)
            ).delete(synchronize_session=False)

            CommunityInvitation.query.filter(
                CommunityInvitation.invited_by_id.in_(ids)
            ).delete(synchronize_session=False)

            QuarterlyAnalyticsBatch.query.delete(synchronize_session=False)

            User.query.filter(
                User.id.in_(ids)
            ).delete(synchronize_session=False)

        Area.query.delete(synchronize_session=False)
        db.session.commit()


@pytest.fixture
def client(app):
    return app.test_client()



@pytest.fixture
def make_user(app):
    """Create a user with any role directly in the database; returns (email, password)."""

    def _make(role='resident', county_id=None):
        email = f'{uuid.uuid4().hex[:10]}{DOMAIN}'

        with app.app_context():
            county = db.session.query(County).order_by(County.id).first()
            default_county_id = county_id

            if default_county_id is None and county is not None and role != 'admin':
                default_county_id = county.id

            department = (
                Department.query.filter_by(county_id=default_county_id)
                .order_by(Department.id)
                .first()
                if role == 'authority' and default_county_id is not None
                else None
            )

            db.session.add(
                User(
                    name='Test',
                    email=email,
                    role=role,
                    county_id=default_county_id,
                    department_id=department.id if department else None,
                    password_hash=generate_password_hash('password123')
                )
            )
            db.session.commit()

        return email, 'password123'

    return _make



@pytest.fixture
def token_for(client, make_user):
    def _token(role):
        email, pw = make_user(role)

        return client.post(
            '/api/v1/auth/login',
            json={'email': email, 'password': pw}
        ).json['token']

    return _token
