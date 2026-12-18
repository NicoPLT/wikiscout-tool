"""Temporary portrait URLs and indexed player lookups."""
from alembic import op
import sqlalchemy as sa

revision = "0009_portraits"
down_revision = "0008_free_sync"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index("ix_players_transfermarkt_id", "players", ["transfermarkt_id"])
    op.create_table(
        "portrait_cache",
        sa.Column("transfermarkt_id", sa.String(50), primary_key=True),
        sa.Column("photo_url", sa.String(500), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portrait_cache_expires_at", "portrait_cache", ["expires_at"])


def downgrade():
    op.drop_table("portrait_cache")
    op.drop_index("ix_players_transfermarkt_id", table_name="players")
