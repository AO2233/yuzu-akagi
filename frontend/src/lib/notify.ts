import { useNotifyStore } from '@/stores/notifyStore'
import type { Notification } from '@/types'

// The app's one notification channel: the bell in the status bar. Frontend
// messages land in the same list as the backend's `notify` events; nothing
// pops up over the page.

type Opts = { description?: string; id?: string; sticky?: boolean }

function push(level: Notification['level'], title: string, opts: Opts = {}) {
  useNotifyStore.getState().pushToast({ level, title, body: opts.description, id: opts.id, sticky: !!opts.sticky })
}

export const notify = {
  info: (title: string, opts?: Opts) => push('info', title, opts),
  success: (title: string, opts?: Opts) => push('success', title, opts),
  warning: (title: string, opts?: Opts) => push('warn', title, opts),
  error: (title: string, opts?: Opts) => push('error', title, opts),
  dismiss: (id: string) => useNotifyStore.getState().dismiss(id),
}
