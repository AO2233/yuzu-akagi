import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Pause, Play } from 'lucide-react'
import { notify } from '@/lib/notify'
import { useConfigStore } from '@/stores/configStore'
import { useMouseCalibrationStore } from '@/stores/mouseCalibrationStore'
import { autoplayBlock } from '@/lib/mouseCalibration'
import { platformInfo } from '@/lib/platforms'
import { invoke } from '@/lib/tauri'
import { Button } from '@/components/ui/button'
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
      notify.error(t('battle.autoplay_failed'), { description: String(e) })
    } finally {
      setBusy(false)
    }
  }

  const title = on ? t('battle.autoplay_on') : blocked ? t('battle.autoplay_blocked') : t('battle.autoplay_off')

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={toggle}
      disabled={busy}
      title={title}
      aria-label={title}
      aria-pressed={on}
      className={cn(on && 'border-good/50 bg-good/10 text-good hover:bg-good/15 hover:text-good')}
    >
      {on ? <Pause /> : blocked ? <AlertTriangle className="text-warn" /> : <Play />}
      {t('battle.autoplay')}
    </Button>
  )
}
