import { CaptureControl, NotificationsBell } from '@/components/StatusPopovers'
import { useActiveAi } from '@/lib/activeAi'
import { TONE_DOT } from '@/lib/statusIndicators'
import { cn } from '@/lib/utils'

export function Statusbar() {
  const ai = useActiveAi()
  return (
    <footer className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-1.5 text-xs text-muted-foreground">
      <CaptureControl />
      <span className="flex items-center gap-3">
        {/* The chosen AI and its state; amber when it can't run as chosen. */}
        <span className="flex items-center gap-1.5" title={ai.title}>
          <span className={cn('size-1.5 rounded-full', TONE_DOT[ai.tone])} />
          <span className="text-foreground/80">{ai.name}</span>
          <span>{ai.state}</span>
        </span>
        <NotificationsBell />
      </span>
    </footer>
  )
}
