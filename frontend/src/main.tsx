import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, redirect, RouterProvider } from 'react-router-dom'
import 'mahgen'
import './index.css'
import './i18n'
import i18next from 'i18next'
import './stores/themeStore'
import './stores/ratingStore'
import App from './App.tsx'
import { Overview } from '@/routes/Overview'
import { GameDashboard } from '@/routes/GameDashboard'
import { History } from '@/routes/History'
import { Logs } from '@/routes/Logs'
import { Settings } from '@/routes/Settings'
import { Overlay } from '@/routes/Overlay'
import { isOverlayWindow } from '@/lib/window'

const router = createHashRouter([
  {
    element: <App />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'game', element: <GameDashboard /> },
      // Old links: the Bots page is part of the Overview, the wizard is gone.
      { path: 'bots', loader: () => redirect('/') },
      { path: 'setup', loader: () => redirect('/') },
      { path: 'history', element: <History /> },
      { path: 'logs', element: <Logs /> },
      { path: 'settings', element: <Settings /> },
    ],
  },
])

// Both windows load this same bundle; the window label decides which root gets
// mounted. The overlay skips the router entirely — it has exactly one screen,
// and a hash route would only invite the sidebar/statusbar layout to tag along.
const root = createRoot(document.getElementById('root')!)

// `npm run dev` + `?mock=battle` (or `battle-late`): a fake mid-hand position
// for designing the Game page without a client; `?mock=overlay` shows the
// overlay card filling the viewport (size the browser like the overlay
// window). Stripped from production builds.
let mock: string | null = null
if (import.meta.env.DEV) {
  const params = new URLSearchParams(location.search)
  mock = params.get('mock')
  const lang = params.get('lang')
  if (lang) void i18next.changeLanguage(lang)
  const theme = params.get('theme')
  if (theme === 'dark' || theme === 'light') {
    void import('./stores/themeStore').then((m) => m.useThemeStore.getState().setMode(theme))
  }
  const mode = mock
  if (mode === 'overlay') {
    void import('./dev/mockBattle').then((m) => {
      root.render(<Overlay preview={m.overlayPreview()} />)
    })
  } else if (mode) {
    void import('./dev/mockBattle').then((m) => m.installMock(mode))
  }
}

if (mock === 'overlay') {
  // rendered by the dev mock above
} else if (isOverlayWindow()) {
  // Lets index.css punch the page background out to transparent, so only the
  // overlay's own card is drawn over the game.
  document.documentElement.classList.add('overlay-window')
  root.render(
    <StrictMode>
      <Overlay />
    </StrictMode>,
  )
} else {
  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  )
}
