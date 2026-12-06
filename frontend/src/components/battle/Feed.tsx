import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionMark } from './ActionMark'
import { Section, Tile } from './Tile'
import { useGameStore } from '@/stores/gameStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { buildFeed, type FeedItem } from '@/lib/battle/feed'
import { buildTrack } from '@/lib/battle/track'
import { kindOfResponse } from '@/lib/battle/actions'
import { kyokuLabel, relativeKind } from '@/lib/format'
import { useSeries } from './series'
import { useRatingMode } from '@/stores/ratingStore'
import type { Loss } from '@/lib/battle/rating'
import { cn } from '@/lib/utils'

/** A move's cost in the rating's current reading (rates drop, rank rises). */
function Cost({ loss, n }: { loss: Loss | null | undefined; n: number }) {
  const { t } = useTranslation()
  const series = useSeries(useRatingMode(), n)
  if (!loss) return null
  const parts = series.map((s) => {
    const c = s.cost(loss)
    return { label: s.label, text: c == null ? null : s.delta(s.up ? -c : c) }
  })
  if (parts.some((p) => p.text == null)) {
    return <span className="ml-auto tabular-nums text-warn">−{loss.v.toFixed(3)}</span>
  }
  return (
    <span className="ml-auto flex gap-2 tabular-nums text-warn" title={t('battle.rating.loss_hint')}>
      {parts.map((p) => (
        <span key={p.label}>
          <span className="text-[10px] text-muted-foreground">{p.label} </span>
          {p.text}
        </span>
      ))}
    </span>
  )
}

function Move({ m }: { m: { type: string; pai?: string } | null | undefined }) {
  if (!m) return <ActionMark kind="none" size="sm" />
  const kind = kindOfResponse(m.type) ?? 'none'
  return (
    <span className="inline-flex items-center gap-1">
      <ActionMark kind={kind} size="sm" />
      {m.pai && kind !== 'reach' && <Tile tiles={m.pai} size="xs" />}
    </span>
  )
}

/**
 * This hand as a log, newest on top: riichi (with the declaration tile),
 * calls, new dora, the result, and every move that went against the AI.
 * The header carries the agreement count and a dot per decision.
 */
export function Feed({ className }: { className?: string }) {
  const { t } = useTranslation()
  const events = useNotifyStore((s) => s.events)
  const responses = useNotifyStore((s) => s.responses)
  const game = useGameStore((s) => s.game)
  const us = game?.our_seat ?? null
  const n = game?.num_players ?? 4

  const items = useMemo(() => buildFeed(events, responses, us, n === 3 ? 3 : 4).reverse(), [events, responses, us, n])
  const steps = useMemo(() => buildTrack(events, responses, us), [events, responses, us])
  const followed = steps.filter((s) => s.followed).length

  const seat = (s: number | undefined) => (s == null ? '' : t(`battle.seat_full.${relativeKind(s, us, n)}`))

  const meta = steps.length > 0 && (
    <>
      <span className="flex items-center gap-[3px]" aria-hidden>
        {steps.map((s, i) => (
          <span key={i} className={cn('size-1.5 rounded-full', s.followed ? 'bg-good' : 'bg-warn')} />
        ))}
      </span>
      <span title={t('battle.agreement')}>{t('battle.agree', { a: followed, b: steps.length })}</span>
    </>
  )

  const line = (it: FeedItem) => {
    switch (it.kind) {
      case 'start':
        return (
          <>
            <span>{t('battle.feed.start', { round: game ? kyokuLabel(game.bakaze, game.kyoku) : '', seat: seat(it.seat) })}</span>
            {it.tiles && <Tile tiles={it.tiles} size="xs" />}
          </>
        )
      case 'riichi':
        return (
          <>
            <span className="font-semibold text-bad">{t('battle.feed.riichi', { seat: seat(it.seat) })}</span>
            {it.tiles && it.tiles.length > 0 && <Tile tiles={it.tiles} size="xs" />}
          </>
        )
      case 'call': {
        const kind = kindOfResponse(it.act ?? '') ?? 'none'
        return (
          <>
            <span className={cn(it.seat !== us && 'text-warn')}>{seat(it.seat)}</span>
            <ActionMark kind={kind} size="sm" />
            {it.tiles && <Tile tiles={it.tiles} size="xs" />}
          </>
        )
      }
      case 'dora':
        return (
          <>
            <span>{t('battle.feed.dora')}</span>
            {it.tiles && <Tile tiles={it.tiles} size="xs" />}
          </>
        )
      case 'deviate':
        return (
          <>
            <span className="text-warn">{t('battle.feed.deviate')}</span>
            <Move m={it.bot} />
            <span className="text-muted-foreground">{t('battle.feed.you')}</span>
            <Move m={it.ours} />
            <Cost loss={it.loss} n={n} />
          </>
        )
      case 'missed_call':
        return (
          <>
            <span className="text-warn">{t('battle.feed.missed_call')}</span>
            <Move m={it.bot} />
            <Cost loss={it.loss} n={n} />
          </>
        )
      case 'win':
        return (
          <>
            <span className="font-semibold">{seat(it.seat)}</span>
            <ActionMark kind={it.act === 'tsumo' ? 'tsumo' : 'ron'} size="sm" />
          </>
        )
      case 'draw':
        return <ActionMark kind="ryukyoku" size="sm" />
    }
  }

  return (
    <Section title={t('battle.sec.feed')} meta={meta} className={className} bodyClassName="flex-1 overflow-y-auto">
      {items.length === 0 ? (
        <p className="font-mono text-sm text-muted-foreground">{t('battle.feed.empty')}</p>
      ) : (
        <ol className="flex flex-col font-mono text-xs">
          {items.map((it) => (
            <li
              key={`${it.seq}-${it.kind}`}
              className={cn(
                'grid grid-cols-[2.25rem_1fr] items-center border-t border-border/50 py-1.5 first:border-t-0',
                (it.kind === 'deviate' || it.kind === 'missed_call') && 'bg-warn/[0.06]',
              )}
            >
              <span className="text-muted-foreground tabular-nums">T{String(it.turn).padStart(2, '0')}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-sans">{line(it)}</span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  )
}
