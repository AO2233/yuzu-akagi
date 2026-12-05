import { useTranslation } from 'react-i18next'
import { Panel } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysis, useOurHand } from '@/lib/battle/useBattle'
import { fmtRisk, riskColor } from '@/lib/battle/risk'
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
      className={cn('relative inline-block h-1.5 w-8 rounded-full bg-zinc-100 ring-1 ring-zinc-400/50', className)}
    >
      <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600" />
    </span>
  )
}

function ringColor(tenpai: number, riichi: boolean): string {
  if (riichi) return '#e5484d'
  if (tenpai >= 50) return '#ea7a2e'
  if (tenpai >= 25) return '#d4a72c'
  return '#71717a'
}

export function ThreatPanel({ className }: { className?: string }) {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)
  const a = useAnalysis()
  const { tiles, drawn } = useOurHand()
  const hand = drawn ? [...tiles, drawn] : tiles

  const ourSeat = game?.our_seat ?? null
  const n = game?.num_players ?? 4
  const seats = game && ourSeat != null
    ? ORDER.map((k) => game.players.findIndex((p) => relativeKind(p.seat, ourSeat, n) === k)).filter((s) => s >= 0)
    : []

  return (
    <Panel label={t('battle.threat')} className={cn('grid gap-3', className)} style={{ gridTemplateColumns: `repeat(${Math.max(1, seats.length)}, minmax(0, 1fr))` }}>
      {seats.map((seat) => {
        const p = game!.players[seat]
        const o = a?.opponents.find((x) => x.seat === seat)
        const tenpai = o?.tenpai_rate ?? null
        const riichi = o?.is_riichi ?? p.riichi_declared
        const col = ringColor(tenpai ?? 0, riichi)
        const kind = relativeKind(seat, ourSeat, n)
        return (
          <div
            key={seat}
            className={cn('flex min-w-0 flex-col items-center gap-2.5 rounded-lg px-1 py-2', riichi && 'bg-red-500/[0.07]')}
          >
            <div className="flex items-center gap-1.5 text-sm" title={t(`mahjong.${kind}`)}>
              <span className="font-semibold">{t(`battle.seat.${kind}`)}</span>
              <span className="font-mono text-muted-foreground">{bakazeFor(seat, game!.oya, n)}</span>
            </div>
            <div
              className="flex size-[4.75rem] items-center justify-center rounded-full"
              style={{ background: `conic-gradient(${col} ${tenpai ?? 0}%, var(--muted) 0)` }}
              title={t('battle.tenpai_rate')}
            >
              <div className="flex size-[3.75rem] items-center justify-center rounded-full bg-card">
                <span className="font-mono text-base font-semibold tabular-nums">
                  {tenpai == null ? '—' : `${Math.round(tenpai)}`}
                  {tenpai != null && <span className="text-[10px] text-muted-foreground">%</span>}
                </span>
              </div>
            </div>
            <div className="flex h-4 items-center gap-1">
              {riichi && <RiichiStick />}
              {p.melds.map((_, i) => (
                <span key={i} title={t('battle.meld')} className="h-3.5 w-2.5 rounded-[2px] bg-muted-foreground/40" />
              ))}
            </div>
            {/* Our hand against this seat alone, tile for tile. */}
            {o && hand.length > 0 && (
              <div className="flex w-full justify-center gap-[2px]" title={t('battle.hand_vs_seat')}>
                {hand.map((tile, i) => {
                  const idx = tileIdx(tile)
                  const v = idx >= 0 ? (o.risk[idx] ?? null) : null
                  return (
                    <span
                      key={i}
                      title={`${tile} ${fmtRisk(v)}%`}
                      className={cn('h-4 min-w-0 max-w-2 flex-1 rounded-[2px]', drawn && i === hand.length - 1 && 'ml-1')}
                      style={{ backgroundColor: riskColor(v).cell }}
                    />
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </Panel>
  )
}
