import { api } from './api'
import type { PlayerRow } from '../types/player'

/** Endpoint pubblico (nessun login): restituisce la watchlist senza note
 * personali e tag testuali. I campi watchlist_notes/watchlist_tags sono
 * assenti nella risposta e non vengono letti dalla pagina LIVE. */
export async function fetchLiveWatchlist(signal?: AbortSignal): Promise<PlayerRow[]> {
  const { data } = await api.get<PlayerRow[]>('/api/live/watchlist', { signal, timeout: 30_000 })
  return data
}
