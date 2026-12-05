import { useTranslation } from 'react-i18next'
import { Bot, Shield, Swords } from 'lucide-react'
import { ActionMark } from './ActionMark'
import { Panel, Tile } from './Tile'
import { useAnalysis, useDecision } from '@/lib/battle/useBattle'
import { ACTION_STYLE, hexAlpha, type Candidate } from '@/lib/battle/actions'
import { fmtRisk, riskColor } from '@/lib/battle/risk'
import { useBotHoraScore } from '@/lib/botHoraScore'
import { tileIdx } from '@/lib/tileIdx'
import { cn } from '@/lib/utils'
import type { AnalysisResult } from '@/types'

export const AI_BLUE = '#4c8dff'

const pctText = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}`)

function riskOf(a: AnalysisResult | null, tile: string | undefined): number | null {
  if (!a || !tile) return null
  const i = tileIdx(tile)
  return i >= 0 ? (a.mixed_risk[i] ?? null) : null
}

export function RiskChip({ value, className }: { value: number | null; className?: string }) {
  const { t } = useTranslation()
  return (
    <span
      title={t('battle.risk')}
      className={cn('inline-block min-w-[2.6em] rounded px-1 py-0.5 text-center font-mono text-[10px] tabular-nums leading-none text-white', className)}
      style={{ backgroundColor: riskColor(value).chip }}
    >
      {fmtRisk(value)}
    </span>
  )
}

/** One option: its mark (calls) or tile (discards), sized for a list row. */
export function CandidateFace({ c, size = 'sm' }: { c: Candidate; size?: 'xs' | 'sm' }) {
  if (c.kind === 'dahai' && c.tiles.length) return <Tile tiles={c.tiles[0]} size={size} />
  return (
    <span className="inline-flex items-center gap-1">
      <ActionMark kind={c.kind} size="sm" />
      {c.tiles.length > 0 && <Tile tiles={c.tiles} size="xs" />}
    </span>
  )
}

export function CandidateBars({
  candidates,
  analysis,
  limit = 5,
  highlightFirst = true,
}: {
  candidates: Candidate[]
  analysis: AnalysisResult | null
  limit?: number
  /** Colour the first bar as the chosen option (off for a list of runner-ups). */
  highlightFirst?: boolean
}) {
  return (
    <ol className="flex flex-col gap-1.5">
      {candidates.slice(0, limit).map((c, i) => {
        const tile = c.kind === 'dahai' || c.kind === 'reach' ? c.tiles[0] : undefined
        const color = i === 0 && highlightFirst ? (ACTION_STYLE[c.kind].wash ? ACTION_STYLE[c.kind].color : AI_BLUE) : undefined
        return (
          <li key={i} className="grid grid-cols-[minmax(2.5rem,auto)_1fr_2.5rem_auto] items-center gap-2.5">
            <CandidateFace c={c} />
            <span className="h-2.5 overflow-hidden rounded-full bg-muted">
              <span
                className={cn('block h-full rounded-full transition-[width] duration-300', !color && 'bg-muted-foreground/40')}
                style={{ width: `${Math.max(2, (c.prob ?? 0) * 100)}%`, backgroundColor: color }}
              />
            </span>
            <span className="text-right font-mono text-xs tabular-nums">{pctText(c.prob)}%</span>
            {tile ? <RiskChip value={riskOf(analysis, tile)} /> : <span />}
          </li>
        )
      })}
    </ol>
  )
}

function evOf(a: AnalysisResult, tile: string): number | null {
  const all = [...(a.hand14?.maintain ?? []), ...(a.hand14?.backwards ?? [])]
  const hit = all.find((c) => c.discard === tile)
  return hit ? hit.result.mixed_round_point : null
}

const kfmt = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`)

/** Best attacking discard vs. safest discard, side by side. */
function AttackDefence({ a }: { a: AnalysisResult }) {
  const { t } = useTranslation()
  const atk = a.best_attack_discard
  const def = a.best_defence_discard
  if (a.state !== 'discard14' || !atk || !def) return null
  const ev = evOf(a, atk)
  if (atk === def) {
    return (
      <div className="flex items-center justify-center gap-2 border-t border-border pt-3" title={t('battle.attack_defence_same')}>
        <Swords className="size-4 text-sky-600 dark:text-sky-400" />
        <Tile tiles={atk} size="sm" />
        <Shield className="size-4 text-amber-600 dark:text-amber-400" />
      </div>
    )
  }
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-border pt-3">
      <div className="flex items-center gap-2" title={t('battle.attack')}>
        <Swords className="size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-label={t('battle.attack')} />
        <Tile tiles={atk} size="sm" />
        {ev != null && <span className="font-mono text-xs tabular-nums text-sky-600 dark:text-sky-400">{kfmt(ev)}</span>}
        <RiskChip value={riskOf(a, atk)} />
      </div>
      <span className="h-7 w-px bg-border" />
      <div className="flex items-center justify-end gap-2" title={t('battle.defence')}>
        <RiskChip value={riskOf(a, def)} />
        <Tile tiles={def} size="sm" />
        <Shield className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label={t('battle.defence')} />
      </div>
    </div>
  )
}

export function DecisionCard({ className }: { className?: string }) {
  const { t } = useTranslation()
  const d = useDecision()
  const a = useAnalysis()

  const r = d?.response
  const isHora = r?.type === 'hora'
  const score = useBotHoraScore(
    !!isHora,
    isHora ? r.actor : 0,
    isHora ? r.actor === r.target : false,
    r?._seq ?? 0,
  )

  if (!d) {
    return (
      <Panel className={cn('flex items-center justify-center', className)} label={t('battle.decision')}>
        <Bot className="size-10 text-muted-foreground/30" aria-label={t('battle.waiting')} />
      </Panel>
    )
  }

  const st = ACTION_STYLE[d.kind]
  const tint = st.wash ? st.color : AI_BLUE
  const lead = d.candidates[0]
  const tiles = isHora && score ? [score.win_tile] : d.tiles

  return (
    <Panel
      label={t('battle.decision')}
      className={cn('flex flex-col gap-4', className)}
      style={{
        backgroundImage: `linear-gradient(180deg, ${hexAlpha(tint, 0.16)} 0%, transparent 60%)`,
        borderColor: hexAlpha(tint, 0.35),
      }}
    >
      <div className="flex min-h-[5.5rem] items-center gap-4">
        {d.kind !== 'dahai' && <ActionMark kind={d.kind} size="lg" />}
        {tiles.length > 0 && <Tile tiles={tiles} size={d.kind === 'dahai' ? 'xl' : 'lg'} />}
        <div className="ml-auto text-right">
          {isHora && score ? (
            <>
              <div className="font-mono text-3xl font-semibold tabular-nums leading-none">
                {score.points.toLocaleString()}
              </div>
              <div className="mt-1 font-mono text-xs text-muted-foreground">
                {score.yakuman ? t('battle.limit.yakuman') : t('battle.hanfu', { han: score.han, fu: score.fu })}
              </div>
            </>
          ) : (
            lead?.prob != null && (
              <div className="font-mono text-4xl font-semibold tabular-nums leading-none" title={t('battle.prob')}>
                {pctText(lead.prob)}
                <span className="text-lg text-muted-foreground">%</span>
              </div>
            )
          )}
        </div>
      </div>

      {d.candidates.length > 1 && <CandidateBars candidates={d.candidates} analysis={a} />}

      {a && <AttackDefence a={a} />}
    </Panel>
  )
}
