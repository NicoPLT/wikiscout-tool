from fastapi.testclient import TestClient
import pytest

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_db
from app.main import app
from app.models.player import Player
from app.models.tag import Tag
from app.models.user import User
from app.models.watchlist import Watchlist

OWNER_EMAIL = "owner-live@example.com"


@pytest.fixture()
def live_client(db_session, monkeypatch):
    monkeypatch.setattr(get_settings(), "AUTH_EMAIL", OWNER_EMAIL)
    owner = User(email=OWNER_EMAIL, hashed_password=hash_password("pw"))
    other = User(email="other-live@example.com", hashed_password=hash_password("pw"))
    db_session.add_all([owner, other])
    db_session.flush()

    tag = Tag(user_id=owner.id, name="Priorita", color="#ef4444")
    db_session.add(tag)
    db_session.flush()

    visible = Player(full_name="Giocatore Visibile", current_team="Test FC")
    hidden = Player(full_name="Solo Altro Utente", current_team="Altro FC")
    db_session.add_all([visible, hidden])
    db_session.flush()

    db_session.add(Watchlist(
        user_id=owner.id, player_id=visible.id,
        notes="nota riservata", tags=["etichetta-privata"], tag_id=tag.id,
    ))
    db_session.add(Watchlist(user_id=other.id, player_id=hidden.id))
    db_session.commit()

    def override_db():
        yield db_session

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


def test_live_watchlist_is_public_and_returns_only_owner_players(live_client):
    response = live_client.get("/api/live/watchlist")  # nessun header Authorization
    assert response.status_code == 200
    rows = response.json()
    assert [r["full_name"] for r in rows] == ["Giocatore Visibile"]


def test_live_watchlist_hides_private_notes_and_free_tags(live_client):
    body = live_client.get("/api/live/watchlist").text
    assert "nota riservata" not in body
    assert "etichetta-privata" not in body
    row = live_client.get("/api/live/watchlist").json()[0]
    assert "watchlist_notes" not in row
    assert "watchlist_tags" not in row


def test_live_watchlist_keeps_colored_tag_and_email_absent(live_client):
    response = live_client.get("/api/live/watchlist")
    row = response.json()[0]
    assert row["tag"] == {"id": row["tag"]["id"], "name": "Priorita", "color": "#ef4444"}
    assert OWNER_EMAIL not in response.text


def test_live_watchlist_rejects_any_write_method(live_client):
    assert live_client.post("/api/live/watchlist", json={}).status_code == 405
    assert live_client.patch("/api/live/watchlist", json={}).status_code == 405
    assert live_client.delete("/api/live/watchlist").status_code == 405


def test_live_watchlist_404_when_owner_account_missing(db_session, monkeypatch):
    monkeypatch.setattr(get_settings(), "AUTH_EMAIL", "nessuno@example.com")

    def override_db():
        yield db_session

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as client:
            assert client.get("/api/live/watchlist").status_code == 404
    finally:
        app.dependency_overrides.clear()
