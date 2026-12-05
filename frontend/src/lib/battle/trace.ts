import type { HandRating } from './rating'

// The rating's time line, as segments that each have one cause. At a decision
// the standing first moves by our choice (the best option's value → the value
// of what we played); between decisions it moves by the game (draws, the
// others' play); between hands by the settlement. Summing the segments per
// cause splits any change into those parts, and the sum telescopes to the
// whole change.

/** What moved the standing into a node. `play`: the game between two of our
 * decisions, when the events in between were not rated one by one. */
export type Cause = 'choice' | 'play' | 'draw' | 'others' | 'settle'

export const CAUSES: Cause[] = ['choice', 'draw', 'others', 'play', 'settle']

/** A standing in every unit the rating reads (`v`: Epsilon's value, decisions only). */
export type Reading = { v: number | null; first: number | null; avoid: number | null; rank: number | null }

export type TraceNode = {
  /** Position on the time axis (decisions 1 apart, a choice half a step). */
  x: number
  /** Index into the hands. */
  hand: number
  at: Reading
  /** What moved the standing here from the node before (null: the first). */
  cause: Cause | null
  /** The decision (response seq) this node belongs to. */
  seq: number
  /** Our decision's position, the value of what we played there, or our
   * standing between decisions (after another seat's discard). */
  kind: 'pos' | 'pick' | 'between'
  /** Our decision's turn / call (see `ValuePoint`); unset between decisions. */
  turn?: boolean
  called?: boolean
  /** Between decisions: the other seat's discard the standing follows. */
  discard?: { actor: number; pai: string }
  /** Between decisions: read at a hora / ryukyoku. */
  settle?: boolean
}

const CHOICE_STEP = 0.45
const BETWEEN_STEP = 0.7
const HAND_GAP = 1.5

function sameReading(a: Reading, b: Reading): boolean {
  return a.v === b.v && a.first === b.first && a.avoid === b.avoid && a.rank === b.rank
}

/**
 * Causes: a standing after another seat's discard was moved by the others; a
 * response (to a discard) too. A decision on our turn was moved by our draw
 * when it follows a standing or a response we passed; right after our call
 * or our own turn (a kan) by the game (`play`). A standing read at a hora /
 * ryukyoku was moved by the settlement; without one, the first node of the
 * next hand carries it.
 */
export function buildTrace(hands: HandRating[]): TraceNode[] {
  const out: TraceNode[] = []
  let x = 0
  hands.forEach((h, hand) => {
    type Item = { seq: number; between: boolean; i: number }
    const items: Item[] = [
      ...h.points.map((p, i) => ({ seq: p.seq, between: false, i })),
      ...(h.standings ?? []).map((s, i) => ({ seq: s.seq, between: true, i })),
    ].sort((a, b) => a.seq - b.seq)
    items.forEach((it, k) => {
      const prev = out[out.length - 1]
      // A hand start carries the settlement unless the last hand read its own.
      const startOfHand = k === 0 && !prev?.settle
      if (prev) x += k === 0 ? HAND_GAP : it.between ? BETWEEN_STEP : 1
      if (it.between) {
        const s = h.standings[it.i]
        out.push({
          x,
          hand,
          at: s,
          cause: !prev ? null : startOfHand || s.settle ? 'settle' : 'others',
          seq: s.seq,
          kind: 'between',
          discard: s.actor != null && s.pai ? { actor: s.actor, pai: s.pai } : undefined,
          settle: s.settle,
        })
        return
      }
      const p = h.points[it.i]
      const cause: Cause | null = !prev
        ? null
        : startOfHand
          ? 'settle'
          : !p.turn
            ? 'others'
            : prev.kind === 'between' || (prev.turn === false && !prev.called)
              ? 'draw'
              : 'play'
      const own = { turn: p.turn, called: p.called }
      out.push({ x, hand, at: p, cause, seq: p.seq, kind: 'pos', ...own })
      if (p.played && !sameReading(p.played, p)) {
        x += CHOICE_STEP
        out.push({ x, hand, at: p.played, cause: 'choice', seq: p.seq, kind: 'pick', ...own })
      }
    })
  })
  return out
}

export type Split = Record<Cause, number | null>

/**
 * The change over the nodes of hands `fromHand`..`toHand` split by cause, in the unit
 * `get` reads (null for a cause with no segment there). The settlement into
 * `fromHand` counts: a hand's change runs from where the one before left us.
 */
export function splitChange(trace: TraceNode[], get: (r: Reading) => number | null, fromHand = 0, toHand = Infinity): Split {
  const out: Split = { choice: null, play: null, draw: null, others: null, settle: null }
  for (let i = 1; i < trace.length; i++) {
    const n = trace[i]
    if (n.hand < fromHand || n.hand > toHand || n.cause == null) continue
    const a = get(trace[i - 1].at)
    const b = get(n.at)
    if (a == null || b == null) continue
    out[n.cause] = (out[n.cause] ?? 0) + (b - a)
  }
  return out
}
