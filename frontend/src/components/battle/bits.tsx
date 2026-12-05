import { useTranslation } from 'react-i18next'
import { fmtRisk } from '@/lib/battle/risk'
import { riskTone, type RiskTone } from '@/lib/battle/tiles'
import { cn } from '@/lib/utils'

// Small data atoms shared by the Game page's blocks.

const TONE_TEXT: Record<RiskTone, string> = {
  safe: 'text-good',
  low: 'text-foreground/70',
  mid: 'text-warn',
  high: 'text-bad',
}

/** A deal-in risk (%) as a number in its tone. */
export function Risk({ value, className }: { value: number | null | undefined; className?: string }) {
  const { t } = useTranslation()
  const tone = riskTone(value)
  return (
    <span title={t('battle.risk')} className={cn('font-mono tabular-nums', tone ? TONE_TEXT[tone] : 'text-muted-foreground', className)}>
      {fmtRisk(value)}
    </span>
  )
}

/** A 0..100 value as a thin bar; `tone` is any text-* colour class. */
export function Bar({ value, className, tone = 'text-ai' }: { value: number; className?: string; tone?: string }) {
  return (
    <span className={cn('relative block h-1 overflow-hidden bg-border', className)}>
      <span
        className={cn('absolute inset-y-0 left-0 bg-current transition-[width] duration-300', tone)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  )
}
