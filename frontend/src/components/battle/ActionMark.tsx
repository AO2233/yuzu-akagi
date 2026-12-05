import { useTranslation } from 'react-i18next'
import { ACTION_STYLE, type ActionKind } from '@/lib/battle/actions'
import { cn } from '@/lib/utils'

/**
 * An action as plain text in its colour, boxed by a hairline. Set in the UI
 * sans so CJK labels stay crisp.
 */
export function ActionMark({
  kind,
  size = 'md',
  className,
}: {
  kind: ActionKind
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const { t } = useTranslation()
  const st = ACTION_STYLE[kind]
  return (
    <span
      role="img"
      aria-label={t(st.labelKey)}
      title={t(st.labelKey)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[3px] border font-semibold leading-none',
        size === 'sm' && 'h-[18px] min-w-[18px] px-1 text-[11px]',
        size === 'md' && 'h-7 min-w-7 px-1.5 text-sm',
        size === 'lg' && 'h-10 min-w-10 px-2 text-xl',
        className,
      )}
      style={{ color: st.color, borderColor: `color-mix(in oklab, ${st.color} 45%, transparent)` }}
    >
      {t(st.shortKey)}
    </span>
  )
}
