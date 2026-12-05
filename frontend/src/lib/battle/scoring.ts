// Score arithmetic for the Standing panel: "what does it take to move up one
// place right now?". Standard Japanese riichi scoring, no kiriage mangan;
// honba is 100 per paying player, so 3p ron pays 200/honba and 4p 300.

const ceil100 = (n: number) => Math.ceil(n / 100) * 100

/** Base points (符×2^(飜+2), capped by the limit hands). */
export function basePoints(han: number, fu: number): number {
  if (han >= 13) return 8000
  if (han >= 11) return 6000
  if (han >= 8) return 4000
  if (han >= 6) return 3000
  if (han >= 5) return 2000
  return Math.min(2000, fu * 2 ** (han + 2))
}

export type Limit = 'mangan' | 'haneman' | 'baiman' | 'sanbaiman' | 'yakuman'

export type Hand = { han: number; fu: number; limit: Limit | null }

function limitOf(han: number, fu: number): Limit | null {
  if (han >= 13) return 'yakuman'
  if (han >= 11) return 'sanbaiman'
  if (han >= 8) return 'baiman'
  if (han >= 6) return 'haneman'
  if (han >= 5 || basePoints(han, fu) >= 2000) return 'mangan'
  return null
}

// Only the fu a real hand lands on without trying: 1飜70符 is technically the
// cheapest way past a 2,000 gap, but advising it would be useless.
const FUS = [20, 25, 30, 40]

/**
 * Every distinct scoring hand from cheapest to yakuman. 20 fu only exists as
 * a tsumo (pinfu), 25 fu (chiitoitsu) from 2 han; 1 han needs 30 fu.
 */
function ladder(tsumo: boolean): Hand[] {
  const out: Hand[] = []
  for (let han = 1; han <= 4; han++) {
    for (const fu of FUS) {
      if (fu === 20 && (!tsumo || han < 2)) continue
      if (fu === 25 && han < 2) continue
      const limit = limitOf(han, fu)
      // Past the mangan cap every fu is the same hand; keep one.
      if (limit) {
        out.push({ han, fu, limit })
        break
      }
      out.push({ han, fu, limit: null })
    }
  }
  for (const han of [5, 6, 8, 11, 13]) out.push({ han, fu: 30, limit: limitOf(han, 30) })
  // Cheapest first: 1飜110符 outscores 2飜30符, so han order is not point order.
  // Among equal-value hands, prefer the one with fewer han (easier to make).
  return out
    .sort((a, b) => basePoints(a.han, a.fu) - basePoints(b.han, b.fu) || a.han - b.han)
    .filter((h, i, all) => i === 0 || basePoints(h.han, h.fu) !== basePoints(all[i - 1].han, all[i - 1].fu))
}

const RON_LADDER = ladder(false)
const TSUMO_LADDER = ladder(true)

export function ronPoints(h: Hand, dealer: boolean): number {
  return ceil100(basePoints(h.han, h.fu) * (dealer ? 6 : 4))
}

/** Per-payer tsumo payments: `[fromDealer, fromOthers]`; a dealer win is all `fromOthers`. */
export function tsumoPayments(h: Hand, dealer: boolean): [number, number] {
  const b = basePoints(h.han, h.fu)
  return dealer ? [ceil100(b * 2), ceil100(b * 2)] : [ceil100(b * 2), ceil100(b)]
}

export type Need = {
  hand: Hand
  /** What the winner is paid for the hand itself, for display. */
  ron?: number
  tsumo?: [number, number]
} | null

export type StandingSeat = { seat: number; score: number }

export type Standing = {
  /** 1-based placement of `us`. */
  rank: number
  /** Points to the seat just above (positive), or null when first. */
  up: number | null
  /** Lead over the seat just below (positive), or null when last. */
  down: number | null
  /**
   * `chase`: what we need to pass the seat above.
   * `defend`: we are first — what the runner-up needs to pass us.
   */
  mode: 'chase' | 'defend'
  /** Seat being chased (chase) or chasing us (defend). */
  rival: number | null
  direct: Need
  ron: Need
  tsumo: Need
}

type Table = {
  scores: number[]
  oya: number
  honba: number
  kyotaku: number
  numPlayers: number
}

/**
 * Cheapest hand that puts `winner` strictly above `rival`.
 * `from`: 'direct' (rival deals in), 'other' (a third seat deals in), 'tsumo'.
 */
function cheapest(t: Table, winner: number, rival: number, from: 'direct' | 'other' | 'tsumo'): Need {
  const dealer = winner === t.oya
  const payers = t.numPlayers - 1
  const pot = t.kyotaku * 1000
  const w0 = t.scores[winner]
  const r0 = t.scores[rival]
  if (from === 'other' && t.numPlayers < 3) return null

  if (from === 'tsumo') {
    for (const hand of TSUMO_LADDER) {
      const [fromDealer, fromOther] = tsumoPayments(hand, dealer)
      const honbaEach = 100 * t.honba
      let gain = pot
      let rivalPays = 0
      for (let s = 0; s < t.numPlayers; s++) {
        if (s === winner) continue
        const pay = (s === t.oya ? fromDealer : fromOther) + honbaEach
        gain += pay
        if (s === rival) rivalPays = pay
      }
      if (w0 + gain > r0 - rivalPays) return { hand, tsumo: [fromDealer, fromOther] }
    }
    return null
  }

  for (const hand of RON_LADDER) {
    const pts = ronPoints(hand, dealer) + 100 * payers * t.honba
    const gain = pts + pot
    const rivalAfter = from === 'direct' ? r0 - pts : r0
    if (w0 + gain > rivalAfter) return { hand, ron: ronPoints(hand, dealer) }
  }
  return null
}

/** South round or later: placement is what the hand is played for. */
export function isLateGame(bakaze: string | undefined): boolean {
  return bakaze != null && bakaze !== 'E'
}

export function standing(t: Table, us: number): Standing {
  const order = Array.from({ length: t.numPlayers }, (_, s) => s).sort(
    (a, b) => t.scores[b] - t.scores[a] || a - b,
  )
  const idx = order.indexOf(us)
  const above = idx > 0 ? order[idx - 1] : null
  const below = idx < order.length - 1 ? order[idx + 1] : null
  const up = above != null ? t.scores[above] - t.scores[us] : null
  const down = below != null ? t.scores[us] - t.scores[below] : null

  if (above != null) {
    return {
      rank: idx + 1,
      up,
      down,
      mode: 'chase',
      rival: above,
      direct: cheapest(t, us, above, 'direct'),
      ron: cheapest(t, us, above, 'other'),
      tsumo: cheapest(t, us, above, 'tsumo'),
    }
  }
  // First place: the threat is the runner-up passing us.
  return {
    rank: 1,
    up,
    down,
    mode: 'defend',
    rival: below,
    direct: below != null ? cheapest(t, below, us, 'direct') : null,
    ron: below != null ? cheapest(t, below, us, 'other') : null,
    tsumo: below != null ? cheapest(t, below, us, 'tsumo') : null,
  }
}
