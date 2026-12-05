import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Route, X } from 'lucide-react'
import { ActionMark } from './ActionMark'
import { Panel, Tile } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { buildTrack, type Move } from '@/lib/battle/track'
import { kindOfResponse } from '@/lib/battle/actions'
import { cn } from '@/lib/utils'

function MoveFace({ m }: { m: Move | null }) {
  if (!m) return <ActionMark kind="none" size="sm" />
  const kind = kindOfResponse(m.type) ?? 'none'
  if (kind === 'dahai' && m.pai) return <Tile tiles={m.pai} size="xs" />
  return (
    <span className="inline-flex items-center gap-1">
      <ActionMark kind={kind} size="sm" />
      {m.pai && kind !== 'reach' && <Tile tiles={m.pai} size="xs" />}
    </span>
  )
}

export function TrackPanel({ className }: { className?: string }) {
  const { t } = useTranslation()
  const events = useNotifyStore((s) => s.events)
  const responses = useNotifyStore((s) => s.responses)
  const ourSeat = useGameStore((s) => s.game?.our_seat ?? null)
  const steps = useMemo(() => buildTrack(events, responses, ourSeat), [events, responses, ourSeat])
  const followed = steps.filter((s) => s.followed).length
  const misses = steps.filter((s) => !s.followed).slice(-2).reverse()

  return (
    <Panel label={t('battle.track')} className={cn('flex flex-col gap-3', className)}>
      {steps.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-6">
          <Route className="size-8 text-muted-foreground/30" aria-label={t('battle.track_empty')} />
        </div>
      ) : (
        <>
          <div className="flex items-baseline gap-1.5" title={t('battle.agreement')}>
            <span className="font-mono text-3xl font-semibold leading-none tabular-nums">
              {followed}
              <span className="text-muted-foreground/60">/{steps.length}</span>
            </span>
            <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
          </div>

          <ol className="flex flex-wrap items-start gap-y-2">
            {steps.map((s, i) => (
              <li key={i} className="relative flex w-6 flex-col items-center gap-1">
                {i > 0 && <span className="absolute right-1/2 top-[7px] h-0.5 w-6 bg-border" />}
                <span
                  title={s.followed ? t('battle.followed') : t('battle.deviated')}
                  className={cn(
                    'relative size-4 rounded-full border-2',
                    s.followed ? 'border-emerald-500 bg-emerald-500' : 'border-amber-500 bg-amber-500/15',
                  )}
                />
                <span className="font-mono text-[9px] text-muted-foreground">{s.turn}</span>
              </li>
            ))}
          </ol>

          {misses.map((s, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2 py-1.5"
              title={t('battle.deviation_detail')}
            >
              <span className="w-5 font-mono text-[11px] text-amber-600 dark:text-amber-400">{s.turn}</span>
              <MoveFace m={s.bot} />
              <X className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="opacity-70">
                <MoveFace m={s.ours} />
              </span>
            </div>
          ))}
        </>
      )}
    </Panel>
  )
}
