import { Hint } from '@/components/Hint'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useMouseCalibrationStore } from '@/stores/mouseCalibrationStore'
import { DEFAULT_MOUSE_PROFILE, autoplayBlock, formatGames } from '@/lib/mouseCalibration'
import { platformInfo } from '@/lib/platforms'
import type { AppConfig, DelayMode, DelayModelConfig, MouseProfile, ClickMode, PlatformKind } from '@/types'
import { Field, RangeField, Toggle } from '@/components/settings/fields'

export function AutoplayCard({
  draft,
  setDraft,
  onInjectedAutoplay,
}: {
  draft: AppConfig
  setDraft: (c: AppConfig) => void
  onInjectedAutoplay: (kind: PlatformKind) => void
}) {
  const { t } = useTranslation()
  const ap = draft.autoplay ?? {
    enabled: false,
    majsoul: {
      pre_click_delay_min_ms: 1000,
      pre_click_delay_max_ms: 3000,
      inter_click_delay_ms: [250, 500],
      hover_delay_ms: [150, 300],
      click_hold_ms: [60, 140],
      verify_input_ms: [300, 500],
      click_retries: 2,
      reload_after_failures: 3,
      dealer_first_discard_extra_delay_ms: [2000, 3000],
      mouse: DEFAULT_MOUSE_PROFILE,
    },
    delay: defaultDelayModel(),
  }
  const delay = ap.delay ?? defaultDelayModel()
  const captureIsChromium = draft.capture?.mode === 'chromium'
  const mouseStatus = useMouseCalibrationStore((s) => s.status)
  const openCalibrationPrompt = useMouseCalibrationStore((s) => s.openPrompt)
  // Mahjong Soul autoplay is refused until the user's mouse habits are
  // calibrated, and while a calibration records.
  const block = autoplayBlock(draft, mouseStatus)
  const isMajsoul = draft.platform?.kind === 'Majsoul'
  // Injected autoplay runs through the MITM proxy, so the Chromium-mode
  // requirement only applies to the platforms whose autoplay acts on a page.
  const platformInjects = platformInfo(draft.platform.kind).autoplayInjects
  const setApField = (patch: Partial<typeof ap>) =>
    setDraft({ ...draft, autoplay: { ...ap, ...patch } })
  const setMajsoulField = (patch: Partial<typeof ap.majsoul>) =>
    setDraft({
      ...draft,
      autoplay: { ...ap, majsoul: { ...ap.majsoul, ...patch } },
    })
  const setDelayField = (patch: Partial<DelayModelConfig>) =>
    setDraft({
      ...draft,
      autoplay: { ...ap, delay: { ...delay, ...patch } },
    })
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">{t('settings.autoplay.title')}<Hint text={t('settings.autoplay.platform_note')} /></CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Toggle
          label={t('settings.autoplay.enable')}
          hint={t('settings.autoplay.enable_help')}
          value={ap.enabled}
          onChange={(v) => {
            if (v && block === 'calibrate') {
              openCalibrationPrompt()
              return
            }
            if (v && block === 'calibrating') return
            setApField({ enabled: v })
            if (v && platformInjects) onInjectedAutoplay(draft.platform.kind)
          }}
        />
        {block === 'calibrating' && (
          <p className="text-xs text-amber-500">
            {t('settings.autoplay.mouse.blocked_calibrating')}
          </p>
        )}
        {block === 'calibrate' && ap.enabled && (
          <p className="text-xs text-amber-500">
            {t('settings.autoplay.mouse.blocked_uncalibrated')}
          </p>
        )}
        {ap.enabled && !captureIsChromium && !platformInjects && (
          <p className="text-xs text-amber-500">
            {t('settings.autoplay.requires_chromium')}
          </p>
        )}
        {/* Delay policy: exactly one of legacy (fixed uniform) or the
            Lua-scripted human-like model is active. */}
        <Field
          label={t('settings.autoplay.delay_mode')}
          hint={delay.mode === 'lua' ? `${t('settings.autoplay.delay_mode_lua_help')} ${t('settings.autoplay.range_help')}` : t('settings.autoplay.range_help')}
        >
          <Select
            value={delay.mode}
            onValueChange={(v) => setDelayField({ mode: v as DelayMode })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lua">
                {t('settings.autoplay.delay_mode_lua')}
              </SelectItem>
              <SelectItem value="legacy">
                {t('settings.autoplay.delay_mode_legacy')}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {delay.mode === 'legacy' && (
          <RangeField
            label={t('settings.autoplay.pre_click_delay')}
            value={[ap.majsoul.pre_click_delay_min_ms, ap.majsoul.pre_click_delay_max_ms]}
            max={10000}
            step={100}
            onChange={([min, max]) =>
              setMajsoulField({
                pre_click_delay_min_ms: min,
                pre_click_delay_max_ms: max,
              })
            }
          />
        )}
        <RangeField
          label={t('settings.autoplay.min_delay')}
          hint={t('settings.autoplay.min_delay_hint')}
          value={delay.min_delay_ms}
          max={5000}
          step={50}
          onChange={(v) => setDelayField({ min_delay_ms: v })}
        />
        <RangeField
          label={t('settings.autoplay.min_button_delay')}
          hint={t('settings.autoplay.min_button_delay_hint')}
          value={delay.min_button_delay_ms}
          max={5000}
          step={50}
          onChange={(v) => setDelayField({ min_button_delay_ms: v })}
        />
        <RangeField
          label={t('settings.autoplay.inter_click_delay')}
          value={ap.majsoul.inter_click_delay_ms}
          max={2000}
          step={10}
          onChange={(v) => setMajsoulField({ inter_click_delay_ms: v })}
        />
        <RangeField
          label={t('settings.autoplay.verify_input')}
          hint={t('settings.autoplay.verify_input_hint')}
          value={ap.majsoul.verify_input_ms}
          max={3000}
          step={50}
          onChange={(v) => setMajsoulField({ verify_input_ms: v })}
        />
        <Field
          label={t('settings.autoplay.click_retries')}
          hint={t('settings.autoplay.click_retries_hint')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            value={ap.majsoul.click_retries}
            onChange={(e) =>
              setMajsoulField({
                click_retries: Number(e.target.value || 0),
              })
            }
          />
        </Field>
        <Field
          label={t('settings.autoplay.reload_after_failures')}
          hint={t('settings.autoplay.reload_after_failures_hint')}
        >
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            value={ap.majsoul.reload_after_failures}
            onChange={(e) =>
              setMajsoulField({
                reload_after_failures: Number(e.target.value || 0),
              })
            }
          />
        </Field>
        <RangeField
          label={t('settings.autoplay.dealer_first_discard_extra_delay')}
          hint={t('settings.autoplay.dealer_first_discard_extra_delay_hint')}
          value={ap.majsoul.dealer_first_discard_extra_delay_ms}
          max={6000}
          step={100}
          onChange={(v) => setMajsoulField({ dealer_first_discard_extra_delay_ms: v })}
        />
        {isMajsoul && (
          <MouseHabitSection
            majsoul={ap.majsoul}
            setMajsoulField={setMajsoulField}
            onCalibrate={openCalibrationPrompt}
          />
        )}
      </CardContent>
    </Card>
  )
}

/** The user's calibrated mouse habits, editable once calibrated. */
function MouseHabitSection({
  majsoul,
  setMajsoulField,
  onCalibrate,
}: {
  majsoul: AppConfig['autoplay']['majsoul']
  setMajsoulField: (patch: Partial<AppConfig['autoplay']['majsoul']>) => void
  onCalibrate: () => void
}) {
  const { t, i18n } = useTranslation()
  const status = useMouseCalibrationStore((s) => s.status)
  const profile = majsoul.mouse ?? DEFAULT_MOUSE_PROFILE
  const setProfile = (patch: Partial<MouseProfile>) =>
    setMajsoulField({ mouse: { ...profile, ...patch } })
  const locked = !profile.calibrated
  const calibrating = !!status?.active
  const date = profile.calibrated_at
    ? new Date(profile.calibrated_at).toLocaleDateString(i18n.language)
    : ''
  const num = (v: string, fallback: number) => {
    const n = Number(v)
    return v.trim() !== '' && Number.isFinite(n) ? n : fallback
  }
  const rate = profile.move_rate
  return (
    <div className="grid gap-4 rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <Label className="flex items-center gap-1.5">{t('settings.autoplay.mouse.title')}<Hint text={t('settings.autoplay.mouse.help')} /></Label>
          <span className="text-xs text-muted-foreground">
            {profile.calibrated
              ? t('settings.autoplay.mouse.calibrated_on', {
                  date,
                  games: formatGames(profile.sample_games),
                  kyoku: profile.sample_kyoku,
                })
              : t('settings.autoplay.mouse.not_calibrated')}
          </span>
        </div>
        <Button size="sm" variant="outline" disabled={calibrating} onClick={onCalibrate}>
          {profile.calibrated
            ? t('settings.autoplay.mouse.recalibrate')
            : t('settings.autoplay.mouse.calibrate')}
        </Button>
      </div>
      {locked && (
        <p className="text-xs text-amber-500">{t('settings.autoplay.mouse.locked')}</p>
      )}
      <Field
        label={t('settings.autoplay.mouse.field_move_rate')}
        hint={t('settings.autoplay.mouse.move_rate_hint')}
      >
        <div className="grid grid-cols-3 gap-2">
          {(['low', 'median', 'high'] as const).map((k) => (
            <Input
              key={k}
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              disabled={locked}
              aria-label={t(`settings.autoplay.mouse.rate_${k}`)}
              title={t(`settings.autoplay.mouse.rate_${k}`)}
              value={Number(rate[k].toFixed(2))}
              onChange={(e) =>
                setProfile({
                  move_rate: { ...rate, [k]: Math.max(0, num(e.target.value, rate[k])) },
                })
              }
            />
          ))}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {(['own_active', 'other_active'] as const).map((k) => (
          <Field key={k} label={t(`settings.autoplay.mouse.field_${k}`)} hint={t('settings.autoplay.mouse.active_hint')}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={95}
              step={1}
              disabled={locked}
              value={Math.round(profile[k] * 100)}
              onChange={(e) =>
                setProfile({
                  [k]: Math.min(0.95, Math.max(0.01, num(e.target.value, profile[k] * 100) / 100)),
                })
              }
            />
          </Field>
        ))}
      </div>
      <Field
        label={t('settings.autoplay.mouse.field_speed')}
        hint={t('settings.autoplay.mouse.speed_hint')}
      >
        <div className="grid grid-cols-2 gap-2">
          {[0, 1].map((i) => (
            <Input
              key={i}
              type="number"
              inputMode="decimal"
              min={0.05}
              step={0.05}
              disabled={locked}
              value={Number(profile.speed[i].toFixed(2))}
              onChange={(e) => {
                const speed: [number, number] = [profile.speed[0], profile.speed[1]]
                speed[i] = Math.max(0.05, num(e.target.value, speed[i]))
                setProfile({ speed })
              }}
            />
          ))}
        </div>
      </Field>
      <RangeField
        label={t('settings.autoplay.mouse.field_approach_ms')}
        hint={t('settings.autoplay.mouse.approach_hint')}
        value={profile.approach_ms}
        max={2500}
        step={10}
        disabled={locked}
        onChange={(v) => setProfile({ approach_ms: v })}
      />
      <RangeField
        label={t('settings.autoplay.hover_delay')}
        hint={t('settings.autoplay.hover_delay_hint')}
        value={majsoul.hover_delay_ms}
        max={1500}
        step={10}
        onChange={(v) => setMajsoulField({ hover_delay_ms: v })}
      />
      <RangeField
        label={t('settings.autoplay.click_hold')}
        value={majsoul.click_hold_ms}
        max={600}
        step={10}
        onChange={(v) => setMajsoulField({ click_hold_ms: v })}
      />
      <Field
        label={t('settings.autoplay.mouse.field_click_mode')}
        hint={t('settings.autoplay.mouse.click_mode_hint')}
      >
        <Select
          value={profile.click_mode}
          disabled={locked}
          onValueChange={(v) => setProfile({ click_mode: v as ClickMode })}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="single">{t('settings.autoplay.mouse.click_single')}</SelectItem>
            <SelectItem value="double">{t('settings.autoplay.mouse.click_double')}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {profile.click_mode === 'double' && (
        <RangeField
          label={t('settings.autoplay.mouse.field_double_click_ms')}
          value={profile.double_click_ms}
          max={1500}
          step={10}
          disabled={locked}
          onChange={(v) => setProfile({ double_click_ms: v })}
        />
      )}
      <p className="text-xs tabular-nums text-muted-foreground">
        {t('settings.autoplay.mouse.frame_ratio', { ratio: profile.frame_ratio.toFixed(2) })}
      </p>
    </div>
  )
}

/** Mirror of `DelayModelConfig::default()` on the Rust side. */
function defaultDelayModel(): DelayModelConfig {
  return {
    mode: 'lua',
    min_delay_ms: [1000, 1600],
    min_button_delay_ms: [1600, 2600],
    distribution: 'log_normal',
    lognormal: {
      dahai_tedashi: [0.87, 0.62],
      dahai_tsumogiri: [0.52, 0.53],
      post_call_dahai: [0.52, 0.42],
      reach: [1.1, 0.55],
      claim: [0.26, 0.57],
      hora: [0.15, 0.5],
    },
    bank_on_long_thought: true,
    riichi_extra_ms: 0,
    kan_extra_ms: 0,
    safety_margin_ms: 1000,
    bank_use_fraction: 0.25,
    bank_max_single_ms: 5000,
    no_budget_cap_ms: 15000,
  }
}
