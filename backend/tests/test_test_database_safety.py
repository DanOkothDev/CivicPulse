import os
import subprocess
import sys

import pytest
from dotenv import dotenv_values
from sqlalchemy.engine import make_url

from conftest import (
    BACKEND_ROOT,
    Config,
    configure_pytest_database_environment,
    resolve_test_database_uri,
)


BASE_URL = 'postgresql+psycopg2://user:password@localhost:5432/development_db'


def test_test_database_url_uses_dedicated_database_name():
    result = resolve_test_database_uri('civicpulse_test', BASE_URL)
    assert result.endswith('/civicpulse_test')
    assert 'password' in result


def test_pytest_loader_automatically_loads_test_environment(tmp_path, monkeypatch):
    env_file = tmp_path / '.env'
    test_url = 'postgresql+psycopg2://test-user:test-password@test-host:5432/base_db'
    env_file.write_text(
        f'CIVICPULSE_TEST_DATABASE_URL={test_url}\n'
        'CIVICPULSE_TEST_DATABASE=civicpulse_camera_test\n',
        encoding='utf-8',
    )
    monkeypatch.delenv('DATABASE_URL', raising=False)
    monkeypatch.delenv('CIVICPULSE_TEST_DATABASE_URL', raising=False)
    monkeypatch.delenv('CIVICPULSE_TEST_DATABASE', raising=False)

    assert configure_pytest_database_environment(env_file)
    assert os.environ['DATABASE_URL'].endswith('/civicpulse_camera_test')
    assert 'test-user:test-password@test-host:5432' in os.environ['DATABASE_URL']
    assert os.environ['CIVICPULSE_TEST_DATABASE'] == 'civicpulse_camera_test'


def test_pytest_config_and_fixture_select_dedicated_test_database():
    base_url = make_url(Config.SQLALCHEMY_DATABASE_URI)
    configured_test_url = make_url(
        dotenv_values(BACKEND_ROOT / '.env')['CIVICPULSE_TEST_DATABASE_URL']
    )
    test_name = os.environ.get('CIVICPULSE_TEST_DATABASE', 'civicpulse_camera_test')
    effective_url = make_url(resolve_test_database_uri(
        test_name, dotenv_values(BACKEND_ROOT / '.env')['CIVICPULSE_TEST_DATABASE_URL'],
    ))
    assert base_url.database == 'civicpulse_camera_test'
    assert base_url.username == configured_test_url.username
    assert base_url.host == configured_test_url.host
    assert effective_url.database == 'civicpulse_camera_test'


def test_normal_application_config_uses_database_url_without_pytest_loader():
    environment = os.environ.copy()
    environment['DATABASE_URL'] = 'postgresql+psycopg2://app:placeholder@normal-host:5432/normal_app_db'
    environment.pop('CIVICPULSE_TEST_DATABASE_URL', None)
    environment.pop('CIVICPULSE_TEST_DATABASE', None)
    result = subprocess.run(
        [sys.executable, '-c',
         'from app.config import Config; from sqlalchemy.engine import make_url; '
         'print(make_url(Config.SQLALCHEMY_DATABASE_URI).database)'],
        cwd=BACKEND_ROOT,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0
    assert result.stdout.strip() == 'normal_app_db'


@pytest.mark.parametrize('name', [
    'development_db', 'civicpulse', 'civicpulse_dev', 'civicpulse_production',
])
def test_rejects_configured_or_clearly_unsafe_database_names(name):
    with pytest.raises(RuntimeError, match='distinct from development/production'):
        resolve_test_database_uri(name, BASE_URL, ('postgresql://u:p@prod-host:5432/civicpulse_production',))


def test_rejects_database_name_configured_as_production():
    with pytest.raises(RuntimeError, match='distinct from development/production'):
        resolve_test_database_uri(
            'live_reporting', BASE_URL,
            ('postgresql://user:password@prod-host:5432/live_reporting',),
        )


def test_rejects_different_database_on_configured_production_endpoint():
    with pytest.raises(RuntimeError, match='distinct from development/production'):
        resolve_test_database_uri(
            'civicpulse_test',
            'postgresql+psycopg2://test-user:test-password@prod-host:5432/base_db',
            ('postgresql+psycopg2://prod-user:prod-password@prod-host:5432/live_reporting',),
        )


def test_accepts_disposable_database_on_separate_test_endpoint():
    result = resolve_test_database_uri(
        'civicpulse_test',
        'postgresql+psycopg2://test-user:test-password@test-db:5433/base_db',
        ('postgresql+psycopg2://prod-user:prod-password@prod-host:5432/live_reporting',),
    )
    assert result.endswith('@test-db:5433/civicpulse_test')


def test_rejects_non_postgresql_base_url():
    with pytest.raises(RuntimeError, match='require a PostgreSQL'):
        resolve_test_database_uri('civicpulse_test', 'sqlite:///development.db')
