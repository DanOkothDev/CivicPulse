from datetime import datetime, timezone

from geoalchemy2 import Geography, Geometry
from sqlalchemy import inspect
from geoalchemy2.elements import WKTElement
from sqlalchemy import cast, func

from .constants import ROLES, STATUSES
from .extensions import db


def now():
    return datetime.now(timezone.utc)


def _in(values):
    return ', '.join(f"'{v}'" for v in values)


class County(db.Model):
    __tablename__ = 'counties'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False, unique=True)
    code = db.Column(db.String(20), nullable=False, unique=True)
    boundary = db.Column(Geography('GEOMETRY', srid=4326), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)

    areas = db.relationship('Area', back_populates='county')
    users = db.relationship('User', back_populates='county')
    reports = db.relationship('Report', back_populates='county')
    departments = db.relationship('Department', back_populates='county')
    community_publications = db.relationship('CommunityPublication', back_populates='county')
    community_groups = db.relationship('CommunityGroup', back_populates='county')

    @staticmethod
    def ensure_seed():
        if not inspect(db.engine).has_table('counties'):
            return
        from .constants import KENYA_COUNTIES

        existing = {row.code: row for row in County.query.all()}
        for index, name in enumerate(KENYA_COUNTIES):
            code = name.lower().replace(' & ', '-').replace(' ', '-').replace("'", '')
            county = existing.get(code)
            if county is None:
                county = County(name=name, code=code)
                db.session.add(county)
                existing[code] = county
        db.session.commit()

    @staticmethod
    def resolve_for_point(lat, lon):
        if lat is None or lon is None:
            return None
        point = WKTElement(f'POINT({lon} {lat})', srid=4326)
        return (
            County.query.filter(County.boundary.isnot(None))
            .filter(func.ST_Covers(cast(County.boundary, Geometry), cast(point, Geometry)))
            .order_by(func.ST_Area(cast(County.boundary, Geometry)).asc())
            .first()
        )


class Area(db.Model):
    __tablename__ = 'areas'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False, unique=True)
    boundary = db.Column(Geography('POLYGON', srid=4326), nullable=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='SET NULL'))

    county = db.relationship('County', back_populates='areas')

    @staticmethod
    def ensure_default():
        if not inspect(db.engine).has_table('areas'):
            return
        if not Area.query.first():
            db.session.add(Area(name='Default area'))
        db.session.commit()


class Category(db.Model):
    __tablename__ = 'categories'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(60), nullable=False, unique=True)
    icon = db.Column(db.String(40))

    @staticmethod
    def ensure_seed():
        if not inspect(db.engine).has_table('categories'):
            return
        from .constants import DEFAULT_CATEGORIES

        for name, icon in DEFAULT_CATEGORIES:
            if not Category.query.filter_by(name=name).first():
                db.session.add(Category(name=name, icon=icon))
        db.session.commit()


class Department(db.Model):
    __tablename__ = 'departments'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    name = db.Column(db.String(120), nullable=False)
    code = db.Column(db.String(60), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)

    county = db.relationship('County', back_populates='departments')
    users = db.relationship('User', back_populates='department')
    reports = db.relationship('Report', back_populates='department')

    __table_args__ = (
        db.UniqueConstraint('county_id', 'name', name='uq_department_county_name'),
        db.UniqueConstraint('county_id', 'code', name='uq_department_county_code'),
        db.UniqueConstraint('id', 'county_id', name='uq_department_id_county'),
        db.Index(
            'uq_department_county_name_ci',
            'county_id',
            db.func.lower(name),
            unique=True,
        ),
        db.Index('ix_departments_county', 'county_id', 'name'),
    )

    @staticmethod
    def ensure_seed():
        if not inspect(db.engine).has_table('departments'):
            return
        from .constants import DEFAULT_DEPARTMENTS

        for county in County.query.order_by(County.id).all():
            if not Department.query.filter_by(county_id=county.id).first():
                for name in DEFAULT_DEPARTMENTS:
                    db.session.add(Department(county_id=county.id, name=name, code=name.lower().replace('&', 'and').replace(' ', '-')))
        db.session.commit()
        if inspect(db.engine).has_table('department_communities'):
            DepartmentCommunity.ensure_seed()


class User(db.Model):
    __tablename__ = 'users'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), nullable=False, unique=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default='resident')
    area_id = db.Column(db.Integer, db.ForeignKey('areas.id', ondelete='SET NULL'))
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='SET NULL'))
    department_id = db.Column(db.Integer, db.ForeignKey('departments.id', ondelete='SET NULL'))
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    email_verified = db.Column(db.Boolean, nullable=False, default=True, server_default='true')
    email_verified_at = db.Column(db.DateTime(timezone=True), nullable=True)
    must_change_password = db.Column(db.Boolean, nullable=False, default=False)
    temporary_password_email_status = db.Column(db.String(16), nullable=True)
    token_version = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    onboarding_completed = db.Column(db.Boolean, nullable=False, default=False)
    product_tour_enabled = db.Column(db.Boolean, nullable=False, default=True)
    feature_tips_enabled = db.Column(db.Boolean, nullable=False, default=True)
    onboarding_completed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    county = db.relationship('County', back_populates='users')
    department = db.relationship('Department', back_populates='users')
    password_reset_tokens = db.relationship('PasswordResetToken', back_populates='user', cascade='all, delete-orphan')
    community_publications = db.relationship(
        'CommunityPublication', back_populates='author', foreign_keys='CommunityPublication.author_id')
    community_comments = db.relationship('CommunityComment', back_populates='author')
    community_groups_created = db.relationship('CommunityGroup', back_populates='creator')
    community_group_memberships = db.relationship('CommunityGroupMembership', back_populates='user')
    community_reactions = db.relationship('CommunityReaction', back_populates='user')
    community_flags = db.relationship('CommunityContentFlag', back_populates='reporter')
    community_moderation_actions = db.relationship(
        'CommunityModerationAction', back_populates='actor', foreign_keys='CommunityModerationAction.actor_id')
    __table_args__ = (db.CheckConstraint(f'role IN ({_in(ROLES)})', name='ck_users_role'),)


class PasswordResetToken(db.Model):
    __tablename__ = 'password_reset_tokens'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    token_hash = db.Column(db.String(64), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    user = db.relationship('User', back_populates='password_reset_tokens')
    __table_args__ = (db.Index('ix_password_reset_tokens_user_open', 'user_id', 'used_at', 'expires_at'),)


class EmailVerificationToken(db.Model):
    __tablename__ = 'email_verification_tokens'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    token_hash = db.Column(db.String(64), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    user = db.relationship('User')
    __table_args__ = (db.Index('ix_email_verification_tokens_user_open', 'user_id', 'used_at', 'expires_at'),)


class Report(db.Model):
    __tablename__ = 'reports'
    id = db.Column(db.Integer, primary_key=True)
    category_id = db.Column(db.Integer, db.ForeignKey('categories.id'), nullable=False)
    description = db.Column(db.String(500))
    address = db.Column(db.String(255))
    landmark = db.Column(db.String(120))
    status = db.Column(db.String(20), nullable=False, default='reported')
    # Geography [a map-aware type that measures distances in real metres]; a GiST
    # index [a spatial search index] is created automatically so map queries stay fast.
    location = db.Column(Geography('POINT', srid=4326), nullable=False)
    area_id = db.Column(db.Integer, db.ForeignKey('areas.id', ondelete='SET NULL'))
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='SET NULL'))
    department_id = db.Column(db.Integer, db.ForeignKey('departments.id', ondelete='SET NULL'))
    photo_path = db.Column(db.String(255), nullable=False)
    created_by = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    # Optional key used by CivicAI retries; standard report submissions leave this NULL.
    civicai_request_id = db.Column(db.String(36), nullable=True)
    assigned_to = db.Column(db.Integer, db.ForeignKey('users.id'))
    due_date = db.Column(db.Date)
    # Duplicate handling: a duplicate points at its parent; the parent counts everyone.
    duplicate_of = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='SET NULL'))
    duplicate_score = db.Column(db.Float)
    report_count = db.Column(db.Integer, nullable=False, default=1)
    # AI suggestions (filled by the background worker).
    ai_category_id = db.Column(db.Integer, db.ForeignKey('categories.id'))
    ai_class_name = db.Column(db.String(100))
    ai_confidence = db.Column(db.Float)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    category = db.relationship('Category', foreign_keys=[category_id])
    ai_category = db.relationship('Category', foreign_keys=[ai_category_id])
    county = db.relationship('County', back_populates='reports')
    department = db.relationship('Department', back_populates='reports')
    classification_feedback = db.relationship(
        'ClassificationFeedback', back_populates='report', uselist=False
    )
    creator = db.relationship('User', foreign_keys=[created_by])
    assignee = db.relationship('User', foreign_keys=[assigned_to])
    events = db.relationship('StatusEvent', backref='report', order_by='StatusEvent.created_at',
                             cascade='all, delete-orphan')

    __table_args__ = (
        db.CheckConstraint(f'status IN ({_in(STATUSES)})', name='ck_reports_status'),
        db.Index('ix_reports_status_created', 'status', 'created_at'),
        db.Index('ix_reports_category', 'category_id'),
        db.Index('ix_reports_duplicate_of', 'duplicate_of'),
        db.Index('ix_reports_county_status', 'county_id', 'status', 'created_at'),
        db.Index('ix_reports_department', 'department_id'),
        db.UniqueConstraint('created_by', 'civicai_request_id', name='uq_report_civicai_request'),
        db.UniqueConstraint('id', 'created_by', name='uq_reports_id_creator'),
    )


class CapturePhoto(db.Model):
    __tablename__ = 'capture_photos'
    id = db.Column(db.Integer, primary_key=True)
    # Account deletion pseudonymizes the existing User row. RESTRICT also protects
    # retained captures if an administrative hard-delete is attempted.
    resident_id = db.Column(db.Integer, db.ForeignKey('users.id', name='fk_capture_resident', ondelete='RESTRICT'), nullable=False)
    capture_uuid = db.Column(db.String(36), nullable=False)
    photo_path = db.Column(db.String(255), nullable=False)
    captured_at = db.Column(db.DateTime(timezone=True), nullable=False)
    latitude = db.Column(db.Float)
    longitude = db.Column(db.Float)
    accuracy = db.Column(db.Float)
    created_at = db.Column(db.DateTime(timezone=True), default=now, server_default=func.now(), nullable=False)
    resident = db.relationship('User')
    draft = db.relationship('ReportDraft', back_populates='capture', uselist=False)
    processing_status = db.Column(db.String(20), nullable=False, default='pending', server_default='pending')
    processing_attempts = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    processing_error = db.Column(db.String(500))
    processing_started_at = db.Column(db.DateTime(timezone=True))
    processing_token = db.Column(db.String(36))
    processed_at = db.Column(db.DateTime(timezone=True))
    ai_category_id = db.Column(db.Integer, db.ForeignKey('categories.id', name='fk_capture_ai_category'))
    ai_class_name = db.Column(db.String(100))
    ai_confidence = db.Column(db.Float)
    __table_args__ = (
        db.UniqueConstraint('resident_id', 'capture_uuid', name='uq_capture_resident_uuid'),
        db.UniqueConstraint('photo_path', name='uq_capture_photo_path'),
        db.UniqueConstraint('id', 'resident_id', name='uq_capture_id_resident'),
        db.CheckConstraint('(latitude IS NULL OR latitude BETWEEN -90 AND 90) AND (longitude IS NULL OR longitude BETWEEN -180 AND 180)', name='ck_capture_coordinates'),
        db.CheckConstraint('accuracy IS NULL OR accuracy >= 0', name='ck_capture_accuracy_nonnegative'),
        db.CheckConstraint('processing_attempts >= 0', name='ck_capture_attempts_nonnegative'),
        db.CheckConstraint('ai_confidence IS NULL OR ai_confidence BETWEEN 0 AND 1', name='ck_capture_ai_confidence'),
        db.CheckConstraint("processing_status IN ('pending', 'processing', 'processed', 'failed')", name='ck_capture_processing_status'),
        db.Index('ix_capture_processing', 'processing_status', 'created_at'),
    )


class ReportDraft(db.Model):
    __tablename__ = 'report_drafts'
    id = db.Column(db.Integer, primary_key=True)
    resident_id = db.Column(db.Integer, db.ForeignKey('users.id', name='fk_report_draft_resident', ondelete='RESTRICT'), nullable=False)
    capture_id = db.Column(db.Integer, nullable=False)
    category_id = db.Column(db.Integer, db.ForeignKey('categories.id', name='fk_report_draft_category'))
    description = db.Column(db.String(500))
    address = db.Column(db.String(255))
    landmark = db.Column(db.String(120))
    status = db.Column(db.String(20), nullable=False, default='reviewable', server_default='reviewable')
    report_id = db.Column(db.Integer)
    created_at = db.Column(db.DateTime(timezone=True), default=now, server_default=func.now(), nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    resident = db.relationship('User', overlaps='draft')
    capture = db.relationship('CapturePhoto', back_populates='draft', foreign_keys=[capture_id])
    category = db.relationship('Category')
    report = db.relationship('Report', foreign_keys=[report_id])
    __table_args__ = (
        db.CheckConstraint("status IN ('reviewable', 'expired', 'submitted')", name='ck_report_drafts_status'),
        db.CheckConstraint("(status IN ('reviewable', 'expired') AND report_id IS NULL) OR (status = 'submitted' AND report_id IS NOT NULL)", name='ck_report_drafts_report_state'),
        db.ForeignKeyConstraint(['capture_id', 'resident_id'], ['capture_photos.id', 'capture_photos.resident_id'], name='fk_report_draft_capture_resident', ondelete='RESTRICT'),
        db.ForeignKeyConstraint(['report_id', 'resident_id'], ['reports.id', 'reports.created_by'], name='fk_report_draft_report_resident', ondelete='RESTRICT'),
        db.UniqueConstraint('capture_id', name='uq_report_draft_capture'),
        db.UniqueConstraint('report_id', name='uq_report_draft_report'),
        db.Index('ix_report_drafts_resident_expiry', 'resident_id', 'status', 'expires_at'),
    )


class ClassificationFeedback(db.Model):
    __tablename__ = 'classification_feedback'
    id = db.Column(db.Integer, primary_key=True)
    report_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'),
                          nullable=False)
    image_path = db.Column(db.String(255), nullable=False)
    predicted_class = db.Column(db.String(100), nullable=False)
    predicted_category_id = db.Column(db.Integer, db.ForeignKey('categories.id'))
    confidence = db.Column(db.Float, nullable=False)
    selected_category_id = db.Column(db.Integer, db.ForeignKey('categories.id'), nullable=False)
    accepted = db.Column(db.Boolean, nullable=False)
    submitted_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'))
    review_status = db.Column(db.String(20), nullable=False, default='pending')
    training_eligible = db.Column(db.Boolean, nullable=False, default=False)
    reviewed_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'))
    reviewed_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)

    report = db.relationship('Report', back_populates='classification_feedback')
    predicted_category = db.relationship('Category', foreign_keys=[predicted_category_id])
    selected_category = db.relationship('Category', foreign_keys=[selected_category_id])

    __table_args__ = (
        db.UniqueConstraint('report_id', name='uq_classification_feedback_report'),
        db.CheckConstraint("review_status IN ('pending', 'approved', 'rejected')",
                           name='ck_classification_feedback_review_status'),
        db.CheckConstraint('confidence >= 0 AND confidence <= 1',
                           name='ck_classification_feedback_confidence'),
        db.CheckConstraint(
            "NOT training_eligible OR review_status = 'approved'",
            name='ck_classification_feedback_training_approval',
        ),
        db.CheckConstraint(
            'NOT accepted OR (predicted_category_id IS NOT NULL AND '
            'selected_category_id = predicted_category_id)',
            name='ck_classification_feedback_accepted_category',
        ),
        db.Index('ix_classification_feedback_review', 'review_status', 'created_at'),
        db.Index('ix_classification_feedback_training', 'training_eligible', 'review_status'),
    )


class StatusEvent(db.Model):
    """One row per status change: the audit trail used for 'days to resolve'."""
    __tablename__ = 'status_events'
    id = db.Column(db.Integer, primary_key=True)
    report_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'), nullable=False)
    status = db.Column(db.String(20), nullable=False)
    changed_by = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    note = db.Column(db.String(500))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    __table_args__ = (
        db.CheckConstraint(f'status IN ({_in(STATUSES)})', name='ck_status_events_status'),
        db.Index('ix_status_events_report', 'report_id', 'created_at'),
    )


class Follow(db.Model):
    __tablename__ = 'follows'
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    report_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'), primary_key=True)


class Notification(db.Model):
    __tablename__ = 'notifications'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    report_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'), nullable=False)
    message = db.Column(db.String(255), nullable=False)
    read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    __table_args__ = (db.Index('ix_notifications_user', 'user_id', 'read', 'created_at'),)


class Hotspot(db.Model):
    """Output of the clustering job (Task 21); rebuilt each run."""
    __tablename__ = 'hotspots'
    id = db.Column(db.Integer, primary_key=True)
    center = db.Column(Geography('POINT', srid=4326), nullable=False)
    radius_m = db.Column(db.Float, nullable=False)
    report_count = db.Column(db.Integer, nullable=False)
    top_category_id = db.Column(db.Integer, db.ForeignKey('categories.id'))
    computed_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)


class QuarterlyAnalyticsBatch(db.Model):
    __tablename__ = 'quarterly_analytics_batches'
    id = db.Column(db.Integer, primary_key=True)
    period_start = db.Column(db.Date, nullable=False, unique=True)
    period_end = db.Column(db.Date, nullable=False)
    sent_by = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    sender = db.relationship('User')
    deliveries = db.relationship('QuarterlyAnalyticsDigest', back_populates='batch', cascade='all, delete-orphan')


class QuarterlyAnalyticsDigest(db.Model):
    __tablename__ = 'quarterly_analytics_digests'
    id = db.Column(db.Integer, primary_key=True)
    batch_id = db.Column(db.Integer, db.ForeignKey('quarterly_analytics_batches.id', ondelete='CASCADE'), nullable=False)
    recipient_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    recipient_county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='SET NULL'))
    snapshot = db.Column(db.JSON, nullable=False)
    batch = db.relationship('QuarterlyAnalyticsBatch', back_populates='deliveries')
    recipient = db.relationship('User')
    recipient_county = db.relationship('County')
    __table_args__ = (
        db.UniqueConstraint('batch_id', 'recipient_id', name='uq_quarterly_analytics_digest_recipient'),
        db.Index('ix_quarterly_analytics_recipient', 'recipient_id'),
    )


class DuplicateSuggestion(db.Model):
    """The AI's guesses that a report duplicates another one, with the reasons (Task 13 / 20).
    The verifier reads these, then merges or ignores them."""
    __tablename__ = 'duplicate_suggestions'
    id = db.Column(db.Integer, primary_key=True)
    report_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'), nullable=False)
    candidate_id = db.Column(db.Integer, db.ForeignKey('reports.id', ondelete='CASCADE'), nullable=False)
    score = db.Column(db.Float, nullable=False)
    reasons = db.Column(db.JSON)  # e.g. {"location": 0.8, "category": 1, "time": 0.96, "photo": null}
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    __table_args__ = (
        db.UniqueConstraint('report_id', 'candidate_id', name='uq_duplicate_suggestion'),
        db.CheckConstraint('score >= 0 AND score <= 1', name='ck_duplicate_score'),
        db.Index('ix_duplicate_suggestions_report', 'report_id', 'score'),
    )


class CommunityGroup(db.Model):
    """A discoverable group inside one county community."""
    __tablename__ = 'community_groups'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    creator_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    name = db.Column(db.String(120), nullable=False)
    description = db.Column(db.String(1000), nullable=False, default='')
    hidden_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    county = db.relationship('County', back_populates='community_groups')
    creator = db.relationship('User', back_populates='community_groups_created')
    memberships = db.relationship('CommunityGroupMembership', back_populates='group', cascade='all, delete-orphan')
    publications = db.relationship(
        'CommunityPublication', back_populates='group', overlaps='community_publications')

    __table_args__ = (
        db.UniqueConstraint('county_id', 'name', name='uq_community_group_county_name'),
        db.UniqueConstraint('id', 'county_id', name='uq_community_group_id_county'),
        db.Index('ix_community_groups_county_created', 'county_id', 'created_at', 'id'),
    )


class CommunityGroupMembership(db.Model):
    __tablename__ = 'community_group_memberships'
    id = db.Column(db.Integer, primary_key=True)
    group_id = db.Column(db.Integer, db.ForeignKey('community_groups.id', ondelete='CASCADE'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    role = db.Column(db.String(16), nullable=False, default='member')
    status = db.Column(db.String(16), nullable=False, default='active')
    joined_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    left_at = db.Column(db.DateTime(timezone=True))

    group = db.relationship('CommunityGroup', back_populates='memberships')
    user = db.relationship('User', back_populates='community_group_memberships')

    __table_args__ = (
        db.UniqueConstraint('group_id', 'user_id', name='uq_community_group_membership_user'),
        db.CheckConstraint("role IN ('member', 'moderator')", name='ck_community_group_membership_role'),
        db.CheckConstraint("status IN ('active', 'left')", name='ck_community_group_membership_status'),
        db.CheckConstraint("(status = 'active' AND left_at IS NULL) OR (status = 'left' AND left_at IS NOT NULL)",
                           name='ck_community_group_membership_left_at'),
        db.Index('ix_community_group_memberships_user_status', 'user_id', 'status', 'group_id'),
    )


class CommunityPublication(db.Model):
    """A resident-authored county post or claim, optionally scoped to a group."""
    __tablename__ = 'community_publications'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    # Keep group-scoped content private if its group still has publications; groups
    # cannot be deleted out from underneath their discussion history.
    group_id = db.Column(db.Integer)
    content_type = db.Column(db.String(12), nullable=False)
    title = db.Column(db.String(180))
    body = db.Column(db.Text, nullable=False)
    category_id = db.Column(db.Integer, db.ForeignKey('categories.id', ondelete='SET NULL'))
    area_id = db.Column(db.Integer, db.ForeignKey('areas.id', ondelete='SET NULL'))
    location = db.Column(Geography('POINT', srid=4326), nullable=True)
    hidden_at = db.Column(db.DateTime(timezone=True))
    deleted_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    county = db.relationship('County', back_populates='community_publications', overlaps='publications')
    author = db.relationship('User', back_populates='community_publications', foreign_keys=[author_id])
    group = db.relationship(
        'CommunityGroup', back_populates='publications', overlaps='community_publications,county')
    category = db.relationship('Category')
    area = db.relationship('Area')
    attachments = db.relationship('CommunityAttachment', back_populates='publication', cascade='all, delete-orphan')
    comments = db.relationship('CommunityComment', back_populates='publication', cascade='all, delete-orphan')
    reactions = db.relationship('CommunityReaction', back_populates='publication', cascade='all, delete-orphan')

    __table_args__ = (
        db.CheckConstraint("content_type IN ('post', 'claim')", name='ck_community_publication_type'),
        db.CheckConstraint("content_type != 'claim' OR (title IS NOT NULL AND category_id IS NOT NULL)",
                           name='ck_community_claim_required_fields'),
        db.ForeignKeyConstraint(['group_id', 'county_id'],
                                ['community_groups.id', 'community_groups.county_id'],
                                name='fk_community_publication_group_county'),
        db.UniqueConstraint('id', 'county_id', name='uq_community_publication_id_county'),
        db.Index('ix_community_publications_county_group_created', 'county_id', 'group_id', 'created_at', 'id'),
        db.Index('ix_community_publications_author_created', 'author_id', 'created_at'),
    )


class CommunityAttachment(db.Model):
    __tablename__ = 'community_attachments'
    id = db.Column(db.Integer, primary_key=True)
    publication_id = db.Column(db.Integer, db.ForeignKey('community_publications.id', ondelete='CASCADE'), nullable=False)
    uploaded_by_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    storage_key = db.Column(db.String(255), nullable=False, unique=True)
    original_name = db.Column(db.String(255), nullable=False)
    content_type = db.Column(db.String(32), nullable=False)
    size_bytes = db.Column(db.Integer, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)

    publication = db.relationship('CommunityPublication', back_populates='attachments')
    uploaded_by = db.relationship('User')

    __table_args__ = (
        db.CheckConstraint("content_type IN ('image/jpeg', 'image/png')", name='ck_community_attachment_content_type'),
        db.CheckConstraint('size_bytes > 0 AND size_bytes <= 5242880', name='ck_community_attachment_size'),
        db.Index('ix_community_attachments_publication', 'publication_id', 'id'),
    )


class CommunityComment(db.Model):
    __tablename__ = 'community_comments'
    id = db.Column(db.Integer, primary_key=True)
    publication_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    parent_comment_id = db.Column(db.Integer)
    body = db.Column(db.String(2000), nullable=False)
    hidden_at = db.Column(db.DateTime(timezone=True))
    deleted_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    publication = db.relationship(
        'CommunityPublication', back_populates='comments', foreign_keys=[publication_id],
        overlaps='parent,replies')
    author = db.relationship('User', back_populates='community_comments')
    parent = db.relationship(
        'CommunityComment', foreign_keys=[parent_comment_id], remote_side=[id],
        back_populates='replies', overlaps='publication,comments')
    replies = db.relationship('CommunityComment', back_populates='parent', overlaps='publication,comments')

    __table_args__ = (
        db.CheckConstraint('parent_comment_id IS NULL OR parent_comment_id != id',
                           name='ck_community_comment_not_own_parent'),
        db.ForeignKeyConstraint(['publication_id', 'county_id'],
                                ['community_publications.id', 'community_publications.county_id'],
                                name='fk_community_comment_publication_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['parent_comment_id', 'publication_id'],
                                ['community_comments.id', 'community_comments.publication_id'],
                                name='fk_community_comment_parent_same_publication', ondelete='CASCADE'),
        db.UniqueConstraint('id', 'county_id', name='uq_community_comment_id_county'),
        db.UniqueConstraint('id', 'publication_id', name='uq_community_comment_id_publication'),
        db.Index('ix_community_comments_publication_created', 'publication_id', 'created_at', 'id'),
        db.Index('ix_community_comments_parent', 'parent_comment_id', 'created_at'),
    )


class CommunityReaction(db.Model):
    __tablename__ = 'community_reactions'
    id = db.Column(db.Integer, primary_key=True)
    publication_id = db.Column(db.Integer, db.ForeignKey('community_publications.id', ondelete='CASCADE'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    reaction = db.Column(db.String(12), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    publication = db.relationship('CommunityPublication', back_populates='reactions')
    user = db.relationship('User', back_populates='community_reactions')

    __table_args__ = (
        db.UniqueConstraint('publication_id', 'user_id', name='uq_community_reaction_per_user'),
        db.CheckConstraint("reaction IN ('support', 'disagree')", name='ck_community_reaction_type'),
        db.Index('ix_community_reactions_publication', 'publication_id', 'reaction'),
    )


class CommunityContentFlag(db.Model):
    __tablename__ = 'community_content_flags'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    reporter_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    publication_id = db.Column(db.Integer)
    comment_id = db.Column(db.Integer)
    reason = db.Column(db.String(24), nullable=False)
    details = db.Column(db.String(1000))
    status = db.Column(db.String(16), nullable=False, default='open')
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)

    county = db.relationship('County')
    reporter = db.relationship('User', back_populates='community_flags')
    publication = db.relationship('CommunityPublication', foreign_keys=[publication_id], overlaps='county')
    comment = db.relationship('CommunityComment', foreign_keys=[comment_id], overlaps='county')
    actions = db.relationship(
        'CommunityModerationAction', back_populates='flag', cascade='all, delete-orphan',
        foreign_keys='CommunityModerationAction.flag_id',
    )

    __table_args__ = (
        db.CheckConstraint('(publication_id IS NOT NULL AND comment_id IS NULL) OR '
                           '(publication_id IS NULL AND comment_id IS NOT NULL)',
                           name='ck_community_flag_one_target'),
        db.CheckConstraint("reason IN ('misinformation', 'harassment', 'spam', 'other')",
                           name='ck_community_flag_reason'),
        db.CheckConstraint("status IN ('open', 'dismissed', 'actioned')", name='ck_community_flag_status'),
        db.UniqueConstraint('reporter_id', 'publication_id', name='uq_community_flag_reporter_publication'),
        db.UniqueConstraint('reporter_id', 'comment_id', name='uq_community_flag_reporter_comment'),
        db.ForeignKeyConstraint(['publication_id', 'county_id'],
                                ['community_publications.id', 'community_publications.county_id'],
                                name='fk_community_flag_publication_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['comment_id', 'county_id'],
                                ['community_comments.id', 'community_comments.county_id'],
                                name='fk_community_flag_comment_county', ondelete='CASCADE'),
        db.UniqueConstraint('id', 'county_id', name='uq_community_flag_id_county'),
        db.Index('ix_community_flags_county_status_created', 'county_id', 'status', 'created_at', 'id'),
    )


class CommunityModerationAction(db.Model):
    __tablename__ = 'community_moderation_actions'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    actor_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    flag_id = db.Column(db.Integer, db.ForeignKey('community_content_flags.id', ondelete='SET NULL'))
    publication_id = db.Column(db.Integer, db.ForeignKey('community_publications.id', ondelete='SET NULL'))
    comment_id = db.Column(db.Integer, db.ForeignKey('community_comments.id', ondelete='SET NULL'))
    group_id = db.Column(db.Integer, db.ForeignKey('community_groups.id', ondelete='SET NULL'))
    action = db.Column(db.String(28), nullable=False)
    reason = db.Column(db.String(1000))
    new_owner_id = db.Column(db.Integer, db.ForeignKey('users.id'))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)

    county = db.relationship('County')
    actor = db.relationship('User', back_populates='community_moderation_actions', foreign_keys=[actor_id])
    new_owner = db.relationship('User', foreign_keys=[new_owner_id])
    flag = db.relationship('CommunityContentFlag', back_populates='actions', foreign_keys=[flag_id], overlaps='county')
    publication = db.relationship('CommunityPublication', foreign_keys=[publication_id], overlaps='county')
    comment = db.relationship('CommunityComment', foreign_keys=[comment_id], overlaps='county')
    group = db.relationship('CommunityGroup', foreign_keys=[group_id], overlaps='county')

    __table_args__ = (
        db.CheckConstraint("action IN ('dismissed', 'hidden', 'restored', 'ownership_reassigned')",
                           name='ck_community_moderation_action'),
        db.CheckConstraint(
            "(action = 'ownership_reassigned' AND group_id IS NOT NULL AND new_owner_id IS NOT NULL) OR "
            "(action != 'ownership_reassigned' AND new_owner_id IS NULL)",
            name='ck_community_moderation_owner_action',
        ),
        db.ForeignKeyConstraint(['flag_id', 'county_id'],
                                ['community_content_flags.id', 'community_content_flags.county_id'],
                                name='fk_community_action_flag_county'),
        db.ForeignKeyConstraint(['publication_id', 'county_id'],
                                ['community_publications.id', 'community_publications.county_id'],
                                name='fk_community_action_publication_county'),
        db.ForeignKeyConstraint(['comment_id', 'county_id'],
                                ['community_comments.id', 'community_comments.county_id'],
                                name='fk_community_action_comment_county'),
        db.ForeignKeyConstraint(['group_id', 'county_id'],
                                ['community_groups.id', 'community_groups.county_id'],
                                name='fk_community_action_group_county'),
        db.Index('ix_community_moderation_actions_county_created', 'county_id', 'created_at', 'id'),
        db.Index('ix_community_moderation_actions_flag', 'flag_id', 'created_at'),
    )


# Official department Communities. The older resident-created group tables above
# are retained as legacy data; these tables are the active civic workflow.
class DepartmentCommunity(db.Model):
    __tablename__ = 'department_communities'
    id = db.Column(db.Integer, primary_key=True)
    department_id = db.Column(db.Integer, db.ForeignKey('departments.id', ondelete='CASCADE'), nullable=False, unique=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    archived_at = db.Column(db.DateTime(timezone=True))
    department = db.relationship('Department', foreign_keys=[department_id])
    county = db.relationship('County')
    memberships = db.relationship('DepartmentCommunityMembership', back_populates='community', cascade='all, delete-orphan')
    __table_args__ = (
        db.UniqueConstraint('id', 'county_id', name='uq_department_community_id_county'),
        db.UniqueConstraint('id', 'department_id', 'county_id', name='uq_department_community_department_county'),
        db.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_community_department_county'),
    )

    @staticmethod
    def ensure_seed():
        """Idempotently provision one official community for every department."""
        if not inspect(db.engine).has_table('department_communities'):
            return
        existing = {row.department_id for row in DepartmentCommunity.query.all()}
        for department in Department.query.order_by(Department.id).all():
            if department.id not in existing:
                db.session.add(DepartmentCommunity(department_id=department.id, county_id=department.county_id))
        db.session.commit()


class DepartmentCommunityMembership(db.Model):
    __tablename__ = 'department_community_memberships'
    id = db.Column(db.Integer, primary_key=True)
    community_id = db.Column(db.Integer, db.ForeignKey('department_communities.id', ondelete='CASCADE'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    joined_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    left_at = db.Column(db.DateTime(timezone=True))
    community = db.relationship('DepartmentCommunity', back_populates='memberships')
    user = db.relationship('User')
    __table_args__ = (
        db.UniqueConstraint('community_id', 'user_id', name='uq_department_community_member'),
    )


class CommunityPublicFeedback(db.Model):
    __tablename__ = 'community_public_feedback'
    id = db.Column(db.Integer, primary_key=True)
    community_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    department_id = db.Column(db.Integer, nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    category = db.Column(db.String(24), nullable=False)
    title = db.Column(db.String(180), nullable=False)
    body = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(32), nullable=False, default='submitted')
    assigned_verifier_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'))
    hidden_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)
    community = db.relationship('DepartmentCommunity')
    author = db.relationship('User', foreign_keys=[author_id])
    verifier = db.relationship('User', foreign_keys=[assigned_verifier_id])
    __table_args__ = (
        db.ForeignKeyConstraint(['community_id', 'department_id', 'county_id'], ['department_communities.id', 'department_communities.department_id', 'department_communities.county_id'], name='fk_public_feedback_community_department_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_public_feedback_department_county'),
        db.CheckConstraint("category IN ('complaint','suggestion','positive','general')", name='ck_public_feedback_category'),
        db.CheckConstraint("status IN ('submitted','under_review','awaiting_clarification','in_progress','resolved','rejected','closed')", name='ck_public_feedback_status'),
        db.UniqueConstraint('id', 'community_id', name='uq_public_feedback_id_community'),
        db.UniqueConstraint('id', 'county_id', name='uq_public_feedback_id_county'),
        db.Index('ix_public_feedback_department_status', 'department_id', 'status', 'created_at'),
    )


class CommunityPrivateFeedback(db.Model):
    __tablename__ = 'community_private_feedback'
    id = db.Column(db.Integer, primary_key=True)
    community_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    department_id = db.Column(db.Integer, nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    category = db.Column(db.String(24), nullable=False)
    title = db.Column(db.String(180), nullable=False)
    body = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(32), nullable=False, default='submitted')
    assigned_verifier_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'))
    hidden_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)
    community = db.relationship('DepartmentCommunity')
    author = db.relationship('User', foreign_keys=[author_id])
    verifier = db.relationship('User', foreign_keys=[assigned_verifier_id])
    __table_args__ = (
        db.ForeignKeyConstraint(['community_id', 'department_id', 'county_id'], ['department_communities.id', 'department_communities.department_id', 'department_communities.county_id'], name='fk_private_feedback_community_department_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_private_feedback_department_county'),
        db.CheckConstraint("category IN ('complaint','suggestion','positive','general')", name='ck_private_feedback_category'),
        db.CheckConstraint("status IN ('submitted','under_review','awaiting_clarification','in_progress','resolved','rejected','closed')", name='ck_private_feedback_status'),
        db.Index('ix_private_feedback_department_status', 'department_id', 'status', 'created_at'),
        db.Index('ix_private_feedback_author_created', 'author_id', 'created_at'),
    )


class CommunityFeedbackResponse(db.Model):
    __tablename__ = 'community_feedback_responses'
    id = db.Column(db.Integer, primary_key=True)
    public_feedback_id = db.Column(db.Integer)
    private_feedback_id = db.Column(db.Integer, db.ForeignKey('community_private_feedback.id', ondelete='CASCADE'))
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    body = db.Column(db.Text, nullable=False)
    is_official = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    public_feedback = db.relationship('CommunityPublicFeedback')
    private_feedback = db.relationship('CommunityPrivateFeedback')
    author = db.relationship('User')
    __table_args__ = (
        db.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_response_one_target'),
        db.ForeignKeyConstraint(['public_feedback_id'], ['community_public_feedback.id'], ondelete='CASCADE'),
        db.Index('ix_feedback_responses_public', 'public_feedback_id', 'created_at'),
        db.Index('ix_feedback_responses_private', 'private_feedback_id', 'created_at'),
    )


class CommunityFeedbackComment(db.Model):
    __tablename__ = 'community_feedback_comments'
    id = db.Column(db.Integer, primary_key=True)
    feedback_id = db.Column(db.Integer, nullable=False)
    community_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    body = db.Column(db.String(2000), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    deleted_at = db.Column(db.DateTime(timezone=True))
    hidden_at = db.Column(db.DateTime(timezone=True))
    author = db.relationship('User')
    __table_args__ = (
        db.ForeignKeyConstraint(['feedback_id', 'community_id'], ['community_public_feedback.id', 'community_public_feedback.community_id'], name='fk_feedback_comment_public_community', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['feedback_id', 'county_id'], ['community_public_feedback.id', 'community_public_feedback.county_id'], name='fk_feedback_comment_public_county', ondelete='CASCADE'),
        db.UniqueConstraint('id', 'county_id', name='uq_feedback_comment_id_county'),
        db.Index('ix_feedback_comments_feedback', 'feedback_id', 'created_at'),
    )


class CommunityFeedbackFollow(db.Model):
    __tablename__ = 'community_feedback_follows'
    id = db.Column(db.Integer, primary_key=True)
    feedback_id = db.Column(db.Integer, db.ForeignKey('community_public_feedback.id', ondelete='CASCADE'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    __table_args__ = (
        db.UniqueConstraint('feedback_id', 'user_id', name='uq_community_feedback_follow'),
        db.Index('ix_feedback_follows_user', 'user_id', 'feedback_id'),
    )


class CommunityFeedbackStatusEvent(db.Model):
    __tablename__ = 'community_feedback_status_events'
    id = db.Column(db.Integer, primary_key=True)
    public_feedback_id = db.Column(db.Integer, db.ForeignKey('community_public_feedback.id', ondelete='CASCADE'))
    private_feedback_id = db.Column(db.Integer, db.ForeignKey('community_private_feedback.id', ondelete='CASCADE'))
    actor_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    old_status = db.Column(db.String(32))
    new_status = db.Column(db.String(32), nullable=False)
    note = db.Column(db.String(2000))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    actor = db.relationship('User')
    __table_args__ = (
        db.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_status_one_target'),
        db.Index('ix_feedback_status_public', 'public_feedback_id', 'created_at'),
        db.Index('ix_feedback_status_private', 'private_feedback_id', 'created_at'),
    )


class CommunityFeedbackVerification(db.Model):
    __tablename__ = 'community_feedback_verifications'
    id = db.Column(db.Integer, primary_key=True)
    public_feedback_id = db.Column(db.Integer, db.ForeignKey('community_public_feedback.id', ondelete='CASCADE'))
    private_feedback_id = db.Column(db.Integer, db.ForeignKey('community_private_feedback.id', ondelete='CASCADE'))
    verifier_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    assigned_by_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    outcome = db.Column(db.String(24))
    notes = db.Column(db.String(2000))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    completed_at = db.Column(db.DateTime(timezone=True))
    verifier = db.relationship('User', foreign_keys=[verifier_id])
    assigned_by = db.relationship('User', foreign_keys=[assigned_by_id])
    __table_args__ = (
        db.CheckConstraint('(public_feedback_id IS NOT NULL AND private_feedback_id IS NULL) OR (public_feedback_id IS NULL AND private_feedback_id IS NOT NULL)', name='ck_feedback_verification_one_target'),
        db.CheckConstraint("outcome IS NULL OR outcome IN ('verified','not_verified','needs_clarification')", name='ck_feedback_verification_outcome'),
        db.UniqueConstraint('public_feedback_id', 'verifier_id', name='uq_public_feedback_verifier'),
        db.UniqueConstraint('private_feedback_id', 'verifier_id', name='uq_private_feedback_verifier'),
    )


class CommunityAnnouncement(db.Model):
    __tablename__ = 'community_announcements'
    id = db.Column(db.Integer, primary_key=True)
    community_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    department_id = db.Column(db.Integer, nullable=False)
    author_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    title = db.Column(db.String(180), nullable=False)
    body = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=now, onupdate=now, nullable=False)
    archived_at = db.Column(db.DateTime(timezone=True))
    author = db.relationship('User')
    __table_args__ = (
        db.ForeignKeyConstraint(['community_id', 'department_id', 'county_id'], ['department_communities.id', 'department_communities.department_id', 'department_communities.county_id'], name='fk_announcement_community_department_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_announcement_department_county'),
        db.Index('ix_community_announcements_feed', 'community_id', 'archived_at', 'created_at'),
    )


class CommunityInvitation(db.Model):
    __tablename__ = 'community_invitations'
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), nullable=False, index=True)
    name = db.Column(db.String(120), nullable=False)
    role = db.Column(db.String(20), nullable=False)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    department_id = db.Column(db.Integer)
    token_hash = db.Column(db.String(64), nullable=False, unique=True, index=True)
    invited_by_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    __table_args__ = (
        db.CheckConstraint("role IN ('resident','verifier','authority','admin')", name='ck_community_invitation_role'),
        db.CheckConstraint("(role = 'authority' AND department_id IS NOT NULL) OR (role != 'authority' AND department_id IS NULL)", name='ck_community_invitation_department_role'),
        db.ForeignKeyConstraint(['department_id', 'county_id'], ['departments.id', 'departments.county_id'], name='fk_community_invitation_department_county'),
        db.Index('ix_community_invitation_open', 'email', 'used_at', 'expires_at'),
    )


class DepartmentCommunityAudit(db.Model):
    __tablename__ = 'department_community_audits'
    id = db.Column(db.Integer, primary_key=True)
    community_id = db.Column(db.Integer, nullable=False)
    county_id = db.Column(db.Integer, nullable=False)
    actor_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    target_user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'))
    action = db.Column(db.String(32), nullable=False)
    details = db.Column(db.JSON)
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    actor = db.relationship('User', foreign_keys=[actor_id])
    target_user = db.relationship('User', foreign_keys=[target_user_id])
    __table_args__ = (
        db.ForeignKeyConstraint(['community_id', 'county_id'], ['department_communities.id', 'department_communities.county_id'], name='fk_department_community_audit_county', ondelete='CASCADE'),
        db.Index('ix_department_community_audit_scope', 'county_id', 'created_at'),
    )


class CommunityFeedbackModerationAction(db.Model):
    __tablename__ = 'community_feedback_moderation_actions'
    id = db.Column(db.Integer, primary_key=True)
    county_id = db.Column(db.Integer, db.ForeignKey('counties.id', ondelete='CASCADE'), nullable=False)
    public_feedback_id = db.Column(db.Integer)
    comment_id = db.Column(db.Integer)
    actor_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    action = db.Column(db.String(16), nullable=False)
    reason = db.Column(db.String(1000))
    created_at = db.Column(db.DateTime(timezone=True), default=now, nullable=False)
    actor = db.relationship('User')
    __table_args__ = (
        db.CheckConstraint('(public_feedback_id IS NOT NULL AND comment_id IS NULL) OR (public_feedback_id IS NULL AND comment_id IS NOT NULL)', name='ck_feedback_moderation_one_target'),
        db.CheckConstraint("action IN ('hidden','restored')", name='ck_feedback_moderation_action'),
        db.ForeignKeyConstraint(['public_feedback_id', 'county_id'], ['community_public_feedback.id', 'community_public_feedback.county_id'], name='fk_feedback_moderation_public_county', ondelete='CASCADE'),
        db.ForeignKeyConstraint(['comment_id', 'county_id'], ['community_feedback_comments.id', 'community_feedback_comments.county_id'], name='fk_feedback_moderation_comment_county', ondelete='CASCADE'),
        db.Index('ix_feedback_moderation_county_created', 'county_id', 'created_at'),
    )
