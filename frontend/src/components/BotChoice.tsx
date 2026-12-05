// "Which AI plays 4P / 3P": one radio group per mode, the single place a user
// picks the bot. Options: Epsilon-Prism and the original model (both the
// built-in bot), every installed external bot that supports the mode, and
// none (analysis only). Used by the Bots page (saves on click) and the Setup
// wizard (edits the draft).

import { useTranslation } from 'react-i18next'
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
          <Badge variant="secondary">{t('bots.choice.recommended')}</Badge>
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
    <div role="radiogroup" aria-label={mode.toUpperCase()} className="grid gap-1.5">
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
            className={
              'flex items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors ' +
              (selected ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50') +
              (off ? ' opacity-50 cursor-not-allowed hover:bg-transparent' : '')
            }
          >
            <span
              className={
                'mt-1 inline-block size-3 shrink-0 rounded-full border ' +
                (selected ? 'border-primary bg-primary' : 'border-muted-foreground')
              }
            />
            <span className="grid gap-0.5 min-w-0">
              <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                {o.title}
                {o.badges}
              </span>
              <span
                className={
                  'text-xs ' +
                  (selected && o.warn
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-muted-foreground')
                }
              >
                {selected && o.warn ? o.warn : (o.blocked ?? o.desc)}
              </span>
            </span>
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
    <div className="grid gap-4 md:grid-cols-2">
      {(['4p', '3p'] as const).map((mode) => (
        <div key={mode} className="grid gap-2 content-start">
          <span className="text-sm font-semibold">{t(`bots.choice.mode_${mode}`)}</span>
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
