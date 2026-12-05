import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HandRating } from '@/lib/battle/rating'
import { CAUSES, type TraceNode } from '@/lib/battle/trace'
import { relativeKind } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useGameStore } from '@/stores/gameStore'
import { CAUSE_STYLE } from './causeStyle'
import { handLabel, type Series } from './series'
import { Tile } from './Tile'

// The standing over the game: one line in runs coloured by what moved it
// (our choice, our draws, the others; the game between our decisions thin
// grey, the settlement dashed grey), each run over a soft area in its colour.
// Hands are faint bands. Hover reads any node.

const TOP = 176
const H = TOP + 4
const M = { l: 2, r: 54, t: 8 }

/** Round tick steps that give 3..4 ticks over the span. */
function ticks(lo: number, hi: number, steps: number[]): { lo: number; hi: number; at: number[] } {
  const span = hi - lo
  const step = steps.find((s) => span / s <= 4) ?? steps[steps.length - 1]
  const a = Math.floor(lo / step + 1e-9) * step
  const b = Math.ceil(hi / step - 1e-9) * step
  const at: number[] = []
  for (let v = a; v <= b + 1e-9; v += step) at.push(Number(v.toFixed(6)))
  return { lo: a, hi: b, at }
}

export function RatingChart({
  trace,
  hands,
  series,
  all,
  even = null,
  onHand,
}: {
  trace: TraceNode[]
  hands: HandRating[]
  series: Series
  all: Series[]
  /** An even game (every finish equally likely): a faint reference. */
  even?: number | null
  /** The hand under the pointer (null: none). */
  onHand?: (hand: number | null) => void
}) {
  const { t } = useTranslation()
  const gid = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const us = useGameStore((s) => s.game?.our_seat ?? null)
  const np = useGameStore((s) => s.game?.num_players ?? 4)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    setW(Math.round(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])

  const geo = useMemo(() => {
    const vals = trace.map((n) => series.get(n.at))
    const known = vals.filter((v): v is number => v != null)
    if (known.length < 2 || W === 0) return null
    const min = Math.min(...known)
    const max = Math.max(...known)
    // Never zoom past a fifth of the scale: that would only magnify noise.
    const full = Math.abs(series.hi - series.lo)
    const pad = Math.max(full * 0.2 - (max - min), 0) / 2 + (max - min) * 0.1
    const lo = Math.max(Math.min(series.lo, series.hi), min - pad)
    const hi = Math.min(Math.max(series.lo, series.hi), max + pad)
    const tk = ticks(lo, hi, series.up ? [0.05, 0.1, 0.2, 0.25] : [0.1, 0.25, 0.5, 1])
    const xmax = trace[trace.length - 1].x || 1
    const px = (x: number) => M.l + (x / xmax) * (W - M.l - M.r)
    const py = (v: number) => {
      const f = (v - tk.lo) / (tk.hi - tk.lo || 1)
      return M.t + (series.up ? 1 - f : f) * (TOP - M.t)
    }
    // Signed changes, "up" = better in either unit.
    const deltas = trace.map((n, i) => {
      if (i === 0 || n.cause == null || vals[i] == null || vals[i - 1] == null) return null
      const d = vals[i]! - vals[i - 1]!
      return series.up ? d : -d
    })
    // Runs of consecutive segments with one cause: a line and an area each.
    type Run = { cause: NonNullable<TraceNode['cause']>; pts: [number, number][] }
    const runs: Run[] = []
    trace.forEach((n, i) => {
      if (i === 0 || n.cause == null || vals[i] == null || vals[i - 1] == null) return
      const a: [number, number] = [px(trace[i - 1].x), py(vals[i - 1]!)]
      const b: [number, number] = [px(n.x), py(vals[i]!)]
      const last = runs[runs.length - 1]
      if (last && last.cause === n.cause && last.pts[last.pts.length - 1][0] === a[0]) last.pts.push(b)
      else runs.push({ cause: n.cause, pts: [a, b] })
    })
    const paths = runs.map((r) => {
      const line = r.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
      return { cause: r.cause, line, x0: Math.round(r.pts[0][0]), x1: Math.round(r.pts[r.pts.length - 1][0]) }
    })
    // One area under the whole line; the runs tint it in pixel-snapped strips.
    const all = trace
      .map((n, i) => (vals[i] == null ? null : `${px(n.x).toFixed(1)},${py(vals[i]!).toFixed(1)}`))
      .filter((p) => p != null)
    const area = `M${all.join('L')}L${px(trace[trace.length - 1].x).toFixed(1)},${TOP}L${px(trace[0].x).toFixed(1)},${TOP}Z`
    const bands = hands.map((h, k) => {
      const xs = trace.filter((n) => n.hand === k).map((n) => n.x)
      if (xs.length === 0) return null
      const before = trace.filter((n) => n.hand === k - 1).at(-1)?.x
      const next = trace.find((n) => n.hand === k + 1)?.x
      const x0 = before == null ? 0 : (Math.min(...xs) + before) / 2
      const x1 = next == null ? xmax : (Math.max(...xs) + next) / 2
      return { k, x0: px(x0), x1: px(x1), label: handLabel(h) }
    })
    return { tk, px, py, vals, deltas, paths, area, bands }
  }, [trace, hands, series, W])

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!geo) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left + M.l
    let best = 0
    trace.forEach((n, i) => {
      if (Math.abs(geo.px(n.x) - x) < Math.abs(geo.px(trace[best].x) - x)) best = i
    })
    setHover(best)
    onHand?.(trace[best].hand)
  }

  const fmtTick = (v: number) => (series.up ? `${Math.round(v * 100)}%` : v.toFixed(Math.abs(v % 1) < 1e-9 ? 0 : 2))
  const node = hover != null ? trace[hover] : null
  const lastV = geo?.vals[geo.vals.length - 1]
  const color = 'currentColor'

  return (
    <div ref={box} className="relative w-full select-none" style={{ height: H }}>
      {geo && (
        <svg width={W} height={H} className={cn("block overflow-visible font-mono tabular-nums", series.text)} role="img" aria-label={series.label}>
          <defs>
            {CAUSES.map((c) => (
              <linearGradient key={c} id={`${gid}${c}`} gradientUnits="userSpaceOnUse" x1="0" y1={M.t} x2="0" y2={TOP} className={CAUSE_STYLE[c].text}>
                <stop offset="0%" style={{ stopColor: 'currentColor', stopOpacity: 0.26 }} />
                <stop offset="100%" style={{ stopColor: 'currentColor', stopOpacity: 0 }} />
              </linearGradient>
            ))}
            <clipPath id={`${gid}area`}>
              <path d={geo.area} />
            </clipPath>
          </defs>

          {/* hands */}
          {geo.bands.map(
            (b) =>
              b && (
                <g key={b.k}>
                  {b.k % 2 === 1 && <rect x={b.x0} y={0} width={b.x1 - b.x0} height={H} className="fill-foreground/[0.03]" />}
                  {b.x1 - b.x0 > 34 && (
                    <text x={b.x0 + 6} y={TOP - 6} className="fill-muted-foreground/60 font-sans text-[10px]">
                      {b.label}
                    </text>
                  )}
                </g>
              ),
          )}

          {/* scale */}
          {geo.tk.at.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={geo.py(v)} y2={geo.py(v)} className="stroke-border/60" strokeDasharray="2 4" />
              <text x={W - M.r + 8} y={geo.py(v)} dy="0.32em" className="fill-muted-foreground/80 text-[10px]">
                {fmtTick(v)}
              </text>
            </g>
          ))}
          {even != null && even > Math.min(geo.tk.lo, geo.tk.hi) && even < Math.max(geo.tk.lo, geo.tk.hi) && (
            <line x1={M.l} x2={W - M.r} y1={geo.py(even)} y2={geo.py(even)} className="stroke-muted-foreground/50" strokeDasharray="1 3" />
          )}

          {/* level */}
          <g clipPath={`url(#${gid}area)`}>
            {geo.paths.map((p, i) => (
              <rect key={`a${i}`} x={p.x0} y={M.t} width={Math.max(0, p.x1 - p.x0)} height={TOP - M.t} fill={`url(#${gid}${p.cause})`} shapeRendering="crispEdges" />
            ))}
          </g>
          {geo.paths.map((p, i) => {
            const st = CAUSE_STYLE[p.cause]
            return (
              <path
                key={`l${i}`}
                d={p.line}
                fill="none"
                className={st.stroke}
                strokeWidth={st.width}
                strokeDasharray={st.dash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )
          })}
          {trace.map((n, i) => {
            const d = geo.deltas[i]
            if (n.cause !== 'choice' || geo.vals[i] == null || d == null) return null
            if (Math.abs(d) < (series.up ? 0.005 : 0.01)) return null
            return <circle key={i} cx={geo.px(n.x)} cy={geo.py(geo.vals[i]!)} r={4} className="fill-cause-choice stroke-background" strokeWidth={2} />
          })}

          {/* now */}
          {lastV != null && (
            <g>
              <circle cx={geo.px(trace[trace.length - 1].x)} cy={geo.py(lastV)} r={4} className="fill-background" style={{ stroke: color }} strokeWidth={2} />
              <rect x={W - M.r + 3} y={geo.py(lastV) - 9} width={M.r - 3} height={18} rx={4} style={{ fill: color }} />
              <text x={W - M.r + 3 + (M.r - 3) / 2} y={geo.py(lastV)} dy="0.34em" textAnchor="middle" className="fill-background text-[10px] font-semibold">
                {series.fmt(lastV)}
              </text>
            </g>
          )}

          {/* hover */}
          {node && (
            <g pointerEvents="none">
              <line x1={geo.px(node.x)} x2={geo.px(node.x)} y1={0} y2={H} className="stroke-foreground/25" />
              {geo.vals[hover!] != null && (
                <circle cx={geo.px(node.x)} cy={geo.py(geo.vals[hover!]!)} r={5} className="fill-background" style={{ stroke: color }} strokeWidth={2.5} />
              )}
            </g>
          )}
          <rect
            x={M.l}
            y={0}
            width={Math.max(0, W - M.l - M.r)}
            height={H}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => {
              setHover(null)
              onHand?.(null)
            }}
          />
        </svg>
      )}

      {node && geo && (
        <div
          className="pointer-events-none absolute top-1 z-10 w-44 rounded-lg border border-border/60 bg-popover/95 px-3 py-2 font-mono text-[11px] text-popover-foreground shadow-lg backdrop-blur tabular-nums"
          style={{ left: geo.px(node.x) > W / 2 ? geo.px(node.x) - 188 : geo.px(node.x) + 12 }}
        >
          <div className="mb-1.5 flex items-center gap-1.5 font-sans text-muted-foreground">
            <span>{handLabel(hands[node.hand])}</span>
            {node.discard && (
              <span className="ml-auto inline-flex items-center gap-1 text-foreground">
                {t(`battle.seat_full.${relativeKind(node.discard.actor, us, np)}`)}
                <Tile tiles={node.discard.pai} size="xs" />
              </span>
            )}
          </div>
          {all.map((s) => (
            <div key={s.label} className="flex items-baseline justify-between gap-3">
              <span className="font-sans text-muted-foreground">{s.label}</span>
              <span className="font-semibold">{s.fmt(s.get(node.at))}</span>
            </div>
          ))}
          {node.cause && geo.deltas[hover!] != null && (
            <div className="mt-1.5 flex items-center gap-1.5 border-t border-border/60 pt-1.5">
              <span className={cn('size-2 rounded-full', CAUSE_STYLE[node.cause].swatch)} />
              <span className="font-sans text-muted-foreground">{t(`battle.rating.cause.${node.cause}`)}</span>
              <span className="ml-auto">{series.delta(series.up ? geo.deltas[hover!]! : -geo.deltas[hover!]!)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
