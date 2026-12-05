import { describe, expect, it } from 'vitest'
import { basePoints, ronPoints, standing, tsumoPayments } from './scoring'

describe('scoring tables', () => {
  it('matches the standard point table', () => {
    expect(ronPoints({ han: 1, fu: 30, limit: null }, false)).toBe(1000)
    expect(ronPoints({ han: 2, fu: 40, limit: null }, false)).toBe(2600)
    expect(ronPoints({ han: 3, fu: 30, limit: null }, true)).toBe(5800)
    expect(ronPoints({ han: 4, fu: 30, limit: null }, false)).toBe(7700)
    expect(ronPoints({ han: 5, fu: 30, limit: 'mangan' }, false)).toBe(8000)
    expect(tsumoPayments({ han: 2, fu: 20, limit: null }, false)).toEqual([700, 400])
    expect(tsumoPayments({ han: 3, fu: 30, limit: null }, true)).toEqual([2000, 2000])
    expect(basePoints(13, 30)).toBe(8000)
  })
})

describe('standing', () => {
  const table = { oya: 0, honba: 0, kyotaku: 0, numPlayers: 4 }

  it('chases the seat above with the cheapest sufficient hands', () => {
    // We (seat 1) trail seat 3 by 2,000.
    const s = standing({ ...table, scores: [20000, 25000, 18000, 27000] }, 1)
    expect(s.rank).toBe(2)
    expect(s.mode).toBe('chase')
    expect(s.rival).toBe(3)
    expect(s.up).toBe(2000)
    expect(s.down).toBe(5000)
    // Direct hit swings double: 1000 ron → +1000/−1000 → 26000 vs 26000, not past.
    expect(s.direct?.ron).toBe(1300)
    // From a third seat only we move: need > 2000.
    expect(s.ron?.ron).toBe(2600)
  })

  it('counts kyotaku and honba toward the gap', () => {
    const s = standing({ ...table, honba: 2, kyotaku: 2, scores: [20000, 25000, 18000, 27000] }, 1)
    // 2000 pot + 600 honba already exceed the 2,000 gap.
    expect(s.ron?.ron).toBe(1000)
  })

  it('switches to the runner-up threat when first', () => {
    const s = standing({ ...table, scores: [30000, 25000, 22000, 23000] }, 0)
    expect(s.rank).toBe(1)
    expect(s.mode).toBe('defend')
    expect(s.rival).toBe(1)
    expect(s.up).toBeNull()
    expect(s.down).toBe(5000)
  })

  it('reports an unreachable gap as null', () => {
    const s = standing({ ...table, scores: [5000, 90000, 3000, 2000] }, 0)
    expect(s.ron).toBeNull()
  })
})
