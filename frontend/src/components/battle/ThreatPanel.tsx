import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { RiskChip } from './DecisionCard'
import { Panel, Tile } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysis, useOurHand } from '@/lib/battle/useBattle'
import { bakazeFor, relativeKind, type RelativeKind } from '@/lib/format'
import { tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'

const ORDER: RelativeKind[] = ['shimocha', 'toimen', 'kamicha']

/** The riichi stick: a white bar with the red dot. */
export function RiichiStick({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <span
      role="img"
      aria-label={t('mahjong.riichi')}
      title={t('mahjong.riichi')}
      className={cn('relative inline-block h-1.5 w-8 rounded-full bg-zinc-100 ring-1 ring-zinc-400/60', className)}
    >
      <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600" />
    </span>
  )
}

function barColor(tenpai: number, riichi: boolean): string {
  if (riichi) return '#e5484d'
  if (tenpai >= 50) return '#ea7a2e'
  if (tenpai >= 25) return '#d4a72c'
  return '#71717a'
}

/**
 * One row per opponent: who, what they've shown (riichi, calls), how likely
 * they are to be tenpai (the analyser's rule-based estimate, not a model
 * read of their hand), and which tile *in our hand* is most dangerous
 * against them.
 */
export function ThreatPanel({ className }: { className?: string }) {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)
  const a = useAnalysis()
  const { tiles, drawn } = useOurHand()
  const hand = drawn ? [...tiles, drawn] : tiles

  const ourSeat = game?.our_seat ?? null
  const n = game?.num_players ?? 4
  const seats =
    game && ourSeat != null
      ? ORDER.map((k) => game.players.findIndex((p) => relativeKind(p.seat, ourSeat, n) === k)).filter((s) => s >= 0)
      : []

  return (
    <Panel label={t('battle.threat')} className={cn('flex flex-col gap-1', className)}>
      <div className="grid grid-cols-[auto_minmax(3rem,auto)_minmax(6rem,1fr)_auto] items-center gap-x-3 px-2 pb-1 text-[10px] text-muted-foreground">
        <span />
        <span />
        <span>{t('battle.tenpai_rate')}</span>
        <span className="flex items-center gap-1">
          <AlertTriangle className="size-3" aria-hidden />
          {t('battle.worst_tile')}
        </span>
      </div>
      {seats.map((seat) => {
        const p = game!.players[seat]
        const o = a?.opponents.find((x) => x.seat === seat)
        const tenpai = o?.tenpai_rate ?? null
        const riichi = o?.is_riichi ?? p.riichi_declared
        const kind = relativeKind(seat, ourSeat, n)

        // Our most dangerous tile against this seat.
        let worst: { tile: string; v: number } | null = null
        if (o) {
          for (const tile of hand) {
            const i = tileIdx(tile)
            const v = i >= 0 ? o.risk[i] : undefined
            if (v != null && (!worst || v > worst.v)) worst = { tile, v }
          }
        }

        return (
          <div
            key={seat}
            className={cn(
              'grid grid-cols-[auto_minmax(3rem,auto)_minmax(6rem,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-2',
              riichi && 'bg-red-500/[0.07]',
            )}
          >
            <span className="flex w-10 items-baseline gap-1" title={t(`mahjong.${kind}`)}>
              <span className="text-base font-bold">{t(`battle.seat.${kind}`)}</span>
              <span className="font-mono text-xs text-muted-foreground">{bakazeFor(seat, game!.oya, n)}</span>
            </span>
            <span className="flex items-center gap-1">
              {riichi && <RiichiStick />}
              {p.melds.map((_, i) => (
                <span key={i} title={t('battle.meld')} className="h-3.5 w-2.5 rounded-[2px] bg-muted-foreground/40" />
              ))}
            </span>
            <span className="flex items-center gap-2" title={t('battle.tenpai_rate_hint')}>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${Math.min(100, tenpai ?? 0)}%`, backgroundColor: barColor(tenpai ?? 0, riichi) }}
                />
              </span>
              <span className="w-9 text-right font-mono text-xs tabular-nums">
                {tenpai == null ? '—' : `${Math.round(tenpai)}%`}
              </span>
            </span>
            <span className="flex min-w-[4.5rem] items-center justify-end gap-1.5" title={t('battle.worst_tile_hint')}>
              {worst ? (
                <>
                  <Tile tiles={worst.tile} size="xs" />
                  <RiskChip value={worst.v} />
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </div>
        )
      })}
    </Panel>
  )
}
