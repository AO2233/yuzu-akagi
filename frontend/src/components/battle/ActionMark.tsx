import { useTranslation } from 'react-i18next'
import { ACTION_STYLE, hexAlpha, type ActionKind } from '@/lib/battle/actions'
import { cn } from '@/lib/utils'

/**
 * An action's mark: a tinted rounded block with its short label set in a
 * heavy sans. Discards get no mark — the tile itself is the message.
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
  const text = t(st.shortKey)
  return (
    <span
      role="img"
      aria-label={t(st.labelKey)}
      title={t(st.labelKey)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md font-black tracking-tight leading-none',
        size === 'sm' && 'h-5 min-w-5 px-1 text-[11px]',
        size === 'md' && 'h-8 min-w-8 px-2 text-base',
        size === 'lg' && 'h-14 min-w-14 px-3 text-3xl rounded-xl',
        className,
      )}
      style={{
        color: st.color,
        backgroundColor: hexAlpha(st.color, 0.14) ?? 'var(--muted)',
        boxShadow: `inset 0 0 0 1px ${hexAlpha(st.color, 0.35) ?? 'var(--border)'}`,
      }}
    >
      {text}
    </span>
  )
}
