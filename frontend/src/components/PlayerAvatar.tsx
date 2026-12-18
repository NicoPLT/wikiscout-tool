interface PlayerAvatarProps {
  player: { full_name: string; photo_url: string | null }
  size: string
  lazy?: boolean
}

export function PlayerAvatar({ player, size, lazy = false }: PlayerAvatarProps) {
  return (
    <div aria-hidden="true" className={`${size} relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-bg-surface-hover text-xs text-text-muted`}>
      {player.full_name.trim().charAt(0).toUpperCase()}
      {player.photo_url && (
        <img
          key={player.photo_url}
          src={player.photo_url}
          alt=""
          loading={lazy ? 'lazy' : 'eager'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
          onError={event => { event.currentTarget.hidden = true }}
        />
      )}
    </div>
  )
}
