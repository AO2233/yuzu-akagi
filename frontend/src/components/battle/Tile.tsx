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

/** The page's card: hairline border, no title bar — content carries itself. */
export function Panel({
  className,
  children,
  style,
  label,
}: {
  className?: string
  children: ReactNode
  style?: CSSProperties
  /** Accessible name for the region (not shown). */
  label?: string
}) {
  return (
    <section
      aria-label={label}
      className={cn('min-w-0 rounded-xl border border-border bg-card p-4', className)}
      style={style}
    >
      {children}
    </section>
  )
}
