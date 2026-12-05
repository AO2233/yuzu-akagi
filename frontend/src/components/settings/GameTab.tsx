import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { invoke } from '@/lib/tauri'
import { useCaptureStore } from '@/stores/captureStore'
import { PLATFORMS, isKnownDefaultStartUrl, platformInfo } from '@/lib/platforms'
import type { AppConfig, CaptureMode, DetectedBrowser, PlatformKind } from '@/types'
import { Field, Toggle } from '@/components/settings/fields'

export function PlatformCard({
  draft,
  setDraft,
  onInjectedAutoplay,
}: {
  draft: AppConfig
  setDraft: (c: AppConfig) => void
  onInjectedAutoplay: (kind: PlatformKind) => void
}) {
  const { t } = useTranslation()
  const current = draft.platform.kind
  const setKind = (kind: PlatformKind) => {
    if (kind === current) return
    if (platformInfo(kind).autoplayInjects && (draft.autoplay?.enabled ?? false)) {
      onInjectedAutoplay(kind)
    }
    // If the user hasn't customised the Chromium start URL, swap it to
    // the new platform's default so the next launch lands on the right
    // game. A user-customised URL is left alone — the URL field below
    // shows the platform default as a hint either way.
    const info = platformInfo(kind)
    const oldStart = draft.capture.chromium.start_url
    const nextStart = isKnownDefaultStartUrl(oldStart)
      ? info.defaultStartUrl
      : oldStart
    setDraft({
      ...draft,
      platform: { kind },
      capture: {
        ...draft.capture,
        // Native-only platforms (no web client) are MITM-only — force the
        // mode so we never persist an unusable Chromium capture for them.
        mode: info.supportsChromium ? draft.capture.mode : 'mitm',
        chromium: { ...draft.capture.chromium, start_url: nextStart },
      },
    })
  }
  const info = platformInfo(current)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.platform_card_title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field
          label={t('settings.platform_game_label')}
          hint={`${t('settings.platform_game_hint')} ${t(info.descriptionKey)}`}
        >
          <Select value={current} onValueChange={(v) => setKind(v as PlatformKind)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PLATFORMS.map((p) => (
                <SelectItem key={p.kind} value={p.kind}>
                  {t(p.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </CardContent>
    </Card>
  )
}

export function CaptureCard({
  draft,
  setDraft,
}: {
  draft: AppConfig
  setDraft: (c: AppConfig) => void
}) {
  const { t } = useTranslation()
  const supportsChromium = platformInfo(draft.platform.kind).supportsChromium
  // Native-only platforms (no web client) are MITM-only; present MITM as the
  // effective mode even if a stale config selected Chromium.
  const mode: CaptureMode = supportsChromium ? (draft.capture?.mode ?? 'mitm') : 'mitm'
  const chromium = draft.capture?.chromium ?? {
    executable: '',
    user_data_dir: '',
    start_url: platformInfo(draft.platform.kind).defaultStartUrl,
    cft_channel: 'stable',
    force_cft: false,
    extra_args: [],
    block_telemetry: true,
  }
  const [detected, setDetected] = useState<DetectedBrowser[] | null>(null)
  const [detecting, setDetecting] = useState(false)

  const probe = async () => {
    setDetecting(true)
    try {
      const list = await invoke<DetectedBrowser[]>('detect_system_chrome')
      setDetected(list)
    } catch {
      setDetected([])
    } finally {
      setDetecting(false)
    }
  }

  useEffect(() => {
    if (mode === 'chromium' && detected === null) {
      // probe() sets detecting/detected state; intentional on mode switch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      probe()
    }
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const setMode = (v: CaptureMode) =>
    setDraft({
      ...draft,
      capture: {
        mode: v,
        chromium,
      },
    })
  const setChromium = (patch: Partial<typeof chromium>) =>
    setDraft({
      ...draft,
      capture: {
        mode,
        chromium: { ...chromium, ...patch },
      },
    })

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{t('settings.capture_card_title')}</CardTitle>
          <CaptureStatusBar />
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field label={t('settings.capture_mode_label')} hint={t('settings.capture_mode_hint')}>
          <Select value={mode} onValueChange={(v) => setMode(v as CaptureMode)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mitm">{t('settings.capture_mitm_option')}</SelectItem>
              <SelectItem value="chromium" disabled={!supportsChromium}>
                {t('settings.capture_chromium_option')}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>

        {!supportsChromium && (
          <p className="text-xs text-amber-500">{t('settings.capture_mitm_only')}</p>
        )}

        {mode === 'mitm' && (
          <>
            <Toggle
              label={t('settings.proxy_enabled')}
              value={draft.proxy.enabled}
              onChange={(v) => setDraft({ ...draft, proxy: { ...draft.proxy, enabled: v } })}
            />
            <Field label={t('settings.address')}>
              <Input
                value={draft.proxy.addr}
                onChange={(e) => setDraft({ ...draft, proxy: { ...draft.proxy, addr: e.target.value } })}
                placeholder="127.0.0.1:23410"
              />
            </Field>
            <Field label={t('settings.ca_dir')} hint={t('settings.ca_dir_hint')}>
              <Input
                value={draft.proxy.ca_dir}
                onChange={(e) => setDraft({ ...draft, proxy: { ...draft.proxy, ca_dir: e.target.value } })}
              />
            </Field>
            <Toggle
              label={t('settings.block_telemetry')}
              value={draft.proxy.block_telemetry}
              onChange={(v) => setDraft({ ...draft, proxy: { ...draft.proxy, block_telemetry: v } })}
  hint={t('settings.block_telemetry_hint')}
            />
          </>
        )}

        {mode === 'chromium' && (
          <>
            <Field label={t('settings.browser_executable')} hint={t('settings.browser_executable_hint')}>
              <Input
                value={chromium.executable}
                onChange={(e) => setChromium({ executable: e.target.value })}
                placeholder="/usr/bin/google-chrome"
              />
            </Field>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {detecting
                  ? t('common.detecting')
                  : detected === null
                    ? t('settings.detect_status_initial')
                    : detected.length === 0
                      ? t('settings.detect_status_none')
                      : t('settings.detect_status_detected', { paths: detected.map((d) => d.path).join(', ') })}
              </span>
              <Button variant="outline" size="sm" onClick={probe} disabled={detecting}>
                {detecting ? t('common.detecting') : t('common.detect')}
              </Button>
            </div>
            <Field label={t('settings.user_data_dir')} hint={t('settings.user_data_dir_hint')}>
              <Input
                value={chromium.user_data_dir}
                onChange={(e) => setChromium({ user_data_dir: e.target.value })}
                placeholder={t('common.default')}
              />
            </Field>
            <Field
              label={t('settings.start_url')}
              hint={t('settings.start_url_hint', {
                platform: t(platformInfo(draft.platform.kind).labelKey),
                url: platformInfo(draft.platform.kind).defaultStartUrl,
              })}
            >
              <Input
                value={chromium.start_url}
                onChange={(e) => setChromium({ start_url: e.target.value })}
                placeholder={platformInfo(draft.platform.kind).defaultStartUrl}
              />
            </Field>
            <Toggle
              label={t('settings.block_telemetry')}
              value={chromium.block_telemetry}
              onChange={(v) => setChromium({ block_telemetry: v })}
  hint={t('settings.block_telemetry_chromium_hint')}
            />
            <Toggle
              label={t('settings.force_cft')}
              value={chromium.force_cft}
              onChange={(v) => setChromium({ force_cft: v })}
            />
            <CftPanel chromium={chromium} setChromium={setChromium} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

const CAPTURE_DOT: Record<string, string> = {
  running: 'bg-emerald-500',
  starting: 'bg-amber-500',
  stopped: 'bg-zinc-500',
  error: 'bg-red-500',
}

function CaptureStatusBar() {
  const { t } = useTranslation()
  const status = useCaptureStore((s) => s.status)
  const [busy, setBusy] = useState(false)

  const dot = CAPTURE_DOT[status.state] ?? 'bg-zinc-500'
  const detail =
    'descriptor' in status && status.descriptor
      ? status.descriptor
      : status.state === 'stopped'
        ? '—'
        : ''

  const restart = async () => {
    setBusy(true)
    try {
      await invoke('restart_capture')
    } catch {
      /* surfaced via notify */
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1.5 text-xs">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        <span className="font-medium">{t(`overview.state.${status.state}`, { defaultValue: status.state })}</span>
        {detail && (
          <span className="font-mono text-muted-foreground truncate max-w-[200px]" title={detail}>
            {detail}
          </span>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-muted-foreground"
        onClick={restart}
        disabled={busy}
        title={t('settings.restart_capture')}
        aria-label={t('settings.restart_capture')}
      >
        <RotateCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
      </Button>
    </div>
  )
}

function CftPanel({
  chromium,
  setChromium,
}: {
  chromium: AppConfig['capture']['chromium']
  setChromium: (patch: Partial<AppConfig['capture']['chromium']>) => void
}) {
  const { t } = useTranslation()
  const [installed, setInstalled] = useState<string[] | null>(null)
  const [busy, setBusy] = useState<'idle' | 'downloading' | 'removing'>('idle')

  const refresh = async () => {
    try {
      const list = await invoke<string[]>('list_cft_installed')
      setInstalled(list)
    } catch {
      setInstalled([])
    }
  }

  useEffect(() => {
    // Mount-time load of the installed-bots list; refresh() sets state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh()
  }, [])

  const download = async () => {
    setBusy('downloading')
    try {
      await invoke<string>('download_chrome_for_testing', {
        channel: chromium.cft_channel || 'stable',
      })
      await refresh()
    } catch (e) {
      console.error('CfT download failed:', e)
    } finally {
      setBusy('idle')
    }
  }

  const remove = async (version: string) => {
    setBusy('removing')
    try {
      await invoke('remove_chrome_for_testing', { version })
      await refresh()
    } catch (e) {
      console.error('CfT remove failed:', e)
    } finally {
      setBusy('idle')
    }
  }

  return (
    <div className="grid gap-2 rounded-md border border-border/50 p-3">
      <div className="flex items-center justify-between">
        <Label>{t('settings.cft_title')}</Label>
        <span className="text-xs text-muted-foreground">
          {installed === null
            ? t('settings.cft_status_loading')
            : installed.length === 0
              ? t('settings.cft_status_none')
              : t('settings.cft_status_count', { count: installed.length })}
        </span>
      </div>
      <Field label={t('settings.cft_channel')} hint={t('settings.cft_channel_hint')}>
        <Input
          value={chromium.cft_channel}
          onChange={(e) => setChromium({ cft_channel: e.target.value })}
          placeholder="stable"
        />
      </Field>
      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={refresh} disabled={busy !== 'idle'}>
          {t('common.refresh')}
        </Button>
        <Button onClick={download} disabled={busy !== 'idle'} size="sm">
          {busy === 'downloading' ? t('common.downloading') : t('common.download')}
        </Button>
      </div>
      {installed && installed.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {installed.map((v) => (
            <li key={v} className="flex items-center justify-between rounded bg-muted/40 px-2 py-1">
              <span>{v}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => remove(v)}
                disabled={busy !== 'idle'}
              >
                {t('common.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
