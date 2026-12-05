import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Risk } from './bits'
import { Section, Tile } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysis, useDecision, useOurHand } from '@/lib/battle/useBattle'
import { countDora, plain } from '@/lib/battle/tiles'
import { tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'

/** AI probability of discarding each tile (plain), while it's our move. */
function useDiscardProbs(active: boolean): Map<string, number> {
  const d = useDecision()
  return useMemo(() => {
    const m = new Map<string, number>()
    if (!active || !d) return m
    for (const c of d.candidates) {
      if (c.kind !== 'dahai' || !c.tiles[0] || c.prob == null) continue
      const k = plain(c.tiles[0])
      m.set(k, (m.get(k) ?? 0) + c.prob)
    }
    return m
  }, [active, d])
}

/**
 * Our hand, one column per tile: AI discard probability above, deal-in risk
 * below. The drawn tile sits apart, as in the client.
 */
export function HandRow({ className }: { className?: string }) {
  const { t } = useTranslation()
  const a = useAnalysis()
  const game = useGameStore((s) => s.game)
  const { tiles, drawn } = useOurHand()
  const all = drawn ? [...tiles, drawn] : tiles
  const toDiscard = all.length % 3 === 2
  const probs = useDiscardProbs(toDiscard)
  const top = [...probs.entries()].sort((x, y) => y[1] - x[1])[0]?.[0]

  const us = game?.our_seat
  const melds = us != null ? (game?.players[us]?.melds ?? []) : []
  // 3p: every kita is a dora of its own, and counts again when north is dora.
  const kita = us != null ? (game?.players[us]?.kita_tiles ?? []) : []
  const dora = game
    ? countDora([...all, ...melds.flatMap((m) => m.tiles), ...kita], game.dora_markers, game.num_players) + kita.length
    : 0
  const furiten = a?.state === 'wait13' ? a.hand13?.is_furiten : false
  const shanten = a?.shanten

  const risk = (tile: string) => {
    const i = tileIdx(tile)
    return a && i >= 0 ? (a.mixed_risk[i] ?? null) : null
  }

  const meta = (
    <>
      {shanten != null && (
        <span className={cn(shanten <= 0 && 'text-good')}>
          {shanten <= 0 ? t('battle.tenpai') : `${shanten} ${t('battle.shanten_unit')}`}
        </span>
      )}
      <span className={cn(dora > 0 && 'text-warn')}>{t('battle.dora_n', { n: dora })}</span>
      {furiten && <span className="text-bad">{t('battle.furiten')}</span>}
    </>
  )

  const col = (tile: string, i: number, gap = false) => {
    const k = plain(tile)
    const p = probs.get(k)
    const lead = k === top
    return (
      <li key={`${i}-${tile}`} className={cn('flex flex-col items-center gap-1', gap && 'ml-3')}>
        <span className={cn('h-4 font-mono text-xs tabular-nums leading-4', lead ? 'font-semibold text-ai' : 'text-muted-foreground')}>
          {p != null ? Math.round(p * 100) : ''}
        </span>
        <span
          className={cn('flex leading-[0] transition-transform duration-200', lead && '-translate-y-1.5')}
          style={lead ? { outline: '2px solid var(--term-ai)', outlineOffset: 1, borderRadius: 3 } : undefined}
        >
          <Tile tiles={tile} size="lg" />
        </span>
        <Risk value={risk(tile)} className="text-[11px] leading-4" />
      </li>
    )
  }

  return (
    <Section title={t('battle.sec.hand')} meta={meta} className={className}>
      {all.length === 0 ? (
        <p className="py-6 font-mono text-sm text-muted-foreground">{t('battle.no_hand')}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <ol className="flex flex-wrap items-end gap-x-1 gap-y-2">
            {tiles.map((tile, i) => col(tile, i))}
            {drawn && col(drawn, tiles.length, true)}
          </ol>
          {melds.length > 0 && (
            <div className="flex items-center gap-2 pb-5">
              {melds.map((m, i) => (
                <Tile key={i} tiles={m.tiles} size="sm" />
              ))}
            </div>
          )}
        </div>
      )}
    </Section>
  )
}
