"""Enforce community resource and county consistency."""
from alembic import op
import sqlalchemy as sa


revision = 'f4a21c7d9b60'
down_revision = 'e82f41a7c309'
branch_labels = None
depends_on = None


def upgrade():
    # Composite targets allow a dependent row to prove that its county/resource
    # pair is valid, rather than relying on application-side checks.
    op.create_unique_constraint(
        'uq_community_publication_id_county', 'community_publications', ['id', 'county_id'],
    )

    op.add_column('community_comments', sa.Column('county_id', sa.Integer(), nullable=True))
    op.execute(sa.text(
        'UPDATE community_comments AS comment '
        'SET county_id = publication.county_id '
        'FROM community_publications AS publication '
        'WHERE publication.id = comment.publication_id'
    ))
    op.alter_column('community_comments', 'county_id', nullable=False)
    op.create_unique_constraint(
        'uq_community_comment_id_county', 'community_comments', ['id', 'county_id'],
    )
    op.create_unique_constraint(
        'uq_community_comment_id_publication', 'community_comments', ['id', 'publication_id'],
    )
    op.create_foreign_key(
        'fk_community_comment_publication_county', 'community_comments', 'community_publications',
        ['publication_id', 'county_id'], ['id', 'county_id'], ondelete='CASCADE',
    )
    op.create_foreign_key(
        'fk_community_comment_parent_same_publication', 'community_comments', 'community_comments',
        ['parent_comment_id', 'publication_id'], ['id', 'publication_id'], ondelete='CASCADE',
    )

    op.create_foreign_key(
        'fk_community_flag_publication_county', 'community_content_flags', 'community_publications',
        ['publication_id', 'county_id'], ['id', 'county_id'], ondelete='CASCADE',
    )
    op.create_foreign_key(
        'fk_community_flag_comment_county', 'community_content_flags', 'community_comments',
        ['comment_id', 'county_id'], ['id', 'county_id'], ondelete='CASCADE',
    )
    op.create_unique_constraint(
        'uq_community_flag_id_county', 'community_content_flags', ['id', 'county_id'],
    )

    op.create_foreign_key(
        'fk_community_action_flag_county', 'community_moderation_actions', 'community_content_flags',
        ['flag_id', 'county_id'], ['id', 'county_id'],
    )
    op.create_foreign_key(
        'fk_community_action_publication_county', 'community_moderation_actions', 'community_publications',
        ['publication_id', 'county_id'], ['id', 'county_id'],
    )
    op.create_foreign_key(
        'fk_community_action_comment_county', 'community_moderation_actions', 'community_comments',
        ['comment_id', 'county_id'], ['id', 'county_id'],
    )
    op.create_foreign_key(
        'fk_community_action_group_county', 'community_moderation_actions', 'community_groups',
        ['group_id', 'county_id'], ['id', 'county_id'],
    )


def downgrade():
    op.drop_constraint('fk_community_action_group_county', 'community_moderation_actions', type_='foreignkey')
    op.drop_constraint('fk_community_action_comment_county', 'community_moderation_actions', type_='foreignkey')
    op.drop_constraint('fk_community_action_publication_county', 'community_moderation_actions', type_='foreignkey')
    op.drop_constraint('fk_community_action_flag_county', 'community_moderation_actions', type_='foreignkey')
    op.drop_constraint('uq_community_flag_id_county', 'community_content_flags', type_='unique')
    op.drop_constraint('fk_community_flag_comment_county', 'community_content_flags', type_='foreignkey')
    op.drop_constraint('fk_community_flag_publication_county', 'community_content_flags', type_='foreignkey')
    op.drop_constraint('fk_community_comment_parent_same_publication', 'community_comments', type_='foreignkey')
    op.drop_constraint('fk_community_comment_publication_county', 'community_comments', type_='foreignkey')
    op.drop_constraint('uq_community_comment_id_publication', 'community_comments', type_='unique')
    op.drop_constraint('uq_community_comment_id_county', 'community_comments', type_='unique')
    op.drop_column('community_comments', 'county_id')
    op.drop_constraint('uq_community_publication_id_county', 'community_publications', type_='unique')
