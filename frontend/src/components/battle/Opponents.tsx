import { useTranslation } from 'react-i18next'
import { Bar, Risk } from './bits'
import { Section, Tile } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysis, useOurHand } from '@/lib/battle/useBattle'
import { plain, safeTiles } from '@/lib/battle/tiles'
import { bakazeFor, relativeKind, type RelativeKind } from '@/lib/format'
import { tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'

const ORDER: RelativeKind[] = ['shimocha', 'toimen', 'kamicha']

/**
 * One row per opponent: riichi / calls, the analyser's tenpai estimate, how
 * many tiles in our hand are safe against them (genbutsu or < 1%), and our
 * most dangerous tile against them.
 */
export function Opponents({ className }: { className?: string }) {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)
  const a = useAnalysis()
  const { tiles, drawn } = useOurHand()
  const hand = drawn ? [...tiles, drawn] : tiles

  const us = game?.our_seat ?? null
  const n = game?.num_players ?? 4
  const seats =
    game && us != null
      ? ORDER.map((k) => game.players.findIndex((p) => relativeKind(p.seat, us, n) === k)).filter((s) => s >= 0)
      : []

  const th = 'px-1.5 pb-1.5 font-sans text-[11px] font-normal text-muted-foreground'
  return (
    <Section title={t('battle.sec.threat')} className={className}>
      <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
        <thead>
          <tr className="text-left">
            <th className={th} />
            <th className={th}>{t('battle.col.state')}</th>
            <th className={cn(th, 'w-[32%]')}>{t('battle.tenpai_rate')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.col.safe')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.col.worst')}</th>
          </tr>
        </thead>
        <tbody>
          {seats.map((seat) => {
            const p = game!.players[seat]
            const o = a?.opponents.find((x) => x.seat === seat)
            const riichi = o?.is_riichi || p.riichi_declared
            const tenpai = o?.tenpai_rate ?? null
            const kind = relativeKind(seat, us, n)
            const safe = safeTiles(hand, p.river.map((r) => r.tile), o?.risk)
            const safeKinds = [...new Set(safe.map(plain))]

            let worst: { tile: string; v: number } | null = null
            if (o) {
              for (const tile of hand) {
                const i = tileIdx(tile)
                const v = i >= 0 ? o.risk[i] : undefined
                if (v != null && (!worst || v > worst.v)) worst = { tile, v }
              }
            }
            const td = cn('border-t border-border/50 px-1.5 py-1.5 align-middle', riichi && 'bg-bad/[0.06]')
            return (
              <tr key={seat}>
                <th scope="row" className={cn(td, 'text-left font-normal')} title={t(`mahjong.${kind}`)}>
                  <span className="font-sans text-sm font-semibold">{t(`battle.seat_full.${kind}`)}</span>{' '}
                  <span className="text-muted-foreground">{bakazeFor(seat, game!.oya, n)}</span>
                </th>
                <td className={td}>
                  <span className="flex flex-col gap-0.5 leading-tight">
                    {riichi && (
                      <span className="text-bad">
                        {p.riichi_declaration_index != null
                          ? t('battle.riichi_at', { n: p.riichi_declaration_index + 1 })
                          : t('mahjong.riichi')}
                      </span>
                    )}
                    {p.melds.length > 0 && <span className="text-warn">{t('battle.melds_n', { n: p.melds.length })}</span>}
                    {!riichi && p.melds.length === 0 && <span className="text-muted-foreground">—</span>}
                  </span>
                </td>
                <td className={td} title={a?.reading ? undefined : t('battle.tenpai_rate_hint')}>
                  <span className="flex items-center gap-1.5">
                    <span className="w-8 text-right">{tenpai == null ? '—' : Math.round(tenpai)}</span>
                    <Bar
                      value={tenpai ?? 0}
                      className="flex-1"
                      tone={riichi ? 'text-bad' : (tenpai ?? 0) >= 50 ? 'text-warn' : 'text-muted-foreground'}
                    />
                  </span>
                </td>
                <td className={cn(td, 'text-right')} title={safeKinds.join(' ')}>
                  <span className={cn(riichi && safe.length === 0 && 'font-semibold text-bad')}>{safe.length}</span>
                </td>
                <td className={cn(td, 'text-right')}>
                  {worst ? (
                    <span className="inline-flex items-center gap-1">
                      <Tile tiles={worst.tile} size="xs" />
                      <Risk value={worst.v} className="w-6 text-right" />
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Section>
  )
}
