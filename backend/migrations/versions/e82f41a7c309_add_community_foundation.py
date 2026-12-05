"""Add county community foundation models.

Revision ID: e82f41a7c309
Revises: c14f8b2e90a1
Create Date: 2026-11-26
"""
from alembic import op
import geoalchemy2
import sqlalchemy as sa


revision = 'e82f41a7c309'
down_revision = 'c14f8b2e90a1'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'community_groups',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('creator_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=120), nullable=False),
        sa.Column('description', sa.String(length=1000), nullable=False),
        sa.Column('hidden_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['creator_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('county_id', 'name', name='uq_community_group_county_name'),
        sa.UniqueConstraint('id', 'county_id', name='uq_community_group_id_county'),
    )
    op.create_index('ix_community_groups_county_created', 'community_groups',
                    ['county_id', 'created_at', 'id'], unique=False)

    op.create_table(
        'community_group_memberships',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('group_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('role', sa.String(length=16), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('joined_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('left_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("role IN ('member', 'moderator')", name='ck_community_group_membership_role'),
        sa.CheckConstraint("status IN ('active', 'left')", name='ck_community_group_membership_status'),
        sa.CheckConstraint("(status = 'active' AND left_at IS NULL) OR "
                           "(status = 'left' AND left_at IS NOT NULL)",
                           name='ck_community_group_membership_left_at'),
        sa.ForeignKeyConstraint(['group_id'], ['community_groups.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('group_id', 'user_id', name='uq_community_group_membership_user'),
    )
    op.create_index('ix_community_group_memberships_user_status', 'community_group_memberships',
                    ['user_id', 'status', 'group_id'], unique=False)

    op.create_table(
        'community_publications',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('author_id', sa.Integer(), nullable=False),
        sa.Column('group_id', sa.Integer(), nullable=True),
        sa.Column('content_type', sa.String(length=12), nullable=False),
        sa.Column('title', sa.String(length=180), nullable=True),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('category_id', sa.Integer(), nullable=True),
        sa.Column('area_id', sa.Integer(), nullable=True),
        sa.Column('location', geoalchemy2.types.Geography(geometry_type='POINT', srid=4326,
                                                          from_text='ST_GeogFromText', name='geography'),
                  nullable=True),
        sa.Column('hidden_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("content_type IN ('post', 'claim')", name='ck_community_publication_type'),
        sa.CheckConstraint("content_type != 'claim' OR (title IS NOT NULL AND category_id IS NOT NULL)",
                           name='ck_community_claim_required_fields'),
        sa.ForeignKeyConstraint(['area_id'], ['areas.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['author_id'], ['users.id']),
        sa.ForeignKeyConstraint(['category_id'], ['categories.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['group_id', 'county_id'],
                                ['community_groups.id', 'community_groups.county_id'],
                                name='fk_community_publication_group_county'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_community_publications_county_group_created', 'community_publications',
                    ['county_id', 'group_id', 'created_at', 'id'], unique=False)
    op.create_index('ix_community_publications_author_created', 'community_publications',
                    ['author_id', 'created_at'], unique=False)

    op.create_table(
        'community_attachments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('publication_id', sa.Integer(), nullable=False),
        sa.Column('uploaded_by_id', sa.Integer(), nullable=False),
        sa.Column('storage_key', sa.String(length=255), nullable=False),
        sa.Column('original_name', sa.String(length=255), nullable=False),
        sa.Column('content_type', sa.String(length=32), nullable=False),
        sa.Column('size_bytes', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("content_type IN ('image/jpeg', 'image/png')",
                           name='ck_community_attachment_content_type'),
        sa.CheckConstraint('size_bytes > 0 AND size_bytes <= 5242880', name='ck_community_attachment_size'),
        sa.ForeignKeyConstraint(['publication_id'], ['community_publications.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['uploaded_by_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('storage_key'),
    )
    op.create_index('ix_community_attachments_publication', 'community_attachments',
                    ['publication_id', 'id'], unique=False)

    op.create_table(
        'community_comments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('publication_id', sa.Integer(), nullable=False),
        sa.Column('author_id', sa.Integer(), nullable=False),
        sa.Column('parent_comment_id', sa.Integer(), nullable=True),
        sa.Column('body', sa.String(length=2000), nullable=False),
        sa.Column('hidden_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('parent_comment_id IS NULL OR parent_comment_id != id',
                           name='ck_community_comment_not_own_parent'),
        sa.ForeignKeyConstraint(['author_id'], ['users.id']),
        sa.ForeignKeyConstraint(['parent_comment_id'], ['community_comments.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['publication_id'], ['community_publications.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_community_comments_publication_created', 'community_comments',
                    ['publication_id', 'created_at', 'id'], unique=False)
    op.create_index('ix_community_comments_parent', 'community_comments',
                    ['parent_comment_id', 'created_at'], unique=False)

    op.create_table(
        'community_reactions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('publication_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('reaction', sa.String(length=12), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("reaction IN ('support', 'disagree')", name='ck_community_reaction_type'),
        sa.ForeignKeyConstraint(['publication_id'], ['community_publications.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('publication_id', 'user_id', name='uq_community_reaction_per_user'),
    )
    op.create_index('ix_community_reactions_publication', 'community_reactions',
                    ['publication_id', 'reaction'], unique=False)

    op.create_table(
        'community_content_flags',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('reporter_id', sa.Integer(), nullable=False),
        sa.Column('publication_id', sa.Integer(), nullable=True),
        sa.Column('comment_id', sa.Integer(), nullable=True),
        sa.Column('reason', sa.String(length=24), nullable=False),
        sa.Column('details', sa.String(length=1000), nullable=True),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('(publication_id IS NOT NULL AND comment_id IS NULL) OR '
                           '(publication_id IS NULL AND comment_id IS NOT NULL)',
                           name='ck_community_flag_one_target'),
        sa.CheckConstraint("reason IN ('misinformation', 'harassment', 'spam', 'other')",
                           name='ck_community_flag_reason'),
        sa.CheckConstraint("status IN ('open', 'dismissed', 'actioned')", name='ck_community_flag_status'),
        sa.ForeignKeyConstraint(['comment_id'], ['community_comments.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['publication_id'], ['community_publications.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['reporter_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('reporter_id', 'publication_id', name='uq_community_flag_reporter_publication'),
        sa.UniqueConstraint('reporter_id', 'comment_id', name='uq_community_flag_reporter_comment'),
    )
    op.create_index('ix_community_flags_county_status_created', 'community_content_flags',
                    ['county_id', 'status', 'created_at', 'id'], unique=False)

    op.create_table(
        'community_moderation_actions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('county_id', sa.Integer(), nullable=False),
        sa.Column('actor_id', sa.Integer(), nullable=False),
        sa.Column('flag_id', sa.Integer(), nullable=True),
        sa.Column('publication_id', sa.Integer(), nullable=True),
        sa.Column('comment_id', sa.Integer(), nullable=True),
        sa.Column('group_id', sa.Integer(), nullable=True),
        sa.Column('action', sa.String(length=28), nullable=False),
        sa.Column('reason', sa.String(length=1000), nullable=True),
        sa.Column('new_owner_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("action IN ('dismissed', 'hidden', 'restored', 'ownership_reassigned')",
                           name='ck_community_moderation_action'),
        sa.CheckConstraint("(action = 'ownership_reassigned' AND group_id IS NOT NULL AND new_owner_id IS NOT NULL) OR "
                           "(action != 'ownership_reassigned' AND new_owner_id IS NULL)",
                           name='ck_community_moderation_owner_action'),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id']),
        sa.ForeignKeyConstraint(['comment_id'], ['community_comments.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['county_id'], ['counties.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['flag_id'], ['community_content_flags.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['group_id'], ['community_groups.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['new_owner_id'], ['users.id']),
        sa.ForeignKeyConstraint(['publication_id'], ['community_publications.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_community_moderation_actions_county_created', 'community_moderation_actions',
                    ['county_id', 'created_at', 'id'], unique=False)
    op.create_index('ix_community_moderation_actions_flag', 'community_moderation_actions',
                    ['flag_id', 'created_at'], unique=False)


def downgrade():
    op.drop_index('ix_community_moderation_actions_flag', table_name='community_moderation_actions')
    op.drop_index('ix_community_moderation_actions_county_created', table_name='community_moderation_actions')
    op.drop_table('community_moderation_actions')
    op.drop_index('ix_community_flags_county_status_created', table_name='community_content_flags')
    op.drop_table('community_content_flags')
    op.drop_index('ix_community_reactions_publication', table_name='community_reactions')
    op.drop_table('community_reactions')
    op.drop_index('ix_community_comments_parent', table_name='community_comments')
    op.drop_index('ix_community_comments_publication_created', table_name='community_comments')
    op.drop_table('community_comments')
    op.drop_index('ix_community_attachments_publication', table_name='community_attachments')
    op.drop_table('community_attachments')
    op.drop_index('ix_community_publications_author_created', table_name='community_publications')
    op.drop_index('ix_community_publications_county_group_created', table_name='community_publications')
    op.drop_table('community_publications')
    op.drop_index('ix_community_group_memberships_user_status', table_name='community_group_memberships')
    op.drop_table('community_group_memberships')
    op.drop_index('ix_community_groups_county_created', table_name='community_groups')
    op.drop_table('community_groups')
