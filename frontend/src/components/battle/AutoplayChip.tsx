import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Pause, Play } from 'lucide-react'
import { toast } from '@/components/ui/sonner'
import { useConfigStore } from '@/stores/configStore'
import { useMouseCalibrationStore } from '@/stores/mouseCalibrationStore'
import { autoplayBlock } from '@/lib/mouseCalibration'
import { platformInfo } from '@/lib/platforms'
import { invoke } from '@/lib/tauri'
import { cn } from '@/lib/utils'

/**
 * Autoplay state + one-tap pause. Turning it *off* is always safe from here;
 * turning it *on* goes through Settings whenever Settings would warn or refuse
 * (uncalibrated mouse, injected-protocol platforms, wrong capture mode), so
 * this chip never skips a safeguard.
 */
export function AutoplayChip() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const config = useConfigStore((s) => s.config)
  const setConfig = useConfigStore((s) => s.setConfig)
  const mouse = useMouseCalibrationStore((s) => s.status)
  const [busy, setBusy] = useState(false)
  if (!config) return null

  const on = config.autoplay.enabled
  const injects = platformInfo(config.platform.kind).autoplayInjects
  const blocked = autoplayBlock(config, mouse)
  const needsSettings = !on && (blocked != null || injects || config.capture.mode !== 'chromium')

  const toggle = async () => {
    if (needsSettings) {
      navigate('/settings')
      return
    }
    const next = { ...config, autoplay: { ...config.autoplay, enabled: !on } }
    setBusy(true)
    try {
      await invoke('update_config', { newConfig: next })
      setConfig(next)
    } catch (e) {
      toast.error(t('battle.autoplay_failed'), { description: String(e) })
    } finally {
      setBusy(false)
    }
  }

  const title = on ? t('battle.autoplay_on') : blocked ? t('battle.autoplay_blocked') : t('battle.autoplay_off')

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      title={title}
      aria-label={title}
      aria-pressed={on}
      className={cn(
        'flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-60',
        on
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
          : 'border-border text-muted-foreground hover:bg-muted',
      )}
    >
      <span
        className={cn(
          'size-2 rounded-full',
          on ? 'animate-pulse bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400' : 'bg-zinc-500',
        )}
      />
      {on ? <Pause className="size-3.5" /> : blocked ? <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" /> : <Play className="size-3.5" />}
      <span>{t('battle.autoplay')}</span>
    </button>
  )
}
