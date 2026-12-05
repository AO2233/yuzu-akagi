import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

// Ported from https://github.com/salimi-my/shadcn-ui-sidebar (MIT).
// Differences from the upstream registry:
//   * Plain object spread in `setSettings` instead of immer.produce — keeps
//     us off another runtime dep for a single shallow merge.
//   * No hover-peek: the docked sidebar changes width only on a click.
//   * Persist key `akagi.sidebar` (was `sidebar`) — namespaced like the
//     other Akagi localStorage entries so clearing app state stays scoped.
//   * Dropped the `useStore` hydration shim — Vite is client-only so the
//     persist middleware reads localStorage synchronously on first render.

export type SidebarSettings = { disabled: boolean }

type SidebarStore = {
  isOpen: boolean
  /**
   * Overlay-drawer visibility, used only below the `lg` breakpoint where the
   * sidebar can't be docked. Independent of `isOpen`, which is the *pinned*
   * width of the docked sidebar.
   */
  isDrawerOpen: boolean
  settings: SidebarSettings
  toggleOpen: () => void
  setIsOpen: (isOpen: boolean) => void
  setDrawerOpen: (isDrawerOpen: boolean) => void
  setSettings: (settings: Partial<SidebarSettings>) => void
}

// `isDrawerOpen` is transient view state, not preferences.
// Persisting the drawer would reopen it — backdrop and all — on every launch.
type PersistedSidebar = Pick<SidebarStore, 'isOpen' | 'settings'>

export const useSidebar = create(
  persist<SidebarStore, [], [], PersistedSidebar>(
    (set, get) => ({
      isOpen: true,
      isDrawerOpen: false,
      settings: { disabled: false },
      toggleOpen: () => set({ isOpen: !get().isOpen }),
      setIsOpen: (isOpen) => set({ isOpen }),
      setDrawerOpen: (isDrawerOpen) => set({ isDrawerOpen }),
      setSettings: (patch) =>
        set({ settings: { ...get().settings, ...patch } }),
    }),
    {
      name: 'akagi.sidebar',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ isOpen: s.isOpen, settings: { disabled: s.settings.disabled } }),
    },
  ),
)
