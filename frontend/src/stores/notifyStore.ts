import { create } from 'zustand'
import type { BotResponse, MjaiEvent, Notification, Standing } from '@/types'

type Tagged<T> = T & { _ts: number; _seq: number }

type NotifyStore = {
  events: Tagged<MjaiEvent>[]
  responses: Tagged<BotResponse>[]
  /** Standings between our decisions, in the same seq order as the events. */
  standings: Tagged<Standing>[]
  notifications: Tagged<Notification>[]
  /** Seq of the newest notification the user has seen (the bell opened). */
  readSeq: number
  pushEvent: (e: MjaiEvent) => void
  pushResponse: (r: BotResponse) => void
  pushStanding: (s: Standing) => void
  pushToast: (n: Notification) => void
  clearToasts: () => void
  /** Drop the notification with this id (e.g. a warning that no longer holds). */
  dismiss: (id: string) => void
  markRead: () => void
}

// A full hand is ~150 events; the Game page rebuilds the current hand's
// decision track from these, so keep about two hands' worth.
const MAX_EVENTS = 400
const MAX_RESPONSES = 200
const MAX_TOASTS = 50

let seq = 0
const tag = <T>(v: T): Tagged<T> =>
  ({ ...v, _ts: Date.now(), _seq: ++seq }) as Tagged<T>

const trim = <T>(arr: T[], max: number) =>
  arr.length > max ? arr.slice(arr.length - max) : arr

export const useNotifyStore = create<NotifyStore>((set) => ({
  events: [],
  responses: [],
  standings: [],
  notifications: [],
  readSeq: 0,

  pushEvent: (e) =>
    set((s) => ({ events: trim([...s.events, tag(e)], MAX_EVENTS) })),

  pushResponse: (r) =>
    set((s) => ({ responses: trim([...s.responses, tag(r)], MAX_RESPONSES) })),

  pushStanding: (st) =>
    set((s) => ({ standings: trim([...s.standings, tag(st)], MAX_EVENTS) })),

  pushToast: (n) =>
    set((s) => {
      // dedupe by id (replace prior toast with same id)
      const filtered = n.id ? s.notifications.filter((t) => t.id !== n.id) : s.notifications
      return { notifications: trim([...filtered, tag(n)], MAX_TOASTS) }
    }),

  clearToasts: () => set({ notifications: [] }),

  dismiss: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

  markRead: () => set((s) => ({ readSeq: s.notifications.at(-1)?._seq ?? s.readSeq })),
}))
