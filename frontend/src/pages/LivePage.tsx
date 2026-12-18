import { useEffect, useState } from 'react'
import { AppLayout } from '../components/layout/AppLayout'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { PlayersGrid } from '../components/table/PlayersGrid'
import { LoadingStatus } from '../components/ui/LoadingStatus'
import { requestErrorMessage } from '../lib/api'
import { fetchLiveWatchlist } from '../lib/liveApi'
import type { PlayerRow } from '../types/player'

// Replica della Home in sola lettura: stesso layout e stessi componenti, ma
// senza login, senza ricerca/aggiunta, senza tag, rimozioni, esportazione e
// schede individuali.
export function LivePage() {
  const [rows, setRows] = useState<PlayerRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    fetchLiveWatchlist(controller.signal)
      .then((watchlist) => { if (!controller.signal.aborted) setRows(watchlist) })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(`Impossibile caricare la watchlist. ${requestErrorMessage(cause)}`)
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt])

  return (
    <AppLayout readOnly>
      <div className="flex flex-col gap-4 lg:h-full">
        {error && (
          <Card className="border-danger/40">
            <p role="alert" className="text-sm text-danger">{error}</p>
            <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Riprova</Button>
          </Card>
        )}

        <div className="flex flex-1 flex-col lg:min-h-0 lg:rounded-card lg:border lg:border-border-subtle lg:bg-bg-surface lg:p-5">
          <div className="mb-4 hidden lg:block">
            <h1 className="text-2xl text-text-primary">Watchlist</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Tutti i giocatori seguiti. Pagina in sola lettura per la consultazione.
            </p>
          </div>
          <div className="min-h-0 flex-1">
            {loading ? <LoadingStatus phase="live" message="Caricamento della watchlist..." />
              : !error && <PlayersGrid rows={rows} tags={[]} onRowRemoved={() => {}} onTagAssigned={() => {}} readOnly />}
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
