// Which model the built-in bot actually plays, per mode. `bot.native_model`
// is the user's choice; Epsilon-Prism only runs for a mode whose runtime and
// weights are installed (`native_model_status`), otherwise that mode falls
// back to the original model at game start (see `native_bot::defaults`).

import { useEffect, useState } from 'react'
import { invoke } from '@/lib/tauri'
import type { AppConfig, NativeModel } from '@/types'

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

export function chosenModel(config: AppConfig | null | undefined): NativeModel {
  return config?.bot.native_model ?? 'epsilon'
}

export function effectiveModel(
  chosen: NativeModel,
  status: EpsilonStatus | null,
  mode: Mode,
): EffectiveModel {
  if (chosen === 'classic') return 'classic'
  // Unknown yet: show the choice rather than flash a fallback warning.
  if (!status) return 'epsilon'
  const installed = mode === '4p' ? status.epsilon_4p : status.epsilon_3p
  return installed ? 'epsilon' : 'fallback'
}
