import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, redirect, RouterProvider } from 'react-router-dom'
import { Mahgen } from 'mahgen'
import { limitRender } from '@/lib/mahgenRender'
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

// Before any <mah-gen> renders: one worker per tile string, at most two at once.
Mahgen.render = limitRender(Mahgen.render.bind(Mahgen))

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

const root = createRoot(document.getElementById('root')!)

// `npm run dev` + `?mock=battle` (or `battle-late`; `&reading=table` for the
// rule-based reading): a fake mid-hand position
// for designing the Game page without a client. Stripped from production builds.
if (import.meta.env.DEV) {
  // `VITE_START_ROUTE=/game cargo tauri dev`: open a page without clicking.
  const start = import.meta.env.VITE_START_ROUTE as string | undefined
  if (start && !location.hash) location.hash = `#${start}`
  const params = new URLSearchParams(location.search)
  // `VITE_MOCK=battle cargo tauri dev`: the same mock in the desktop app.
  const mock = params.get('mock') ?? (import.meta.env.VITE_MOCK as string | undefined)
  const lang = params.get('lang')
  if (lang) void i18next.changeLanguage(lang)
  const theme = params.get('theme')
  if (theme === 'dark' || theme === 'light') {
    void import('./stores/themeStore').then((m) => m.useThemeStore.getState().setMode(theme))
  }
  if (mock) {
    void import('./dev/mockBattle').then((m) => m.installMock(mock))
  }
}

root.render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
