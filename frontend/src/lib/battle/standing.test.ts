import { describe, expect, it } from 'vitest'
import { expectedRank, handsLeft, normalCdf, rankDist, ratesFor, ratesOf, shiftFor, type Ctx } from './standing'

const U4 = [2 / 3, 1 / 3, 0, -1]
const utility = (d: number[]) => d.reduce((s, p, r) => s + p * U4[r], 0)

const even: Ctx = { players: 4, scores: [25000, 25000, 25000, 25000], seat: 0, hands: 8 }
const leading: Ctx = { players: 4, scores: [45000, 25000, 18000, 12000], seat: 0, hands: 2 }

describe('standing', () => {
  it('normal cdf', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6)
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3)
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3)
  })

  it('hands left counts the current hand, hanchan, overtime as 1', () => {
    expect(handsLeft(4, 'E', 1)).toBe(8)
    expect(handsLeft(4, 'S', 4)).toBe(1)
    expect(handsLeft(4, 'W', 1)).toBe(1)
    expect(handsLeft(3, 'E', 1)).toBe(6)
    expect(handsLeft(3, 'S', 3)).toBe(1)
  })

  it('even scores give an even rank distribution', () => {
    const d = rankDist(even)
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
    for (const p of d) expect(p).toBeCloseTo(0.25, 6)
  })

  it('a big lead late is mostly first', () => {
    const d = rankDist(leading)
    expect(d[0]).toBeGreaterThan(0.9)
    expect(d[3]).toBeLessThan(0.01)
  })

  it('the shift lands the distribution on the value', () => {
    for (const v of [-0.6, -0.1, 0, 0.2, 0.5]) {
      expect(utility(rankDist(even, shiftFor(even, v)))).toBeCloseTo(v, 4)
    }
  })

  it('every reading moves with the value', () => {
    let prev = ratesFor(leading, -0.5)
    for (const v of [-0.2, 0.1, 0.3, 0.5, 0.6]) {
      const r = ratesFor(leading, v)
      expect(r.first!).toBeGreaterThan(prev.first!)
      expect(r.avoid!).toBeGreaterThanOrEqual(prev.avoid!)
      expect(r.rank).toBeLessThan(prev.rank)
      prev = r
    }
  })

  it('3p: expected rank is exactly 2 − v, no rates', () => {
    const ctx: Ctx = { players: 3, scores: [35000, 35000, 35000], seat: 1, hands: 6 }
    expect(ratesFor(ctx, 0.4)).toEqual({ first: null, avoid: null, rank: 1.6 })
    expect(expectedRank(3, -1)).toBe(3)
  })

  it('reads the rank head when the option carries one', () => {
    const r = ratesOf(leading, { v: -0.2, rank: [0.95, 0.04, 0.01, 0] })!
    expect(r.first).toBeCloseTo(0.95, 9)
    expect(r.avoid).toBeCloseTo(1, 9)
    expect(r.rank).toBeCloseTo(1.06, 9)
    // 3p gets rates too
    const ctx3: Ctx = { players: 3, scores: [35000, 35000, 35000], seat: 1, hands: 6 }
    const r3 = ratesOf(ctx3, { v: 0, rank: [0.5, 0.3, 0.2] })!
    expect(r3.avoid).toBeCloseTo(0.8, 9)
    expect(r3.rank).toBeCloseTo(1.7, 9)
    // a head of the wrong width falls back to the value
    expect(ratesOf(leading, { v: 0.1, rank: [0.5, 0.5] })).toEqual(ratesFor(leading, 0.1))
    expect(ratesOf(null, { v: 0.1 })).toBeNull()
  })

  it('reads an east-only game as the south half of a hanchan', () => {
    expect(handsLeft(4, 'E', 1, true)).toBe(handsLeft(4, 'S', 1))
    expect(handsLeft(4, 'E', 4, true)).toBe(1)
    expect(handsLeft(3, 'E', 3, true)).toBe(handsLeft(3, 'S', 3))
    expect(handsLeft(4, 'S', 1, true)).toBe(1) // overtime
  })
})
