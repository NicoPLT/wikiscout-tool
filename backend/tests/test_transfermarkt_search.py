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
