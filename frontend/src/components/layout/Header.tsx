import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { addToWatchlist, fetchTransfermarktPlayerPhoto, importPlayerFromTransfermarkt, searchPlayers } from '../../lib/playersApi'
import type { PlayerSearchResult } from '../../types/player'
import { Spinner } from '../ui/Spinner'
import { Logo } from '../Logo'

interface HeaderProps {
  userEmail: string | null
  onPlayerAdded: () => void
  // Pagina pubblica LIVE: niente ricerca/aggiunta giocatori ne' email dello scout.
  readOnly?: boolean
}

function resultKey(player: PlayerSearchResult): string {
  return `${player.source}-${player.id ?? player.transfermarkt_id}`
}

export function Header({ userEmail, onPlayerAdded, readOnly = false }: HeaderProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlayerSearchResult[]>([])
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [isOpen, setIsOpen] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [addingKey, setAddingKey] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importMessage, setImportMessage] = useState<string | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setSearchError(null)
    if (query.trim().length < 2) {
      setResults([])
      setIsSearching(false)
      return
    }
    setIsSearching(true)
    setIsOpen(true)
    setResults([])
    const handle = setTimeout(() => {
      searchPlayers(query.trim(), controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return
          setResults(data)
          setIsOpen(true)
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          if (axios.isAxiosError(error) && error.response?.status === 503) {
            setSearchError('La ricerca giocatori è momentaneamente non disponibile. Riprova tra poco.')
            return
          }
          setSearchError('Ricerca non disponibile. Riprova tra poco.')
        })
        .finally(() => { if (!controller.signal.aborted) setIsSearching(false) })
    }, 350)
    return () => { clearTimeout(handle); controller.abort() }
  }, [query])

  useEffect(() => {
    const controller = new AbortController()
    const missingPhotos = results.filter((player) => player.source === 'transfermarkt' && player.transfermarkt_id && !player.photo_url)
    for (const player of missingPhotos) {
      const key = resultKey(player)
      if (photoUrls[key]) continue
      fetchTransfermarktPlayerPhoto(player.transfermarkt_id!, controller.signal)
        .then((photoUrl) => {
          if (photoUrl && !controller.signal.aborted) {
            setPhotoUrls((previous) => ({ ...previous, [key]: photoUrl }))
            setResults((previous) => previous.map((result) => (
              resultKey(result) === key ? { ...result, photo_url: photoUrl } : result
            )))
          }
        })
        .catch(() => undefined)
    }
    return () => controller.abort()
  }, [results, photoUrls])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  async function handleAdd(player: PlayerSearchResult, displayedPhotoUrl: string | null | undefined) {
    const key = resultKey(player)
    setAddingKey(key)
    setImportError(null)
    setImportMessage(null)
    try {
      if (player.source === 'local' && player.id !== null) {
        await addToWatchlist(player.id)
      } else if (player.transfermarkt_id) {
        // The portrait is fetched lazily for autocomplete.  Use the URL that
        // is actually rendered, rather than relying on the search result to
        // have been updated before the scout clicks "Aggiungi".
        await importPlayerFromTransfermarkt({ ...player, photo_url: displayedPhotoUrl ?? player.photo_url })
      }
      setResults((prev) => prev.map((r) => (resultKey(r) === key ? { ...r, in_watchlist: true } : r)))
      onPlayerAdded()
      setImportMessage('Giocatore aggiunto. Le statistiche mancanti arriveranno con il prossimo aggiornamento notturno.')
    } catch {
      setImportError('Impossibile importare questo giocatore in questo momento. Riprova.')
    } finally {
      setAddingKey(null)
    }
  }

  if (readOnly) {
    return (
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-bg-primary px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
        <Logo iconOnly className="shrink-0 lg:hidden" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-text-primary">Watchlist LIVE</p>
        </div>
        <span className="rounded-sm border border-border-subtle px-2 py-1 text-xs text-text-muted">Sola lettura</span>
      </header>
    )
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-bg-primary px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
      <Logo iconOnly className="shrink-0 lg:hidden" />

      <div ref={containerRef} className="relative min-w-0 flex-1 sm:max-w-md">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setIsOpen(true)}
          placeholder="Cerca giocatore..."
          className="w-full rounded-md border border-border-subtle bg-bg-surface px-4 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-primary focus:outline-none"
        />

        {isOpen && query.trim().length >= 2 && (
          <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-80 overflow-y-auto rounded-card border border-border-subtle bg-bg-surface shadow-lg">
            {isSearching && results.length === 0 && (
              <div className="px-4 py-3 text-xs text-text-muted">Ricerca in corso...</div>
            )}
            {!isSearching && results.length === 0 && (
              <p className="px-4 py-3 text-xs text-text-muted">{searchError ?? 'Nessun giocatore trovato.'}</p>
            )}
            {results.map((player) => {
              const key = resultKey(player)
              const photoUrl = player.photo_url ?? photoUrls[key]
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0 hover:bg-bg-surface-hover"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    {photoUrl ? (
                      <img src={photoUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="h-8 w-8 shrink-0 rounded-full bg-bg-surface-hover" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm text-text-primary">{player.full_name}</p>
                      <p className="truncate text-xs text-text-muted">
                        {player.current_team ?? 'N/D'} · {player.league ?? 'N/D'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleAdd(player, photoUrl)}
                    disabled={player.in_watchlist || addingKey !== null}
                    className="flex shrink-0 items-center gap-1.5 rounded-sm bg-accent-primary px-3 py-1 text-xs font-medium text-text-onaccent hover:bg-accent-hover hover:text-text-primary disabled:cursor-not-allowed disabled:bg-bg-surface-hover disabled:text-text-muted"
                  >
                    {player.in_watchlist ? (
                      'In watchlist'
                    ) : addingKey === key ? (
                      <>
                        <Spinner size="sm" tone="onaccent" />
                        Importazione...
                      </>
                    ) : (
                      '+ Aggiungi'
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {importError && <span className="w-full text-xs text-danger sm:w-auto">{importError}</span>}
      {importMessage && <span role="status" className="w-full text-xs text-text-secondary">{importMessage}</span>}

      {userEmail && (
        // Nascosta sotto sm: sul telefono la ricerca e' l'azione primaria e
        // deve avere tutta la larghezza disponibile (altrimenti il dropdown
        // dei risultati si schiaccia troppo per essere leggibile).
        <div className="hidden min-w-0 items-center gap-2 text-sm text-text-secondary sm:flex sm:max-w-xs">
          <span className="label-caption">Scout</span>
          <span className="truncate text-text-primary">{userEmail}</span>
        </div>
      )}
    </header>
  )
}
