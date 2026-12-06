import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DateRange } from 'react-day-picker'
import { enUS, ja, zhCN, zhTW } from 'date-fns/locale'
import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addDays, startOfDay } from 'date-fns'
import { fromFilter, toFilter } from '@/lib/dateRange'
import { cn } from '@/lib/utils'

// The History date filter: a button with the range; a popover with quick
// ranges and a calendar to pick one on.

const LOCALES = { 'zh-CN': zhCN, 'zh-TW': zhTW, ja, en: enUS } as const

export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from?: string
  to?: string
  onChange: (from?: string, to?: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const { first, last } = fromFilter(from, to)
  const lang = i18n.language as keyof typeof LOCALES
  const fmt = (d: Date) => d.toLocaleDateString(lang, { year: 'numeric', month: 'numeric', day: 'numeric' })
  const label = first || last ? `${first ? fmt(first) : ''} – ${last ? fmt(last) : ''}` : t('history.date_any')

  const set = (a: Date | null, b: Date | null) => {
    const r = toFilter(a, b)
    onChange(r.from, r.to)
  }
  const today = startOfDay(new Date())
  const presets = [
    ['date_today', today, today],
    ['date_7d', addDays(today, -6), today],
    ['date_30d', addDays(today, -29), today],
    ['date_month', new Date(today.getFullYear(), today.getMonth(), 1), today],
  ] as const

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn('w-full justify-start gap-2 font-normal', !first && !last && 'text-muted-foreground')}>
          <CalendarDays className="size-4 shrink-0 opacity-60" />
          <span className="truncate tabular-nums">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto p-0">
        <div className="flex flex-col gap-0.5 border-r border-border/60 p-2 text-sm">
          {presets.map(([k, a, b]) => (
            <Button key={k} variant="ghost" size="sm" className="justify-start font-normal" onClick={() => (set(a, b), setOpen(false))}>
              {t(`history.${k}`)}
            </Button>
          ))}
          <Button variant="ghost" size="sm" className="mt-auto justify-start font-normal text-muted-foreground" onClick={() => (set(null, null), setOpen(false))}>
            {t('history.date_any')}
          </Button>
        </div>
        <Calendar
          mode="range"
          locale={LOCALES[lang] ?? enUS}
          weekStartsOn={1}
          defaultMonth={first ?? today}
          selected={{ from: first ?? undefined, to: last ?? undefined }}
          onSelect={(r: DateRange | undefined) => set(r?.from ?? null, r?.to ?? r?.from ?? null)}
        />
      </PopoverContent>
    </Popover>
  )
}
