// Which model the built-in bot actually plays, per mode. `bot.native_model`
// is the user's choice; Epsilon-Prism only runs for a mode whose runtime and
// weights are installed (`native_model_status`), otherwise that mode falls
// back to the original model at game start (see `native_bot::defaults`).

import { useEffect, useState } from 'react'
import { invoke } from '@/lib/tauri'
import type { AppConfig, NativeModel } from '@/types'
import { NATIVE_3P, NATIVE_4P, isNativeBot } from '@/lib/nativeBots'

export type EpsilonStatus = {
  epsilon_4p: boolean
  epsilon_3p: boolean
  epsilon_device?: 'gpu' | 'cpu' | null
}

export type Mode = '4p' | '3p'

/** What the built-in bot plays in one mode. `fallback`: Epsilon-Prism was
 *  chosen but is not installed for this mode, so the original model plays. */
export type EffectiveModel = 'classic' | 'epsilon' | 'fallback'

/** Shipped Epsilon-Prism weights per mode (`scripts/fetch-epsilon.sh`). */
export const EPSILON_VERSION: Record<Mode, string> = { '4p': 'v760', '3p': 'u3-v413' }

const NOT_INSTALLED: EpsilonStatus = { epsilon_4p: false, epsilon_3p: false }

// The install state only changes when the runtime folder does, so one fetch
// per app run is shared by every caller.
let cached: Promise<EpsilonStatus> | null = null
function fetchStatus(): Promise<EpsilonStatus> {
  cached ??= invoke<EpsilonStatus>('native_model_status').catch(() => NOT_INSTALLED)
  return cached
}

/** `native_model_status`, or null while loading. */
export function useEpsilonStatus(): EpsilonStatus | null {
  const [status, setStatus] = useState<EpsilonStatus | null>(null)
  useEffect(() => {
    let live = true
    void fetchStatus().then((s) => {
      if (live) setStatus(s)
    })
    return () => {
      live = false
    }
  }, [])
  return status
}

/** The built-in bot's model for one mode (mirrors `BotConfig::native_model_for`). */
export function modelFor(bot: AppConfig['bot'] | undefined, mode: Mode): NativeModel {
  const four = bot?.native_model ?? 'epsilon'
  return mode === '3p' ? (bot?.native_model_3p ?? four) : four
}

export function effectiveModel(
  chosen: NativeModel,
  status: EpsilonStatus | null,
  mode: Mode,
): EffectiveModel {
  if (chosen === 'classic') return 'classic'
  // Unknown yet: show the choice rather than flash a fallback warning.
  if (!status) return 'epsilon'
  return epsilonInstalled(status, mode) ? 'epsilon' : 'fallback'
}

export function epsilonInstalled(status: EpsilonStatus | null, mode: Mode): boolean {
  if (!status) return false
  return mode === '4p' ? status.epsilon_4p : status.epsilon_3p
}

/** What plays one mode: the built-in bot with a model, an external
 *  `mjai_bot/*` bot by name, or nothing (analysis only). */
export type BotChoice =
  | { kind: 'native'; model: NativeModel }
  | { kind: 'external'; name: string }
  | { kind: 'none' }

export const NATIVE_NAME: Record<Mode, string> = { '4p': NATIVE_4P, '3p': NATIVE_3P }

export function currentChoice(bot: AppConfig['bot'] | undefined, mode: Mode): BotChoice {
  const name = (mode === '3p' ? bot?.active_3p : bot?.active_4p) ?? ''
  if (name === '') return { kind: 'none' }
  if (isNativeBot(name)) return { kind: 'native', model: modelFor(bot, mode) }
  return { kind: 'external', name }
}

export function sameChoice(a: BotChoice, b: BotChoice): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'native' && b.kind === 'native') return a.model === b.model
  if (a.kind === 'external' && b.kind === 'external') return a.name === b.name
  return true
}

/** The active-bot name a choice stands for in `mode`. */
export function choiceName(choice: BotChoice, mode: Mode): string {
  return choice.kind === 'native' ? NATIVE_NAME[mode] : choice.kind === 'external' ? choice.name : ''
}

/** `bot` with `choice` applied to `mode` (mirrors `set_active_bot`). */
export function applyChoice(bot: AppConfig['bot'], mode: Mode, choice: BotChoice): AppConfig['bot'] {
  const next = { ...bot, [mode === '3p' ? 'active_3p' : 'active_4p']: choiceName(choice, mode) }
  if (choice.kind === 'native') {
    if (mode === '3p') {
      next.native_model_3p = choice.model
    } else {
      // An unset 3P follows the 4P model; pin it before changing 4P.
      next.native_model_3p = modelFor(bot, '3p')
      next.native_model = choice.model
    }
  }
  return next
}
