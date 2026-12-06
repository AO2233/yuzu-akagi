import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Bot, FolderOpen, Gamepad2, Globe, Radio, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useBotStore } from '@/stores/botStore'
import { useCaptureStore } from '@/stores/captureStore'
import { useConfigStore } from '@/stores/configStore'
import { invoke } from '@/lib/tauri'
import { cn } from '@/lib/utils'
import { Page } from '@/components/Page'
import { BotsSection } from '@/routes/Bots'
import { useActiveAi } from '@/lib/activeAi'
import { captureTone, TONE_DOT } from '@/lib/statusIndicators'

export function Overview() {
  const { t } = useTranslation()
  const bot = useBotStore((s) => s.status)
  const capture = useCaptureStore((s) => s.status)
  const ai = useActiveAi()

  const chromium = useConfigStore((s) => s.config?.capture.mode) === 'chromium'
  const [busy, setBusy] = useState(false)
  const captureOn = capture.state === 'running' || capture.state === 'starting'
  const toggleCapture = async () => {
    setBusy(true)
    try {
      await invoke(captureOn ? 'stop_capture' : 'start_capture')
    } catch {
      /* surfaced via notify */
    } finally {
      setBusy(false)
    }
  }
  const live = ['ready', 'running'].includes(capture.state) && ['ready', 'running'].includes(bot.state)
  const captureError = 'error' in capture ? capture.error : undefined

  return (
    <Page
      title={t('overview.title')}
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-muted-foreground"
            title={t('overview.log_session')}
            aria-label={t('overview.log_session')}
            onClick={() => void invoke('open_log_folder', { session: null }).catch(() => {})}
          >
            <FolderOpen className="h-4 w-4" />
          </Button>
          <Button asChild className={cn(live && 'bg-emerald-600 hover:bg-emerald-600/90')}>
            <Link to="/game" className="gap-1.5">
              <Gamepad2 className="h-4 w-4" />
              {t('overview.open_dashboard')}
            </Link>
          </Button>
        </>
      }
    >

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Status icon={Bot} label={ai.name} dot={TONE_DOT[ai.tone]} text={ai.state} error={ai.title} />
        <Status
          icon={Radio}
          label={chromium ? 'Chromium' : 'MITM'}
          dot={TONE_DOT[captureTone(capture.state)]}
          text={t(`overview.state.${capture.state}`, { defaultValue: capture.state })}
          error={captureError}
          aside={'descriptor' in capture && capture.descriptor && !chromium ? capture.descriptor : undefined}
          action={
            <Button
              size="sm"
              variant={captureOn ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => void toggleCapture()}
              className="h-8 gap-1.5"
            >
              {captureOn ? <Square className="h-3.5 w-3.5" /> : chromium ? <Globe className="h-4 w-4" /> : <Radio className="h-4 w-4" />}
              {captureOn ? t('common.stop') : chromium ? t('overview.open_browser') : t('common.start')}
            </Button>
          }
        />
      </div>

      <BotsSection />
    </Page>
  )
}

function Status({
  icon: Icon, label, dot, text, error, aside, action,
}: {
  icon: typeof Bot
  label: string
  /** Dot colour (TONE_DOT). */
  dot: string
  text: string
  error?: string
  aside?: string
  action?: React.ReactNode
}) {
  return (
    <div
      className="flex h-14 items-center gap-3 rounded-2xl bg-muted/50 px-5 dark:bg-muted/30"
      title={error}
    >
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
      <span className="truncate font-medium">{label}</span>
      <span className="ml-auto flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
        {aside && <span className="font-mono text-xs">{aside}</span>}
        <span className={cn('size-2 rounded-full', dot)} />
        <span className={cn(dot === TONE_DOT.fault && 'text-red-500')}>{text}</span>
      </span>
      {action}
    </div>
  )
}
