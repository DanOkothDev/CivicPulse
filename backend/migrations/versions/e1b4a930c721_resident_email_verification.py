"""Add resident email verification state and one-time tokens.

Revision ID: e1b4a930c721
Revises: d02b8a71c4ef
Create Date: 2026-12-06
"""
from alembic import op
import sqlalchemy as sa


revision = 'e1b4a930c721'
down_revision = 'd02b8a71c4ef'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column(
        'email_verified', sa.Boolean(), nullable=False, server_default=sa.true(),
    ))
    op.add_column('users', sa.Column('email_verified_at', sa.DateTime(timezone=True), nullable=True))
    # Existing accounts predate verification, so preserve their access.
    op.execute('UPDATE users SET email_verified_at = created_at WHERE email_verified IS TRUE')
    op.create_table(
        'email_verification_tokens',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    )
    op.create_index('ix_email_verification_tokens_token_hash', 'email_verification_tokens', ['token_hash'], unique=True)
    op.create_index(
        'ix_email_verification_tokens_user_open', 'email_verification_tokens',
        ['user_id', 'used_at', 'expires_at'], unique=False,
    )


def downgrade():
    op.drop_index('ix_email_verification_tokens_user_open', table_name='email_verification_tokens')
    op.drop_index('ix_email_verification_tokens_token_hash', table_name='email_verification_tokens')
    op.drop_table('email_verification_tokens')
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('email_verified_at')
        batch_op.drop_column('email_verified')
