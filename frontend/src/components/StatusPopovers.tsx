import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bell, Play, RotateCw, Square, Trash2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { useCaptureStore } from '@/stores/captureStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { CAPTURE_LABEL, captureTone, TONE_DOT } from '@/lib/statusIndicators'
import { fmtTime } from '@/lib/format'
import { invoke } from '@/lib/tauri'
import { cn } from '@/lib/utils'

// Server-side state that used to sit on the Game page as tiles. It belongs to
// the app, not to the hand being played, so it lives in the status bar: an LED
// you can glance at, and a popover for the rare moment you act on it.

/** Capture LED; click for the transport, its address, and start/restart/stop. */
export function CaptureControl() {
  const { t } = useTranslation()
  const status = useCaptureStore((s) => s.status)
  const [busy, setBusy] = useState(false)
  const tone = captureTone(status.state)
  const descriptor = 'descriptor' in status && status.descriptor ? status.descriptor : null
  const kind = 'kind' in status ? status.kind : null

  const call = async (cmd: 'start_capture' | 'stop_capture' | 'restart_capture') => {
    setBusy(true)
    try {
      await invoke(cmd)
    } catch {
      /* surfaced via notify */
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="-mx-1.5 flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground"
          title={status.state === 'error' ? status.error : (descriptor ?? undefined)}
        >
          <span className={cn('size-1.5 rounded-full', TONE_DOT[tone])} />
          {t(CAPTURE_LABEL[tone])}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="flex w-64 flex-col gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className={cn('size-2 rounded-full', TONE_DOT[tone])} />
          <span className="font-medium">
            {kind === 'chromium' ? 'Chromium' : 'MITM'}
          </span>
        </div>
        {descriptor && <div className="truncate font-mono text-[11px] text-muted-foreground" title={descriptor}>{descriptor}</div>}
        {status.state === 'error' && <div className="font-mono text-[11px] text-red-600 dark:text-red-400">{status.error}</div>}
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => call('start_capture')}
            disabled={busy || status.state === 'running' || status.state === 'starting'}
            title={t('common.start')}
            aria-label={t('common.start')}
          >
            <Play className="size-3.5" />
          </Button>
          <Button size="sm" variant="outline" onClick={() => call('restart_capture')} disabled={busy} title={t('common.restart')} aria-label={t('common.restart')}>
            <RotateCw className="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-red-600 dark:text-red-400 hover:text-red-400"
            onClick={() => call('stop_capture')}
            disabled={busy || status.state === 'stopped'}
            title={t('common.stop')}
            aria-label={t('common.stop')}
          >
            <Square className="size-3" />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

const LEVEL_DOT: Record<string, string> = {
  info: 'bg-sky-400',
  success: 'bg-emerald-400',
  warn: 'bg-amber-400',
  error: 'bg-red-400',
}

/**
 * The app's only notification surface: nothing pops over the page. The bell
 * counts what came in since it was last opened, coloured by the worst of it;
 * closing it marks everything read (new ones stay highlighted while open).
 */
export function NotificationsBell() {
  const { t } = useTranslation()
  const notifications = useNotifyStore((s) => s.notifications)
  const readSeq = useNotifyStore((s) => s.readSeq)
  const clear = useNotifyStore((s) => s.clearToasts)
  const markRead = useNotifyStore((s) => s.markRead)
  const recent = notifications.slice().reverse()
  const unread = notifications.filter((n) => n._seq > readSeq)
  const worst = unread.some((n) => n.level === 'error') ? 'error' : unread.some((n) => n.level === 'warn') ? 'warn' : null

  return (
    <Popover onOpenChange={(open) => !open && markRead()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground',
            unread.length > 0 && 'text-foreground',
            worst === 'error' && 'text-red-600 dark:text-red-400',
            worst === 'warn' && 'text-amber-600 dark:text-amber-400',
          )}
          title={t('tile.notifications')}
          aria-label={t('tile.notifications')}
        >
          <Bell className={cn('size-3.5', unread.length > 0 && 'fill-current')} />
          {unread.length > 0 && <span className="font-mono tabular-nums">{unread.length}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
          <Bell className="size-3.5 text-muted-foreground" aria-hidden />
          <Button variant="ghost" size="icon-sm" onClick={clear} title={t('common.clear')} aria-label={t('common.clear')}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
        <ul className="max-h-80 divide-y divide-border overflow-auto text-xs">
          {recent.length === 0 ? (
            <li className="flex justify-center py-6">
              <Bell className="size-6 text-muted-foreground/30" aria-label={t('tile.notifications_empty')} />
            </li>
          ) : (
            recent.map((n) => (
              <li key={n._seq} className={cn('px-3 py-2', n._seq > readSeq && 'bg-muted/40')}>
                <div className="flex items-center gap-2">
                  <span className={cn('size-1.5 shrink-0 rounded-full', LEVEL_DOT[n.level])} />
                  <span className="font-medium">{n.title}</span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">{fmtTime(new Date(n._ts))}</span>
                </div>
                {n.body && <div className="mt-0.5 pl-3.5 text-[11px] text-foreground/70">{n.body}</div>}
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
