import { BAKAZE_LABEL } from '@/lib/format'
import type { InspectorEntry, MjaiEvent } from '@/types'

// The Logs "Bot actions" tab: every step the bot answered, grouped by hand,
// with who answered it (the bot, and for the built-in one the policy).

export type BotStep = {
  ts: number
  bot: string
  /** `epsilon` / `cnn` / `cnn-fallback` / `forced`; null for other bots. */
  engine: string | null
  action: MjaiEvent
  reactionMs: number
}

export type BotHand = {
  /** "東1局", "南3局 2本场"-style key parts; null before the first hand. */
  bakaze: string | null
  kyoku: number | null
  honba: number
  steps: BotStep[]
}

type Entry = InspectorEntry & { ts_ms: number }

/** The entries the tab reads: our bot's answers and each hand's start. */
export function isBotLogEntry(e: InspectorEntry): boolean {
  if (e.kind === 'bot_reaction') return true
  return e.kind === 'mjai_event' && (e.event as { type: string }).type === 'start_kyoku'
}

/** Group bot answers under the hand they were made in, in time order. */
export function groupByHand(entries: InspectorEntry[]): BotHand[] {
  const sorted = (entries as Entry[]).filter(isBotLogEntry).sort((a, b) => a.ts_ms - b.ts_ms)
  const hands: BotHand[] = []
  let cur: BotHand | null = null
  for (const e of sorted) {
    if (e.kind === 'mjai_event') {
      const k = e.event as { bakaze: string; kyoku: number; honba: number }
      cur = { bakaze: k.bakaze, kyoku: k.kyoku, honba: k.honba, steps: [] }
      hands.push(cur)
      continue
    }
    if (e.kind !== 'bot_reaction') continue
    if (!cur) {
      cur = { bakaze: null, kyoku: null, honba: 0, steps: [] }
      hands.push(cur)
    }
    cur.steps.push({
      ts: e.ts_ms,
      bot: e.bot,
      engine: e.engine ?? null,
      action: e.action,
      reactionMs: e.reaction_ms,
    })
  }
  return hands
}

/** "東1局" (+ " 2本场"-style honba appended by the caller's translation). */
export function handName(h: BotHand): string {
  if (h.bakaze == null || h.kyoku == null) return '—'
  return `${BAKAZE_LABEL[h.bakaze] ?? h.bakaze}${h.kyoku}局`
}

/** `bot · engine` → how many steps it answered, in first-seen order. */
export function whoCounts(steps: BotStep[]): { bot: string; engine: string | null; n: number }[] {
  const out: { bot: string; engine: string | null; n: number }[] = []
  for (const s of steps) {
    if (s.action.type === 'none') continue
    const hit = out.find((o) => o.bot === s.bot && o.engine === s.engine)
    if (hit) hit.n++
    else out.push({ bot: s.bot, engine: s.engine, n: 1 })
  }
  return out
}

/** The action as short text: `dahai 5mr`, `pon E E E`, `reach 3p`, `—` for a pass. */
export function actionText(a: MjaiEvent): string {
  const ev = a as { type: string; pai?: string; consumed?: string[] }
  if (ev.type === 'none') return '—'
  const tiles = [ev.pai, ...(ev.consumed ?? [])].filter(Boolean).join(' ')
  return tiles ? `${ev.type} ${tiles}` : ev.type
}
