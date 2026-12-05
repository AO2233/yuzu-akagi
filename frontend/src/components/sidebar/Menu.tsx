import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { getMenuList } from '@/lib/menuList'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'

interface MenuProps {
  isOpen: boolean
}

// `/` is special-cased in `isActive` because every path starts with "/" — a
// naive `startsWith` would mark Overview active on every route.
function isItemActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function Menu({ isOpen }: MenuProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const menuList = getMenuList(t)

  return (
    <ScrollArea className="flex-1 min-h-0 [&>div>div[style]]:!block">
      <nav className="px-2 py-2">
        {menuList.map(({ menus }, index) => (
          <ul key={index} className="flex flex-col gap-0.5">
            {menus.map(({ href, label, icon: Icon, active }) => {
              const itemActive = active === undefined ? isItemActive(pathname, href) : active
              const link = (
                <Link
                  to={href}
                  aria-current={itemActive ? 'page' : undefined}
                  className={cn(
                    'relative flex h-9 items-center rounded-md text-sm transition-colors',
                    isOpen ? 'gap-3 px-3' : 'justify-center',
                    itemActive
                      ? 'bg-accent font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  {itemActive && (
                    <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-primary" aria-hidden />
                  )}
                  <Icon size={18} className="shrink-0" />
                  {isOpen && <span className="truncate">{label}</span>}
                </Link>
              )
              return (
                <li key={href}>
                  {isOpen ? (
                    link
                  ) : (
                    <TooltipProvider disableHoverableContent>
                      <Tooltip delayDuration={100}>
                        <TooltipTrigger asChild>{link}</TooltipTrigger>
                        <TooltipContent side="right">{label}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </li>
              )
            })}
          </ul>
        ))}
      </nav>
    </ScrollArea>
  )
}
