import { useTranslation } from 'react-i18next'
import { useConfigStore } from '@/stores/configStore'
import { useApiStatusStore } from '@/stores/apiStatusStore'
import { useCaptureStore } from '@/stores/captureStore'
import { useBotStore } from '@/stores/botStore'
import {
  BOT_LABEL,
  botTone,
  CAPTURE_LABEL,
  captureTone,
  TONE_DOT,
  type IndicatorTone,
} from '@/lib/statusIndicators'
import { isNativeBot } from '@/lib/nativeBots'
import { effectiveModel, modelFor, useEpsilonStatus, type Mode } from '@/lib/nativeModel'

function IndicatorDot({
  tone,
  label,
  title,
}: {
  tone: IndicatorTone
  label: string
  title?: string
}) {
  return (
    <span className="flex items-center gap-1.5" title={title}>
      <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />
      {label}
    </span>
  )
}

export function Statusbar() {
  const { t } = useTranslation()
  const config = useConfigStore((s) => s.config)
  const degraded = useApiStatusStore((s) => s.degraded)
  const apiError = useApiStatusStore((s) => s.error)
  const capture = useCaptureStore((s) => s.status)
  const bot = useBotStore((s) => s.status)

  // Capture LED — "is Akagi reading the game?" (proxy / capture transport).
  // Tooltip surfaces the capture descriptor, or the error message on failure,
  // so the user can see *why* it's down.
  const capTone = captureTone(capture.state)
  const captureTitle =
    capture.state === 'error'
      ? capture.error
      : capture.state === 'running' || capture.state === 'starting'
        ? capture.descriptor
        : undefined

  // Bot LED — "is the recommendation engine up?". Independent of capture: the
  // bot can error (broken env, failed spawn) while capture keeps running.
  const botT = botTone(bot.state)
  const botTitle =
    bot.state === 'error'
      ? bot.error
      : bot.state === 'loading'
        ? `${bot.bot} · ${t(`status.stage_${bot.stage}`)}`
        : bot.state === 'ready' || bot.state === 'stopped'
          ? bot.bot
          : undefined

  // The built-in bot's model, for each mode it is active in. Epsilon-Prism
  // chosen but not installed for a mode means that mode plays the original
  // model — say so rather than claim Epsilon.
  void degraded
  void apiError
  const epsilon = useEpsilonStatus()
  const nativeModes: Mode[] = []
  if (isNativeBot(config?.bot.active_4p ?? '')) nativeModes.push('4p')
  if (isNativeBot(config?.bot.active_3p ?? '')) nativeModes.push('3p')
  const effective = nativeModes.map((m) => ({
    m,
    e: effectiveModel(modelFor(config?.bot, m), epsilon, m),
  }))
  const onEpsilon = effective.filter((x) => x.e === 'epsilon')
  const fallback = effective.filter((x) => x.e === 'fallback').map((x) => x.m.toUpperCase())
  // Per-mode detail for the tooltip, e.g. "4P: Epsilon-Prism · 3P: 默认模型".
  const detail = effective
    .map(({ m, e }) =>
      `${m.toUpperCase()}: ${e === 'epsilon' ? t('bots.model.epsilon_short') : t('bots.model.classic_short')}`,
    )
    .join(' · ')
  const model: { tone: IndicatorTone; label: string; title?: string } | null =
    effective.length === 0
      ? null
      : fallback.length > 0
        ? {
            tone: 'pending',
            label: onEpsilon.length > 0 ? t('bots.model.epsilon_short') : t('bots.model.classic_short'),
            title: `${detail}\n${t('bots.model.fallback_modes', { modes: fallback.join(', ') })}`,
          }
        : onEpsilon.length > 0
          ? { tone: 'live', label: t('bots.model.epsilon_short'), title: detail }
          : { tone: 'off', label: t('bots.model.classic_short'), title: detail }

  return (
    <footer className="flex items-center justify-between border-t border-border px-4 py-1.5 text-xs text-muted-foreground bg-muted/30">
      <IndicatorDot
        tone={capTone}
        label={t(CAPTURE_LABEL[capTone])}
        title={captureTitle}
      />
      <span className="flex items-center gap-3">
        {model && <IndicatorDot tone={model.tone} label={model.label} title={model.title} />}
        <IndicatorDot
          tone={botT}
          label={t(BOT_LABEL[bot.state])}
          title={botTitle}
        />
      </span>
    </footer>
  )
}
