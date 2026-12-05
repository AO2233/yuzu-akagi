import { useMemo } from 'react'
import { useGameStore } from '@/stores/gameStore'
import { useAnalysisStore } from '@/stores/analysisStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { pickShow } from '@/lib/botShow'
import { sortMjaiTiles } from '@/lib/tileIdx'
import { toCandidates, kindOfResponse, type ActionKind, type Candidate } from './actions'
import type { BotResponse } from '@/types'

const DECISIONS = new Set<string>([
  'dahai', 'chi', 'pon', 'ankan', 'daiminkan', 'kakan', 'reach', 'hora', 'ryukyoku', 'kita', 'none',
])

export type Decision = {
  /** The response the bot answered with. */
  response: BotResponse & { _seq: number }
  kind: ActionKind
  /** Tiles of the chosen action. */
  tiles: string[]
  /** The bot's ranked options, chosen one first; [] when it sends none. */
  candidates: Candidate[]
}

function chosenTiles(r: BotResponse): string[] {
  switch (r.type) {
    case 'dahai':
    case 'kakan':
      return [r.pai]
    case 'chi':
    case 'pon':
    case 'daiminkan':
      return [r.pai, ...r.consumed]
    case 'ankan':
      return [...r.consumed]
    case 'reach':
      return r.pai ? [r.pai] : []
    case 'kita':
      return ['N']
    default:
      return []
  }
}

/**
 * One bot response as a decision on screen, or null when it isn't one: a
 * `none` with nothing to rank (the native bot leaves `meta` empty when nothing
 * was decided) must not replace the last real advice.
 */
export function decisionFrom(r: BotResponse & { _seq: number }): Decision | null {
  if (!DECISIONS.has(r.type)) return null
  const actor = 'actor' in r ? r.actor : undefined
  const target = 'target' in r ? r.target : undefined
  const kind = kindOfResponse(r.type, actor, target) ?? 'none'
  const show = pickShow(r.meta)
  if (kind === 'none' && !show) return null
  // Our own turn (a draw to act on) vs. a call window on someone's discard:
  // decides whether a `hora` row reads as tsumo or ron.
  const callWindow = ['none', 'ron', 'chi', 'pon', 'daiminkan'].includes(kind)
  const candidates = show ? toCandidates(show.items, !callWindow) : []
  return { response: r, kind, tiles: chosenTiles(r), candidates }
}

/** The bot's latest decision, with its ranked options when it sent any. */
export function useDecision(): Decision | null {
  const responses = useNotifyStore((s) => s.responses)
  return useMemo(() => {
    for (let i = responses.length - 1; i >= 0; i--) {
      const d = decisionFrom(responses[i])
      if (d) return d
    }
    return null
  }, [responses])
}

/**
 * Our hand in display order, with the just-drawn tile split off to the right
 * (like the client draws it).
 */
export function useOurHand(): { tiles: string[]; drawn: string | null } {
  const game = useGameStore((s) => s.game)
  return useMemo(() => {
    const seat = game?.our_seat
    const p = seat != null ? game?.players[seat] : undefined
    if (!p) return { tiles: [], drawn: null }
    const tehai = [...p.tehai]
    const drawn = p.drawn_tile ?? null
    if (drawn) {
      const at = tehai.lastIndexOf(drawn)
      if (at >= 0) tehai.splice(at, 1)
    }
    return { tiles: sortMjaiTiles(tehai), drawn: drawn && tehai.length < p.tehai.length ? drawn : null }
  }, [game])
}

export function useAnalysis() {
  return useAnalysisStore((s) => s.result)
}
