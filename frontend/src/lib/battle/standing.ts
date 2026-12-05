import type { MjaiEvent } from '@/types'
import type { EpsCand } from './values'

// Where an option leaves us: expected final rank, "chance of 1st" and
// "chance of avoiding last".
//
// Preferred source: the sidecar's rank head (`EpsCand.rank`), a model trained
// on self-play final ranks from Prism's own hidden state and the table. It is
// calibrated in every round (S4 dealer with a big lead reads ~99%, not ~1%)
// and does not jump on a win or reset at the next deal.
//
// Fallback, when the rank head is missing: the old placement of Prism's value
// on a score spread, below. Prism's value is a *relative* advantage over the
// other options (shifted so options average to 0), not the whole game's
// expected utility, so this fallback is only right in its ordering.
//
// A value is the expected final-rank utility of the whole game (4p: 2/3,
// 1/3, 0, -1 for 1st..4th; 3p: 1, 0, -1), so it already carries the score
// gaps, the round, honba and sticks. In 3p the utility is linear in rank, so
// the expected rank is exactly 2 − v. In 4p it is one number, not a rank
// distribution, so we place it on one: every seat's final score is taken as
// an independent normal around its current score with sigma = c·√(hands
// left) (Epsilon's `ScoreSmooth`, measured on 4p self-play), and our own
// score is shifted until the distribution's expected utility equals the
// value. Every output moves monotonically with that shift, so ranking options
// by value ranks them by any of them. 3p has no measured sigma, so no rates.

export type Players = 3 | 4

const UTILITY: Record<Players, number[]> = {
  4: [2 / 3, 1 / 3, 0, -1],
  3: [1, 0, -1],
}

/** 4p final-score spread per remaining hand (points), Epsilon's measured coefficient. */
const SIGMA_PER_HAND_4P = 5140

/** One decision's table, as the rates need it. */
export type Ctx = {
  players: Players
  /** Scores by absolute seat, length = players. */
  scores: number[]
  seat: number
  /** Hands left to play, the current one included (≥ 1). */
  hands: number
}

export type Rates = {
  /** P(1st), 0..1; null in 3p. */
  first: number | null
  /** P(not last), 0..1; null in 3p. */
  avoid: number | null
  /** Expected final rank, 1-based. */
  rank: number
}

const WINDS = ['E', 'S', 'W', 'N']

/**
 * Hands left including the current one. An east-only game is read as a
 * hanchan's south half (same hands left, same all-last and overtime), so its
 * rounds are shifted by one wind. West/north overtime counts as 1.
 */
export function handsLeft(players: Players, bakaze: string, kyoku: number, eastOnly = false): number {
  const wind = Math.max(0, WINDS.indexOf(bakaze))
  const round = wind * players + (kyoku - 1) + (eastOnly ? players : 0)
  const last = 2 * players - 1
  return Math.max(1, last + 1 - round)
}

/** The table at a hand's start, or null when its scores don't cover every seat. */
export function ctxOf(
  start: Extract<MjaiEvent, { type: 'start_kyoku' }>,
  seat: number,
  players: Players,
  eastOnly = false,
): Ctx | null {
  const scores = start.scores?.slice(0, players) ?? []
  if (scores.length < players || !scores.every(Number.isFinite) || seat >= players) return null
  return {
    players,
    scores,
    seat,
    hands: handsLeft(players, start.bakaze, start.kyoku, eastOnly),
  }
}

// Gauss–Hermite nodes on the standard normal (weights sum to 1), as in
// Epsilon's ScoreSmooth.
const NODES = 20
const { Z, W } = (() => {
  const n = NODES
  const x = new Array<number>(n).fill(0)
  const w = new Array<number>(n).fill(0)
  let z = 0
  for (let i = 0; i < (n + 1) / 2; i++) {
    if (i === 0) z = Math.sqrt(2 * n + 1) - 1.85575 * Math.pow(2 * n + 1, -0.16667)
    else if (i === 1) z -= (1.14 * Math.pow(n, 0.426)) / z
    else if (i === 2) z = 1.86 * z - 0.86 * x[0]
    else if (i === 3) z = 1.91 * z - 0.91 * x[1]
    else z = 2 * z - x[i - 2]
    let d = 0
    for (let it = 0; it < 100; it++) {
      let p1 = Math.pow(Math.PI, -0.25)
      let p2 = 0
      for (let j = 0; j < n; j++) {
        const p3 = p2
        p2 = p1
        p1 = z * Math.sqrt(2 / (j + 1)) * p2 - Math.sqrt(j / (j + 1)) * p3
      }
      d = Math.sqrt(2 * n) * p2
      const prev = z
      z = prev - p1 / d
      if (Math.abs(z - prev) <= 1e-14) break
    }
    x[i] = z
    x[n - 1 - i] = -z
    w[i] = 2 / (d * d)
    w[n - 1 - i] = w[i]
  }
  return { Z: x.map((v) => v * Math.SQRT2), W: w.map((v) => v / Math.sqrt(Math.PI)) }
})()

const ERFC = [
  -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587,
  -0.82215223, 0.17087277,
]

/** Standard normal CDF (Chebyshev erfc, relative error 1.2e-7). */
export function normalCdf(t: number): number {
  const x = -t / Math.SQRT2
  const z = Math.abs(x)
  const u = 1 / (1 + 0.5 * z)
  let poly = 0
  for (let i = ERFC.length - 1; i > 0; i--) poly = (poly + ERFC[i]) * u
  const erfc = u * Math.exp(-z * z + ERFC[0] + poly)
  return 0.5 * (x >= 0 ? erfc : 2 - erfc)
}

/** Our final-rank distribution (index 0 = 1st) with our score moved by `shift` (4p spread). */
export function rankDist(ctx: Ctx, shift = 0): number[] {
  const { players, scores, seat } = ctx
  const sigma = SIGMA_PER_HAND_4P * Math.sqrt(ctx.hands)
  const own = scores[seat] + shift
  const out = new Array<number>(players).fill(0)
  const ranks = new Array<number>(players)
  for (let k = 0; k < NODES; k++) {
    ranks.fill(0)
    ranks[0] = 1
    let j = 0
    for (let rival = 0; rival < players; rival++) {
      if (rival === seat) continue
      const p = normalCdf((scores[rival] - own) / sigma - Z[k])
      for (let r = j + 1; r > 0; r--) ranks[r] = ranks[r] * (1 - p) + ranks[r - 1] * p
      ranks[0] *= 1 - p
      j++
    }
    for (let r = 0; r < players; r++) out[r] += W[k] * ranks[r]
  }
  return out
}

const utilityOf = (players: Players, dist: number[]) =>
  dist.reduce((s, p, r) => s + p * UTILITY[players][r], 0)

const SPAN = 400_000

/** The score shift at which the distribution is worth `v`. */
export function shiftFor(ctx: Ctx, v: number): number {
  let lo = -SPAN
  let hi = SPAN
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2
    if (utilityOf(ctx.players, rankDist(ctx, mid)) < v) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * Expected final rank (1-based). In 3p the utility 1, 0, -1 is linear in
 * rank, so it is exactly 2 − v and needs no spread; in 4p the last place
 * weighs more than linear, so it comes from the distribution.
 */
export function expectedRank(players: Players, v: number, dist?: number[]): number {
  if (players === 3) return 2 - v
  return (dist ?? []).reduce((s, p, r) => s + p * (r + 1), 0)
}

/** Rates from a final-rank distribution (index 0 = 1st). */
export function ratesOfDist(dist: number[]): Rates {
  return {
    first: dist[0],
    avoid: 1 - dist[dist.length - 1],
    rank: dist.reduce((s, p, r) => s + p * (r + 1), 0),
  }
}

/** Where an option leaves us: its rank-head distribution if present, else the value fallback. */
export function ratesOf(ctx: Ctx | null, cand: Pick<EpsCand, 'v' | 'rank'>): Rates | null {
  if (cand.rank && ctx && cand.rank.length === ctx.players) return ratesOfDist(cand.rank)
  if (cand.rank && !ctx && (cand.rank.length === 3 || cand.rank.length === 4)) return ratesOfDist(cand.rank)
  return ctx && typeof cand.v === 'number' ? ratesFor(ctx, cand.v) : null
}

/** Where a position Epsilon values at `v` leaves us (fallback without a rank head). */
export function ratesFor(ctx: Ctx, v: number): Rates {
  if (ctx.players === 3) return { first: null, avoid: null, rank: expectedRank(3, v) }
  const d = rankDist(ctx, shiftFor(ctx, v))
  return { first: d[0], avoid: 1 - d[d.length - 1], rank: expectedRank(ctx.players, v, d) }
}

/** Rates → "34.2" (percent, one decimal). */
export const pct = (x: number | null | undefined) => (x == null || Number.isNaN(x) ? '—' : (x * 100).toFixed(1))

/** A change in rate → "+1.2" / "−0.8" (percentage points). */
export function pp(x: number | null | undefined): string {
  if (x == null || Number.isNaN(x)) return '—'
  const v = x * 100
  if (Math.abs(v) < 0.05) return '0.0'
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`
}
