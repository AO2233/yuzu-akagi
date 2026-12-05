import type { BotResponse, MjaiEvent, Standing } from '@/types'
import { ctxOf, ratesOf, ratesOfDist, type Ctx, type Players } from './standing'
import { buildTrack, type TrackStep } from './track'
import { bestCand, eastOnlyOf, moveOf, valuesOf, type EpsCand } from './values'

// Per-hand rating of our own play from Epsilon's values: where we stood at
// each decision (best value on offer, also as P(1st) / P(not last)) and what
// each move that went against the AI cost.

type Tagged<T> = T & { _seq: number }

export type ValuePoint = {
  seq: number
  /** Best value on offer: expected final-rank utility with best play. */
  v: number
  /** That value as P(1st) / P(not last); null without a table to place it on. */
  first: number | null
  avoid: number | null
  /** Expected final rank (1-based); null without a table. */
  rank: number | null
  /** What we actually played, same units; null when it couldn't be matched. */
  played: Omit<ValuePoint, 'seq' | 'played' | 'turn' | 'called'> | null
  /** Our turn (after our draw), not a response to another seat's tile. */
  turn: boolean
  /** We called (chi / pon / kan) at this response: our next turn follows
   * the call, not a draw. */
  called: boolean
}

/** Our standing between two decisions (after another seat's discard). */
export type StandingPoint = {
  seq: number
  /** The discard it follows (absent after a settlement). */
  actor?: number
  pai?: string
  /** Read after a hora / ryukyoku. */
  settle: boolean
  v: null
  first: number | null
  avoid: number | null
  rank: number | null
}

/** What a move cost against the AI's best: utility and both rates (all ≥ 0). */
export type Loss = { v: number; first: number | null; avoid: number | null; rank: number | null }

export type HandRating = {
  /** Seq of the hand's start_kyoku: identifies the hand within a game. */
  key: number
  bakaze: string
  kyoku: number
  honba: number
  /** Best value at each decision, in order. */
  points: ValuePoint[]
  /** Standings read between our decisions, in order. */
  standings: StandingPoint[]
  /** Decisions we could rate (had values and a matchable move). */
  rated: number
  /** Decisions in the hand (followed or not). */
  decisions: number
  deviations: number
  /** Sum of the moves' losses over the hand. */
  loss: Loss
}

type Start = Tagged<Extract<MjaiEvent, { type: 'start_kyoku' }>>

function lastStart(events: Tagged<MjaiEvent>[]): Start | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.type === 'start_kyoku') return e as Start
  }
  return null
}

/** The current hand's table for the rates, or null before its start_kyoku. */
export function handCtx(
  events: Tagged<MjaiEvent>[],
  ourSeat: number | null,
  players: Players,
  responses: BotResponse[] = [],
): Ctx | null {
  const start = lastStart(events)
  return start && ourSeat != null ? ctxOf(start, ourSeat, players, eastOnlyOf(responses)) : null
}

const rated = (ctx: Ctx | null, c: EpsCand) => {
  const r = ratesOf(ctx, c)
  return { v: c.v as number, first: r?.first ?? null, avoid: r?.avoid ?? null, rank: r?.rank ?? null }
}

/** The current hand's rating, or null before its start_kyoku. */
export function rateHand(
  events: Tagged<MjaiEvent>[],
  responses: Tagged<BotResponse>[],
  ourSeat: number | null,
  players: Players,
  standings: Tagged<Standing>[] = [],
): HandRating | null {
  const start = lastStart(events)
  if (!start || ourSeat == null) return null
  const ctx = ctxOf(start, ourSeat, players, eastOnlyOf(responses))

  // Every decision with values is a point; the ones we can match to the move
  // we made also carry what that move was worth.
  const steps = buildTrack(events, responses, ourSeat)
  const playedAt = new Map<number, EpsCand>()
  for (const s of steps) {
    if (s.valuesSeq == null || !s.values) continue
    const c = moveOf(s.values, s.ours)
    if (c != null) playedAt.set(s.valuesSeq, c)
  }

  const points: ValuePoint[] = []
  for (const r of responses) {
    if (r._seq <= start._seq) continue
    const vals = valuesOf(r)
    const best = vals ? bestCand(vals) : null
    if (best == null) continue
    const pv = playedAt.get(r._seq)
    points.push({
      seq: r._seq,
      ...rated(ctx, best),
      played: pv != null ? rated(ctx, pv) : null,
      turn: !vals!.cands.some((c) => c.type === 'none'),
      called: pv != null && ['chi', 'pon', 'daiminkan'].includes(pv.type),
    })
  }
  const between: StandingPoint[] = standings
    .filter((s) => s._seq > start._seq && s.rank.length > 0)
    .map((s) => {
      const r = ratesOfDist(s.rank)
      return { seq: s._seq, actor: s.actor, pai: s.pai, settle: !!s.settle, v: null, first: r.first, avoid: r.avoid, rank: r.rank }
    })

  const loss: Loss = { v: 0, first: 0, avoid: 0, rank: 0 }
  let n = 0
  for (const s of steps) {
    const l = stepLoss(s, ctx)
    if (l == null) continue
    n += 1
    loss.v += l.v
    loss.first = loss.first != null && l.first != null ? loss.first + l.first : null
    loss.avoid = loss.avoid != null && l.avoid != null ? loss.avoid + l.avoid : null
    loss.rank = loss.rank != null && l.rank != null ? loss.rank + l.rank : null
  }

  return {
    key: start._seq,
    bakaze: start.bakaze,
    kyoku: start.kyoku,
    honba: start.honba,
    points,
    standings: between,
    rated: n,
    decisions: steps.length,
    deviations: steps.filter((s) => !s.followed).length,
    loss,
  }
}

/** The cost of one track step, or null when it can't be rated. */
export function stepLoss(step: Pick<TrackStep, 'values' | 'ours'>, ctx: Ctx | null): Loss | null {
  if (!step.values) return null
  const best = bestCand(step.values)
  const played = moveOf(step.values, step.ours)
  if (best == null || played == null) return null
  const v = Math.max(0, (best.v as number) - (played.v as number))
  if (best === played) return { v: 0, first: 0, avoid: 0, rank: 0 }
  const b = ratesOf(ctx, best)
  const p = ratesOf(ctx, played)
  if (!b || !p) return { v, first: null, avoid: null, rank: null }
  const gain = (x: number | null, y: number | null) => (x != null && y != null ? Math.max(0, x - y) : null)
  return { v, first: gain(b.first, p.first), avoid: gain(b.avoid, p.avoid), rank: Math.max(0, p.rank - b.rank) }
}
