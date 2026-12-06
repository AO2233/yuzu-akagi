import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The frame every page shares (the Game page excepted: it is a full-bleed
 * dashboard): one width, one padding, the title in the same place, actions
 * on the right. Pages differ in content, never in where they start.
 */
export function Page({
  title,
  extra,
  actions,
  fill,
  className,
  children,
}: {
  title: ReactNode
  /** Next to the title (a session picker, a live badge). */
  extra?: ReactNode
  /** Right-aligned header controls. */
  actions?: ReactNode
  /** Take the full height (for pages that scroll inside, like the logs). */
  fill?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('mx-auto flex w-full max-w-6xl flex-col gap-6 p-8', fill && 'h-full min-h-0', className)}>
      <header className="flex min-h-9 flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {extra}
        {actions && <div className="ml-auto flex items-center gap-1">{actions}</div>}
      </header>
      {children}
    </div>
  )
}
