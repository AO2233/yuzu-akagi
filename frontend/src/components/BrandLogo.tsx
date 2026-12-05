import yuzu from '@/assets/logo/yuzu.png'
import { cn } from '@/lib/utils'

/** The Yuzu mark: the round portrait. Sized by height. */
export function YuzuIcon({ className }: { className?: string }) {
  return (
    <img
      src={yuzu}
      alt=""
      aria-hidden
      className={cn('aspect-square shrink-0 rounded-full object-cover ring-1 ring-border', className)}
    />
  )
}

/** The mark with the "Yuzu" name beside it. Sized by height. */
export function YuzuWordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-2', className)}>
      <YuzuIcon className="h-full" />
      <span className="text-[1.15em] font-semibold leading-none tracking-tight">Yuzu</span>
    </span>
  )
}
