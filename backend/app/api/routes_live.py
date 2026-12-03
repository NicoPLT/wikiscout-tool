from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.player import PlayerRow
from app.services import player_service

router = APIRouter(prefix="/api/live", tags=["live"])

# Note personali e tag testuali liberi restano privati: la pagina pubblica
# mostra solo cio' che la Home mostra gia' in tabella (tag colorato incluso).
PUBLIC_EXCLUDED_FIELDS = {"watchlist_notes", "watchlist_tags"}


@router.get("/watchlist")
def get_live_watchlist(db: Session = Depends(get_db)) -> list[dict]:
    """Sola lettura e senza autenticazione: restituisce la watchlist dell'unico
    account scout, con la stessa logica della Home (nessuna cache, quindi
    i valori coincidono sempre con quelli della dashboard).
    """
    owner = db.execute(
        select(User).where(User.email == get_settings().AUTH_EMAIL)
    ).scalar_one_or_none()
    if owner is None:
        raise HTTPException(status_code=404, detail="Watchlist non disponibile")
    # Esclusione per riga: response_model_exclude non si propaga agli elementi di una lista.
    rows: list[PlayerRow] = player_service.get_watchlist_rows(db, owner.id, use_cache=False)
    return [row.model_dump(mode="json", exclude=PUBLIC_EXCLUDED_FIELDS) for row in rows]
