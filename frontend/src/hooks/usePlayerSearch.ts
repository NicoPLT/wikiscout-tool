import { useEffect, useState } from 'react'
import { fetchTransfermarktPlayerPhoto, searchPlayers } from '../lib/playersApi'
import type { PlayerSearchResult } from '../types/player'

export function usePlayerSearch(query: string) {
  const [results, setResults] = useState<PlayerSearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const term = query.trim()

  useEffect(() => {
    setResults([])
    setSearchError(null)
    setIsSearching(term.length >= 2)
    if (term.length < 2) return
    const controller = new AbortController()
    const { signal } = controller
    const pending = new Set(['local', 'external'])

    async function loadPhotos(players: PlayerSearchResult[]) {
      const ids = new Set(players.filter(p => !p.photo_url).map(p => p.transfermarkt_id))
      for (const id of ids) {
        if (signal.aborted) return
        if (!id) continue
        const url = await fetchTransfermarktPlayerPhoto(id)
        if (!url || signal.aborted) continue
        setResults(previous => previous.map(player =>
          player.transfermarkt_id === id && !player.photo_url ? { ...player, photo_url: url } : player
        ))
      }
    }

    const groups: Record<string, PlayerSearchResult[]> = {}
    async function run(scope: 'local' | 'external') {
      try {
        groups[scope] = await searchPlayers(term, scope, signal)
      } catch {
        if (signal.aborted) return
        setSearchError(previous => previous ? 'Ricerca non disponibile. Riprova tra poco.' :
          scope === 'external' ? 'Transfermarkt non disponibile.' : 'Ricerca locale non disponibile.')
      }
      if (signal.aborted) return
      pending.delete(scope)
      const local = groups.local ?? []
      const ids = new Set(local.map(p => p.transfermarkt_id).filter(Boolean))
      const external = (groups.external ?? []).filter(p => !ids.has(p.transfermarkt_id))
      const merged = [...local, ...external].slice(0, 20)
      // Preserve additions made while the second request was pending.
      setResults(previous => merged.map(p => previous.find(old =>
        old.source === p.source && old.id === p.id && old.transfermarkt_id === p.transfermarkt_id
      ) ?? p))
      if (!pending.size) {
        setIsSearching(false)
        void loadPhotos(merged)
      }
    }

    const localTimer = setTimeout(() => void run('local'), 150)
    const externalTimer = setTimeout(() => void run('external'), 350)
    return () => {
      clearTimeout(localTimer)
      clearTimeout(externalTimer)
      controller.abort()
    }
  }, [term])

  return { results, setResults, isSearching, searchError }
}
