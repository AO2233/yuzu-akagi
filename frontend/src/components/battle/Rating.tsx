import { useTranslation } from 'react-i18next'
import { Section } from './Tile'
import { setRatingMode, useHasRates, useRatingMode, useRatingStore, type RatingMode } from '@/stores/ratingStore'
import { useNumPlayers } from '@/stores/gameStore'
import type { HandRating, Loss, ValuePoint } from '@/lib/battle/rating'
import { useSeries, type Series } from './series'
import { kyokuLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Probability / expectation switch; probability needs rates (3p: the rank head). */
export function ModeSwitch() {
  const { t } = useTranslation()
  const hasRates = useHasRates()
  const mode = useRatingMode()
  const btn = (m: RatingMode, label: string, disabled: boolean) => (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={mode === m}
      onClick={() => setRatingMode(m)}
      title={disabled ? t('battle.rating.prob_3p') : undefined}
      className={cn(
        'px-1.5 py-px text-[10px] leading-4',
        mode === m ? 'bg-ai/15 text-ai' : 'text-muted-foreground hover:text-foreground',
        disabled && 'cursor-not-allowed opacity-40 hover:text-muted-foreground',
      )}
    >
      {label}
    </button>
  )
  return (
    <span className="inline-flex overflow-hidden rounded-sm border border-border">
      {btn('prob', t('battle.rating.mode_prob'), !hasRates)}
      {btn('exp', t('battle.rating.mode_exp'), false)}
    </span>
  )
}

/**
 * The tracked numbers at every decision of the game, one hand after another,
 * like a go engine's win-rate graph: they carry across hands.
 */
function Trend({ hands, series }: { hands: HandRating[]; series: Series[] }) {
  const pts = hands.flatMap((h, hi) => h.points.map((p) => ({ p, hand: hi })))
  if (pts.length < 2) return null
  const W = 300
  const H = 64
  // Fit the axis to the game so a few points of movement are visible, but
  // never zoom past a tenth of the full scale (that would only magnify noise).
  const s0 = series[0]
  const vals = pts.map(({ p }) => s0.get(p)).filter((v): v is number => v != null)
  const full = Math.abs(s0.hi - s0.lo)
  const mid = (Math.min(...vals) + Math.max(...vals)) / 2
  const half = Math.max(Math.max(...vals) - Math.min(...vals), full * 0.1) / 2 * 1.15
  const lo = s0.up ? mid - half : mid + half
  const hi = s0.up ? mid + half : mid - half
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H
  const starts = pts.map((p, i) => (i > 0 && p.hand !== pts[i - 1].hand ? i : -1)).filter((i) => i > 0)
  const line = (s: Series) =>
    pts
      .map(({ p }, i) => {
        const v = s.get(p)
        return v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`
      })
      .filter(Boolean)
      .join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-16 w-full" aria-hidden>
      {starts.map((i) => (
        <line key={i} x1={x(i)} x2={x(i)} y1={0} y2={H} className="stroke-border" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      ))}
      {[...series].reverse().map((s) => (
        <polyline key={s.label} points={line(s)} fill="none" className={s.stroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  )
}

const ZERO: Loss = { v: 0, first: 0, avoid: 0, rank: 0 }

function addLoss(a: Loss, b: Loss): Loss {
  const add = (x: number | null, y: number | null) => (x != null && y != null ? x + y : null)
  return { v: a.v + b.v, first: add(a.first, b.first), avoid: add(a.avoid, b.avoid), rank: add(a.rank, b.rank) }
}

/**
 * Our play from Epsilon's values, in one of two readings: P(1st) and
 * P(not last) (4p), or the expected final rank. It shows where we stand,
 * how that moved this hand and over the game (carried across hands), and
 * what our moves away from the AI cost. The AI's ranking serves every
 * reading: a better value is better in each.
 */
export function Rating({ className }: { className?: string }) {
  const { t } = useTranslation()
  const n = useNumPlayers()
  const mode = useRatingMode()
  const series = useSeries(mode, n)
  const hands = useRatingStore((s) => s.hands)
  const all = hands.flatMap((h) => h.points)
  const cur = hands[hands.length - 1]

  const meta = (
    <span className="flex items-center gap-2">
      {cur && <span>{kyokuLabel(cur.bakaze, cur.kyoku)}</span>}
      <ModeSwitch />
    </span>
  )

  if (all.length === 0) {
    return (
      <Section title={t('battle.rating.title')} meta={meta} className={className}>
        <p className="font-mono text-xs text-muted-foreground">{t('battle.rating.none')}</p>
      </Section>
    )
  }

  // Between hands (before our first decision) the standing is the last one seen.
  const now = all[all.length - 1]
  // The hand's change runs from where the previous hand left us.
  const before = hands.slice(0, -1).flatMap((h) => h.points)
  const handFrom = before[before.length - 1] ?? cur.points[0] ?? now
  const gameFrom = all[0]
  const handLoss = cur.loss
  const gameLoss = hands.reduce((a, h) => addLoss(a, h.loss), ZERO)

  const diff = (s: Series, from: ValuePoint) => {
    const a = s.get(now)
    const b = s.get(from)
    return a != null && b != null ? a - b : null
  }
  const tone = (s: Series, d: number | null) =>
    d == null || Math.abs(d) < 0.0005 ? '' : d > 0 === s.up ? 'text-good' : 'text-bad'
  // A cost as a change: rates drop, rank rises.
  const costAsDelta = (s: Series, l: Loss) => {
    const c = s.cost(l)
    return c == null ? null : s.up ? -c : c
  }

  const th = 'px-1.5 pb-1 font-sans text-[11px] font-normal text-muted-foreground'
  const td = 'border-t border-border/50 px-1.5 py-1'
  const cells = (vals: { text: string; cls: string }[]) => (
    <span className="inline-flex gap-1.5">
      {vals.map((v, i) => (
        <span key={i} className="inline-flex gap-1.5">
          {i > 0 && <span className="text-muted-foreground">/</span>}
          <span className={v.cls}>{v.text}</span>
        </span>
      ))}
    </span>
  )
  const row = (label: string, from: ValuePoint, loss: Loss, dev: number, dec: number) => (
    <tr>
      <th scope="row" className={cn(td, 'text-left font-sans font-normal text-muted-foreground')}>{label}</th>
      <td className={cn(td, 'text-right')}>
        {cells(series.map((s) => ({ text: s.delta(diff(s, from)), cls: tone(s, diff(s, from)) })))}
      </td>
      <td className={cn(td, 'text-right')}>
        {cells(
          series.map((s) => {
            const d = costAsDelta(s, loss)
            return { text: s.delta(d), cls: d ? 'text-warn' : '' }
          }),
        )}
      </td>
      <td className={cn(td, 'text-right')}>{dev}</td>
      <td className={cn(td, 'text-right')}>{dec > 0 ? `${Math.round(((dec - dev) / dec) * 100)}%` : '—'}</td>
    </tr>
  )

  const hint = mode === 'exp' ? t(n === 3 ? 'battle.rating.rank_hint_3p' : 'battle.rating.rank_hint') : t('battle.rating.rates_hint')
  const label = series.map((s) => s.label).join(' / ')

  return (
    <Section title={t('battle.rating.title')} meta={meta} className={className}>
      <div className="flex items-end gap-5 font-mono tabular-nums" title={hint}>
        {series.map((s) => (
          <div key={s.label} className="flex flex-col gap-1">
            <span className="font-sans text-[11px] leading-none text-muted-foreground">{s.label}</span>
            <span className={cn('text-2xl font-semibold leading-none', s.text)}>{s.fmt(s.get(now))}</span>
          </div>
        ))}
      </div>

      <div className="mt-2">
        {/* Both rates are monotone in the same value, so their curves always
            move together: one line carries the trend. */}
        <Trend hands={hands} series={series.slice(0, 1)} />
      </div>

      <table className="mt-1 w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
        <thead>
          <tr>
            <th className={th} />
            <th className={cn(th, 'text-right')} title={t('battle.rating.change_hint')}>
              {t('battle.rating.change')} {label}
            </th>
            <th className={cn(th, 'text-right')} title={t('battle.rating.loss_hint')}>
              {t('battle.rating.loss')}
            </th>
            <th className={cn(th, 'text-right')}>{t('battle.rating.dev')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.rating.agree')}</th>
          </tr>
        </thead>
        <tbody>
          {/* In the first hand the hand and the game are the same rows. */}
          {hands.length > 1 && row(t('battle.rating.hand'), handFrom, handLoss, cur.deviations, cur.decisions)}
          {row(
            t('battle.rating.game'),
            gameFrom,
            gameLoss,
            hands.reduce((a, h) => a + h.deviations, 0),
            hands.reduce((a, h) => a + h.decisions, 0),
          )}
        </tbody>
      </table>
    </Section>
  )
}
