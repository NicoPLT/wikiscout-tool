"""Imports and reads never start scraping; workers enrich stored profiles."""

from app.models.player import Player
from app.models.user import User
from app.scrapers import jobs
from app.services import player_service


def test_import_does_not_open_a_sofascore_session(db_session, monkeypatch):
    user = User(email="scout@test.com", hashed_password="x")
    db_session.add(user)
    db_session.commit()

    # Rende innocue le altre chiamate esterne durante l'import: qui
    # interessa solo verificare che Sofascore non venga toccato.
    monkeypatch.setattr(player_service, "_apply_transfermarkt_performance", lambda db, player: False)
    monkeypatch.setattr(player_service, "_backfill_market_value_history", lambda db, player: False)
    monkeypatch.setattr(player_service, "resolve_fotmob_link", lambda player: False)
    monkeypatch.setattr(player_service, "resolve_date_of_birth", lambda player: False)

    def _fail_if_called(*args, **kwargs):
        raise AssertionError("import_player_from_transfermarkt non deve piu' aprire una sessione Sofascore")

    monkeypatch.setattr(player_service.sofascore, "SofascoreSession", _fail_if_called)

    player = player_service.import_player_from_transfermarkt(
        db_session, user.id, "999999", "Test Player", "Test FC", "CF", "Italia", 1_000_000.0, None
    )

    assert player is not None
    assert player.sofascore_id is None


def test_reimport_backfills_a_missing_photo_from_the_search_result(db_session):
    user = User(email="scout-photo@test.com", hashed_password="x")
    player = Player(full_name="Test Player", transfermarkt_id="999998")
    db_session.add_all([user, player])
    db_session.commit()

    imported = player_service.import_player_from_transfermarkt(
        db_session, user.id, "999998", "Test Player", None, None, None, None,
        "https://images.example.test/test-player.jpg",
    )

    assert imported is not None
    assert imported.photo_url == "https://images.example.test/test-player.jpg"


def test_nightly_photo_backfill_only_fetches_missing_portraits(monkeypatch):
    missing = Player(full_name="Missing Photo", transfermarkt_id="123")
    complete = Player(full_name="Complete Photo", transfermarkt_id="456", photo_url="https://images.example.test/old.jpg")
    requested_ids = []

    def fake_photo(player_id):
        requested_ids.append(player_id)
        return "https://images.example.test/new.jpg"

    monkeypatch.setattr(jobs.transfermarkt, "get_player_photo_transfermarkt", fake_photo)

    assert jobs._backfill_missing_photo(missing) is True
    assert missing.photo_url == "https://images.example.test/new.jpg"
    assert jobs._backfill_missing_photo(complete) is False
    assert requested_ids == ["123"]


def test_get_player_detail_never_resolves_sofascore(db_session, monkeypatch):
    user = User(email="scout@test.com", hashed_password="x")
    db_session.add(user)
    db_session.flush()
    player = Player(full_name="Test Player", current_team="Test FC", transfermarkt_id="999999")
    db_session.add(player)
    db_session.flush()

    from app.models.watchlist import Watchlist

    db_session.add(Watchlist(user_id=user.id, player_id=player.id))
    db_session.commit()

    calls = []

    def _fake_resolve_sofascore_link(db, p):
        calls.append(p.id)
        p.sofascore_id = "12345"
        return True

    monkeypatch.setattr(player_service, "resolve_sofascore_link", _fake_resolve_sofascore_link)
    monkeypatch.setattr(player_service, "resolve_fotmob_link", lambda p: False)
    monkeypatch.setattr(player_service, "resolve_date_of_birth", lambda p: False)

    detail = player_service.get_player_detail(db_session, user.id, player.id)

    assert detail is not None
    assert calls == []
    assert detail.sofascore_id is None


def test_resolve_sofascore_link_skips_if_already_linked(db_session, monkeypatch):
    player = Player(full_name="Test Player", current_team="Test FC", sofascore_id="already-set")

    def _fail_if_called(*args, **kwargs):
        raise AssertionError("non deve aprire una sessione Sofascore se sofascore_id e' gia' impostato")

    monkeypatch.setattr(player_service.sofascore, "SofascoreSession", _fail_if_called)

    result = player_service.resolve_sofascore_link(db_session, player)

    assert result is False
