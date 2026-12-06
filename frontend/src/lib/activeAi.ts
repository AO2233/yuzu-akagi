import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { BotInfo } from '@/types'
import { useBotStore } from '@/stores/botStore'
import { useConfigStore } from '@/stores/configStore'
import { useGameStore } from '@/stores/gameStore'
import { NATIVE_3P } from '@/lib/nativeBots'
import { currentChoice, effectiveModel, useEpsilonStatus, type BotChoice, type Mode } from '@/lib/nativeModel'
import { botTone, type IndicatorTone } from '@/lib/statusIndicators'

// The AI the user picked, with the state of the bot process that runs it:
// one indicator instead of a model LED plus a "Bot: idle" LED that named the
// process (akagi-native) or the fallback model rather than the choice.

export type ActiveAi = {
  /** What the user chose for the mode in play: a model, an external bot, or none. */
  name: string
  tone: IndicatorTone
  /** The process state, as words (idle, ready, …). */
  state: string
  /** Error, or why the choice is not what plays (Epsilon missing). */
  title?: string
}

/** A choice as the user knows it: the model, the external bot's display name, or off. */
export function choiceLabel(choice: BotChoice, t: TFunction, list: BotInfo[]): string {
  if (choice.kind === 'native') {
    return choice.model === 'epsilon' ? 'Epsilon-Prism' : t('bots.choice.classic_title')
  }
  if (choice.kind === 'none') return t('bots.choice.none_title')
  const b = list.find((x) => x.name === choice.name)
  return b?.manifest?.bot.display ?? choice.name
}

export function useActiveAi(): ActiveAi {
  const { t } = useTranslation()
  const bot = useBotStore((s) => s.status)
  const list = useBotStore((s) => s.list)
  const botCfg = useConfigStore((s) => s.config?.bot)
  const players = useGameStore((s) => s.game?.num_players)
  const epsilon = useEpsilonStatus()

  // The mode the running bot serves; before one runs, the game's, else 4P.
  const running = 'bot' in bot ? bot.bot : null
  const mode: Mode =
    running != null && running !== '' ? (running === NATIVE_3P || (running === botCfg?.active_3p && running !== botCfg?.active_4p) ? '3p' : '4p') : players === 3 ? '3p' : '4p'
  const choice = currentChoice(botCfg, mode)
  const fallback = choice.kind === 'native' && effectiveModel(choice.model, epsilon, mode) === 'fallback'

  const name = choiceLabel(choice, t, list)

  let tone = botTone(bot.state)
  let title: string | undefined = bot.state === 'error' ? bot.error : undefined
  if (fallback) {
    title = t('bots.choice.epsilon_missing')
    if (tone !== 'fault') tone = 'pending'
  }
  return { name, tone, state: t(`overview.state.${bot.state}`), title }
}
