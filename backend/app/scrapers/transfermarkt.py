"""Transfermarkt: ricerca giocatori via una facade JSON community gratuita
e valore di mercato (Apify, invariato).

`search_players_transfermarkt` usa una facade separata dal datacenter Render:
Transfermarkt blocca le chiamate dirette con HTTP 405. Nessuna chiave/token e'
richiesto per l'autocomplete.

`fetch_market_value` resta esattamente come prima (actor Apify
`automation-lab/transfermarkt-scraper`, spento finche' APIFY_TOKEN non e'
configurato) — non toccato.
"""

import logging
import re
import threading
import time

import httpx
from bs4 import BeautifulSoup
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.core.config import get_settings
from app.models.player import Player
from app.scrapers.errors import SourceUnavailable
from app.scrapers.rate_limit import register_call

logger = logging.getLogger(__name__)
settings = get_settings()

SOURCE = "transfermarkt"
ACTOR_ID = "automation-lab/transfermarkt-scraper"
APIFY_RUN_URL = f"https://api.apify.com/v2/acts/{ACTOR_ID.replace('/', '~')}/run-sync-get-dataset-items"

# Transfermarkt blocks Render's datacentre IPs (HTTP 405). This community
# service is a free JSON facade for the public Transfermarkt search endpoint.
COMMUNITY_SEARCH_URL = "https://transfermarkt-api.fly.dev/players/search"
MAX_SEARCH_RESULTS = 8
_SEARCH_CACHE_TTL_SECONDS = 60.0
_PHOTO_CACHE_TTL_SECONDS = 60.0 * 60.0 * 24.0
_COMMUNITY_MIN_REQUEST_INTERVAL_SECONDS = 1.55  # service limit: 2 requests / 3 seconds / IP
_search_cache: dict[str, tuple[float, list[dict]]] = {}
_photo_cache: dict[str, tuple[float, str | None]] = {}
_search_lock = threading.Lock()
_last_community_search_at = 0.0


def is_configured() -> bool:
    return bool(settings.APIFY_TOKEN)


def _parse_market_value_string(raw: str | None) -> float | None:
    if not raw:
        return None
    match = re.search(r"([\d.,]+)\s*([mk])?", raw.replace("€", "").strip(), re.IGNORECASE)
    if not match:
        return None
    number = float(match.group(1).replace(",", ""))
    suffix = (match.group(2) or "").lower()
    if suffix == "m":
        return number * 1_000_000
    if suffix == "k":
        return number * 1_000
    return number


def _search_players_transfermarkt_legacy(query: str) -> list[dict]:
    """Cerca giocatori reali per nome (anche parziale) direttamente su
    Transfermarkt. Nessuna chiave/token richiesto, nessun vincolo di
    stagione: funziona per qualunque giocatore, di qualunque campionato.
    """
    failures: list[str] = []
    html: str | None = None
    with httpx.Client(headers=SEARCH_HEADERS, timeout=15, follow_redirects=True) as client:
        for base_url in SEARCH_BASE_URLS:
            register_call(SOURCE)
            try:
                response = client.get(base_url, params={"query": query})
                response.raise_for_status()
                response.encoding = "utf-8"  # Transfermarkt non sempre dichiara il charset negli header
                html = response.text
                break
            except httpx.HTTPError as exc:
                failures.append(f"{base_url}: {exc}")

    if html is None:
        logger.error("Ricerca Transfermarkt non disponibile per '%s': %s", query, " | ".join(failures))
        raise SourceUnavailable("Ricerca giocatori momentaneamente non disponibile")

    soup = BeautifulSoup(html, "lxml")
    results: list[dict] = []

    for inline_table in soup.select("table.inline-table"):
        name_link = inline_table.select_one("td.hauptlink a")
        if not name_link or not name_link.get("href"):
            continue

        match = re.search(r"/spieler/(\d+)", name_link["href"])
        if not match:
            continue
        transfermarkt_id = match.group(1)
        full_name = name_link.get("title") or name_link.get_text(strip=True)

        photo_img = inline_table.find("img")
        photo_url = photo_img.get("src") if photo_img else None

        rows = inline_table.select("tr")
        current_team = None
        if len(rows) > 1:
            team_link = rows[1].select_one("a")
            if team_link:
                current_team = team_link.get("title") or team_link.get_text(strip=True)

        parent_row = inline_table.find_parent("tr")
        position = None
        nationality = None
        market_value_display = None
        if parent_row is not None:
            for cell in parent_row.find_all("td", recursive=False):
                classes = cell.get("class") or []
                if "zentriert" in classes:
                    text = cell.get_text(strip=True)
                    img = cell.find("img")
                    if img and not text:
                        title = img.get("title", "")
                        if title and title != current_team:
                            nationality = title
                    elif text and not text.isdigit() and position is None:
                        position = text
                elif "rechts" in classes and "€" in cell.get_text():
                    market_value_display = cell.get_text(strip=True)

        results.append(
            {
                "transfermarkt_id": transfermarkt_id,
                "full_name": full_name,
                "current_team": current_team,
                "position": position,
                "nationality": nationality,
                "market_value_eur": _parse_market_value_string(market_value_display),
                "photo_url": photo_url,
            }
        )

        if len(results) >= MAX_SEARCH_RESULTS:
            break

    return results


def search_players_transfermarkt(query: str) -> list[dict]:
    """Search through the free JSON community facade instead of hitting
    Transfermarkt directly, which rejects Render datacentre IPs with HTTP 405.

    Cache hits are immediate. Cache misses are serialized so this application
    stays within the provider's public limit of two requests per three seconds.
    """
    global _last_community_search_at
    cache_key = " ".join(query.casefold().split())
    now = time.monotonic()
    cached = _search_cache.get(cache_key)
    if cached and now - cached[0] < _SEARCH_CACHE_TTL_SECONDS:
        return cached[1]

    with _search_lock:
        now = time.monotonic()
        cached = _search_cache.get(cache_key)
        if cached and now - cached[0] < _SEARCH_CACHE_TTL_SECONDS:
            return cached[1]

        delay = _COMMUNITY_MIN_REQUEST_INTERVAL_SECONDS - (now - _last_community_search_at)
        if delay > 0:
            time.sleep(delay)
        register_call(SOURCE)
        try:
            with httpx.Client(timeout=15, follow_redirects=True) as client:
                response = client.get(f"{COMMUNITY_SEARCH_URL}/{query}")
                response.raise_for_status()
                payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.error("Ricerca community Transfermarkt non disponibile per '%s': %s", query, exc)
            raise SourceUnavailable("Ricerca giocatori momentaneamente non disponibile") from exc
        finally:
            _last_community_search_at = time.monotonic()

        results = []
        for item in payload.get("results", [])[:MAX_SEARCH_RESULTS]:
            player_id = item.get("id")
            name = item.get("name")
            if not player_id or not name:
                continue
            club = item.get("club") or {}
            nationalities = item.get("nationalities") or []
            results.append(
                {
                    "transfermarkt_id": str(player_id),
                    "full_name": name,
                    "current_team": club.get("name"),
                    "position": item.get("position"),
                    "nationality": nationalities[0] if nationalities else None,
                    "market_value_eur": float(item["marketValue"]) if item.get("marketValue") is not None else None,
                    "photo_url": None,
                }
            )
        _search_cache[cache_key] = (time.monotonic(), results)
        return results


def get_player_photo_transfermarkt(transfermarkt_id: str) -> str | None:
    """Return the official portrait URL lazily, after autocomplete is shown.

    The community search response intentionally omits photos; its profile
    response carries ``imageUrl``. Cache those lookups for a day and share the
    same provider throttle used by autocomplete requests.
    """
    global _last_community_search_at
    now = time.monotonic()
    cached = _photo_cache.get(transfermarkt_id)
    if cached and now - cached[0] < _PHOTO_CACHE_TTL_SECONDS:
        return cached[1]

    with _search_lock:
        now = time.monotonic()
        cached = _photo_cache.get(transfermarkt_id)
        if cached and now - cached[0] < _PHOTO_CACHE_TTL_SECONDS:
            return cached[1]

        delay = _COMMUNITY_MIN_REQUEST_INTERVAL_SECONDS - (now - _last_community_search_at)
        if delay > 0:
            time.sleep(delay)
        register_call(SOURCE)
        try:
            with httpx.Client(timeout=15, follow_redirects=True) as client:
                response = client.get(f"https://transfermarkt-api.fly.dev/players/{transfermarkt_id}/profile")
                response.raise_for_status()
                photo_url = response.json().get("imageUrl")
        except (httpx.HTTPError, ValueError) as exc:
            logger.info("Foto community Transfermarkt non disponibile per '%s': %s", transfermarkt_id, exc)
            photo_url = None
        finally:
            _last_community_search_at = time.monotonic()

        _photo_cache[transfermarkt_id] = (time.monotonic(), photo_url)
        return photo_url


@retry(
    reraise=True,
    stop=stop_after_attempt(2),
    wait=wait_exponential(multiplier=1, min=2, max=20),
    retry=retry_if_exception_type(httpx.HTTPError),
)
def _run_actor(input_payload: dict) -> list[dict]:
    register_call(SOURCE)
    with httpx.Client(timeout=90) as client:
        response = client.post(APIFY_RUN_URL, params={"token": settings.APIFY_TOKEN}, json=input_payload)
        response.raise_for_status()
        return response.json()


def _best_match(items: list[dict], current_team: str | None) -> dict | None:
    if not items:
        return None
    if not current_team:
        return items[0]

    team_lower = current_team.strip().lower()
    for item in items:
        club = (item.get("currentClub") or "").strip().lower()
        if club and (team_lower in club or club in team_lower):
            return item
    return items[0]


def fetch_market_value(player: Player) -> tuple[float, str | None] | None:
    """Ritorna (valore_eur, transfermarkt_player_id) o None se non trovato/spento."""
    if not is_configured():
        logger.warning("APIFY_TOKEN non configurato: salto valore di mercato per player_id=%s", player.id)
        return None

    try:
        items = _run_actor(
            {
                "searchQueries": [player.full_name],
                "maxPlayersPerQuery": 5,
                "language": "en",
            }
        )
    except httpx.HTTPError as exc:
        logger.error("Errore scraping Transfermarkt per player_id=%s: %s", player.id, exc)
        return None

    match = _best_match(items, player.current_team)
    if not match or match.get("marketValueNumeric") is None:
        return None

    return float(match["marketValueNumeric"]), str(match.get("playerId")) if match.get("playerId") else None
