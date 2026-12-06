import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { pct, pp } from '@/lib/battle/standing'
import type { HandRating, Loss } from '@/lib/battle/rating'
import { kyokuLabel } from '@/lib/format'
import type { Reading } from '@/lib/battle/trace'
import type { RatingMode } from '@/stores/ratingStore'

/** One number the rating tracks, read off a decision's point. */
export type Series = {
  label: string
  get: (p: Reading) => number | null
  /** What a move off the AI cost in this unit (≥ 0), from the move's loss. */
  cost: (l: Loss) => number | null
  /** Higher is better (rates) or lower is (rank). */
  up: boolean
  lo: number
  hi: number
  fmt: (x: number | null) => string
  delta: (x: number | null) => string
  stroke: string
  text: string
  /** The same colour as a CSS value, for the chart. */
  color: string
}

const rankDelta = (x: number | null) => {
  if (x == null || Number.isNaN(x)) return '—'
  if (Math.abs(x) < 0.005) return '0.00'
  return `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}`
}

/** Stable per (mode, n, language): the chart's geometry is memoised on it. */
export function useSeries(mode: RatingMode, n: number): Series[] {
  const { t } = useTranslation()
  return useMemo(() => makeSeries(mode, n, t), [mode, n, t])
}

function makeSeries(mode: RatingMode, n: number, t: TFunction): Series[] {
  if (mode === 'exp') {
    return [
      {
        label: t('battle.rating.rank'),
        get: (p) => p.rank,
        cost: (l) => l.rank,
        up: false,
        lo: n,
        hi: 1,
        fmt: (x) => (x == null ? '—' : x.toFixed(2)),
        delta: rankDelta,
        stroke: 'stroke-ai',
        text: 'text-ai',
        color: 'var(--color-ai)',
      },
    ]
  }
  const rate = (label: string, get: (p: Reading) => number | null, cost: (l: Loss) => number | null, stroke: string, text: string, color: string): Series => ({
    label,
    get,
    cost,
    up: true,
    lo: 0,
    hi: 1,
    fmt: (x) => (x == null ? '—' : `${pct(x)}%`),
    delta: pp,
    stroke,
    text,
    color,
  })
  return [
    rate(t('battle.rating.first'), (p) => p.first, (l) => l.first, 'stroke-ai', 'text-ai', 'var(--color-ai)'),
    rate(t('battle.rating.avoid', { n }), (p) => p.avoid, (l) => l.avoid, 'stroke-good', 'text-good', 'var(--color-good)'),
  ]
}


export const handLabel = (h: HandRating) => `${kyokuLabel(h.bakaze, h.kyoku)}${h.honba > 0 ? `·${h.honba}` : ''}`
