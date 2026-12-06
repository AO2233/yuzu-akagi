import { useTranslation } from 'react-i18next'
import { Section, Tile } from './Tile'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysis, useOurHand } from '@/lib/battle/useBattle'
import { bakazeFor, relativeKind, type RelativeKind } from '@/lib/format'
import { TILE_LABELS_34, tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'
import type { OpponentReading } from '@/types'

const ORDER: RelativeKind[] = ['shimocha', 'toimen', 'kamicha']

/** Shanten classes 0 / 1 / 2 / 3+: one hue, darker = closer to winning. */
const STEPS = ['opacity-100', 'opacity-70', 'opacity-45', 'opacity-25'] as const

/** Waits are listed once the opponent is this likely to be tenpai. */
const WAITS_FROM = 0.2
/** A tile is listed as a wait from this P(wait | tenpai) on, at most MAX_WAITS of them. */
const WAIT_MIN = 0.08
const MAX_WAITS = 4

const pct = (p: number) => String(Math.round(p * 100))

/**
 * Epsilon's reading of each opponent (its network's auxiliary heads): how far
 * they are from tenpai, the tiles they are likely waiting on, and our hand
 * tile that would cost the most against them (P(ron) x points). Absent when
 * there is no reading (table source, or no Epsilon).
 */
export function Reading({ className }: { className?: string }) {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)
  const a = useAnalysis()
  const { tiles, drawn } = useOurHand()
  const hand = drawn ? [...tiles, drawn] : tiles
  const reading = a?.reading

  const us = game?.our_seat ?? null
  const n = game?.num_players ?? 4
  const seats =
    game && us != null
      ? ORDER.map((k) => game.players.findIndex((p) => relativeKind(p.seat, us, n) === k)).filter((s) => s >= 0)
      : []

  const labels = [t('battle.reading.tenpai'), '1', '2', '3+']
  const legend = (
    <span className="flex items-center gap-2" aria-hidden>
      {labels.map((l, i) => (
        <span key={l} className="flex items-center gap-1">
          <span className={cn('inline-block size-2 rounded-[2px] bg-ai', STEPS[i])} />
          {l}
        </span>
      ))}
    </span>
  )

  if (!reading || seats.length === 0) return null
  const th = 'px-1.5 pb-1.5 font-sans text-[11px] font-normal text-muted-foreground'
  return (
    <Section title={t('battle.sec.reading')} meta={legend} className={className}>
      <TooltipProvider>
        <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
          <thead>
            <tr className="text-left">
              <th className={th} />
              <th className={cn(th, 'w-[34%]')}>{t('battle.reading.shanten')}</th>
              <th className={th}>{t('battle.reading.waits')}</th>
              <th className={cn(th, 'text-right')}>{t('battle.reading.cost')}</th>
            </tr>
          </thead>
          <tbody>
            {seats.map((seat) => {
              const r = reading.find((x) => x.seat === seat)
              const kind = relativeKind(seat, us, n)
              const riichi = game!.players[seat].riichi_declared
              const td = cn('border-t border-border/50 px-1.5 py-1.5 align-middle', riichi && 'bg-bad/[0.06]')
              return (
                <tr key={seat}>
                  <th scope="row" className={cn(td, 'text-left font-normal')} title={t(`mahjong.${kind}`)}>
                    <span className="font-sans text-sm font-semibold">{t(`battle.seat_full.${kind}`)}</span>{' '}
                    <span className="text-muted-foreground">{bakazeFor(seat, game!.oya, n)}</span>
                  </th>
                  <td className={td}>{r ? <Shanten r={r} labels={labels} /> : '—'}</td>
                  <td className={td}>{r ? <Waits r={r} /> : '—'}</td>
                  <td className={cn(td, 'text-right')}>{r ? <Cost r={r} hand={hand} /> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TooltipProvider>
    </Section>
  )
}

/** The shanten distribution as one segmented bar, the likeliest class beside it. */
function Shanten({ r, labels }: { r: OpponentReading; labels: string[] }) {
  const { t } = useTranslation()
  const top = r.shanten.reduce((best, p, i) => (p > r.shanten[best] ? i : best), 0)
  const names = [t('battle.tenpai'), ...['1', '2', '3+'].map((k) => `${k} ${t('battle.shanten_unit')}`)]
  const detail = r.shanten.map((p, i) => `${names[i]} ${pct(p)}%`).join(' · ')
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span className="flex cursor-default items-center gap-1.5" aria-label={`${t('battle.reading.shanten')}: ${detail}`}>
          <span className="w-12 shrink-0 text-right">
            {labels[top]} <span className="text-muted-foreground">{pct(r.shanten[top])}</span>
          </span>
          <span className="flex h-1.5 flex-1 gap-[2px] overflow-hidden rounded-full">
            {r.shanten.map((p, i) =>
              p >= 0.01 ? (
                <span
                  key={i}
                  className={cn('h-full bg-ai transition-[flex-grow] duration-300 first:rounded-l-full last:rounded-r-full', STEPS[i])}
                  style={{ flexGrow: p }}
                />
              ) : null,
            )}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  )
}

/** The likeliest winning tiles, once the opponent is plausibly tenpai. */
function Waits({ r }: { r: OpponentReading }) {
  const { t } = useTranslation()
  if (r.tenpai < WAITS_FROM) return <span className="text-muted-foreground">—</span>
  const top = r.waits
    .map((p, i) => ({ p, tile: TILE_LABELS_34[i] }))
    .filter((w) => w.p >= WAIT_MIN)
    .sort((x, y) => y.p - x.p)
    .slice(0, MAX_WAITS)
  if (top.length === 0) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-wrap items-end gap-1.5" title={t('battle.reading.waits_hint')}>
      {top.map((w) => (
        <span key={w.tile} className="flex flex-col items-center gap-0.5 leading-none">
          <Tile tiles={w.tile} size="xs" />
          <span className="text-[10px] text-muted-foreground">{pct(w.p)}</span>
        </span>
      ))}
    </span>
  )
}

/** Our hand tile with the largest expected loss against this opponent. */
function Cost({ r, hand }: { r: OpponentReading; hand: string[] }) {
  const { t } = useTranslation()
  let worst: { tile: string; loss: number; p: number } | null = null
  for (const tile of hand) {
    const i = tileIdx(tile)
    if (i < 0) continue
    const loss = r.danger[i] * r.danger_points[i]
    if (!worst || loss > worst.loss) worst = { tile, loss, p: r.danger[i] }
  }
  if (!worst || worst.loss < 1) return <span className="text-muted-foreground">—</span>
  const tone = worst.loss >= 800 ? 'text-bad' : worst.loss >= 300 ? 'text-warn' : 'text-foreground/70'
  return (
    <span
      className="inline-flex items-center gap-1"
      title={t('battle.reading.cost_hint', { p: pct(worst.p), points: Math.round(r.danger_points[tileIdx(worst.tile)]) })}
    >
      <Tile tiles={worst.tile} size="xs" />
      <span className={cn('w-9 text-right', tone)}>{Math.round(worst.loss)}</span>
    </span>
  )
}
