import { describe, expect, it } from 'vitest'
import type { HandRating, ValuePoint } from './rating'
import { buildTrace, splitChange } from './trace'

const pt = (seq: number, first: number, played: number | null = first): ValuePoint => ({
  seq,
  v: first,
  first,
  avoid: null,
  rank: null,
  played: played == null ? null : { v: played, first: played, avoid: null, rank: null },
  turn: true,
  called: false,
})

const hand = (key: number, points: ValuePoint[]): HandRating => ({
  key, bakaze: 'E', kyoku: 1, honba: 0, points, standings: [], rated: points.length, decisions: points.length, deviations: 0,
  loss: { v: 0, first: 0, avoid: 0, rank: 0 },
})

describe('buildTrace', () => {
  it('adds a choice node only where the move lost value, and causes per segment', () => {
    const t = buildTrace([hand(1, [pt(1, 0.3), pt(2, 0.32, 0.28)]), hand(10, [pt(11, 0.4)])])
    expect(t.map((n) => [n.kind, n.cause])).toEqual([
      ['pos', null],
      ['pos', 'play'],
      ['pick', 'choice'],
      ['pos', 'settle'],
    ])
    expect(t[2].x).toBeGreaterThan(t[1].x)
    expect(t[3].x - t[2].x).toBeGreaterThan(1)
  })

  it('splits a change into parts that sum to the whole', () => {
    const t = buildTrace([hand(1, [pt(1, 0.3), pt(2, 0.32, 0.28), pt(3, 0.25)]), hand(10, [pt(11, 0.4), pt(12, 0.37, 0.35)])])
    const get = (r: { first: number | null }) => r.first
    const s = splitChange(t, get)
    expect(s.choice).toBeCloseTo(-0.04 - 0.02)
    expect(s.settle).toBeCloseTo(0.4 - 0.25)
    const sum = (s.choice ?? 0) + (s.play ?? 0) + (s.settle ?? 0)
    expect(sum).toBeCloseTo(0.35 - 0.3)
    // the last hand alone: settlement into it, its play and its choice
    const h = splitChange(t, get, 1)
    expect((h.settle ?? 0) + (h.play ?? 0) + (h.choice ?? 0)).toBeCloseTo(0.35 - 0.25)
  })
  it('attributes standings to the others and the decision after one to our draw', () => {
    const h = hand(1, [pt(1, 0.3), pt(5, 0.26)])
    h.standings = [
      { seq: 3, actor: 2, pai: '5m', settle: false, v: null, first: 0.28, avoid: null, rank: null },
      { seq: 4, actor: 3, pai: 'E', settle: false, v: null, first: 0.27, avoid: null, rank: null },
    ]
    h.points[1].turn = true
    const t = buildTrace([h])
    expect(t.map((n) => [n.kind, n.cause])).toEqual([
      ['pos', null],
      ['between', 'others'],
      ['between', 'others'],
      ['pos', 'draw'],
    ])
    const s = splitChange(t, (r) => r.first)
    expect(s.others).toBeCloseTo(-0.03)
    expect(s.draw).toBeCloseTo(-0.01)
  })
  it('puts the settlement at a hora read, and the next hand starts from it', () => {
    const a = hand(1, [pt(1, 0.3)])
    a.standings = [{ seq: 5, settle: true, v: null, first: 0.4, avoid: null, rank: null }]
    const b = hand(10, [pt(12, 0.38)])
    b.standings = [{ seq: 11, actor: 1, pai: '1p', settle: false, v: null, first: 0.41, avoid: null, rank: null }]
    const t = buildTrace([a, b])
    expect(t.map((n) => n.cause)).toEqual([null, 'settle', 'others', 'draw'])
    const s = splitChange(t, (r) => r.first)
    expect(s.settle).toBeCloseTo(0.1)
    expect(s.others).toBeCloseTo(0.01)
  })
})
