import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HandRating } from '@/lib/battle/rating'
import type { TraceNode } from '@/lib/battle/trace'
import { CAUSE_STYLE } from './causeStyle'
import { kyokuLabel, relativeKind } from '@/lib/format'
import { useGameStore } from '@/stores/gameStore'
import { Tile } from './Tile'
import { cn } from '@/lib/utils'
import type { Series } from './series'

// The standing over the game, drawn in pixels (crisp text, no stretched
// strokes): a y axis fitted to the game on round steps, hands as alternating
// bands with their names, and the line in segments coloured by what moved
// the standing (our choice, the others, our draws; the settlement between
// hands dashed). Hover reads any node.

const H = 184

const handLabel = (h: HandRating) => `${kyokuLabel(h.bakaze, h.kyoku)}${h.honba > 0 ? ` ${h.honba}` : ''}`
const M = { l: 38, r: 46, t: 22, b: 10 }

/** Round tick steps that give 3..6 ticks over the span. */
function ticks(lo: number, hi: number, steps: number[]): { lo: number; hi: number; at: number[] } {
  const span = hi - lo
  const step = steps.find((s) => span / s <= 5) ?? steps[steps.length - 1]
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
}: {
  trace: TraceNode[]
  hands: HandRating[]
  /** The series drawn. */
  series: Series
  /** Every series of the mode, read out on hover. */
  all: Series[]
  /** The value of an even game (no skill, no luck): a dashed reference. */
  even?: number | null
}) {
  const { t } = useTranslation()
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
    const vals = trace.map((n) => series.get(n.at)).filter((v): v is number => v != null)
    if (vals.length < 2 || W === 0) return null
    const min = Math.min(...vals)
    const max = Math.max(...vals)
    // Never zoom past a fifth of the scale: that would only magnify noise.
    const full = Math.abs(series.hi - series.lo)
    const pad = Math.max(full * 0.2 - (max - min), 0) / 2 + (max - min) * 0.08
    const lo = Math.max(Math.min(series.lo, series.hi), min - pad)
    const hi = Math.min(Math.max(series.lo, series.hi), max + pad)
    const steps = series.up ? [0.02, 0.05, 0.1, 0.2, 0.25] : [0.05, 0.1, 0.25, 0.5, 1]
    const tk = ticks(lo, hi, steps)
    const xmax = trace[trace.length - 1].x || 1
    const px = (x: number) => M.l + (x / xmax) * (W - M.l - M.r)
    // Rates grow upwards; the rank's best (1st) is at the top.
    const py = (v: number) => {
      const f = (v - tk.lo) / (tk.hi - tk.lo || 1)
      return M.t + (series.up ? 1 - f : f) * (H - M.t - M.b)
    }
    const bands = hands.map((h, k) => {
      const xs = trace.filter((n) => n.hand === k).map((n) => n.x)
      if (xs.length === 0) return null
      const x0 = k === 0 ? 0 : (Math.min(...xs) + (trace.filter((n) => n.hand === k - 1).at(-1)?.x ?? 0)) / 2
      const next = trace.find((n) => n.hand === k + 1)
      const x1 = next ? (Math.max(...xs) + next.x) / 2 : xmax
      return { k, x0: px(x0), x1: px(x1), label: handLabel(h) }
    })
    return { tk, px, py, bands }
  }, [trace, hands, series, W])

  const fmtTick = (v: number, top: boolean) =>
    series.up ? `${Math.round(v * 100)}${top ? '%' : ''}` : v.toFixed(Math.abs(v % 1) < 1e-9 ? 0 : 2)
  const topTick = geo ? (series.up ? geo.tk.at[geo.tk.at.length - 1] : geo.tk.at[0]) : null

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!geo) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - r.left + M.l
    let best = 0
    trace.forEach((n, i) => {
      if (Math.abs(geo.px(n.x) - x) < Math.abs(geo.px(trace[best].x) - x)) best = i
    })
    setHover(best)
  }

  const node = hover != null ? trace[hover] : null
  const prev = hover != null && hover > 0 ? trace[hover - 1] : null
  const last = trace[trace.length - 1]

  return (
    <div ref={box} className="relative w-full" style={{ height: H }}>
      {geo && (
        <svg width={W} height={H} className="block font-mono" role="img" aria-label={series.label}>
          {geo.bands.map(
            (b) =>
              b && (
                <g key={b.k}>
                  {b.k % 2 === 1 && <rect x={b.x0} y={M.t - 14} width={b.x1 - b.x0} height={H - M.t - M.b + 14} className="fill-foreground/[0.035]" />}
                  {b.x1 - b.x0 > 26 && (
                    <text x={b.x0 + 4} y={M.t - 5} className="fill-muted-foreground text-[10px]">
                      {b.label}
                    </text>
                  )}
                </g>
              ),
          )}
          {geo.tk.at.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={geo.py(v)} y2={geo.py(v)} className="stroke-border" strokeWidth={1} />
              <text x={M.l - 6} y={geo.py(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px]">
                {fmtTick(v, v === topTick)}
              </text>
            </g>
          ))}
          {even != null && even >= Math.min(geo.tk.lo, geo.tk.hi) && even <= Math.max(geo.tk.lo, geo.tk.hi) && (
            <g>
              <line x1={M.l} x2={W - M.r} y1={geo.py(even)} y2={geo.py(even)} className="stroke-muted-foreground/60" strokeDasharray="1 3" strokeWidth={1} />
              <text x={W - M.r + 6} y={geo.py(even)} dy="0.32em" className="fill-muted-foreground text-[10px]">
                {t('battle.rating.even')}
              </text>
            </g>
          )}
          {trace.map((n, i) => {
            if (i === 0 || n.cause == null) return null
            const a = series.get(trace[i - 1].at)
            const b = series.get(n.at)
            if (a == null || b == null) return null
            const st = CAUSE_STYLE[n.cause]
            return (
              <line
                key={i}
                x1={geo.px(trace[i - 1].x)}
                y1={geo.py(a)}
                x2={geo.px(n.x)}
                y2={geo.py(b)}
                className={st.stroke}
                strokeWidth={st.width}
                strokeDasharray={st.dash}
                strokeLinecap="round"
              />
            )
          })}
          {/* Choices that cost something visible get a marker. */}
          {trace.map((n, i) => {
            if (n.cause !== 'choice') return null
            const a = series.get(trace[i - 1].at)
            const b = series.get(n.at)
            if (a == null || b == null || Math.abs(b - a) < (series.up ? 0.005 : 0.01)) return null
            return <circle key={i} cx={geo.px(n.x)} cy={geo.py(b)} r={3.5} className="fill-cause-choice stroke-background" strokeWidth={1.5} />
          })}
          {(() => {
            const v = series.get(last.at)
            if (v == null) return null
            return (
              <g>
                <circle cx={geo.px(last.x)} cy={geo.py(v)} r={4} className="fill-foreground stroke-background" strokeWidth={2} />
                <text x={geo.px(last.x) + 8} y={geo.py(v)} dy="0.32em" className="fill-foreground text-[11px] font-semibold">
                  {series.fmt(v)}
                </text>
              </g>
            )
          })()}
          {node &&
            (() => {
              const v = series.get(node.at)
              const x = geo.px(node.x)
              return (
                <g pointerEvents="none">
                  <line x1={x} x2={x} y1={M.t - 4} y2={H - M.b} className="stroke-foreground/30" strokeWidth={1} />
                  {v != null && <circle cx={x} cy={geo.py(v)} r={4.5} className="fill-background stroke-foreground" strokeWidth={2} />}
                </g>
              )
            })()}
          <rect
            x={M.l}
            y={0}
            width={Math.max(0, W - M.l - M.r)}
            height={H}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}
      {node && geo && (
        <div
          className="pointer-events-none absolute z-10 min-w-36 rounded-md border border-border bg-popover px-2.5 py-1.5 font-mono text-[11px] text-popover-foreground shadow-md tabular-nums"
          style={{
            top: 4,
            left: Math.min(Math.max(geo.px(node.x) + 10, 0), W - 160),
          }}
        >
          <div className="mb-1 flex items-center gap-2 font-sans text-muted-foreground">
            <span>{handLabel(hands[node.hand])}</span>
            {node.discard && (
              <span className="inline-flex items-center gap-1 text-foreground">
                {t(`battle.seat_full.${relativeKind(node.discard.actor, us, np)}`)}
                <Tile tiles={node.discard.pai} size="xs" />
              </span>
            )}
            {node.cause && (
              <span className="ml-auto inline-flex items-center gap-1">
                <span className={cn('inline-block size-2 rounded-full', CAUSE_STYLE[node.cause].swatch)} />
                {t(`battle.rating.cause.${node.cause}`)}
              </span>
            )}
          </div>
          {all.map((s) => {
            const v = s.get(node.at)
            const p = prev ? s.get(prev.at) : null
            return (
              <div key={s.label} className="flex items-baseline gap-3">
                <span className="font-sans text-muted-foreground">{s.label}</span>
                <span className="ml-auto font-semibold">{s.fmt(v)}</span>
                <span className="w-12 text-right text-muted-foreground">{v != null && p != null ? s.delta(v - p) : ''}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
