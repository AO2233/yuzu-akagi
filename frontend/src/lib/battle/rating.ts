import type { BotResponse, MjaiEvent } from '@/types'
import { buildTrack, type TrackStep } from './track'
import { bestValue, valueOfMove, valuesOf } from './values'

// Per-hand rating of our own play from Epsilon's values: where we stood at
// each decision (best value on offer) and what each move that went against
// the AI cost (best value minus the value of what we played).

type Tagged<T> = T & { _seq: number }

export type ValuePoint = { seq: number; v: number }

export type HandRating = {
  /** Seq of the hand's start_kyoku: identifies the hand within a game. */
  key: number
  bakaze: string
  kyoku: number
  honba: number
  /** Best value at each decision, in order. */
  points: ValuePoint[]
  /** Decisions we could rate (had values and a matchable move). */
  rated: number
  /** Decisions in the hand (followed or not). */
  decisions: number
  deviations: number
  /** Sum of best − played over the hand (≥ 0). */
  loss: number
}

/** The current hand's rating, or null before its start_kyoku. */
export function rateHand(
  events: Tagged<MjaiEvent>[],
  responses: Tagged<BotResponse>[],
  ourSeat: number | null,
): HandRating | null {
  let start: Tagged<MjaiEvent> | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'start_kyoku') {
      start = events[i]
      break
    }
  }
  if (!start || start.type !== 'start_kyoku' || ourSeat == null) return null

  const points: ValuePoint[] = []
  for (const r of responses) {
    if (r._seq <= start._seq) continue
    const vals = valuesOf(r)
    const best = vals ? bestValue(vals) : null
    if (best != null) points.push({ seq: r._seq, v: best })
  }

  let loss = 0
  let rated = 0
  const steps = buildTrack(events, responses, ourSeat)
  for (const s of steps) {
    const l = stepLoss(s)
    if (l == null) continue
    rated += 1
    loss += l
  }

  return {
    key: start._seq,
    bakaze: start.bakaze,
    kyoku: start.kyoku,
    honba: start.honba,
    points,
    rated,
    decisions: steps.length,
    deviations: steps.filter((s) => !s.followed).length,
    loss,
  }
}

/** The cost of one track step, or null when it can't be rated. */
export function stepLoss(step: Pick<TrackStep, 'values' | 'ours'>): number | null {
  if (!step.values) return null
  const best = bestValue(step.values)
  const played = valueOfMove(step.values, step.ours)
  return best == null || played == null ? null : Math.max(0, best - played)
}
