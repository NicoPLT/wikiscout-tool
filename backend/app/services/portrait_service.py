"""Persistent URL cache shared between search and watchlist imports."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models.player import Player, PortraitCache
from app.scrapers import transfermarkt


def cached_urls(db: Session, ids: list[str]) -> dict[str, str]:
    urls = {}
    for tm_id in ids:
        if url := transfermarkt.cached_player_photo(tm_id):
            urls[tm_id] = url
    missing = set(ids) - urls.keys()
    if missing:
        urls.update(db.execute(
            select(PortraitCache.transfermarkt_id, PortraitCache.photo_url).where(
                PortraitCache.transfermarkt_id.in_(missing),
                PortraitCache.expires_at > datetime.now(timezone.utc),
            )
        ).all())
    return urls


def resolve_portrait(db: Session, tm_id: str) -> str | None:
    """Owns the photo request transaction. Never hold a connection during HTTP."""
    url = cached_urls(db, [tm_id]).get(tm_id)
    if not url:
        db.rollback()
        url = transfermarkt.get_player_photo_transfermarkt(tm_id)
        if not url:
            return None

    now = datetime.now(timezone.utc)
    db.execute(delete(PortraitCache).where(PortraitCache.expires_at <= now))
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else pg_insert
    values = dict(photo_url=url, expires_at=now + timedelta(days=7))
    db.execute(insert(PortraitCache).values(transfermarkt_id=tm_id, **values)
               .on_conflict_do_update(index_elements=["transfermarkt_id"], set_=values))
    db.execute(update(Player).where(
        Player.transfermarkt_id == tm_id,
        (Player.photo_url.is_(None) | (Player.photo_url == "")),
    ).values(photo_url=url))
    db.commit()
    return url
