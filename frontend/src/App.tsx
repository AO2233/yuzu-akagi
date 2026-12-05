import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from '@/components/sidebar/Sidebar'
import { NarrowTopBar } from '@/components/sidebar/NarrowTopBar'
import { Statusbar } from '@/components/Statusbar'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Toaster } from '@/components/ui/sonner'
import { DelayScriptUpdateDialog } from '@/components/DelayScriptUpdateDialog'
import { MouseCalibrationBanner } from '@/components/MouseCalibrationBanner'
import { MouseCalibrationPrompt } from '@/components/MouseCalibrationPrompt'
import { InstallBlockingOverlay } from '@/components/InstallBlockingOverlay'
import { useTauriBridge } from '@/hooks/useTauriBridge'
import { useSidebar } from '@/hooks/useSidebar'
import { useUiPrefsStore } from '@/stores/uiPrefsStore'
import { cn } from '@/lib/utils'

export default function App() {
  useTauriBridge()
  const location = useLocation()
  const scale = useUiPrefsStore((s) => s.scale)
  const isOpen = useSidebar((s) => s.isOpen)
  const settings = useSidebar((s) => s.settings)

  // Apply UI scale by adjusting :root font-size — the design system is
  // rem-based so this scales typography, spacing, icons, sidebar width
  // (w-52 / w-16), and Radix portals uniformly.
  useEffect(() => {
    document.documentElement.style.fontSize = `${16 * scale}px`
    return () => {
      document.documentElement.style.fontSize = ''
    }
  }, [scale])

  return (
    <>
      <Sidebar />
      <main
        className={cn(
          'h-screen flex flex-col min-w-0 overflow-hidden bg-background text-foreground transition-[margin-left] ease-in-out duration-300',
          settings.disabled
            ? 'lg:ml-0'
            : isOpen
              ? 'lg:ml-52'
              : 'lg:ml-16',
        )}
      >
        {/* Below `lg` the sidebar is an off-screen drawer, so this is the
            only navigation entry point. Renders null when docked. */}
        <NarrowTopBar />
        <MouseCalibrationBanner />
        <div className="flex-1 overflow-auto">
          {/* Keyed by route so a crash on one page doesn't poison the others. */}
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </div>
        <Statusbar />
      </main>
      <Toaster />
      <DelayScriptUpdateDialog />
      <MouseCalibrationPrompt />
      <InstallBlockingOverlay />
    </>
  )
}
