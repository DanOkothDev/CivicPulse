import smtplib

import pytest
from flask import Flask

from app.email_service import EmailDeliveryError, send_email_verification, send_password_reset_email, send_temporary_password


class FakeSMTP:
    def __init__(self, *args, **kwargs):
        self.args = args
        self.kwargs = kwargs
        self.sent = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def ehlo(self):
        pass

    def starttls(self, **kwargs):
        pass

    def login(self, username, password):
        self.credentials = username, password

    def send_message(self, message):
        self.sent.append(message)


@pytest.fixture
def smtp_app():
    app = Flask(__name__)
    app.config.update(
        SMTP_HOST='smtp.gmail.com', SMTP_PORT=587,
        SMTP_USERNAME='mailer@example.test', SMTP_PASSWORD='fake-secret',
        SMTP_FROM_EMAIL='mailer@example.test', SMTP_USE_SSL=False,
    )
    return app


def test_smtp_delivery_uses_starttls_and_auth(smtp_app, monkeypatch):
    clients = []

    def smtp_factory(*args, **kwargs):
        client = FakeSMTP(*args, **kwargs)
        clients.append(client)
        return client

    monkeypatch.setattr('app.email_service.smtplib.SMTP', smtp_factory)
    with smtp_app.app_context():
        send_temporary_password('person@example.test', 'Staff', 'verifier', 'Nairobi', 'one-time')
    smtp = clients[0]
    assert smtp.args == ('smtp.gmail.com', 587)
    assert smtp.credentials == ('mailer@example.test', 'fake-secret')
    assert 'one-time' in smtp.sent[0].get_content()


def test_password_reset_email_has_expiring_link_and_text_and_html(smtp_app, monkeypatch):
    clients = []
    monkeypatch.setattr('app.email_service.smtplib.SMTP', lambda *args, **kwargs: clients.append(FakeSMTP(*args, **kwargs)) or clients[-1])
    url = 'https://civicpulse.example/reset-password#token=opaque'
    with smtp_app.app_context():
        send_password_reset_email('person@example.test', 'Resident', url)
    message = clients[0].sent[0]
    assert 'Reset your CivicPulse password' in message['Subject']
    assert url in message.get_body(preferencelist=('plain',)).get_content()
    assert '15 minutes' in message.get_body(preferencelist=('html',)).get_content()
    assert url in message.get_body(preferencelist=('html',)).get_content()


def test_verification_email_uses_existing_smtp_configuration(smtp_app, monkeypatch):
    clients = []
    monkeypatch.setattr('app.email_service.smtplib.SMTP', lambda *args, **kwargs: clients.append(FakeSMTP(*args, **kwargs)) or clients[-1])
    url = 'https://civicpulse.example/verify-email#token=opaque'
    with smtp_app.app_context():
        send_email_verification('person@example.test', 'Resident', url)
    message = clients[0].sent[0]
    assert 'Verify your CivicPulse email address' in message['Subject']
    assert url in message.get_content()


def test_missing_smtp_configuration_fails_without_exposing_secrets(smtp_app):
    smtp_app.config.update(SMTP_HOST='', SMTP_FROM_EMAIL='', SMTP_PASSWORD='must-not-leak')
    with smtp_app.app_context(), pytest.raises(EmailDeliveryError) as error:
        send_temporary_password('person@example.test', 'Staff', 'verifier', 'Nairobi', 'pw')
    assert 'must-not-leak' not in str(error.value)


@pytest.mark.parametrize('failure', [
    smtplib.SMTPAuthenticationError(535, b'private auth response'),
    TimeoutError('private connection detail'),
])
def test_smtp_authentication_and_timeout_errors_are_sanitized(smtp_app, monkeypatch, failure):
    class BrokenSMTP(FakeSMTP):
        def login(self, *args):
            raise failure

        def ehlo(self):
            if isinstance(failure, TimeoutError):
                raise failure

    monkeypatch.setattr('app.email_service.smtplib.SMTP', BrokenSMTP)
    with smtp_app.app_context(), pytest.raises(EmailDeliveryError) as error:
        send_temporary_password('person@example.test', 'Staff', 'verifier', 'Nairobi', 'pw')
    assert 'private' not in str(error.value)
    assert 'fake-secret' not in str(error.value)
