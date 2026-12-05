// Model picker for the built-in bot: the original embedded model or
// Epsilon-Prism. Replaces the cloud-inference card on the Bots page and in the
// Setup wizard. The choice is `bot.native_model` and applies from the next
// game (the backend reads it at each `start_game`).

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { invoke } from '@/lib/tauri'
import { toast } from '@/components/ui/sonner'
import { useConfigStore } from '@/stores/configStore'
import { isNativeBot } from '@/lib/nativeBots'
import { useEpsilonStatus } from '@/lib/nativeModel'
import type { NativeModel } from '@/types'

/** The two choices as selectable rows. Controlled: `value` / `onChange`. */
export function NativeModelOptions({
  value,
  onChange,
  disabled,
}: {
  value: NativeModel
  onChange: (next: NativeModel) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const status = useEpsilonStatus()
  const installed = status ? status.epsilon_4p || status.epsilon_3p : true

  const option = (model: NativeModel, title: string, desc: string, badges: React.ReactNode) => {
    const selected = value === model
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={disabled}
        onClick={() => onChange(model)}
        className={
          'grid gap-1 rounded-md border p-3 text-left transition-colors ' +
          (selected
            ? 'border-primary bg-primary/10'
            : 'border-border hover:bg-muted/50') +
          (disabled ? ' opacity-60' : '')
        }
      >
        <span className="flex items-center gap-2 font-medium">
          <span
            className={
              'inline-block size-3 rounded-full border ' +
              (selected ? 'border-primary bg-primary' : 'border-muted-foreground')
            }
          />
          {title}
          {badges}
        </span>
        <span className="text-xs text-muted-foreground">{desc}</span>
      </button>
    )
  }

  return (
    <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
      {option('classic', t('bots.model.classic_title'), t('bots.model.classic_desc'), null)}
      {option(
        'epsilon',
        t('bots.model.epsilon_title'),
        t('bots.model.epsilon_desc'),
        <>
          {status && (
            <>
              <Badge variant={status.epsilon_4p ? 'secondary' : 'outline'}>
                4p {status.epsilon_4p ? '✓' : '✗'}
              </Badge>
              <Badge variant={status.epsilon_3p ? 'secondary' : 'outline'}>
                3p {status.epsilon_3p ? '✓' : '✗'}
              </Badge>
              {status.epsilon_device && (
                <Badge variant="secondary">{status.epsilon_device.toUpperCase()}</Badge>
              )}
            </>
          )}
        </>,
      )}
      {!installed && (
        <p className="sm:col-span-2 text-xs text-amber-600 dark:text-amber-400">
          {t('bots.model.not_installed')}
        </p>
      )}
    </div>
  )
}

/** Bots-page card: picks the model and saves at once. */
export function NativeModelSettings() {
  const { t } = useTranslation()
  const config = useConfigStore((s) => s.config)
  const setConfig = useConfigStore((s) => s.setConfig)
  const [saving, setSaving] = useState(false)

  if (!config) return null
  const value: NativeModel = config.bot.native_model ?? 'epsilon'
  // The model only matters for a mode whose active bot is the built-in one.
  const unused = [
    isNativeBot(config.bot.active_4p) ? null : '4P',
    isNativeBot(config.bot.active_3p) ? null : '3P',
  ].filter((m): m is string => m !== null)

  const choose = async (next: NativeModel) => {
    if (next === value || saving) return
    const updated = { ...config, bot: { ...config.bot, native_model: next } }
    setSaving(true)
    try {
      await invoke('update_config', { newConfig: updated })
      setConfig(updated)
      toast.success(t('bots.model.saved'), { description: t('bots.model.next_game') })
    } catch (e) {
      toast.error(t('bots.model.save_failed'), { description: String(e) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('bots.model.title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-sm text-muted-foreground">{t('bots.model.desc')}</p>
        {unused.length > 0 && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {unused.length === 2
              ? t('bots.model.unused_all')
              : t('bots.model.unused_mode', { mode: unused[0] })}
          </p>
        )}
        <NativeModelOptions value={value} onChange={choose} disabled={saving} />
      </CardContent>
    </Card>
  )
}
