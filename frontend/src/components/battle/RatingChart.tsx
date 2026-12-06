import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as echarts from 'echarts/core'
import { LineChart, ScatterChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { HandRating } from '@/lib/battle/rating'
import type { TraceNode } from '@/lib/battle/trace'
import { relativeKind } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useGameStore } from '@/stores/gameStore'
import { CAUSE_STYLE } from './causeStyle'
import { handLabel, type Series } from './series'
import { Tile } from './Tile'

echarts.use([LineChart, ScatterChart, GridComponent, TooltipComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, VisualMapComponent, CanvasRenderer])

// The standing over the game, drawn with ECharts on a canvas: an update
// redraws pixels instead of rebuilding an SVG tree (which, in WebKitGTK,
// piled up memory with every event until the page crawled). One line, each
// segment in the colour of what moved it (the legend under the chart), a soft
// area under it, the hands as faint bands, a dot where our own choice moved
// it. The slider under it zooms into any stretch; the wheel zooms too. The
// whole game is in view by default.

const H = 210

type Row = { x: number; v: number | null; d: number | null; dot: boolean }

/**
 * A CSS colour (variables, oklch, color-mix…) as rgba(), which is all the
 * chart's colour parser reads: the computed value goes through a 1×1 canvas.
 */
let probe: CanvasRenderingContext2D | null = null
function resolve(css: string): string {
  const el = document.createElement('span')
  el.style.color = css
  el.style.display = 'none'
  document.body.appendChild(el)
  const computed = getComputedStyle(el).color
  el.remove()
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!probe) return computed
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = computed
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`
}
const alpha = (rgba: string, a: number) => {
  const m = rgba.match(/[\d.]+/g)
  return m ? `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${(Number(m[3] ?? 1) * a).toFixed(3)})` : rgba
}

/** Bumps when the theme changes (class / custom properties on <html>). */
function useThemeVersion(): number {
  const [v, setV] = useState(0)
  useEffect(() => {
    const mo = new MutationObserver(() => setV((x) => x + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
    return () => mo.disconnect()
  }, [])
  return v
}

/** Round tick steps that give 3..4 ticks over the span. */
function ticks(lo: number, hi: number, steps: number[]): { lo: number; hi: number } {
  const span = hi - lo
  const step = steps.find((s) => span / s <= 4) ?? steps[steps.length - 1]
  return { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step }
}

export const RatingChart = memo(function RatingChart({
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
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const live = useRef({ trace, onHand })
  useLayoutEffect(() => {
    live.current = { trace, onHand }
  })
  const [hover, setHover] = useState<{ i: number; left: number; width: number } | null>(null)
  const theme = useThemeVersion()

  const geo = useMemo(() => {
    const vals = trace.map((n) => series.get(n.at))
    const known = vals.filter((v): v is number => v != null)
    const rows: Row[] = trace.map((n, i) => {
      const prev = i > 0 ? vals[i - 1] : null
      const v = vals[i]
      // Signed change, "up" = better in either unit.
      const d = n.cause != null && v != null && prev != null ? (series.up ? v - prev : prev - v) : null
      const dot = n.cause === 'choice' && d != null && Math.abs(d) >= (series.up ? 0.005 : 0.01)
      return { x: n.x, v, d, dot }
    })
    const xmax = trace.at(-1)?.x ?? 1
    const bands = hands.map((h, k) => {
      const xs = trace.filter((n) => n.hand === k).map((n) => n.x)
      if (xs.length === 0) return null
      const before = trace.filter((n) => n.hand === k - 1).at(-1)?.x
      const next = trace.find((n) => n.hand === k + 1)?.x
      const x0 = before == null ? 0 : (Math.min(...xs) + before) / 2
      const x1 = next == null ? xmax : (Math.max(...xs) + next) / 2
      return { k, x0, x1, label: handLabel(h) }
    })
    if (known.length < 2) return { rows, bands, range: null }
    const min = Math.min(...known)
    const max = Math.max(...known)
    // Never zoom past a fifth of the scale: that would only magnify noise.
    const full = Math.abs(series.hi - series.lo)
    const pad = Math.max(full * 0.2 - (max - min), 0) / 2 + (max - min) * 0.1
    const lo = Math.max(Math.min(series.lo, series.hi), min - pad)
    const hi = Math.min(Math.max(series.lo, series.hi), max + pad)
    return { rows, bands, range: ticks(lo, hi, series.up ? [0.05, 0.1, 0.2, 0.25] : [0.1, 0.25, 0.5, 1]) }
  }, [trace, hands, series])

  // The chart: made once, resized with its box, disposed with the component.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const c = echarts.init(el, null, { renderer: 'canvas' })
    chart.current = c
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(el)
    // Hover: the node nearest the pointer, read in our own card.
    c.getZr().on('mousemove', (e) => {
      const { trace: tr, onHand: oh } = live.current
      if (!c.containPixel('grid', [e.offsetX, e.offsetY]) || tr.length === 0) {
        setHover(null)
        oh?.(null)
        return
      }
      const [x] = c.convertFromPixel('grid', [e.offsetX, e.offsetY]) as number[]
      let best = 0
      tr.forEach((n, i) => {
        if (Math.abs(n.x - x) < Math.abs(tr[best].x - x)) best = i
      })
      setHover({ i: best, left: e.offsetX, width: el.clientWidth })
      oh?.(tr[best].hand)
    })
    c.getZr().on('globalout', () => {
      setHover(null)
      live.current.onHand?.(null)
    })
    return () => {
      ro.disconnect()
      c.dispose()
      chart.current = null
    }
  }, [])

  // Everything drawn, merged into the chart: the zoom the user set is kept.
  useEffect(() => {
    const c = chart.current
    if (!c || !geo.range) return
    const color = resolve(series.color)
    const muted = resolve('var(--color-muted-foreground)')
    const border = resolve('var(--color-border)')
    const fg = resolve('var(--color-foreground)')
    const causeColor = Object.fromEntries(Object.entries(CAUSE_STYLE).map(([k, s]) => [k, resolve(s.color)]))
    // Segment colours: each segment [x(i-1), x(i)] in the colour of node i's cause.
    const pieces = trace.flatMap((n, i) =>
      i > 0 && n.cause ? [{ gt: trace[i - 1].x, lte: n.x, color: causeColor[n.cause] }] : [],
    )
    const fmt = (v: number) => (series.up ? `${Math.round(v * 100)}%` : v.toFixed(2))
    c.setOption(
      {
        animation: false,
        grid: { left: 4, right: 48, top: 10, bottom: 28 },
        xAxis: { type: 'value', min: 'dataMin', max: 'dataMax', show: false },
        yAxis: {
          type: 'value',
          position: 'right',
          inverse: !series.up,
          min: geo.range.lo,
          max: geo.range.hi,
          splitNumber: 4,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: muted, fontSize: 11, formatter: fmt },
          splitLine: { lineStyle: { color: border, type: 'dashed' } },
        },
        tooltip: { trigger: 'axis', showContent: false, axisPointer: { type: 'line', lineStyle: { color: alpha(fg, 0.25), width: 1 } } },
        visualMap: { show: false, dimension: 0, seriesIndex: 0, pieces, outOfRange: { color } },
        dataZoom: [
          { type: 'inside', filterMode: 'none' },
          {
            // A thin track, the window tinted, small round handles; no preview.
            type: 'slider',
            filterMode: 'none',
            height: 6,
            bottom: 10,
            left: 4,
            right: 48,
            showDetail: false,
            showDataShadow: false,
            brushSelect: false,
            borderColor: 'transparent',
            borderRadius: 3,
            backgroundColor: alpha(fg, 0.05),
            fillerColor: alpha(color, 0.14),
            handleIcon: 'circle',
            handleSize: 12,
            handleStyle: { color: resolve('var(--color-background)'), borderColor: alpha(fg, 0.25), borderWidth: 1 },
            moveHandleSize: 0,
            emphasis: { handleStyle: { borderColor: color } },
          },
        ],
        series: [
          {
            type: 'line',
            data: geo.rows.map((r) => [r.x, r.v]),
            showSymbol: false,
            connectNulls: true,
            lineStyle: { width: 2 },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: alpha(color, 0.18) },
                { offset: 1, color: alpha(color, 0) },
              ]),
              origin: series.up ? 'start' : 'end',
            },
            markArea: {
              silent: true,
              itemStyle: { color: alpha(fg, 0.035) },
              label: { show: true, position: 'insideBottomLeft', color: alpha(muted, 0.7), fontSize: 10 },
              data: geo.bands.flatMap((b) => (b && b.k % 2 === 1 ? [[{ xAxis: b.x0, name: b.label }, { xAxis: b.x1 }]] : [])),
            },
            markLine:
              even == null
                ? { data: [] }
                : { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: alpha(muted, 0.5), type: 'dotted', width: 1 }, data: [{ yAxis: even }] },
          },
          {
            type: 'scatter',
            silent: true,
            symbolSize: 7,
            itemStyle: { color: causeColor.choice, borderColor: resolve('var(--color-background)'), borderWidth: 1.5 },
            data: geo.rows.flatMap((r) => (r.dot && r.v != null ? [[r.x, r.v]] : [])),
          },
        ],
      },
      { lazyUpdate: true },
    )
  }, [geo, trace, series, even, theme])

  const node = hover ? trace[hover.i] : null
  return (
    <div className="relative w-full select-none" style={{ height: H }}>
      <div ref={box} className="absolute inset-0" />
      {node && hover && (
        <div className="pointer-events-none absolute top-1 z-10" style={{ left: hover.left > hover.width / 2 ? hover.left - 188 : hover.left + 12 }}>
          <NodeTip trace={trace} hands={hands} rows={geo.rows} series={series} all={all} i={hover.i} />
        </div>
      )}
    </div>
  )
})

/** The hover card: the hand, the discard it follows, every reading, what moved it. */
function NodeTip({
  trace,
  hands,
  rows,
  series,
  all,
  i,
}: {
  trace: TraceNode[]
  hands: HandRating[]
  rows: Row[]
  series: Series
  all: Series[]
  i: number
}) {
  const { t } = useTranslation()
  const us = useGameStore((s) => s.game?.our_seat ?? null)
  const np = useGameStore((s) => s.game?.num_players ?? 4)
  const node = trace[i]
  if (!node) return null
  const d = rows[i].d
  return (
    <div className="w-44 rounded-lg border border-border/60 bg-popover px-3 py-2 font-mono text-[11px] text-popover-foreground shadow-md tabular-nums">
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
      {node.cause && d != null && (
        <div className="mt-1.5 flex items-center gap-1.5 border-t border-border/60 pt-1.5">
          <span className={cn('size-2 rounded-full', CAUSE_STYLE[node.cause].swatch)} />
          <span className="font-sans text-muted-foreground">{t(`battle.rating.cause.${node.cause}`)}</span>
          <span className="ml-auto">{series.delta(series.up ? d : -d)}</span>
        </div>
      )}
    </div>
  )
}
