from app.scrapers import transfermarkt


class _Response:
    def raise_for_status(self):
        return None

    def json(self):
        return {
            "results": [{
                "id": "1255573",
                "name": "Ryan Kavuma-McQueen",
                "position": "LW",
                "club": {"name": "Portsmouth FC"},
                "nationalities": ["England", "Uganda"],
                "marketValue": 3500000,
            }]
        }


class _Client:
    def __init__(self, *args, **kwargs):
        self.urls = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def get(self, url):
        self.urls.append(url)
        return _Response()


class _PhotoResponse:
    def raise_for_status(self):
        return None

    def json(self):
        return {"imageUrl": "https://img.a.transfermarkt.technology/portrait/big/1255573-1757447929.jpg"}


class _PhotoClient(_Client):
    def get(self, url):
        self.urls.append(url)
        return _PhotoResponse()


def test_search_uses_community_json_api_and_maps_result(monkeypatch):
    transfermarkt._search_cache.clear()
    monkeypatch.setattr(transfermarkt.httpx, "Client", _Client)
    monkeypatch.setattr(transfermarkt, "register_call", lambda source: 0)
    monkeypatch.setattr(transfermarkt, "_last_community_search_at", 0.0)

    results = transfermarkt.search_players_transfermarkt("Ryan Kavuma-McQueen")

    assert results == [{
        "transfermarkt_id": "1255573",
        "full_name": "Ryan Kavuma-McQueen",
        "current_team": "Portsmouth FC",
        "position": "LW",
        "nationality": "England",
        "market_value_eur": 3500000.0,
        "photo_url": None,
    }]


def test_search_caches_identical_query(monkeypatch):
    transfermarkt._search_cache.clear()
    client = _Client()
    monkeypatch.setattr(transfermarkt.httpx, "Client", lambda *args, **kwargs: client)
    monkeypatch.setattr(transfermarkt, "register_call", lambda source: 0)
    monkeypatch.setattr(transfermarkt, "_last_community_search_at", 0.0)

    transfermarkt.search_players_transfermarkt("Ryan")
    transfermarkt.search_players_transfermarkt("  ryan ")

    assert len(client.urls) == 1


def test_photo_uses_player_profile_and_is_cached(monkeypatch):
    transfermarkt._photo_cache.clear()
    client = _PhotoClient()
    monkeypatch.setattr(transfermarkt.httpx, "Client", lambda *args, **kwargs: client)
    monkeypatch.setattr(transfermarkt, "register_call", lambda source: 0)
    monkeypatch.setattr(transfermarkt, "_last_community_search_at", 0.0)

    first = transfermarkt.get_player_photo_transfermarkt("1255573")
    second = transfermarkt.get_player_photo_transfermarkt("1255573")

    assert first == "https://img.a.transfermarkt.technology/portrait/big/1255573-1757447929.jpg"
    assert second == first
    assert client.urls == ["https://transfermarkt-api.fly.dev/players/1255573/profile"]


def test_photo_retries_after_provider_failure(monkeypatch):
    client = _PhotoClient()
    monkeypatch.setattr(transfermarkt, "_photo_cache", {})
    monkeypatch.setattr(transfermarkt, "_COMMUNITY_MIN_REQUEST_INTERVAL_SECONDS", 0)
    monkeypatch.setattr(transfermarkt, "register_call", lambda source: 0)
    monkeypatch.setattr(transfermarkt.httpx, "Client", lambda **kwargs: client)
    responses = iter([None, _PhotoResponse()])

    def get(url):
        response = next(responses)
        if response is None:
            raise transfermarkt.httpx.ReadTimeout("timeout")
        return response

    monkeypatch.setattr(client, "get", get)
    assert transfermarkt.get_player_photo_transfermarkt("1255573") is None
    assert transfermarkt.get_player_photo_transfermarkt("1255573") == _PhotoResponse().json()["imageUrl"]


def test_cached_search_includes_new_portraits(db_session, monkeypatch):
    from app.models.player import Player
    from app.services.player_service import search_all_players

    db_session.add(Player(full_name="Ryan Local", transfermarkt_id="42"))
    db_session.flush()
    monkeypatch.setattr(transfermarkt, "_photo_cache", {})
    monkeypatch.setattr(transfermarkt, "_search_cache", {})
    monkeypatch.setattr(transfermarkt, "register_call", lambda source: 0)
    monkeypatch.setattr(transfermarkt, "_last_community_search_at", 0.0)
    client = _Client()
    monkeypatch.setattr(transfermarkt.httpx, "Client", lambda **kwargs: client)
    first = search_all_players(db_session, 1, "Ryan")
    assert [p.transfermarkt_id for p in first] == ["42", "1255573"]
    assert all(p.photo_url is None for p in first)

    now = transfermarkt.time.monotonic()
    transfermarkt._photo_cache.update({"42": (now, "local.jpg"), "1255573": (now, "remote.jpg")})
    second = search_all_players(db_session, 1, "Ryan")
    assert [p.photo_url for p in second] == ["local.jpg", "remote.jpg"]
    assert len(client.urls) == 1


def test_local_search_independent_of_provider(db_session, monkeypatch):
    from app.models.player import Player
    from app.services.player_service import search_all_players

    def offline(query):
        raise AssertionError("Local search must not call Transfermarkt")

    monkeypatch.setattr(transfermarkt, "search_players_transfermarkt", offline)
    db_session.add_all([Player(full_name="Ryan"), Player(full_name="Other")])
    db_session.flush()
    assert [r.full_name for r in search_all_players(db_session, 1, "ry", "local")] == ["Ryan"]
    assert not search_all_players(db_session, 1, "%", "local")


def test_portrait_survives_restart_and_import_in_either_order(db_session, monkeypatch):
    from app.models.user import User
    from app.services.player_service import import_player_from_transfermarkt
    from app.services.portrait_service import cached_urls, resolve_portrait

    monkeypatch.setattr(transfermarkt, "_photo_cache", {})
    monkeypatch.setattr(transfermarkt, "get_player_photo_transfermarkt", lambda i: f"https://example.org/{i}.jpg")
    user = User(email="photos@example.org", hashed_password="x")
    db_session.add(user)
    db_session.commit()
    resolve_portrait(db_session, "10")
    assert cached_urls(db_session, ["10"]) == {"10": "https://example.org/10.jpg"}
    first = import_player_from_transfermarkt(db_session, user.id, "10", "First", None, None, None, None, None)
    assert first.photo_url == "https://example.org/10.jpg"
    second = import_player_from_transfermarkt(db_session, user.id, "20", "Second", None, None, None, None, None)
    assert second.photo_url is None
    resolve_portrait(db_session, "20")
    assert second.photo_url == "https://example.org/20.jpg"
    second.photo_url = "existing.jpg"
    db_session.commit()
    resolve_portrait(db_session, "20")
    assert second.photo_url == "existing.jpg"


def test_expired_urls_are_pruned_on_write(db_session, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from app.models.player import PortraitCache
    from app.services.portrait_service import cached_urls, resolve_portrait

    db_session.add(PortraitCache(transfermarkt_id="91", photo_url="old.jpg",
                                 expires_at=datetime.now(timezone.utc) - timedelta(days=1)))
    db_session.commit()
    monkeypatch.setattr(transfermarkt, "_photo_cache", {})
    monkeypatch.setattr(transfermarkt, "get_player_photo_transfermarkt", lambda _: "fresh.jpg")
    assert not cached_urls(db_session, ["91"])
    resolve_portrait(db_session, "92")
    assert db_session.get(PortraitCache, "91") is None
