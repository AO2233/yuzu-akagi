import { useState } from 'react'
import { Hint } from '@/components/Hint'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSidebar } from '@/hooks/useSidebar'
import { TILE_SCALE_DEFAULT, TILE_SCALE_MAX, TILE_SCALE_MIN, TILE_SCALE_STEP, SCALE_DEFAULT, SCALE_MAX, SCALE_MIN, SCALE_STEP, useUiPrefsStore } from '@/stores/uiPrefsStore'
import { CUSTOM_BASE_VARS, THEME_MODES, THEME_PALETTES, useThemeStore, type CustomBaseVar, type ThemeMode, type ThemePalette } from '@/stores/themeStore'
import { OVERLAY_OPACITY_MAX, OVERLAY_OPACITY_MIN, OVERLAY_TOP_N_MAX, OVERLAY_TOP_N_MIN } from '@/types'
import type { AppConfig, OverlayConfig } from '@/types'
import { Field, Toggle } from '@/components/settings/fields'

export function AppearanceCard() {
  const { t } = useTranslation()
  const mode = useThemeStore((s) => s.mode)
  const palette = useThemeStore((s) => s.palette)
  const setMode = useThemeStore((s) => s.setMode)
  const setPalette = useThemeStore((s) => s.setPalette)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.appearance')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field label={t('settings.mode')}>
          <Select value={mode} onValueChange={(v) => setMode(v as ThemeMode)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THEME_MODES.map((m) => (
                <SelectItem key={m} value={m}>
                  {t(`settings.mode_${m}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('settings.theme')}>
          <Select value={palette} onValueChange={(v) => setPalette(v as ThemePalette)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THEME_PALETTES.map((p) => (
                <SelectItem key={p} value={p}>
                  {t(`settings.theme_${p}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {palette === 'custom' && <CustomEditor />}
        <UiScaleField />
        <TileScaleField />
        <SidebarHoverField />
      </CardContent>
    </Card>
  )
}

// Native <input type="color"> only accepts opaque hex. Use the browser's CSS
// engine to canonicalise any input value (oklch/hsl/rgb/named) to rgb, then
// emit hex — no extra dependency.
function toHex(value: string | undefined): string {
  if (!value) return '#000000'
  const trimmed = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
  if (typeof document === 'undefined') return '#000000'
  const probe = document.createElement('div')
  probe.style.color = trimmed
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  const m = computed.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
  if (!m) return '#000000'
  const hex = [m[1], m[2], m[3]]
    .map((n) => parseInt(n, 10).toString(16).padStart(2, '0'))
    .join('')
  return `#${hex}`
}

function CustomEditor() {
  const { t } = useTranslation()
  const custom = useThemeStore((s) => s.custom)
  const setCustomVar = useThemeStore((s) => s.setCustomVar)
  const resetCustom = useThemeStore((s) => s.resetCustom)
  const importCustom = useThemeStore((s) => s.importCustom)
  const [importInput, setImportInput] = useState('')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState(false)

  const handleImport = async () => {
    if (!importInput.trim()) return
    setImporting(true)
    setImportError(null)
    setImportSuccess(false)
    try {
      await importCustom(importInput)
      setImportInput('')
      setImportSuccess(true)
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e))
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="grid gap-4 rounded-md border border-border/50 p-3" title={t('settings.custom_hint')}>
      <CustomColorRow which="light" vars={custom.light} onChange={setCustomVar} />
      <CustomColorRow which="dark" vars={custom.dark} onChange={setCustomVar} />
      <div className="grid gap-2 rounded-md border border-border/40 p-2">
        <Label className="flex items-center gap-1.5 text-sm">{t('settings.custom_import')}<Hint text={t('settings.custom_import_hint')} /></Label>
        <textarea
          value={importInput}
          onChange={(e) => {
            setImportInput(e.target.value)
            setImportError(null)
            setImportSuccess(false)
          }}
          placeholder="https://tweakcn.com/themes/<id>"
          rows={2}
          className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring resize-y"
          spellCheck={false}
        />
        {importError && (
          <span className="text-xs text-red-500">{importError}</span>
        )}
        {importSuccess && (
          <span className="text-xs text-emerald-600 dark:text-emerald-400">
            {t('settings.custom_import_ok')}
          </span>
        )}
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={handleImport}
            disabled={importing || !importInput.trim()}
          >
            {importing
              ? t('settings.custom_importing')
              : t('settings.custom_import_button')}
          </Button>
        </div>
      </div>
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={resetCustom}>
          {t('settings.custom_reset')}
        </Button>
      </div>
    </div>
  )
}

function CustomColorRow({
  which,
  vars,
  onChange,
}: {
  which: 'light' | 'dark'
  vars: Partial<Record<CustomBaseVar, string>>
  onChange: (which: 'light' | 'dark', name: CustomBaseVar, value: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-2">
      <Label className="text-sm">{t(`settings.custom_${which}`)}</Label>
      <div className="grid grid-cols-5 gap-2">
        {CUSTOM_BASE_VARS.map((name) => (
          <div key={name} className="grid gap-1">
            <span className="text-[10px] text-muted-foreground truncate" title={name}>
              {t(`settings.custom_var_${name}`)}
            </span>
            <input
              type="color"
              aria-label={`${which} ${name}`}
              value={toHex(vars[name])}
              onChange={(e) => onChange(which, name, e.target.value)}
              className="h-9 w-full rounded border border-border cursor-pointer bg-transparent"
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function SidebarHoverField() {
  const { t } = useTranslation()
  const disabled = useSidebar((s) => s.settings.disabled)
  const setSettings = useSidebar((s) => s.setSettings)
  return (
    <div className="grid gap-1.5">
      <Toggle
        label={t('settings.appearance_hide_sidebar')}
        value={disabled}
        onChange={(v) => setSettings({ disabled: v })}
  hint={t('settings.appearance_sidebar_hint')}
      />
    </div>
  )
}

/** Size of the tile glyphs on the game dashboard (`lib/mahgenRegistry.ts`). */
function TileScaleField() {
  const { t } = useTranslation()
  const scale = useUiPrefsStore((s) => s.tileScale)
  const setScale = useUiPrefsStore((s) => s.setTileScale)
  const pct = Math.round(scale * 100)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-1.5">{t('settings.tile_scale')}<Hint text={t('settings.tile_scale_hint')} /></Label>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm tabular-nums w-12 text-right">{pct}%</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setScale(TILE_SCALE_DEFAULT)}
            disabled={scale === TILE_SCALE_DEFAULT}
          >
            {t('common.reset')}
          </Button>
        </div>
      </div>
      <input
        type="range"
        min={TILE_SCALE_MIN}
        max={TILE_SCALE_MAX}
        step={TILE_SCALE_STEP}
        value={scale}
        onChange={(e) => setScale(parseFloat(e.target.value))}
        className="w-full accent-primary"
        aria-label={t('settings.tile_scale')}
      />
    </div>
  )
}

function UiScaleField() {
  const { t } = useTranslation()
  const scale = useUiPrefsStore((s) => s.scale)
  const setScale = useUiPrefsStore((s) => s.setScale)
  const resetScale = useUiPrefsStore((s) => s.resetScale)
  const pct = Math.round(scale * 100)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-1.5">{t('settings.ui_scale')}<Hint text={t('settings.ui_scale_hint')} /></Label>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm tabular-nums w-12 text-right">{pct}%</span>
          <Button
            variant="outline"
            size="sm"
            onClick={resetScale}
            disabled={scale === SCALE_DEFAULT}
          >
            {t('common.reset')}
          </Button>
        </div>
      </div>
      <input
        type="range"
        min={SCALE_MIN}
        max={SCALE_MAX}
        step={SCALE_STEP}
        value={scale}
        onChange={(e) => setScale(parseFloat(e.target.value))}
        className="w-full accent-primary"
        aria-label={t('settings.ui_scale')}
      />
    </div>
  )
}

/** The always-on-top suggestion overlay. Applied on save, like every other
 *  card here — `update_config` opens, closes, or retunes the window. */
export function OverlayCard({
  draft,
  setDraft,
}: {
  draft: AppConfig
  setDraft: (c: AppConfig) => void
}) {
  const { t } = useTranslation()
  const o = draft.overlay
  const patch = (p: Partial<OverlayConfig>) =>
    setDraft({ ...draft, overlay: { ...o, ...p } })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.overlay')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-1.5">
          <Toggle
            label={t('settings.overlay_enabled')}
            value={o.enabled}
            onChange={(v) => patch({ enabled: v })}
  hint={t('settings.overlay_enabled_hint')}
          />
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <Label>{t('settings.overlay_top_n')}</Label>
            <span className="w-12 text-right font-mono text-sm tabular-nums">{o.top_n}</span>
          </div>
          <input
            type="range"
            min={OVERLAY_TOP_N_MIN}
            max={OVERLAY_TOP_N_MAX}
            step={1}
            value={o.top_n}
            onChange={(e) => patch({ top_n: parseInt(e.target.value, 10) })}
            className="w-full accent-primary"
            aria-label={t('settings.overlay_top_n')}
          />
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <Label>{t('settings.overlay_opacity')}</Label>
            <span className="w-12 text-right font-mono text-sm tabular-nums">
              {Math.round(o.opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={OVERLAY_OPACITY_MIN}
            max={OVERLAY_OPACITY_MAX}
            step={0.05}
            value={o.opacity}
            onChange={(e) => patch({ opacity: parseFloat(e.target.value) })}
            className="w-full accent-primary"
            aria-label={t('settings.overlay_opacity')}
          />
        </div>

        <div className="grid gap-1.5">
          <Toggle
            label={t('settings.overlay_always_on_top')}
            value={o.always_on_top}
            onChange={(v) => patch({ always_on_top: v })}
  hint={t('settings.overlay_always_on_top_hint')}
          />
        </div>
      </CardContent>
    </Card>
  )
}
