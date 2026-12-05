// Tile facts for the Game page: dora, safe tiles against a seat, risk tones,
// and the analyser's result for a discard. Data only — the page shows numbers
// and leaves the reading to the player.

import type { AnalysisResult, Hand13Result } from '@/types'
import { tileIdx } from '@/lib/tileIdx'

export const plain = (t: string) => t.replace(/r$/, '')

/** Risk (%) → a discrete tone. Three steps read faster than a hue ramp. */
export type RiskTone = 'safe' | 'low' | 'mid' | 'high'
export function riskTone(v: number | null | undefined): RiskTone | null {
  if (v == null || Number.isNaN(v)) return null
  if (v < 1) return 'safe'
  if (v < 6) return 'low'
  if (v < 10) return 'mid'
  return 'high'
}

// ---------- dora ----------

const SUIT_NEXT = (n: number, three: boolean, suit: string) => {
  if (three && suit === 'm') return n === 1 ? 9 : 1
  return n === 9 ? 1 : n + 1
}
const HONOR_NEXT: Record<string, string> = { E: 'S', S: 'W', W: 'N', N: 'E', P: 'F', F: 'C', C: 'P' }

/** The dora a marker points at (mjai tile, no red flag). */
export function doraFrom(marker: string, numPlayers = 4): string {
  const m = plain(marker)
  if (HONOR_NEXT[m]) return HONOR_NEXT[m]
  const n = Number(m[0])
  const suit = m[1]
  return `${SUIT_NEXT(n, numPlayers === 3, suit)}${suit}`
}

/** Dora in a set of tiles, red fives included. */
export function countDora(tiles: string[], markers: string[], numPlayers = 4): number {
  const doras = markers.map((m) => doraFrom(m, numPlayers))
  let n = 0
  for (const t of tiles) {
    if (t.endsWith('r')) n += 1
    for (const d of doras) if (plain(t) === d) n += 1
  }
  return n
}

// ---------- per-seat safety ----------

/**
 * Tiles in our hand that are safe against `seat`: their own discards
 * (genbutsu), or tiles the analyser rates under 1%.
 */
export function safeTiles(hand: string[], river: string[], risk: number[] | undefined): string[] {
  const gen = new Set(river.map(plain))
  return hand.filter((t) => {
    if (gen.has(plain(t))) return true
    const i = tileIdx(t)
    return risk != null && i >= 0 && (risk[i] ?? 99) < 1
  })
}

/** The analyser's result for discarding `tile` (or holding, when waiting). */
export function resultFor(a: AnalysisResult | null, tile: string | null): Hand13Result | null {
  if (!a) return null
  if (a.state === 'wait13') return a.hand13
  if (!tile || !a.hand14) return null
  const all = [...a.hand14.maintain, ...a.hand14.backwards]
  return all.find((c) => plain(c.discard) === plain(tile))?.result ?? null
}
