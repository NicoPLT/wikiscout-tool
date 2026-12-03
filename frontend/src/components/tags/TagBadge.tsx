import { hexToRgba } from '../../lib/ratingScale'
import type { Tag } from '../../types/player'

/** Versione statica di TagSelect, usata dalla pagina LIVE in sola lettura. */
export function TagBadge({ tag }: { tag: Tag | null }) {
  if (!tag) return <span className="text-xs text-text-muted">Nessun tag</span>
  return (
    <span
      className="inline-flex h-7 items-center rounded-sm px-2 text-xs font-medium"
      style={{ backgroundColor: hexToRgba(tag.color, 0.2), color: tag.color }}
    >
      {tag.name}
    </span>
  )
}
