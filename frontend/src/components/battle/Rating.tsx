import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Section } from './Tile'
import { setRatingMode, useHasRates, useRatingMode, useRatingStore, type RatingMode } from '@/stores/ratingStore'
import { useNumPlayers } from '@/stores/gameStore'
import { buildTrace, CAUSES, splitChange } from '@/lib/battle/trace'
import { handLabel, useSeries } from './series'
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
  const [focus, setFocus] = useState<number | null>(null)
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

  const sp = splitChange(trace, drawn.get, focus ?? 0, focus ?? undefined)
  const legend = causes.filter((c) => c !== 'play' || sp.play != null)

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
        <RatingChart trace={trace} hands={hands} series={drawn} all={series} even={even(drawn)} onHand={setFocus} />
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
        {legend.map((c) => (
          <li key={c} className="inline-flex items-center gap-1.5" title={t(`battle.rating.cause_hint.${c}`)}>
            <svg width="14" height="6" aria-hidden className="shrink-0">
              <line x1="1" x2="13" y1="3" y2="3" className={CAUSE_STYLE[c].stroke} strokeWidth={CAUSE_STYLE[c].width} strokeDasharray={CAUSE_STYLE[c].dash} strokeLinecap="round" />
            </svg>
            <span className="font-sans text-muted-foreground">{t(`battle.rating.cause.${c}`)}</span>
            <span className={cn('text-foreground', sp[c] == null && 'text-muted-foreground/50')}>{drawn.delta(sp[c])}</span>
          </li>
        ))}
        {focus != null && <li className="ml-auto font-sans text-muted-foreground">{handLabel(hands[focus])}</li>}
      </ul>
    </Section>
  )
}
