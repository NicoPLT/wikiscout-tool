import { PlayerAvatar } from '../PlayerAvatar'
import { useNavigate } from 'react-router-dom'
import type { PlayerRow, Tag } from '../../types/player'
import { Card } from '../ui/Card'
import { RatingBadge } from '../ui/RatingBadge'
import { TagSelect } from '../tags/TagSelect'
import { assignPlayerTag } from '../../lib/tagsApi'
import { formatCurrency, formatPct } from '../../lib/format'
import { hexToRgba } from '../../lib/ratingScale'
import { TagBadge } from '../tags/TagBadge'
import { useMemo, useState } from 'react'

interface PlayersMobileListProps {
  rows: PlayerRow[]
  tags: Tag[]
  onTagAssigned: () => void
  onRequestRemove: (player: PlayerRow) => void
  readOnly?: boolean
}

/** Alternativa alla griglia AG Grid per mobile/tablet (sotto il breakpoint
 * lg, vedi PlayersGrid): le 16 colonne della tabella desktop non hanno
 * senso su uno schermo stretto, quindi qui si mostra una card per
 * giocatore con solo le informazioni piu' rilevanti a colpo d'occhio
 * (le altre restano a un tap di distanza nella scheda singola). Niente
 * selezione multipla/bulk-rimuovi qui: su mobile ogni card ha la sua
 * azione "Rimuovi", piu' naturale al tocco di una checkbox minuscola. */
export function PlayersMobileList({ rows, tags, onTagAssigned, onRequestRemove, readOnly = false }: PlayersMobileListProps) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  // Match the desktop grid's initial order without changing the source rows.
  const sortedRows = useMemo(() => [...rows].sort((a, b) =>
    (b.market_value_eur ?? -1) - (a.market_value_eur ?? -1)
  ), [rows])
  const term = query.trim().toLowerCase()
  const visible = readOnly && term
    ? sortedRows.filter(p => [p.full_name, p.current_team, p.league, p.position, p.tag?.name]
      .some(value => value?.toLowerCase().includes(term)))
    : sortedRows

  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center py-12 text-center text-sm text-text-muted">
        Nessun giocatore in watchlist.
      </div>
    )
  }

  return (
    <>
      {readOnly && (
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-bg-primary py-3">
          <input type="search" aria-label="Cerca nella watchlist" placeholder="Cerca nella lista…"
            className="h-11 min-w-0 flex-1 rounded-card border border-border-subtle bg-bg-surface px-3 text-base placeholder:text-text-secondary focus:outline-accent-primary"
            value={query} onChange={event => setQuery(event.target.value)} />
          <span role="status" className="text-sm tabular-nums text-text-secondary">
            {term ? `${visible.length} di ${rows.length}` : `${rows.length} ${rows.length === 1 ? 'giocatore' : 'giocatori'}`}
          </span>
        </div>
      )}
      {!visible.length && <p className="py-8 text-center text-text-secondary">Nessun giocatore trovato.</p>}
      <div className={readOnly ? 'grid gap-3 sm:grid-cols-2' : 'flex flex-col gap-3'}>
      {visible.map((player) => {
        const change = player.market_value_change_pct

        return (
          <Card
            key={player.id}
            onClick={readOnly ? undefined : () => navigate(`/players/${player.id}`)}
            className={readOnly ? 'min-w-0 [overflow-wrap:anywhere]' : 'cursor-pointer active:bg-bg-surface-hover'}
            style={
              player.tag
                ? { borderLeft: `3px solid ${player.tag.color}`, backgroundColor: hexToRgba(player.tag.color, 0.07) }
                : undefined
            }
          >
            {!readOnly && player.sync_status !== 'success' && <p className="mb-2 text-xs text-text-muted">
              {player.sync_status === 'pending' ? 'In attesa di aggiornamento' : 'Dati parziali: apri la scheda per lo stato'}
            </p>}

            <div className="flex items-start gap-3">
              <PlayerAvatar player={player} size="h-11 w-11" lazy />
              <div className="min-w-0 flex-1">
                <p className={readOnly ? 'font-semibold leading-tight' : 'truncate font-medium text-text-primary'}>{player.full_name}</p>
                {readOnly ? <p className="mt-1 text-sm text-text-secondary">
                  {[player.current_team, player.position, player.age != null && `${player.age} anni`].filter(Boolean).join(' · ')}
                </p> : <p className="truncate text-xs text-text-muted">
                  {player.current_team ?? 'N/D'} · {player.league ?? 'N/D'}
                  {player.age !== null && ` · ${player.age} anni`}
                </p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-medium text-text-primary">{formatCurrency(player.market_value_eur)}</p>
                {change !== null && change !== undefined && change !== 0 && (
                  <span className={`text-xs font-medium ${change > 0 ? 'text-accent-primary' : 'text-danger'}`}>
                    {formatPct(change)}
                  </span>
                )}
              </div>
            </div>

            <div className={readOnly ? 'mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-sm text-text-secondary' : 'mt-3 flex items-center gap-4 text-xs text-text-secondary'}>
              <span className="flex items-center gap-1.5">
                Voto <RatingBadge rating={player.rating_avg} />
              </span>
              <span>
                Goal (5) <span className="text-text-primary">{player.goals_last5}</span>
              </span>
              <span>
                Assist (5) <span className="text-text-primary">{player.assists_last5}</span>
              </span>
            </div>

            {readOnly ? (
              <>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                  {player.tag && <TagBadge tag={player.tag} />}
                  {player.sync_status !== 'success' && <span>
                    {player.sync_status === 'pending' ? 'In attesa di aggiornamento' : 'Dati parziali'}
                  </span>}
                </div>
                <details className="group -mb-3 text-sm">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-text-secondary">
                    <span>{player.league || 'Stagione'} {player.season_label}</span>
                    <span className="shrink-0 text-accent-primary">Statistiche <span aria-hidden="true" className="inline-block group-open:rotate-180">⌄</span></span>
                  </summary>
                  <dl className="grid grid-cols-2 gap-2 pb-3">
                    {Object.entries({ Presenze: player.appearances_season, Minuti: player.minutes_season,
                      Gol: player.goals_season, Assist: player.assists_season }).map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-1 rounded-md bg-bg-primary p-2">
                        <dt className="text-text-secondary">{label}</dt><dd>{value ?? 'N/D'}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </>
            ) : (
              <div
                className="mt-3 flex items-center justify-between gap-2 border-t border-border-subtle pt-3"
                onClick={(e) => e.stopPropagation()}
              >
                <TagSelect
                  value={player.tag}
                  tags={tags}
                  onAssign={async (tagId) => {
                    await assignPlayerTag(player.id, tagId)
                    onTagAssigned()
                  }}
                  onTagCreated={() => onTagAssigned()}
                />
                <button
                  onClick={() => onRequestRemove(player)}
                  className="rounded-sm px-2 py-1 text-xs font-medium text-text-muted hover:bg-danger/10 hover:text-danger"
                >
                  Rimuovi
                </button>
              </div>
            )}
          </Card>
        )
      })}
      </div>
    </>
  )
}
