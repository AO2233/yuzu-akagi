import { create } from 'zustand'
import { setMahgenTileScale } from '@/lib/mahgenRegistry'

// Frontend-only UI preferences kept out of the Tauri-owned `AppConfig` since
// they don't affect any backend behavior. Sidebar collapsed/hover state lives
// in `useSidebar` (own zustand+persist store ported from shadcn-ui-sidebar).
const SCALE_KEY = 'akagi.ui.scale'

// One-time flag: has the user seen the dashboard onboarding hint (drag /
// resize / remove / add tiles)? Deliberately NOT reset by "Reset Layout" —
// this tracks "has seen the tutorial", not layout state.
const ONBOARDED_KEY = 'akagi.dashboard.onboarded'

// The AkagiMS Overview promo card's dismissed flag. (The old standalone
// AkagiMS announcement dialog was folded into the unified announcements
// system — see announcementStore — so only the card state remains here;
// its former `akagi.announcement.akagims{,.shows}` keys are abandoned.)
const AKAGIMS_CARD_KEY = 'akagi.announcement.akagims.card'

export const SCALE_MIN = 0.7
export const SCALE_MAX = 1.5
export const SCALE_STEP = 0.05
export const SCALE_DEFAULT = 1.0

// Size of the tile glyphs on the game dashboard, as a multiplier on the size
// each panel computes from its width (see `lib/mahgenRegistry.ts`).
const TILE_SCALE_KEY = 'akagi.ui.tileScale'
export const TILE_SCALE_MIN = 0.5
export const TILE_SCALE_MAX = 1.5
export const TILE_SCALE_STEP = 0.05
export const TILE_SCALE_DEFAULT = 1.0

function clampTileScale(v: number): number {
  if (!Number.isFinite(v)) return TILE_SCALE_DEFAULT
  return Math.min(TILE_SCALE_MAX, Math.max(TILE_SCALE_MIN, v))
}

function loadTileScale(): number {
  if (typeof localStorage === 'undefined') return TILE_SCALE_DEFAULT
  try {
    const raw = localStorage.getItem(TILE_SCALE_KEY)
    if (!raw) return TILE_SCALE_DEFAULT
    return clampTileScale(parseFloat(raw))
  } catch {
    return TILE_SCALE_DEFAULT
  }
}

const initialTileScale = loadTileScale()
setMahgenTileScale(initialTileScale)

function clampScale(v: number): number {
  if (!Number.isFinite(v)) return SCALE_DEFAULT
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, v))
}

function loadScale(): number {
  if (typeof localStorage === 'undefined') return SCALE_DEFAULT
  try {
    const raw = localStorage.getItem(SCALE_KEY)
    if (!raw) return SCALE_DEFAULT
    return clampScale(parseFloat(raw))
  } catch {
    return SCALE_DEFAULT
  }
}

function loadFlag(key: string): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function storeFlag(key: string) {
  try {
    localStorage.setItem(key, '1')
  } catch {
    /* quota — ignore */
  }
}

type UiPrefsStore = {
  scale: number
  setScale: (v: number) => void
  resetScale: () => void
  tileScale: number
  setTileScale: (v: number) => void
  /** Whether the dashboard onboarding hint has been dismissed at least once. */
  dashboardOnboarded: boolean
  markDashboardOnboarded: () => void
  /** Whether the Overview AkagiMS promo card has been dismissed. */
  akagimsCardDismissed: boolean
  markAkagimsCardDismissed: () => void
}

export const useUiPrefsStore = create<UiPrefsStore>((set) => ({
  scale: loadScale(),
  setScale: (v) => {
    const scale = clampScale(v)
    try {
      localStorage.setItem(SCALE_KEY, String(scale))
    } catch {
      /* quota — ignore */
    }
    set({ scale })
  },
  resetScale: () => {
    try {
      localStorage.setItem(SCALE_KEY, String(SCALE_DEFAULT))
    } catch {
      /* quota — ignore */
    }
    set({ scale: SCALE_DEFAULT })
  },
  tileScale: initialTileScale,
  setTileScale: (v) => {
    const tileScale = clampTileScale(v)
    try {
      localStorage.setItem(TILE_SCALE_KEY, String(tileScale))
    } catch {
      /* quota — ignore */
    }
    setMahgenTileScale(tileScale)
    set({ tileScale })
  },
  dashboardOnboarded: loadFlag(ONBOARDED_KEY),
  markDashboardOnboarded: () => {
    try {
      localStorage.setItem(ONBOARDED_KEY, '1')
    } catch {
      /* quota — ignore */
    }
    set({ dashboardOnboarded: true })
  },
  akagimsCardDismissed: loadFlag(AKAGIMS_CARD_KEY),
  markAkagimsCardDismissed: () => {
    storeFlag(AKAGIMS_CARD_KEY)
    set({ akagimsCardDismissed: true })
  },
}))
