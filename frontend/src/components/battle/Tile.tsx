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
