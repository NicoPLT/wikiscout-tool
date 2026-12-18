import axios from 'axios'
import { API_BASE_URL } from './api'
import type { PlayerRow } from '../types/player'

const retryDelays = [1_000, 3_000, 6_000, 10_000, 15_000, 20_000, 25_000]

function waitForRetry(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

/** Endpoint pubblico (nessun login): restituisce la watchlist senza note
 * personali e tag testuali. I campi watchlist_notes/watchlist_tags sono
 * assenti nella risposta e non vengono letti dalla pagina LIVE. */
export async function fetchLiveWatchlist(signal: AbortSignal): Promise<PlayerRow[]> {
  // Share one cold-start budget across requests and delays. Keep the public
  // request independent of the private client's token and login redirects.
  const deadline = Date.now() + 120_000
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      const { data } = await axios.get<PlayerRow[]>('/api/live/watchlist', {
        baseURL: API_BASE_URL, signal, timeout: Math.max(1, deadline - Date.now()),
      })
      if (!Array.isArray(data)) throw new Error('Risposta watchlist non valida')
      return data
    } catch (error) {
      if (signal.aborted || !axios.isAxiosError(error)) throw error
      const status = error.response?.status
      const transient = status ? [408, 500, 502, 503, 504].includes(status)
        : ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error.code ?? '')
      const delay = retryDelays[attempt]
      if (!transient || delay === undefined || Date.now() + delay >= deadline) throw error
      await waitForRetry(delay, signal)
    }
  }
}
