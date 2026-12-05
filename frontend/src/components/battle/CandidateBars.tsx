import { useTranslation } from 'react-i18next'
import { ActionMark } from './ActionMark'
import { Tile } from './Tile'
import { ACTION_STYLE, type Candidate } from '@/lib/battle/actions'
import { fmtRisk, riskColor } from '@/lib/battle/risk'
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

/** One option as action mark + its tiles, sized for a list row. */
export function CandidateFace({ c, size = 'sm' }: { c: Candidate; size?: 'xs' | 'sm' }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <ActionMark kind={c.kind} size="sm" className="min-w-9" />
      {c.tiles.length > 0 && <Tile tiles={c.kind === 'dahai' ? c.tiles[0] : c.tiles} size={c.kind === 'dahai' ? size : 'xs'} />}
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
