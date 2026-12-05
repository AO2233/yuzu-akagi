import type { BotResponse } from '@/types'
import type { Candidate } from './actions'

// Epsilon-Prism's per-action values, sent on `meta.values` with each
// decision. A value is the policy's expected end-of-hand rank points for
// playing that action: 2/3, 1/3, 0, -1 for 1st..4th in 4p, and 1, 0, -1 for
// 1st..3rd in 3p. The best value is where we stand; best minus the value of
// what we actually played is what that move cost.
//
// With the rank head installed, each option also carries `rank`: the
// probability of finishing 1st..last after playing it (see standing.ts).

export type EpsCand = {
  type: string
  pai?: string
  consumed?: string[]
  tsumo?: boolean
  p: number
  v: number | null
  /** P(finish 1st..last) after this option, when the sidecar has a rank head. */
  rank?: number[]
}

export type EpsValues = { greedy: number; cands: EpsCand[]; east_only?: boolean }

export function valuesOf(r: BotResponse): EpsValues | null {
  const raw = r.meta?.values as Partial<EpsValues> | undefined
  if (!raw || !Array.isArray(raw.cands)) return null
  const cands = raw.cands.filter((c): c is EpsCand => !!c && typeof c.type === 'string')
  if (!cands.some((c) => typeof c.v === 'number')) return null
  return { greedy: typeof raw.greedy === 'number' ? raw.greedy : 0, cands, east_only: raw.east_only === true }
}

/** Whether the game is east-only, as the latest response with values says (default: hanchan). */
export function eastOnlyOf(responses: BotResponse[]): boolean {
  for (let i = responses.length - 1; i >= 0; i--) {
    const v = valuesOf(responses[i])
    if (v) return v.east_only === true
  }
  return false
}

/** The option with the best value: where we stand with best play. */
export function bestCand(vals: EpsValues): EpsCand | null {
  let best: EpsCand | null = null
  for (const c of vals.cands) if (typeof c.v === 'number' && (best == null || c.v > (best.v as number))) best = c
  return best
}

/** The best value on offer: our expected rank points with best play. */
export function bestValue(vals: EpsValues): number | null {
  return bestCand(vals)?.v ?? null
}

const plain = (p?: string) => (p ? p.replace(/r$/, '') : p)
const kinds = (cs?: string[]) => (cs ?? []).map((c) => plain(c)).sort().join(',')

/** A move as the table saw it (the shape `track.ts` records). */
export type PlayedMove = { type: string; pai?: string; consumed?: string[] } | null

/** The value of the move we played; null when it can't be matched (see {@link moveOf}). */
export function valueOfMove(vals: EpsValues, played: PlayedMove): number | null {
  return moveOf(vals, played)?.v ?? null
}

/**
 * The option we played; null when it can't be matched. `null` for `played`
 * means we let a call window go by (pass). A reach matches the best riichi
 * option: the reach event doesn't name its tile.
 */
export function moveOf(vals: EpsValues, played: PlayedMove): EpsCand | null {
  const pick = (pred: (c: EpsCand) => boolean, exact?: (c: EpsCand) => boolean) => {
    const hits = vals.cands.filter((c) => typeof c.v === 'number' && pred(c))
    if (hits.length === 0) return null
    const ex = exact ? hits.find(exact) : undefined
    if (ex) return ex
    return hits.reduce((a, c) => ((c.v as number) > (a.v as number) ? c : a))
  }
  if (!played) return pick((c) => c.type === 'none')
  switch (played.type) {
    case 'dahai':
      return pick(
        (c) => c.type === 'dahai' && plain(c.pai) === plain(played.pai),
        (c) => c.pai === played.pai,
      )
    case 'reach':
      return pick(
        (c) => c.type === 'reach',
        played.pai ? (c) => plain(c.pai) === plain(played.pai) : undefined,
      )
    case 'chi':
    case 'pon':
    case 'daiminkan':
    case 'ankan':
      return pick((c) => c.type === played.type && kinds(c.consumed) === kinds(played.consumed))
    case 'kakan':
      return pick((c) => c.type === 'kakan' && plain(c.pai) === plain(played.pai))
    case 'hora':
      return pick((c) => c.type === 'hora')
    case 'ryukyoku':
      return pick((c) => c.type === 'ryukyoku')
    case 'kita':
      return pick((c) => c.type === 'kita')
    default:
      return null
  }
}

/** The value of one of the HUD's ranked options. */
export function valueOfCandidate(vals: EpsValues, c: Candidate): number | null {
  return candidateOf(vals, c)?.v ?? null
}

/** The option behind one of the HUD's ranked options. */
export function candidateOf(vals: EpsValues, c: Candidate): EpsCand | null {
  const t = c.tiles
  switch (c.kind) {
    case 'none':
      return moveOf(vals, null)
    case 'dahai':
    case 'reach':
    case 'kakan':
      return moveOf(vals, { type: c.kind, pai: t[0] })
    case 'chi':
    case 'pon':
    case 'daiminkan':
      return moveOf(vals, { type: c.kind, consumed: t.slice(1) })
    case 'ankan':
      return moveOf(vals, { type: 'ankan', consumed: t })
    case 'tsumo':
    case 'ron':
      return moveOf(vals, { type: 'hora' })
    default:
      return moveOf(vals, { type: c.kind })
  }
}

/** Expected rank points → text, signed, three decimals. */
export function fmtRp(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '—'
  return `${v >= 0 ? '+' : ''}${v.toFixed(3)}`
}
