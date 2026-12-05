import type { CSSProperties, ReactNode } from 'react'
import { Mahgen } from '@/components/Mahgen'
import { mjaiToMahgen } from '@/lib/tileIdx'
import type { TileSize } from '@/lib/mahgenRegistry'
import { cn } from '@/lib/utils'

type Size = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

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
      {/* One <mah-gen> per tile: mjaiToMahgen sorts, and a called set must
          keep its order (the claimed tile first). */}
      {list.map((t, i) => (
        <Mahgen key={`${i}-${t}`} seq={mjaiToMahgen([t])} kind={`tile-${size}` as TileSize} />
      ))}
    </span>
  )
}

/**
 * A block of the Game page: a one-line mono header ruled out to the right,
 * then the data. No card chrome — blocks are separated by the grid's lines.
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
    <section aria-label={title} className={cn('flex min-w-0 flex-col px-4 py-3', className)}>
      <header className="mb-2.5 flex items-center gap-2 font-mono text-[11px] leading-none text-muted-foreground">
        <span className="font-semibold text-foreground/70">{title}</span>
        <span className="h-px flex-1 bg-border" />
        {meta && <span className="flex items-center gap-3 tabular-nums">{meta}</span>}
      </header>
      <div className={cn('min-h-0', bodyClassName)}>{children}</div>
    </section>
  )
}
