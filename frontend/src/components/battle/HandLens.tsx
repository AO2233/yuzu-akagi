import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Hand, Lock } from 'lucide-react'
import { ActionMark } from './ActionMark'
import { AI_BLUE } from './DecisionCard'
import { Panel, Tile } from './Tile'
import { useAnalysis, useDecision, useOurHand } from '@/lib/battle/useBattle'
import { RISK_GRADIENT, RISK_MAX, fmtRisk, riskColor } from '@/lib/battle/risk'
import { TILE_LABELS_34, tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'
import type { AnalysisResult, Hand13Result } from '@/types'

const plain = (t: string) => t.replace(/r$/, '')

/** AI rank (1..3) per discardable tile, only while it's our move. */
function useRanks(active: boolean): Map<string, number> {
  const d = useDecision()
  return useMemo(() => {
    const m = new Map<string, number>()
    if (!active || !d) return m
    for (const c of d.candidates) {
      if ((c.kind !== 'dahai' && c.kind !== 'reach') || !c.tiles[0]) continue
      const k = plain(c.tiles[0])
      if (!m.has(k)) m.set(k, m.size + 1)
      if (m.size === 3) break
    }
    if (m.size === 0 && d.kind === 'dahai' && d.tiles[0]) m.set(plain(d.tiles[0]), 1)
    return m
  }, [active, d])
}

function LensTile({ tile, rank, risk, gap }: { tile: string; rank?: number; risk: number | null; gap?: boolean }) {
  const { t } = useTranslation()
  const c = riskColor(risk)
  return (
    <div className={cn('flex flex-col items-center gap-1.5', gap && 'ml-4')}>
      <span
        className="flex size-5 items-center justify-center rounded-full font-mono text-[11px] font-semibold"
        style={
          rank === 1
            ? { backgroundColor: AI_BLUE, color: '#fff' }
            : rank
              ? { boxShadow: `inset 0 0 0 1px ${AI_BLUE}`, color: AI_BLUE }
              : undefined
        }
        title={rank ? t('battle.rank', { n: rank }) : undefined}
      >
        {rank ?? ''}
      </span>
      <span
        className="flex rounded-[4px] leading-[0] transition-transform duration-200"
        style={{
          boxShadow: `0 0 0 2px ${c.ring}, 0 0 10px 1px ${c.glow}`,
          transform: rank === 1 ? 'translateY(-6px)' : undefined,
        }}
      >
        <Tile tiles={tile} size="lg" />
      </span>
      <span
        className="min-w-[2.4em] rounded px-1 py-0.5 text-center font-mono text-[10px] tabular-nums leading-none text-white"
        style={{ backgroundColor: c.chip }}
        title={t('battle.risk')}
      >
        {fmtRisk(risk)}
      </span>
    </div>
  )
}

function ShantenPill({ a }: { a: AnalysisResult }) {
  const { t } = useTranslation()
  if (a.shanten <= 0) {
    return (
      <span className="rounded-lg bg-emerald-500/15 px-3 py-1 text-sm font-bold text-emerald-600 dark:text-emerald-400" title={t('battle.tenpai')}>
        {t('battle.tenpai_short')}
      </span>
    )
  }
  return (
    <span className="flex items-baseline gap-1 rounded-lg bg-muted px-3 py-1" title={t('battle.shanten')}>
      <span className="font-mono text-2xl font-semibold leading-none">{a.shanten}</span>
      <span className="text-xs text-muted-foreground">{t('battle.shanten_unit')}</span>
    </span>
  )
}

type FlowRow = { key: string; head: React.ReactNode; r: Hand13Result; dim: number }

/** Acceptance: the waits when tenpai, else the tiles that advance the hand. */
function Acceptance({ r }: { r: Hand13Result }) {
  const items =
    r.shanten === 0
      ? r.waits.map((w) => ({ tile: w.tile, n: w.left }))
      : Object.entries(r.next_shanten_waits_count)
          .map(([i, n]) => ({ tile: TILE_LABELS_34[Number(i)], n }))
          .sort((x, y) => y.n - x.n)
  const total = r.shanten === 0 ? r.waits_total : items.reduce((s, x) => s + x.n, 0)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {items.slice(0, 9).map((x) => (
        <span key={x.tile} className="inline-flex items-end gap-0.5">
          <Tile tiles={x.tile} size="xs" className={cn(x.n === 0 && 'opacity-30')} />
          <span className="font-mono text-[10px] text-muted-foreground">{x.n}</span>
        </span>
      ))}
      {items.length > 9 && <span className="text-xs text-muted-foreground">…</span>}
      <span className="ml-1.5 font-mono text-sm font-semibold tabular-nums">{total}</span>
    </div>
  )
}

function Flow({ rows }: { rows: FlowRow[] }) {
  const { t } = useTranslation()
  const arrow = <ArrowRight className="size-4 shrink-0 text-muted-foreground/50" aria-hidden />
  return (
    <div className="grid grid-cols-[auto_auto_minmax(0,auto)_auto_minmax(6rem,1fr)_auto_auto] gap-x-2.5 gap-y-2 border-t border-border pt-3">
      {rows.map(({ key, head, r, dim }) => (
        <div
          key={key}
          className="col-span-full grid grid-cols-subgrid items-center"
          style={{ opacity: dim }}
        >
          {head}
          {arrow}
          <Acceptance r={r} />
          {arrow}
          <div className="flex items-center gap-2" title={t('battle.agari')}>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, r.avg_agari_rate)}%` }} />
            </span>
            <span className="font-mono text-xs tabular-nums">{r.avg_agari_rate.toFixed(0)}%</span>
          </div>
          {arrow}
          <div className="flex items-center justify-end gap-1.5">
            {r.is_furiten && <Lock className="size-3.5 text-red-600 dark:text-red-400" aria-label={t('battle.furiten')} />}
            {r.shanten === 0 && r.riichi_point > 0 && r.dama_point !== r.riichi_point ? (
              <span className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                <span title={t('battle.dama')}>{Math.round(r.dama_point).toLocaleString()}</span>
                <ActionMark kind="reach" size="sm" />
                <span className="font-semibold">{Math.round(r.riichi_point).toLocaleString()}</span>
              </span>
            ) : (
              <span className="font-mono text-sm font-semibold tabular-nums" title={t('battle.ev')}>
                {Math.round(r.mixed_round_point).toLocaleString()}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function useFlowRows(a: AnalysisResult | null): FlowRow[] {
  const d = useDecision()
  return useMemo(() => {
    if (!a) return []
    if (a.state === 'wait13' && a.hand13) {
      return [{ key: 'hand', head: <Hand className="size-5 text-muted-foreground" />, r: a.hand13, dim: 1 }]
    }
    if (a.state !== 'discard14' || !a.hand14) return []
    const all = [...a.hand14.maintain, ...a.hand14.backwards]
    const byTile = new Map(all.map((c) => [plain(c.discard), c]))
    // The AI's order first, then the analyser's own for anything it skipped.
    const order: string[] = []
    for (const c of d?.candidates ?? []) {
      if (c.kind === 'dahai' && c.tiles[0] && byTile.has(plain(c.tiles[0]))) order.push(plain(c.tiles[0]))
    }
    for (const c of a.hand14.maintain) order.push(plain(c.discard))
    const seen = new Set<string>()
    const rows: FlowRow[] = []
    for (const k of order) {
      if (seen.has(k)) continue
      seen.add(k)
      const c = byTile.get(k)
      if (!c) continue
      rows.push({ key: k, head: <Tile tiles={c.discard} size="sm" />, r: c.result, dim: [1, 0.72, 0.55][rows.length] })
      if (rows.length === 3) break
    }
    return rows
  }, [a, d])
}

export function HandLens({ className }: { className?: string }) {
  const { t } = useTranslation()
  const a = useAnalysis()
  const { tiles, drawn } = useOurHand()
  // Ranks are advice for the move in front of us: only with a tile in hand to discard.
  const ranks = useRanks((tiles.length + (drawn ? 1 : 0)) % 3 === 2)
  const rows = useFlowRows(a)
  const risk = (tile: string) => {
    const i = tileIdx(tile)
    return a && i >= 0 ? (a.mixed_risk[i] ?? null) : null
  }
  const furiten = a?.state === 'wait13' ? a.hand13?.is_furiten : undefined

  return (
    <Panel label={t('battle.hand')} className={cn('flex flex-col gap-4', className)}>
      <div className="flex items-center gap-3">
        {a && <ShantenPill a={a} />}
        {furiten && (
          <span className="flex items-center gap-1 rounded-md bg-red-500/15 px-2 py-1 text-red-600 dark:text-red-400" title={t('battle.furiten')}>
            <Lock className="size-4" />
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5" title={t('battle.risk_legend')}>
          <span className="font-mono text-[10px] text-muted-foreground">0</span>
          <span className="h-1.5 w-28 rounded-full" style={{ backgroundImage: RISK_GRADIENT }} />
          <span className="font-mono text-[10px] text-muted-foreground">{RISK_MAX}%</span>
        </div>
      </div>

      {tiles.length === 0 ? (
        <div className="flex h-28 items-center justify-center">
          <Hand className="size-10 text-muted-foreground/30" aria-label={t('battle.no_hand')} />
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-1.5 pt-2">
          {tiles.map((tile, i) => (
            <LensTile key={`${i}-${tile}`} tile={tile} rank={ranks.get(plain(tile))} risk={risk(tile)} />
          ))}
          {drawn && <LensTile tile={drawn} rank={ranks.get(plain(drawn))} risk={risk(drawn)} gap />}
        </div>
      )}

      {rows.length > 0 && <Flow rows={rows} />}
    </Panel>
  )
}
