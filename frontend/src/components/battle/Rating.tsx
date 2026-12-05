import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Section } from './Tile'
import { setRatingMode, useHasRates, useRatingMode, useRatingStore, type RatingMode } from '@/stores/ratingStore'
import { useNumPlayers } from '@/stores/gameStore'
import { buildTrace, CAUSES, splitChange } from '@/lib/battle/trace'
import { useSeries } from './series'
import { RatingChart } from './RatingChart'
import { CAUSE_STYLE } from './causeStyle'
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
 * Our play from Epsilon's values, in one of two readings: P(1st) and
 * P(not last) (4p), or the expected final rank. The headline numbers are where
 * we stand (and pick the series drawn); the chart is the game so far, its
 * segments coloured by what moved the standing; the table splits the hand's
 * and the game's change into those causes. The parts sum to the change.
 */
export function Rating({ className }: { className?: string }) {
  const { t } = useTranslation()
  const n = useNumPlayers()
  const mode = useRatingMode()
  const series = useSeries(mode, n)
  const hands = useRatingStore((s) => s.hands)
  const [pick, setPick] = useState(0)
  const trace = useMemo(() => buildTrace(hands), [hands])
  const cur = hands[hands.length - 1]
  const drawn = series[Math.min(pick, series.length - 1)]

  const meta = (
    <span className="flex items-center gap-2">
      {cur && <span>{kyokuLabel(cur.bakaze, cur.kyoku)}</span>}
      <ModeSwitch />
    </span>
  )

  if (trace.length === 0) {
    return (
      <Section title={t('battle.rating.title')} meta={meta} className={className}>
        <p className="font-mono text-xs text-muted-foreground">{t('battle.rating.none')}</p>
      </Section>
    )
  }

  const now = trace[trace.length - 1].at
  // An even game: every finish equally likely.
  const even = (s: typeof drawn) => (s.up ? (s === series[0] ? 1 / n : (n - 1) / n) : (n + 1) / 2)
  const causes = CAUSES.filter((c) => trace.some((x) => x.cause === c))
  const hint = mode === 'exp' ? t(n === 3 ? 'battle.rating.rank_hint_3p' : 'battle.rating.rank_hint') : t('battle.rating.rates_hint')

  const tone = (d: number | null) =>
    d == null || Math.abs(d) < (drawn.up ? 0.0005 : 0.005) ? '' : d > 0 === drawn.up ? 'text-good' : 'text-bad'
  const th = 'px-1.5 pb-1 font-sans text-[11px] font-normal text-muted-foreground'
  const td = 'border-t border-border/50 px-1.5 py-1.5'
  const row = (label: string, fromHand: number, dev: number, dec: number) => {
    const sp = splitChange(trace, drawn.get, fromHand)
    const total = causes.reduce<number | null>((a, c) => (sp[c] == null ? a : (a ?? 0) + sp[c]!), null)
    return (
      <tr>
        <th scope="row" className={cn(td, 'text-left font-sans font-normal text-muted-foreground')}>{label}</th>
        <td className={cn(td, 'text-right font-semibold', tone(total))}>{drawn.delta(total)}</td>
        {causes.map((c) => (
          <td key={c} className={cn(td, 'text-right')}>{sp[c] == null ? '—' : drawn.delta(sp[c])}</td>
        ))}
        <td className={cn(td, 'text-right')}>{dev}</td>
        <td className={cn(td, 'text-right')}>{dec > 0 ? `${Math.round(((dec - dev) / dec) * 100)}%` : '—'}</td>
      </tr>
    )
  }

  return (
    <Section title={t('battle.rating.title')} meta={meta} className={className}>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2 font-mono tabular-nums" title={hint}>
        {series.map((s, i) => (
          <button
            key={s.label}
            type="button"
            aria-pressed={drawn === s}
            onClick={() => setPick(i)}
            className={cn(
              'flex flex-col items-start gap-1.5 border-b-2 pb-1 text-left transition-colors',
              drawn === s ? 'border-foreground/60' : 'border-transparent opacity-60 hover:opacity-100',
              series.length === 1 && 'pointer-events-none border-transparent',
            )}
          >
            <span className="font-sans text-xs leading-none text-muted-foreground">{s.label}</span>
            <span className={cn('text-4xl font-semibold leading-none tracking-tight', s.text)}>{s.fmt(s.get(now))}</span>
          </button>
        ))}
      </div>

      <div className="mt-3">
        <RatingChart trace={trace} hands={hands} series={drawn} all={series} even={even(drawn)} />
      </div>

      <table className="mt-2 w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
        <thead>
          <tr>
            <th className={th} />
            <th className={cn(th, 'text-right')} title={t('battle.rating.change_hint')}>
              {t('battle.rating.change')}
            </th>
            {causes.map((c) => (
              <th key={c} className={cn(th, 'text-right')} title={t(`battle.rating.cause_hint.${c}`)}>
                <span className="inline-flex items-center gap-1.5">
                  <span className={cn('inline-block h-0.5 w-3 rounded-full', CAUSE_STYLE[c].swatch, c === 'settle' && 'opacity-60')} />
                  {t(`battle.rating.cause.${c}`)}
                </span>
              </th>
            ))}
            <th className={cn(th, 'text-right')}>{t('battle.rating.dev')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.rating.agree')}</th>
          </tr>
        </thead>
        <tbody>
          {hands.length > 1 && row(t('battle.rating.hand'), hands.length - 1, cur.deviations, cur.decisions)}
          {row(
            t('battle.rating.game'),
            0,
            hands.reduce((a, h) => a + h.deviations, 0),
            hands.reduce((a, h) => a + h.decisions, 0),
          )}
        </tbody>
      </table>
    </Section>
  )
}
