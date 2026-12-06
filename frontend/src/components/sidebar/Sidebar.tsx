import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSidebar } from '@/hooks/useSidebar'
import { useIsNarrow } from '@/hooks/useIsNarrow'
import { YuzuIcon, YuzuWordmark } from '@/components/BrandLogo'
import { getAppVersion, VERSION_FALLBACK } from '@/lib/appVersion'
import { LANG_LABELS, SUPPORTED_LANGS, type SupportedLang } from '@/i18n'
import { Menu } from './Menu'

export function Sidebar() {
  const { t, i18n } = useTranslation()
  const isOpen = useSidebar((s) => s.isOpen)
  const toggleOpen = useSidebar((s) => s.toggleOpen)
  const settings = useSidebar((s) => s.settings)
  const isDrawerOpen = useSidebar((s) => s.isDrawerOpen)
  const setDrawerOpen = useSidebar((s) => s.setDrawerOpen)
  const isNarrow = useIsNarrow()
  // `key`, not `pathname`: clicking the nav item for the route you're already
  // on pushes a new history entry without changing the path, and the drawer
  // still has to get out of the way.
  const { key: locationKey } = useLocation()
  const [version, setVersion] = useState(VERSION_FALLBACK)
  useEffect(() => {
    getAppVersion().then(setVersion)
  }, [])

  // Navigating closes the drawer — otherwise it would sit on top of the very
  // page the user just asked for.
  useEffect(() => {
    setDrawerOpen(false)
  }, [locationKey, setDrawerOpen])

  // Growing back past `lg` re-docks the sidebar. Drop the drawer state so the
  // backdrop can't linger, and so shrinking again starts from closed.
  useEffect(() => {
    if (!isNarrow) setDrawerOpen(false)
  }, [isNarrow, setDrawerOpen])

  useEffect(() => {
    if (!isNarrow || !isDrawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isNarrow, isDrawerOpen, setDrawerOpen])

  // As a drawer it is always fully expanded: a rail of bare icons is
  // a pointless middle state for something that's already an overlay.
  const open = isNarrow || isOpen
  const showBackdrop = isNarrow && isDrawerOpen && !settings.disabled

  return (
    <>
      {showBackdrop && (
        <div
          className="fixed inset-0 z-30 bg-black/50"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        // Off-screen drawer contents stay in the tree (so the slide-out
        // animates) but must not be reachable by Tab or screen readers.
        inert={isNarrow && !isDrawerOpen}
        className={cn(
          'fixed top-0 left-0 h-screen select-none transition-[width,transform] ease-in-out duration-200',
          isNarrow
            ? cn('z-40 w-52', isDrawerOpen ? 'translate-x-0' : '-translate-x-full')
            : cn('z-20 translate-x-0', open ? 'w-52' : 'w-16'),
          settings.disabled && 'hidden',
        )}
      >
        <div className="flex h-full flex-col overflow-hidden border-r border-border bg-sidebar text-sidebar-foreground">
          <div className={cn('flex h-14 shrink-0 items-center', open ? 'justify-between px-4' : 'justify-center')}>
            <Link to="/" className="flex items-center rounded-md transition-opacity hover:opacity-80" aria-label="Yuzu">
              {open ? (
                <YuzuWordmark className="h-7 whitespace-nowrap text-base" />
              ) : (
                <YuzuIcon className="h-8" />
              )}
            </Link>
            {isNarrow && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDrawerOpen(false)}
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                aria-label={t('sidebar.closeMenu')}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          <Menu isOpen={open} />

          <div
            className={cn(
              'flex shrink-0 items-center gap-1 border-t border-border p-2 text-xs text-muted-foreground',
              open ? 'justify-between' : 'flex-col',
            )}
          >
            {open && (
              <>
                <span className="px-2 py-1 tabular-nums">v{version}</span>
                <Select value={i18n.language} onValueChange={(v) => void i18n.changeLanguage(v)}>
                  <SelectTrigger
                    size="sm"
                    aria-label={t('settings.language')}
                    className="ml-auto h-7 border-0 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" side="top" align="end">
                    {SUPPORTED_LANGS.map((lang) => (
                      <SelectItem key={lang} value={lang}>
                        {LANG_LABELS[lang as SupportedLang]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
            {!isNarrow && (
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleOpen}
                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={isOpen ? t('sidebar.collapse') : t('sidebar.pin')}
                title={isOpen ? t('sidebar.collapse') : t('sidebar.pin')}
              >
                {isOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}
