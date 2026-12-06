import type { CSSProperties, ReactNode } from 'react'
import { useTileUrl } from '@/lib/tileImages'
import { cn } from '@/lib/utils'

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** Tile height per size, in px at tile scale 1 (Settings → tile size sets `--tile-scale`). */
const HEIGHT: Record<Size, number> = { xs: 22, sm: 30, md: 42, lg: 60, xl: 84 }

function TileImg({ tile, size }: { tile: string; size: Size }) {
  const { seq, url } = useTileUrl(tile)
  const height = `calc(${HEIGHT[size]}px * var(--tile-scale, 1))`
  // Until its picture is first drawn, hold the tile's place (3:4).
  if (!url) return <span className="inline-block" style={{ height, aspectRatio: '3 / 4' }} />
  return <img src={url} alt={seq} draggable={false} className="block w-auto select-none" style={{ height }} />
}

/** One tile (or a short group, kept in the given order) at a fixed height. */
export function Tile({
  tiles,
  size = 'sm',
  className,
  style,
}: {
  tiles: string | string[]
  size?: Size
  className?: string
  style?: CSSProperties
}) {
  const list = Array.isArray(tiles) ? tiles : [tiles]
  if (!list.length) return null
  return (
    <span className={cn('inline-flex leading-[0]', className)} style={style}>
      {/* One picture per tile, in the given order (a called set keeps the
          claimed tile first). Keyed by position: a change swaps the picture. */}
      {list.map((t, i) => (
        <TileImg key={i} tile={t} size={size} />
      ))}
    </span>
  )
}

/**
 * A block of the Game page: a soft panel with a quiet label on top, the same
 * grouping as the rest of the app.
 */
export function Section({
  title,
  meta,
  className,
  bodyClassName,
  children,
}: {
  title: string
  /** Right-hand header data (counts, totals). */
  meta?: ReactNode
  className?: string
  bodyClassName?: string
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn('flex min-w-0 flex-col rounded-2xl bg-muted/50 px-4 pt-3 pb-4 dark:bg-muted/30', className)}
    >
      <header className="mb-3 flex min-h-5 items-center gap-2 text-xs leading-none text-muted-foreground">
        <span className="font-medium">{title}</span>
        {meta && <span className="ml-auto flex items-center gap-3 font-mono tabular-nums">{meta}</span>}
      </header>
      <div className={cn('min-h-0', bodyClassName)}>{children}</div>
    </section>
  )
}
