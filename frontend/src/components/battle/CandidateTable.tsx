import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionMark } from './ActionMark'
import { Bar, Risk } from './bits'
import { Section, Tile } from './Tile'
import { useAnalysis, useDecision } from '@/lib/battle/useBattle'
import type { ActionKind } from '@/lib/battle/actions'
import { candidateOf, moveOf, valuesOf } from '@/lib/battle/values'
import { handCtx } from '@/lib/battle/rating'
import { ratesOf } from '@/lib/battle/standing'
import { useGameStore, useNumPlayers } from '@/stores/gameStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { useRatingStore } from '@/stores/ratingStore'
import { plain, resultFor } from '@/lib/battle/tiles'
import { tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'
import type { AnalysisResult, Hand13Result } from '@/types'

type Row = {
  key: string
  kind: ActionKind | 'hold'
  tiles: string[]
  /** AI probability, 0..1; null when only the analyser lists the option. */
  prob: number | null
  /** Analyser result after this option (discard tile, or the hand as held). */
  r: Hand13Result | null
  risk: number | null
  /** Epsilon's value of this option; null: none. */
  v: number | null
  /** P(finish 1st..last) after this option, from the rank head. */
  rank?: number[]
}

const MAX_ROWS = 7
const kfmt = (n: number) => Math.round(n).toLocaleString()

const worth = (c: { v: number | null; rank?: number[] } | null) => ({ v: c?.v ?? null, rank: c?.rank })

function riskAt(a: AnalysisResult | null, tile?: string): number | null {
  if (!a || !tile) return null
  const i = tileIdx(tile)
  return i >= 0 ? (a.mixed_risk[i] ?? null) : null
}

/**
 * Every option in one table, read left to right as a flow: option → AI% →
 * shanten → acceptance → win rate → value → risk. The AI's ranked options
 * come first, then whatever else the analyser keeps shape with.
 */
function useRows(): Row[] {
  const d = useDecision()
  const a = useAnalysis()
  return useMemo(() => {
    const rows: Row[] = []
    const seen = new Set<string>()
    const vals = d ? valuesOf(d.response) : null
    for (const c of d?.candidates ?? []) {
      const tile = c.kind === 'dahai' || c.kind === 'reach' ? c.tiles[0] : undefined
      const key = `${c.kind}:${c.tiles.join(',')}`
      if (seen.has(key)) continue
      seen.add(key)
      if (c.kind === 'dahai' && tile) seen.add(`dahai:${plain(tile)}`)
      rows.push({
        key,
        kind: c.kind,
        tiles: c.tiles,
        prob: c.prob,
        r: tile ? resultFor(a, tile) : null,
        risk: riskAt(a, tile),
        ...worth(vals ? candidateOf(vals, c) : null),
      })
    }
    if (a?.state === 'discard14' && a.hand14) {
      for (const c of [...a.hand14.maintain, ...a.hand14.backwards]) {
        if (rows.length >= MAX_ROWS) break
        const k = `dahai:${plain(c.discard)}`
        if (seen.has(k)) continue
        seen.add(k)
        rows.push({
          key: k,
          kind: 'dahai',
          tiles: [c.discard],
          prob: null,
          r: c.result,
          risk: riskAt(a, c.discard),
          ...worth(vals ? moveOf(vals, { type: 'dahai', pai: c.discard }) : null),
        })
      }
    }
    if (a?.state === 'wait13' && a.hand13 && rows.every((x) => x.r == null)) {
      rows.push({ key: 'hold', kind: 'hold', tiles: [], prob: null, r: a.hand13, risk: null, v: null })
    }
    return rows.slice(0, MAX_ROWS)
  }, [d, a])
}

/**
 * Waits when tenpai, else the tiles that advance the hand, with the copies
 * still unseen. (`next_shanten_waits_count` is the acceptance one step later,
 * not a tile count, so it is not summed here.)
 */
function Acceptance({ r }: { r: Hand13Result }) {
  const items = r.waits.map((w) => ({ tile: w.tile, n: w.left })).sort((x, y) => y.n - x.n)
  const total = r.waits_total
  return (
    <span className="flex items-center gap-2">
      <span className="w-7 text-right font-semibold">{total}</span>
      <span className="hidden min-w-0 flex-nowrap items-end gap-x-1 overflow-hidden @3xl/table:flex">
        {items.slice(0, 8).map((x) => (
          <span key={x.tile} className="inline-flex items-end gap-px">
            <Tile tiles={x.tile} size="xs" className={cn(x.n === 0 && 'opacity-30')} />
            <span className="text-[10px] text-muted-foreground">{x.n}</span>
          </span>
        ))}
        {items.length > 8 && <span className="text-muted-foreground">+{items.length - 8}</span>}
      </span>
    </span>
  )
}

function Value({ r }: { r: Hand13Result }) {
  const { t } = useTranslation()
  if (r.shanten <= 0 && r.riichi_point > 0 && r.dama_point !== r.riichi_point) {
    return (
      <span className="flex flex-col items-end leading-tight">
        <span>
          <span className="text-[10px] text-muted-foreground">{t('battle.dama')} </span>
          {kfmt(r.dama_point)}
        </span>
        <span>
          <span className="text-[10px] text-muted-foreground">{t('battle.act.reach')} </span>
          {kfmt(r.riichi_point)}
        </span>
      </span>
    )
  }
  return <span>{kfmt(r.mixed_round_point)}</span>
}

export function CandidateTable({ className }: { className?: string }) {
  const { t } = useTranslation()
  const a = useAnalysis()
  const rows = useRows()
  const n = useNumPlayers()
  const events = useNotifyStore((s) => s.events)
  const us = useGameStore((s) => s.game?.our_seat ?? null)
  const d = useDecision()
  const ctx = useMemo(
    () => handCtx(events, us, n === 3 ? 3 : 4, d ? [d.response] : []),
    [events, us, n, d],
  )
  // Each option's effect on the expected final rank: its expected rank minus the
  // position's, i.e. the AI-weighted mean over the options (− = a better finish).
  const { rankGap, base } = useMemo(() => {
    const ranks = rows.map((r) => (r.v != null || r.rank ? (ratesOf(ctx, r)?.rank ?? null) : null))
    let mass = 0
    let sum = 0
    ranks.forEach((x, i) => {
      const p = rows[i].prob
      if (x != null && p != null && p > 0) {
        mass += p
        sum += p * x
      }
    })
    const base = mass > 0 ? sum / mass : null
    return { rankGap: ranks.map((x) => (x != null && base != null ? x - base : null)), base }
  }, [rows, ctx])
  // The column stays for the whole game once the model has sent values, so
  // the table keeps its shape from one decision to the next.
  const gameHasValues = useRatingStore((s) => s.hands.some((h) => h.points.length > 0))
  const hasValues = gameHasValues || rankGap.some((x) => x != null)
  const atk = a?.best_attack_discard ? plain(a.best_attack_discard) : null
  const def = a?.best_defence_discard ? plain(a.best_defence_discard) : null

  const th = 'px-2 pb-1.5 font-sans text-[11px] font-normal text-muted-foreground'
  return (
    <Section title={t('battle.sec.compare')} className={cn('@container/table', className)} bodyClassName="h-[21.5rem] overflow-hidden">
      {rows.length === 0 ? (
        <p className="py-3 font-mono text-sm text-muted-foreground">—</p>
      ) : (
        <div className="-mx-2 overflow-x-auto" tabIndex={0} role="region" aria-label={t('battle.sec.compare')}>
          <table className="w-full table-fixed border-separate border-spacing-0 font-mono text-sm tabular-nums">
            <thead>
              <tr className="text-left">
                <th className={cn(th, 'w-32')}>{t('battle.col.opt')}</th>
                <th className={cn(th, 'w-28')}>{t('battle.col.ai')}</th>
                {hasValues && (
                  <th className={cn(th, 'w-20 text-right')} title={t('battle.rating.value_hint', { base: base?.toFixed(2) ?? '—' })}>
                    {t('battle.rating.value')}
                  </th>
                )}
                <th className={cn(th, 'w-14 text-right')}>{t('battle.col.shanten')}</th>
                <th className={th}>{t('battle.col.accept')}</th>
                <th className={cn(th, 'w-24')}>{t('battle.col.agari')}</th>
                <th className={cn(th, 'w-28 text-right')}>{t('battle.col.value')}</th>
                <th className={cn(th, 'w-16 text-right')}>{t('battle.col.risk')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const tile = row.tiles[0] ? plain(row.tiles[0]) : null
                const lead = i === 0 && row.prob != null
                const td = cn('h-11 border-t border-border/50 px-2 py-0 align-middle', lead && 'bg-ai/[0.07]')
                return (
                  <tr key={row.key} className={cn(row.prob == null && row.kind !== 'hold' && 'text-muted-foreground')}>
                    <th scope="row" className={cn(td, 'text-left font-normal', lead && 'shadow-[inset_2px_0_0_var(--term-ai)]')}>
                      <span className="flex items-center gap-1.5">
                        {row.kind === 'hold' ? (
                          <span className="text-xs text-muted-foreground">{t('battle.hand')}</span>
                        ) : (
                          <>
                            {row.kind !== 'dahai' && <ActionMark kind={row.kind} size="sm" />}
                            {row.tiles.length > 0 && (
                              <Tile tiles={row.kind === 'dahai' ? row.tiles[0] : row.tiles} size={row.kind === 'dahai' ? 'sm' : 'xs'} />
                            )}
                          </>
                        )}
                        {row.kind === 'dahai' && tile && tile === atk && (
                          <span className="text-[10px] text-ai" title={t('battle.attack')}>{t('battle.tag.atk')}</span>
                        )}
                        {row.kind === 'dahai' && tile && tile === def && (
                          <span className="text-[10px] text-good" title={t('battle.defence')}>{t('battle.tag.def')}</span>
                        )}
                      </span>
                    </th>
                    <td className={td}>
                      {row.prob != null ? (
                        <span className="flex items-center gap-2">
                          <span className={cn('w-8 text-right', lead && 'font-semibold text-ai')}>{Math.round(row.prob * 100)}</span>
                          <Bar value={row.prob * 100} className="flex-1" tone={lead ? 'text-ai' : 'text-muted-foreground'} />
                        </span>
                      ) : (
                        <span className="pl-6">—</span>
                      )}
                    </td>
                    {hasValues && (
                      <td
                        className={cn(
                          td,
                          'text-right',
                          rankGap[i] != null && rankGap[i]! >= 0.02 && 'text-warn',
                          rankGap[i] != null && rankGap[i]! <= -0.005 && 'text-good',
                        )}
                      >
                        {rankGap[i] == null
                          ? '—'
                          : Math.abs(rankGap[i]!) < 0.005
                            ? '0'
                            : `${rankGap[i]! > 0 ? '+' : '−'}${Math.abs(rankGap[i]!).toFixed(2)}`}
                      </td>
                    )}
                    <td className={cn(td, 'text-right')}>
                      {row.r ? (row.r.shanten <= 0 ? <span className="text-good">{t('battle.tenpai_short')}</span> : row.r.shanten) : '—'}
                    </td>
                    <td className={td}>{row.r ? <Acceptance r={row.r} /> : '—'}</td>
                    <td className={td}>
                      {row.r ? (
                        <span className="flex items-center gap-2">
                          <span className="w-8 text-right">{row.r.avg_agari_rate.toFixed(0)}</span>
                          <Bar value={row.r.avg_agari_rate} className="flex-1" tone="text-good" />
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cn(td, 'text-right')}>
                      {row.r ? (
                        <span className="inline-flex items-center gap-1.5">
                          {row.r.is_furiten && <span className="text-[10px] text-bad">{t('battle.furiten')}</span>}
                          <Value r={row.r} />
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cn(td, 'text-right')}>
                      <Risk value={row.risk} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}
