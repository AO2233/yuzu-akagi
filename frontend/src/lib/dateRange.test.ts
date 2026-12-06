import { describe, expect, it } from 'vitest'
import { fromFilter, toFilter } from './dateRange'

describe('date range', () => {
  it('includes the whole last day', () => {
    const day = new Date(2026, 11, 6)
    const { from, to } = toFilter(day, day)
    const lateThatDay = new Date(2026, 11, 6, 23, 59).getTime()
    expect(new Date(from!).getTime()).toBeLessThanOrEqual(lateThatDay)
    expect(new Date(to!).getTime()).toBeGreaterThan(lateThatDay)
    expect(new Date(to!).getTime()).toBe(new Date(2026, 11, 7).getTime())
  })

  it('round-trips to the same days', () => {
    const a = new Date(2026, 10, 28)
    const b = new Date(2026, 11, 3)
    const { from, to } = toFilter(a, b)
    const { first, last } = fromFilter(from, to)
    expect(first!.getTime()).toBe(a.getTime())
    expect(last!.getTime()).toBe(b.getTime())
  })

  it('leaves unset ends unset', () => {
    expect(toFilter(null, null)).toEqual({ from: undefined, to: undefined })
    expect(fromFilter()).toEqual({ first: null, last: null })
  })
})
