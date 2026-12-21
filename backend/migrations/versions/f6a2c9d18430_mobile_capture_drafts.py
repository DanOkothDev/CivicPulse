"""Add retained captures and private report drafts."""
from alembic import op
import sqlalchemy as sa

revision = 'f6a2c9d18430'
down_revision = ('e1b4a930c721', 'f49e21a8c630')
branch_labels = None
depends_on = None


def upgrade():
    op.create_unique_constraint('uq_reports_id_creator', 'reports', ['id', 'created_by'])
    op.create_table(
        'capture_photos',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('resident_id', sa.Integer(), nullable=False),
        sa.Column('capture_uuid', sa.String(36), nullable=False),
        sa.Column('photo_path', sa.String(255), nullable=False),
        sa.Column('captured_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('latitude', sa.Float()), sa.Column('longitude', sa.Float()), sa.Column('accuracy', sa.Float()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('processing_status', sa.String(20), nullable=False, server_default='pending'),
        sa.Column('processing_attempts', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('processing_error', sa.String(500)),
        sa.Column('processing_started_at', sa.DateTime(timezone=True)),
        sa.Column('processing_token', sa.String(36)),
        sa.Column('processed_at', sa.DateTime(timezone=True)),
        sa.Column('ai_category_id', sa.Integer()),
        sa.Column('ai_class_name', sa.String(100)),
        sa.Column('ai_confidence', sa.Float()),
        sa.ForeignKeyConstraint(['resident_id'], ['users.id'], name='fk_capture_resident', ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['ai_category_id'], ['categories.id'], name='fk_capture_ai_category'),
        sa.UniqueConstraint('resident_id', 'capture_uuid', name='uq_capture_resident_uuid'),
        sa.UniqueConstraint('photo_path', name='uq_capture_photo_path'),
        sa.UniqueConstraint('id', 'resident_id', name='uq_capture_id_resident'),
        sa.CheckConstraint('(latitude IS NULL OR latitude BETWEEN -90 AND 90) AND (longitude IS NULL OR longitude BETWEEN -180 AND 180)', name='ck_capture_coordinates'),
        sa.CheckConstraint('accuracy IS NULL OR accuracy >= 0', name='ck_capture_accuracy_nonnegative'),
        sa.CheckConstraint('processing_attempts >= 0', name='ck_capture_attempts_nonnegative'),
        sa.CheckConstraint('ai_confidence IS NULL OR ai_confidence BETWEEN 0 AND 1', name='ck_capture_ai_confidence'),
        sa.CheckConstraint("processing_status IN ('pending', 'processing', 'processed', 'failed')", name='ck_capture_processing_status'),
    )
    op.create_index('ix_capture_processing', 'capture_photos', ['processing_status', 'created_at'])
    op.create_table(
        'report_drafts',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('resident_id', sa.Integer(), nullable=False),
        sa.Column('capture_id', sa.Integer(), nullable=False),
        sa.Column('category_id', sa.Integer()),
        sa.Column('description', sa.String(500)),
        sa.Column('address', sa.String(255)),
        sa.Column('landmark', sa.String(120)),
        sa.Column('status', sa.String(20), nullable=False, server_default='reviewable'),
        sa.Column('report_id', sa.Integer()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['resident_id'], ['users.id'], name='fk_report_draft_resident', ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['capture_id', 'resident_id'], ['capture_photos.id', 'capture_photos.resident_id'], name='fk_report_draft_capture_resident', ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['report_id', 'resident_id'], ['reports.id', 'reports.created_by'], name='fk_report_draft_report_resident', ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['category_id'], ['categories.id'], name='fk_report_draft_category'),
        sa.UniqueConstraint('capture_id', name='uq_report_draft_capture'),
        sa.UniqueConstraint('report_id', name='uq_report_draft_report'),
        sa.CheckConstraint("status IN ('reviewable', 'expired', 'submitted')", name='ck_report_drafts_status'),
        sa.CheckConstraint("(status IN ('reviewable', 'expired') AND report_id IS NULL) OR (status = 'submitted' AND report_id IS NOT NULL)", name='ck_report_drafts_report_state'),
    )
    op.create_index('ix_report_drafts_resident_expiry', 'report_drafts', ['resident_id', 'status', 'expires_at'])


def downgrade():
    op.drop_index('ix_report_drafts_resident_expiry', table_name='report_drafts')
    op.drop_table('report_drafts')
    op.drop_index('ix_capture_processing', table_name='capture_photos')
    op.drop_table('capture_photos')
    op.drop_constraint('uq_reports_id_creator', 'reports', type_='unique')
