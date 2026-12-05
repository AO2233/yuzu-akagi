import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Section } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { isLateGame, standing, type Need } from '@/lib/battle/scoring'
import { bakazeFor, relativeKind } from '@/lib/format'
import { cn } from '@/lib/utils'

const fmt = (n: number) => n.toLocaleString()

function NeedCell({ need }: { need: Need }) {
  const { t } = useTranslation()
  const h = need?.hand
  if (!need || !h) return <span className="text-muted-foreground">✕</span>
  const pay =
    need.ron != null
      ? fmt(need.ron)
      : need.tsumo
        ? need.tsumo[0] === need.tsumo[1]
          ? t('battle.all', { n: fmt(need.tsumo[0]) })
          : `${fmt(need.tsumo[1])}/${fmt(need.tsumo[0])}`
        : ''
  return (
    <span className="flex flex-col leading-tight">
      <span className="font-sans font-semibold">
        {h.limit ? t(`battle.limit.${h.limit}`) : t('battle.hanfu', { han: h.han, fu: h.fu })}
      </span>
      <span className="text-[10px] text-muted-foreground">{pay}</span>
    </span>
  )
}

/**
 * Placement as a table — every seat by score with its gap to us — then what
 * it takes to pass the seat above (or for the runner-up to pass us when first).
 */
export function Situation({ className }: { className?: string }) {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)

  const s = useMemo(() => {
    if (!game || game.our_seat == null) return null
    return standing(
      {
        scores: game.players.map((p) => p.score),
        oya: game.oya,
        honba: game.honba,
        kyotaku: game.kyotaku,
        numPlayers: game.num_players,
      },
      game.our_seat,
    )
  }, [game])

  if (!game || game.our_seat == null || !s) {
    return (
      <Section title={t('battle.sec.standing')} className={className}>
        <p className="font-mono text-sm text-muted-foreground">—</p>
      </Section>
    )
  }

  const us = game.our_seat
  const n = game.num_players
  const allLast = isLateGame(game.bakaze) && game.bakaze === 'S' && game.kyoku === n
  const ranked = game.players.map((p) => p.seat).sort((x, y) => game.players[y].score - game.players[x].score || x - y)
  const mine = game.players[us].score
  const rivalName = s.rival != null ? t(`battle.seat_full.${relativeKind(s.rival, us, n)}`) : ''

  const meta = (
    <>
      {us === game.oya && <span className="text-ai">{t('battle.oya_you')}</span>}
      {allLast && <span className="font-semibold text-warn">ALL LAST</span>}
    </>
  )

  return (
    <Section title={t('battle.sec.standing')} meta={meta} className={className}>
      <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
        <tbody>
          {ranked.map((seat, i) => {
            const p = game.players[seat]
            const me = seat === us
            const diff = p.score - mine
            const td = cn('border-t border-border px-1.5 py-1', me && 'bg-ai/[0.07]')
            return (
              <tr key={seat} className={cn(!me && 'text-foreground/80')}>
                <td className={cn(td, 'w-5 text-muted-foreground')}>{i + 1}</td>
                <th scope="row" className={cn(td, 'text-left font-normal')}>
                  <span className={cn('font-sans text-sm', me && 'font-semibold text-ai')}>
                    {t(`battle.seat_full.${relativeKind(seat, us, n)}`)}
                  </span>{' '}
                  <span className="text-muted-foreground">{bakazeFor(seat, game.oya, n)}</span>
                  {p.riichi_declared && <span className="ml-1 text-bad">R</span>}
                </th>
                <td className={cn(td, 'text-right text-sm')}>{fmt(p.score)}</td>
                <td className={cn(td, 'w-16 text-right', diff > 0 ? 'text-bad' : diff < 0 ? 'text-good' : 'text-muted-foreground')}>
                  {me ? '' : `${diff > 0 ? '+' : ''}${fmt(diff)}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {s.rival != null && (
        <div className="mt-3">
          <p className="mb-1.5 font-mono text-[11px] text-muted-foreground">
            {s.mode === 'chase'
              ? t('battle.target_chase', { seat: rivalName, gap: fmt(s.up ?? 0) })
              : t('battle.target_defend', { seat: rivalName })}
          </p>
          <dl className="grid grid-cols-3 gap-px overflow-hidden border border-border bg-border font-mono text-xs tabular-nums">
            {(['direct', 'ron', 'tsumo'] as const).map((k) => (
              <div key={k} className="flex flex-col gap-1 bg-background px-2 py-1.5">
                <dt className="text-[10px] text-muted-foreground">{t(`battle.need.${k}`)}</dt>
                <dd>
                  <NeedCell need={s[k]} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Section>
  )
}
