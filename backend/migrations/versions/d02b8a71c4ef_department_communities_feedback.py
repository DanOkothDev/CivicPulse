"""Add official department communities, feedback channels and invitations.

Legacy resident-created groups and their content are intentionally preserved
in their existing tables. No historical group is assigned to a department.
"""
from alembic import op
import sqlalchemy as sa


revision = 'd02b8a71c4ef'
down_revision = 'f4a21c7d9b60'
branch_labels = None
depends_on = None


def upgrade():
    op.create_unique_constraint('uq_department_id_county', 'departments', ['id', 'county_id'])
    op.create_table(
        'department_communities',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('department_id', sa.Integer(), nullable=False, unique=True),
        sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('archived_at', sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.UniqueConstraint('id', 'county_id', name='uq_department_community_id_county'),
        sa.UniqueConstraint('id', 'department_id', 'county_id', name='uq_department_community_department_county'),
    )
    op.execute(sa.text("""INSERT INTO department_communities (department_id, county_id, created_at)
        SELECT id, county_id, CURRENT_TIMESTAMP FROM departments
        ON CONFLICT (department_id) DO NOTHING"""))
    op.create_table(
        'department_community_memberships',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('community_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('joined_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('left_at', sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(['community_id'], ['department_communities.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.UniqueConstraint('community_id', 'user_id', name='uq_department_community_member'),
        sa.Index('ix_community_membership_user', 'user_id', 'community_id'),
    )

    for table, target in (('community_public_feedback', 'public'), ('community_private_feedback', 'private')):
        op.create_table(
            table,
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('community_id', sa.Integer(), nullable=False),
            sa.Column('county_id', sa.Integer(), nullable=False),
            sa.Column('department_id', sa.Integer(), nullable=False),
            sa.Column('author_id', sa.Integer(), nullable=False),
            sa.Column('category', sa.String(24), nullable=False),
            sa.Column('title', sa.String(180), nullable=False),
            sa.Column('body', sa.Text(), nullable=False),
            sa.Column('status', sa.String(32), nullable=False, server_default='submitted'),
            sa.Column('assigned_verifier_id', sa.Integer()),
            sa.Column('hidden_at', sa.DateTime(timezone=True)),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['community_id', 'department_id', 'county_id'], ['department_communities.id', 'department_communities.department_id', 'department_communities.county_id'], name=f'fk_{target}_feedback_community_department_county', ondelete='CASCADE'),
            sa.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id']),
            sa.ForeignKeyConstraint(['author_id'], ['users.id']),
            sa.ForeignKeyConstraint(['assigned_verifier_id'], ['users.id'], ondelete='SET NULL'),
            sa.CheckConstraint("category IN ('complaint','suggestion','positive','general')", name=f'ck_{target}_feedback_category'),
            sa.CheckConstraint("status IN ('submitted','under_review','awaiting_clarification','in_progress','resolved','rejected','closed')", name=f'ck_{target}_feedback_status'),
        )
        if target == 'public':
            op.create_unique_constraint('uq_public_feedback_id_community', table, ['id', 'community_id'])
            op.create_unique_constraint('uq_public_feedback_id_county', table, ['id', 'county_id'])
        op.create_index(f'ix_{target}_feedback_dept_status', table, ['department_id', 'status', 'created_at'])
    op.create_index('ix_private_feedback_author_created', 'community_private_feedback', ['author_id', 'created_at'])

    op.create_table(
        'community_feedback_responses',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('public_feedback_id', sa.Integer()),
        sa.Column('private_feedback_id', sa.Integer()), sa.Column('author_id', sa.Integer(), nullable=False),
        sa.Column('body', sa.Text(), nullable=False), sa.Column('is_official', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['public_feedback_id'], ['community_public_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['private_feedback_id'], ['community_private_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['author_id'], ['users.id']),
        sa.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_response_one_target'),
    )
    op.create_table(
        'community_feedback_comments',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('feedback_id', sa.Integer(), nullable=False),
        sa.Column('community_id', sa.Integer(), nullable=False), sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('author_id', sa.Integer(), nullable=False), sa.Column('body', sa.String(2000), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False), sa.Column('deleted_at', sa.DateTime(timezone=True)),
        sa.Column('hidden_at', sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(['feedback_id', 'community_id'], ['community_public_feedback.id', 'community_public_feedback.community_id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['feedback_id', 'county_id'], ['community_public_feedback.id', 'community_public_feedback.county_id'], name='fk_feedback_comment_public_county', ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['author_id'], ['users.id']),
        sa.UniqueConstraint('id', 'county_id', name='uq_feedback_comment_id_county'),
        sa.Index('ix_feedback_comments_feedback', 'feedback_id', 'created_at'),
    )
    op.create_table(
        'community_feedback_moderation_actions',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('public_feedback_id', sa.Integer()), sa.Column('comment_id', sa.Integer()),
        sa.Column('actor_id', sa.Integer(), nullable=False), sa.Column('action', sa.String(16), nullable=False),
        sa.Column('reason', sa.String(1000)), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['public_feedback_id', 'county_id'], ['community_public_feedback.id', 'community_public_feedback.county_id'], name='fk_feedback_moderation_public_county', ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['comment_id', 'county_id'], ['community_feedback_comments.id', 'community_feedback_comments.county_id'], name='fk_feedback_moderation_comment_county', ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id']),
        sa.CheckConstraint('(public_feedback_id IS NOT NULL AND comment_id IS NULL) OR (public_feedback_id IS NULL AND comment_id IS NOT NULL)', name='ck_feedback_moderation_one_target'),
        sa.CheckConstraint("action IN ('hidden','restored')", name='ck_feedback_moderation_action'),
        sa.Index('ix_feedback_moderation_county_created', 'county_id', 'created_at'),
    )
    op.create_table(
        'community_feedback_follows',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('feedback_id', sa.Integer(), nullable=False), sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['feedback_id'], ['community_public_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.UniqueConstraint('feedback_id', 'user_id', name='uq_community_feedback_follow'),
        sa.Index('ix_feedback_follows_user', 'user_id', 'feedback_id'),
    )
    op.create_table(
        'community_feedback_status_events',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('public_feedback_id', sa.Integer()),
        sa.Column('private_feedback_id', sa.Integer()), sa.Column('actor_id', sa.Integer(), nullable=False),
        sa.Column('old_status', sa.String(32)), sa.Column('new_status', sa.String(32), nullable=False),
        sa.Column('note', sa.String(2000)), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['public_feedback_id'], ['community_public_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['private_feedback_id'], ['community_private_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id']),
        sa.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_status_one_target'),
    )
    op.create_table(
        'community_feedback_verifications',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('public_feedback_id', sa.Integer()),
        sa.Column('private_feedback_id', sa.Integer()), sa.Column('verifier_id', sa.Integer(), nullable=False),
        sa.Column('assigned_by_id', sa.Integer(), nullable=False), sa.Column('outcome', sa.String(24)),
        sa.Column('notes', sa.String(2000)), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(['public_feedback_id'], ['community_public_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['private_feedback_id'], ['community_private_feedback.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['verifier_id'], ['users.id']), sa.ForeignKeyConstraint(['assigned_by_id'], ['users.id']),
        sa.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_verification_one_target'),
        sa.CheckConstraint("outcome IS NULL OR outcome IN ('verified','not_verified','needs_clarification')", name='ck_feedback_verification_outcome'),
        sa.UniqueConstraint('public_feedback_id', 'verifier_id', name='uq_public_feedback_verifier'),
        sa.UniqueConstraint('private_feedback_id', 'verifier_id', name='uq_private_feedback_verifier'),
    )
    op.create_table(
        'community_announcements',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('community_id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False), sa.Column('department_id', sa.Integer(), nullable=False),
        sa.Column('author_id', sa.Integer(), nullable=False), sa.Column('title', sa.String(180), nullable=False),
        sa.Column('body', sa.Text(), nullable=False), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False), sa.Column('archived_at', sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(['community_id', 'department_id', 'county_id'], ['department_communities.id', 'department_communities.department_id', 'department_communities.county_id'], name='fk_announcement_community_department_county', ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id']),
        sa.ForeignKeyConstraint(['author_id'], ['users.id']),
        sa.Index('ix_community_announcements_feed', 'community_id', 'archived_at', 'created_at'),
    )
    op.create_table(
        'community_invitations',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('email', sa.String(255), nullable=False),
        sa.Column('name', sa.String(120), nullable=False), sa.Column('role', sa.String(20), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False), sa.Column('department_id', sa.Integer()),
        sa.Column('token_hash', sa.String(64), nullable=False, unique=True), sa.Column('invited_by_id', sa.Integer(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False), sa.Column('used_at', sa.DateTime(timezone=True)),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_community_invitation_department_county'),
        sa.ForeignKeyConstraint(['invited_by_id'], ['users.id']),
        sa.CheckConstraint("role IN ('resident','verifier','authority','admin')", name='ck_community_invitation_role'),
        sa.CheckConstraint("(role = 'authority' AND department_id IS NOT NULL) OR (role != 'authority' AND department_id IS NULL)", name='ck_community_invitation_department_role'),
        sa.Index('ix_community_invitation_open', 'email', 'used_at', 'expires_at'),
    )
    op.create_table(
        'department_community_audits',
        sa.Column('id', sa.Integer(), primary_key=True), sa.Column('community_id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False), sa.Column('actor_id', sa.Integer(), nullable=False),
        sa.Column('target_user_id', sa.Integer()), sa.Column('action', sa.String(32), nullable=False),
        sa.Column('details', sa.JSON()), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['community_id', 'county_id'], ['department_communities.id', 'department_communities.county_id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id']), sa.ForeignKeyConstraint(['target_user_id'], ['users.id'], ondelete='SET NULL'),
        sa.Index('ix_department_community_audit_scope', 'county_id', 'created_at'),
    )


def downgrade():
    for table in ('department_community_audits', 'community_invitations', 'community_announcements', 'community_feedback_verifications',
                  'community_feedback_status_events', 'community_feedback_follows', 'community_feedback_moderation_actions', 'community_feedback_comments', 'community_feedback_responses',
                  'community_private_feedback', 'community_public_feedback', 'department_community_memberships',
                  'department_communities'):
        op.drop_table(table)
    op.drop_constraint('uq_department_id_county', 'departments', type_='unique')
