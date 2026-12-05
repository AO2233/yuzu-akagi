import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Crosshair, Shield, X } from 'lucide-react'
import { ActionMark } from './ActionMark'
import { AI_BLUE } from './DecisionCard'
import { Panel } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { isLateGame, standing, type Need } from '@/lib/battle/scoring'
import { relativeKind } from '@/lib/format'
import { cn } from '@/lib/utils'

const fmt = (n: number) => n.toLocaleString()

function NeedChip({ need, icon, title, threat }: { need: Need; icon: React.ReactNode; title: string; threat: boolean }) {
  const { t } = useTranslation()
  const h = need?.hand
  return (
    <div
      title={title}
      className={cn(
        'flex flex-col items-center gap-1 rounded-lg border px-1.5 py-2',
        threat ? 'border-amber-500/30 bg-amber-500/[0.06]' : 'border-border',
      )}
    >
      {icon}
      {!need || !h ? (
        <X className="size-4 text-muted-foreground" aria-label={t('battle.unreachable')} />
      ) : (
        <>
          <span className="text-sm font-semibold leading-none">
            {h.limit ? (
              t(`battle.limit.${h.limit}`)
            ) : (
              <>
                {h.han}
                <small className="text-[10px] font-normal text-muted-foreground">{t('battle.han')}</small>
                {h.fu}
                <small className="text-[10px] font-normal text-muted-foreground">{t('battle.fu')}</small>
              </>
            )}
          </span>
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {need.ron != null
              ? fmt(need.ron)
              : need.tsumo
                ? need.tsumo[0] === need.tsumo[1]
                  ? t('battle.all', { n: fmt(need.tsumo[0]) })
                  : `${fmt(need.tsumo[1])}-${fmt(need.tsumo[0])}`
                : ''}
          </span>
        </>
      )}
    </div>
  )
}

export function StandingPanel({ className }: { className?: string }) {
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
    return <Panel label={t('battle.standing')} className={className}><span /></Panel>
  }

  const us = game.our_seat
  const n = game.num_players
  const late = isLateGame(game.bakaze)
  const allLast = late && game.bakaze === 'S' && game.kyoku === n
  const scores = game.players.map((p) => p.score)
  const lo = Math.min(...scores)
  const hi = Math.max(...scores)
  const span = Math.max(1, hi - lo)
  // Labels alternate above/below in score order so close scores don't collide.
  const byScore = game.players.map((p) => p.seat).sort((x, y) => scores[x] - scores[y])
  const threat = s.mode === 'defend'

  return (
    <Panel
      label={t('battle.standing')}
      className={cn('flex flex-col gap-4', late && 'ring-1 ring-amber-500/40', className)}
    >
      <div className="relative mx-5 h-[4.5rem]">
        <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded bg-border" />
        {byScore.map((seat, i) => {
          const me = seat === us
          const rival = seat === s.rival
          const x = ((scores[seat] - lo) / span) * 100
          const above = i % 2 === 1
          const kind = relativeKind(seat, us, n)
          const dot = me ? AI_BLUE : rival ? (threat ? '#ea7a2e' : '#e5484d') : 'var(--muted-foreground)'
          return (
            <div key={seat} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%` }}>
              <span
                className={cn('block rounded-full ring-[3px] ring-card', me ? 'size-4' : 'size-2.5')}
                style={{ backgroundColor: dot }}
              />
              <span
                className={cn(
                  'absolute left-1/2 flex -translate-x-1/2 flex-col items-center whitespace-nowrap leading-tight',
                  above ? 'bottom-full mb-1' : 'top-full mt-1',
                  me ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {above && <span className="font-mono text-[10px] tabular-nums">{(scores[seat] / 1000).toFixed(1)}k</span>}
                <span className="text-[11px] font-medium">{t(`battle.seat.${kind}`)}</span>
                {!above && <span className="font-mono text-[10px] tabular-nums">{(scores[seat] / 1000).toFixed(1)}k</span>}
              </span>
            </div>
          )
        })}
      </div>

      <div className="flex items-center gap-3">
        <span className="text-3xl font-bold leading-none" title={t('battle.rank_now')}>
          {s.rank}
          <span className="text-sm font-medium text-muted-foreground">{t('battle.rank_unit')}</span>
        </span>
        {allLast && (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-600 dark:text-amber-400">
            ALL LAST
          </span>
        )}
        <div className="ml-auto flex flex-col items-end gap-0.5 font-mono text-xs tabular-nums">
          {s.up != null && (
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400" title={t('battle.gap_up')}>
              <ArrowUp className="size-3" />
              {fmt(s.up)}
            </span>
          )}
          {s.down != null && (
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400" title={t('battle.gap_down')}>
              <ArrowDown className="size-3" />
              {fmt(s.down)}
            </span>
          )}
        </div>
      </div>

      {s.rival != null && (
        <div className="flex flex-col gap-1.5">
          {threat && (
            <span className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400" title={t('battle.defend_hint')}>
              <Shield className="size-3" />
              {t(`battle.seat.${relativeKind(s.rival, us, n)}`)}
            </span>
          )}
          <div className="grid grid-cols-3 gap-1.5">
            <NeedChip
              need={s.direct}
              threat={threat}
              title={t(threat ? 'battle.need_direct_threat' : 'battle.need_direct')}
              icon={<Crosshair className="size-4 text-red-600 dark:text-red-400" />}
            />
            <NeedChip
              need={s.ron}
              threat={threat}
              title={t(threat ? 'battle.need_ron_threat' : 'battle.need_ron')}
              icon={<ActionMark kind="ron" size="sm" />}
            />
            <NeedChip
              need={s.tsumo}
              threat={threat}
              title={t(threat ? 'battle.need_tsumo_threat' : 'battle.need_tsumo')}
              icon={<ActionMark kind="tsumo" size="sm" />}
            />
          </div>
        </div>
      )}
    </Panel>
  )
}
