import { useEffect, useState } from 'react'
import { Gamepad2, Info, MousePointerClick, Settings as SettingsIcon, SlidersHorizontal, Wrench } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Page } from '@/components/Page'
import { useBlocker, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { invoke } from '@/lib/tauri'
import { useConfigStore } from '@/stores/configStore'
import { platformInfo } from '@/lib/platforms'
import type { AppConfig, PlatformKind, RiskSource } from '@/types'
import { Field, Toggle } from '@/components/settings/fields'
import { AboutPanel } from '@/components/settings/AboutPanel'
import { AutoplayCard } from '@/components/settings/AutoplayTab'
import { CaptureCard, PlatformCard } from '@/components/settings/GameTab'
import { AppearanceCard } from '@/components/settings/GeneralTab'
import { NetworkCard } from '@/components/settings/NetworkCard'

const SETTINGS_TABS = ['general', 'game', 'autoplay', 'advanced', 'about'] as const
type SettingsTab = (typeof SETTINGS_TABS)[number]

export function Settings() {
  const { t, i18n } = useTranslation()
  const stored = useConfigStore((s) => s.config)
  const setStored = useConfigStore((s) => s.setConfig)
  const [draft, setDraft] = useState<AppConfig | null>(stored)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Riichi City autoplay is MITM frame injection — pop a risk warning the
  // moment the draft combines the two, from either direction (platform
  // switched to Riichi City while autoplay is on, or autoplay switched on
  // while the platform is Riichi City).
  // The platform whose injected autoplay was just switched on, while its
  // risk warning is up.
  const [injectWarn, setInjectWarn] = useState<PlatformKind | null>(null)
  const [params] = useSearchParams()
  const [tab, setTab] = useState<SettingsTab>(() => {
    const q = params.get('tab')
    return q && SETTINGS_TABS.includes(q as SettingsTab) ? (q as SettingsTab) : 'general'
  })

  useEffect(() => {
    // Sync the editable draft from the store when it (re)loads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stored) setDraft(stored)
  }, [stored])

  useEffect(() => {
    if (!stored) {
      invoke<AppConfig>('get_config').then(setStored).catch(() => {})
    }
  }, [stored, setStored])

  const dirty = !!draft && !!stored && JSON.stringify(draft) !== JSON.stringify(stored)

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  )

  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  if (!draft) {
    return <div className="p-6 text-muted-foreground">{t('settings.loading_config')}</div>
  }

  const save = async () => {
    setSaving(true)
    setErr(null)
    try {
      await invoke('update_config', { newConfig: draft })
      setStored(draft)
    } catch (e) {
      setErr(String(e))
    } finally {
      setSaving(false)
    }
  }

  const saveAndLeave = async () => {
    setSaving(true)
    setErr(null)
    try {
      await invoke('update_config', { newConfig: draft })
      setStored(draft)
      blocker.proceed?.()
    } catch (e) {
      setErr(String(e))
      blocker.reset?.()
    } finally {
      setSaving(false)
    }
  }

  const discardAndLeave = () => {
    setDraft(stored)
    blocker.proceed?.()
  }

  const tabs: { id: SettingsTab; label: string; icon: typeof SettingsIcon }[] = [
    { id: 'general', label: t('settings.tab_general'), icon: SlidersHorizontal },
    { id: 'game', label: t('settings.tab_game'), icon: Gamepad2 },
    { id: 'autoplay', label: t('settings.tab_autoplay'), icon: MousePointerClick },
    { id: 'advanced', label: t('settings.tab_advanced'), icon: Wrench },
    { id: 'about', label: t('settings.tab_about'), icon: Info },
  ]

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Page title={t('settings.title')}>
          <div className="grid gap-6 md:grid-cols-[11rem_minmax(0,1fr)]">
            <nav className="flex flex-row flex-wrap gap-0.5 md:sticky md:top-8 md:flex-col md:self-start">
              {tabs.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  aria-current={tab === id ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors',
                    tab === id
                      ? 'bg-accent font-medium text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </button>
              ))}
            </nav>

            <div className="flex min-w-0 max-w-3xl flex-col gap-8">
            {err && (
              <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400">
                {err}
              </div>
            )}

            {tab === 'general' && (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>{t('settings.general')}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4">
                    {/* Language applies at once and persists itself (i18next);
                        it is not part of the config draft. */}
                    <Field label={t('settings.language')}>
                      <Select
                        value={i18n.language}
                        onValueChange={(v) => void i18n.changeLanguage(v)}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="zh-CN">简体中文</SelectItem>
                          <SelectItem value="zh-TW">繁體中文</SelectItem>
                          <SelectItem value="ja">日本語</SelectItem>
                          <SelectItem value="en">English</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </CardContent>
                </Card>
                <AppearanceCard />
              </>
            )}

            {tab === 'game' && (
              <>
                <PlatformCard draft={draft} setDraft={setDraft} onInjectedAutoplay={setInjectWarn} />
                <CaptureCard draft={draft} setDraft={setDraft} />
              </>
            )}

            {tab === 'autoplay' && (
              <AutoplayCard draft={draft} setDraft={setDraft} onInjectedAutoplay={setInjectWarn} />
            )}

            {tab === 'advanced' && (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>{t('settings.bots')}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4">
                    <Toggle
                      label={t('settings.bot_enabled')}
                      value={draft.bot.enabled}
                      onChange={(v) => setDraft({ ...draft, bot: { ...draft.bot, enabled: v } })}
                    />
                    <Toggle
                      label={t('settings.auto_sync')}
                      value={draft.bot.auto_sync}
                      onChange={(v) => setDraft({ ...draft, bot: { ...draft.bot, auto_sync: v } })}
                    />
                    <Field label={t('settings.risk_source')} hint={t('settings.risk_source_hint')}>
                      <Select
                        value={draft.bot.risk_source ?? 'epsilon'}
                        onValueChange={(v) =>
                          setDraft({ ...draft, bot: { ...draft.bot, risk_source: v as RiskSource } })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="epsilon">{t('settings.risk_source_epsilon')}</SelectItem>
                          <SelectItem value="table">{t('settings.risk_source_table')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label={t('settings.bot_directory')}>
                      <Input
                        value={draft.bot.dir}
                        onChange={(e) => setDraft({ ...draft, bot: { ...draft.bot, dir: e.target.value } })}
                      />
                    </Field>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>{t('settings.logging')}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4">
                    <Field label={t('settings.directory')}>
                      <Input
                        value={draft.logging.dir}
                        onChange={(e) => setDraft({ ...draft, logging: { ...draft.logging, dir: e.target.value } })}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-4">
                      <Field label={t('settings.app_log_level')}>
                        <Input
                          value={draft.logging.level}
                          onChange={(e) => setDraft({ ...draft, logging: { ...draft.logging, level: e.target.value } })}
                          placeholder="info"
                        />
                      </Field>
                      <Field label={t('settings.crate_log_level')}>
                        <Input
                          value={draft.logging.all_level}
                          onChange={(e) => setDraft({ ...draft, logging: { ...draft.logging, all_level: e.target.value } })}
                          placeholder="warn"
                        />
                      </Field>
                    </div>
                  </CardContent>
                </Card>
                <NetworkCard draft={draft} setDraft={setDraft} />
              </>
            )}

            {tab === 'about' && <AboutPanel />}
            </div>
          </div>
        </Page>
      </div>

        {dirty && (
          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-border bg-card px-6 py-3">
            <span className="mr-auto text-sm text-amber-500">{t('settings.unsaved_bar')}</span>
            <Button variant="outline" size="sm" onClick={() => setDraft(stored)} disabled={saving}>
              {t('common.reset')}
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        )}

      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.()
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('settings.unsaved_title')}</DialogTitle>
            <DialogDescription>
              {t('settings.unsaved_desc')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-transparent p-0 border-0 mx-0 mb-0">
            <Button variant="outline" size="sm" onClick={() => blocker.reset?.()} disabled={saving}>
              {t('common.stay')}
            </Button>
            <Button variant="destructive" size="sm" onClick={discardAndLeave} disabled={saving}>
              {t('common.discard')}
            </Button>
            <Button size="sm" onClick={saveAndLeave} disabled={saving}>
              {saving ? t('common.saving') : t('settings.save_and_leave')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={injectWarn !== null}
        onOpenChange={(open) => {
          if (!open) setInjectWarn(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('settings.autoplay.inject_warning_title', {
                platform: injectWarn ? t(platformInfo(injectWarn).labelKey) : '',
              })}
            </DialogTitle>
            <DialogDescription>
              {t('settings.autoplay.inject_warning_desc', {
                platform: injectWarn ? t(platformInfo(injectWarn).labelKey) : '',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-transparent p-0 border-0 mx-0 mb-0">
            <Button size="sm" onClick={() => setInjectWarn(null)}>
              {t('settings.autoplay.inject_warning_ack')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
