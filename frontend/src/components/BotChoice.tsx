// "Which AI plays 4P / 3P": one radio group per mode, the single place a user
// picks the bot. Options: Epsilon-Prism and the original model (both the
// built-in bot), every installed external bot that supports the mode, and
// none (analysis only). Used by the Bots page (saves on click) and the Setup
// wizard (edits the draft).

import { useTranslation } from 'react-i18next'
import { Star, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { isNativeBot } from '@/lib/nativeBots'
import {
  EPSILON_VERSION,
  epsilonInstalled,
  sameChoice,
  type BotChoice,
  type EpsilonStatus,
  type Mode,
} from '@/lib/nativeModel'
import type { BotInfo } from '@/types'

/** External bots that can play `mode` (manifest-less bots are 4P-only). */
function externalBotsFor(bots: BotInfo[] | null, mode: Mode): BotInfo[] {
  return (bots ?? []).filter(
    (b) => !isNativeBot(b.name) && (b.manifest?.bot.supported_modes ?? ['4p']).includes(mode),
  )
}

type Option = {
  key: string
  choice: BotChoice
  title: string
  desc: string
  badges?: React.ReactNode
  /** Why it can't be picked; shown instead of `desc`. */
  blocked?: string
  /** A caveat shown when it is selected (e.g. Epsilon not installed). */
  warn?: string
}

export function ModeBotChoice({
  mode,
  value,
  onChange,
  bots,
  epsilon,
  disabled,
}: {
  mode: Mode
  value: BotChoice
  onChange: (next: BotChoice) => void
  /** `list_bots`, or null while loading. */
  bots: BotInfo[] | null
  epsilon: EpsilonStatus | null
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const installed = epsilonInstalled(epsilon, mode)
  const device = epsilon?.epsilon_device?.toUpperCase()

  const options: Option[] = [
    {
      key: 'epsilon',
      choice: { kind: 'native', model: 'epsilon' },
      title: 'Epsilon-Prism',
      desc: t('bots.choice.epsilon_desc', { version: EPSILON_VERSION[mode] }),
      badges: (
        <>
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-label={t('bots.choice.recommended')} />
          {installed && device && <Badge variant="outline">{device}</Badge>}
        </>
      ),
      // Unknown status (still loading) doesn't block: the backend falls back
      // on its own, and the warning below covers a confirmed miss.
      blocked: epsilon && !installed ? t('bots.choice.epsilon_missing') : undefined,
      warn: epsilon && !installed ? t('bots.choice.epsilon_missing') : undefined,
    },
    {
      key: 'classic',
      choice: { kind: 'native', model: 'classic' },
      title: t('bots.choice.classic_title'),
      desc: t('bots.choice.classic_desc'),
    },
    ...externalBotsFor(bots, mode).map<Option>((b) => ({
      key: `ext:${b.name}`,
      choice: { kind: 'external', name: b.name },
      title: b.manifest?.bot.display ?? b.name,
      desc: t('bots.choice.external_desc', { version: b.manifest?.bot.version ?? '—' }),
      blocked: b.env_ready ? undefined : t('bots.choice.env_missing'),
    })),
    {
      key: 'none',
      choice: { kind: 'none' },
      title: t('bots.choice.none_title'),
      desc: t('bots.choice.none_desc'),
    },
  ]

  return (
    <div role="radiogroup" aria-label={mode.toUpperCase()} className="grid gap-1">
      {options.map((o) => {
        const selected = sameChoice(value, o.choice)
        // A selected option stays shown as selected even when it is blocked
        // (e.g. the runtime was removed) — with its caveat.
        const off = disabled || (!!o.blocked && !selected)
        return (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={off}
            onClick={() => !selected && onChange(o.choice)}
            title={(selected && o.warn) || o.blocked || o.desc}
            className={
              'flex h-10 items-center gap-2.5 rounded-lg px-3 text-left transition-colors ' +
              (selected ? 'bg-background shadow-sm ring-1 ring-border' : 'hover:bg-background/60') +
              (off ? ' opacity-50 cursor-not-allowed hover:bg-transparent' : '')
            }
          >
            <span
              className={
                'inline-block size-3 shrink-0 rounded-full border ' +
                (selected ? 'border-primary bg-primary' : 'border-muted-foreground')
              }
            />
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
              <span className="truncate">{o.title}</span>
              {o.badges}
            </span>
            {(o.blocked || (selected && o.warn)) && (
              <TriangleAlert className="h-4 w-4 shrink-0 text-amber-500" aria-label={o.warn ?? o.blocked} />
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Both modes side by side, each under its heading. */
export function BotChoiceGrid({
  value,
  onChange,
  bots,
  epsilon,
  disabled,
}: {
  value: Record<Mode, BotChoice>
  onChange: (mode: Mode, next: BotChoice) => void
  bots: BotInfo[] | null
  epsilon: EpsilonStatus | null
  disabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {(['4p', '3p'] as const).map((mode) => (
        <div key={mode} className="grid gap-2 content-start">
          <span className="px-1 text-xs font-medium text-muted-foreground">{t(`bots.choice.mode_${mode}`)}</span>
          <ModeBotChoice
            mode={mode}
            value={value[mode]}
            onChange={(next) => onChange(mode, next)}
            bots={bots}
            epsilon={epsilon}
            disabled={disabled}
          />
        </div>
      ))}
    </div>
  )
}
