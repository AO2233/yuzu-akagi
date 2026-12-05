import { describe, expect, it } from 'vitest'
import { bestCand, moveOf, valuesOf, type EpsValues, type PlayedMove } from './values'

const valueOfMove = (v: EpsValues, p: PlayedMove) => moveOf(v, p)?.v ?? null

const vals: EpsValues = {
  greedy: 0,
  cands: [
    { type: 'dahai', pai: '5mr', p: 0.5, v: 0.1 },
    { type: 'dahai', pai: '5m', p: 0.1, v: 0.08 },
    { type: 'reach', pai: '9p', p: 0.2, v: 0.05 },
    { type: 'reach', pai: '1s', p: 0.1, v: 0.02 },
    { type: 'pon', pai: 'E', consumed: ['E', 'E'], p: 0.05, v: 0.03 },
    { type: 'none', p: 0.05, v: 0.01 },
  ],
}

describe('values', () => {
  it('reads meta.values and ignores responses without values', () => {
    expect(valuesOf({ type: 'none', meta: { values: vals } } as never)).not.toBeNull()
    expect(valuesOf({ type: 'none', meta: {} } as never)).toBeNull()
    expect(valuesOf({ type: 'none', meta: { values: { greedy: 0, cands: [{ type: 'none', p: 1, v: null }] } } } as never)).toBeNull()
  })

  it('best value is the max', () => expect(bestCand(vals)?.v).toBe(0.1))

  it('matches a red five exactly, a plain five to its own option', () => {
    expect(valueOfMove(vals, { type: 'dahai', pai: '5mr' })).toBe(0.1)
    expect(valueOfMove(vals, { type: 'dahai', pai: '5m' })).toBe(0.08)
  })

  it('a reach without a tile takes the best reach; with one, that reach', () => {
    expect(valueOfMove(vals, { type: 'reach' })).toBe(0.05)
    expect(valueOfMove(vals, { type: 'reach', pai: '1s' })).toBe(0.02)
  })

  it('calls match by consumed tiles; a pass is none', () => {
    expect(valueOfMove(vals, { type: 'pon', consumed: ['E', 'E'] })).toBe(0.03)
    expect(valueOfMove(vals, null)).toBe(0.01)
    expect(valueOfMove(vals, { type: 'chi', consumed: ['1m', '2m'] })).toBeNull()
  })
})
