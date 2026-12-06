import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Channel } from '@tauri-apps/api/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { actionText, groupByHand, handName, isBotLogEntry, whoCounts } from '@/lib/botActions'
import { HAS_TAURI, invoke } from '@/lib/tauri'
import { cn } from '@/lib/utils'
import type { InspectorEntry, ReadInspectorResponse } from '@/types'

// Logs → Bot actions: every step the bot answered, by hand, with who answered
// it — the bot, and for the built-in one the policy (Epsilon, the CNN, or the
// CNN as a fallback, which is what this view exists to find).

const PAGE = 2000

/** Every entry of `kinds` (optionally matching `search`) in a session. */
async function readAll(session: string, kinds: string[], search?: string): Promise<InspectorEntry[]> {
  const out: InspectorEntry[] = []
  for (let offset = 0; ; offset += PAGE) {
    const r = await invoke<ReadInspectorResponse>('read_inspector', {
      req: { session, offset, limit: PAGE, kinds, search },
    })
    out.push(...r.entries)
    if (!r.has_more || r.entries.length === 0) return out
  }
}

function engineClass(engine: string | null): string {
  if (engine === 'cnn-fallback') return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
  if (engine === 'epsilon') return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
  return 'border-border bg-muted/50 text-muted-foreground'
}

function Who({ bot, engine, n }: { bot: string; engine: string | null; n?: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="text-muted-foreground">{bot}</span>
      {engine && (
        <Badge variant="outline" className={cn('h-5 px-1.5 font-mono text-[10px]', engineClass(engine))}>
          {engine}
        </Badge>
      )}
      {n != null && <span className="tabular-nums text-foreground">×{n}</span>}
    </span>
  )
}

export function BotActionsView({ session, live }: { session: string | null; live: boolean }) {
  const { t } = useTranslation()
  const [entries, setEntries] = useState<InspectorEntry[]>([])
  const [onlyFallback, setOnlyFallback] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!session) return
    let cancelled = false
    void Promise.all([readAll(session, ['bot_reaction']), readAll(session, ['mjai_event'], 'start_kyoku')])
      .then(([a, b]) => !cancelled && setEntries([...a, ...b]))
      .catch((e) => console.warn('bot actions load failed:', e))
    return () => {
      cancelled = true
    }
  }, [session])

  useEffect(() => {
    if (!HAS_TAURI || !live) return
    let on = true
    const channel = new Channel<InspectorEntry>()
    channel.onmessage = (e) => {
      if (on && isBotLogEntry(e)) setEntries((xs) => [...xs, e])
    }
    invoke<void>('subscribe_inspector', { onEvent: channel }).catch((e) => console.warn('subscribe_inspector failed:', e))
    return () => {
      on = false
    }
  }, [live])

  const hands = useMemo(() => groupByHand(entries), [entries])
  const fallbacks = useMemo(
    () => hands.reduce((n, h) => n + h.steps.filter((s) => s.engine === 'cnn-fallback').length, 0),
    [hands],
  )
  useEffect(() => {
    if (live) end.current?.scrollIntoView({ block: 'end' })
  }, [hands, live])

  const honba = (n: number) => (n > 0 ? ` ${t('logs.bot_honba', { n })}` : '')

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOnlyFallback((v) => !v)}
          aria-pressed={onlyFallback}
          className={cn('font-mono text-xs', onlyFallback && engineClass('cnn-fallback'))}
        >
          cnn-fallback <span className="tabular-nums">{fallbacks}</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border/60">
        {hands.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t('logs.bot_empty')}</p>}
        {hands.map((h, i) => {
          const steps = onlyFallback ? h.steps.filter((s) => s.engine === 'cnn-fallback') : h.steps
          if (onlyFallback && steps.length === 0) return null
          return (
            <section key={i} className="border-b border-border/60 last:border-b-0">
              <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 bg-muted px-3 py-1.5 text-sm">
                <span className="font-semibold">
                  {handName(h)}
                  {honba(h.honba)}
                </span>
                {whoCounts(h.steps).map((w) => (
                  <Who key={`${w.bot}|${w.engine}`} {...w} />
                ))}
              </header>
              <ol className="font-mono text-xs">
                {steps.map((s, k) => (
                  <li
                    key={k}
                    className={cn(
                      'grid grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1.2fr)_4rem] items-center gap-3 px-3 py-1',
                      s.action.type === 'none' && 'text-muted-foreground/60',
                    )}
                  >
                    <span className="tabular-nums text-muted-foreground">
                      {new Date(s.ts).toLocaleTimeString([], { hour12: false })}
                    </span>
                    <Who bot={s.bot} engine={s.engine} />
                    <span className="truncate">{actionText(s.action)}</span>
                    <span className="text-right tabular-nums text-muted-foreground">{s.reactionMs}ms</span>
                  </li>
                ))}
              </ol>
            </section>
          )
        })}
        <div ref={end} />
      </div>
    </div>
  )
}
