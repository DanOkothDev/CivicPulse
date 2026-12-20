from .analytics import bp as analytics_bp
from .auth import bp as auth_bp
from .classification_feedback import bp as classification_feedback_bp
from .community import bp as community_bp
from .captures import bp as captures_bp
from .department_community import bp as department_community_bp
from .civicai import bp as civicai_bp
from .counties import bp as counties_bp
from .duplicates import bp as duplicates_bp
from .health import bp as health_bp
from .hotspots import bp as hotspots_bp
from .media import bp as media_bp
from .prioritization import bp as prioritization_bp
from .notifications import bp as notifications_bp
from .quarterly_analytics import bp as quarterly_analytics_bp
from .reference import bp as reference_bp
from .reports import bp as reports_bp
from .users import bp as users_bp
from .workflow import bp as workflow_bp

API_PREFIX = '/api/v1'


def register_blueprints(app):
    for bp in (
        health_bp,
        reference_bp,
        counties_bp,
        auth_bp,
        reports_bp,
        captures_bp,
        community_bp,
        department_community_bp,
        classification_feedback_bp,
        civicai_bp,
        workflow_bp,
        users_bp,
        duplicates_bp,
        notifications_bp,
        analytics_bp,
        quarterly_analytics_bp,
        prioritization_bp,
        hotspots_bp,
    ):
        app.register_blueprint(bp, url_prefix=API_PREFIX)
    app.register_blueprint(media_bp)  # photos served outside /api/v1
