import { describe, expect, it } from 'vitest'
import { countDora, doraFrom, riskTone, safeTiles } from './tiles'
import { buildFeed } from './feed'
import type { BotResponse, MjaiEvent } from '@/types'

describe('dora', () => {
  it('wraps suits and honors', () => {
    expect(doraFrom('9m')).toBe('1m')
    expect(doraFrom('5pr')).toBe('6p')
    expect(doraFrom('N')).toBe('E')
    expect(doraFrom('C')).toBe('P')
    expect(doraFrom('1m', 3)).toBe('9m')
  })
  it('counts red fives and repeated markers', () => {
    expect(countDora(['4s', '4s', '5mr', '1p'], ['3s'])).toBe(3)
    expect(countDora(['4s'], ['3s', '3s'])).toBe(2)
  })
})

describe('safeTiles', () => {
  it('takes genbutsu and near-zero risk', () => {
    const risk = Array(34).fill(8)
    risk[27] = 0 // E
    expect(safeTiles(['1m', '5pr', 'E', '9s'], ['5p', '9s'], risk)).toEqual(['5pr', 'E', '9s'])
  })
})

describe('riskTone', () => {
  it('steps', () => {
    expect([0, 3, 8, 12].map(riskTone)).toEqual(['safe', 'low', 'mid', 'high'])
    expect(riskTone(null)).toBeNull()
  })
})

let seq = 0
const e = (v: MjaiEvent) => ({ ...v, _seq: ++seq })
const r = (v: BotResponse) => ({ ...v, _seq: ++seq })

describe('buildFeed', () => {
  it('logs riichi with its tile, calls, and deviations in order', () => {
    seq = 0
    const ev = [
      e({ type: 'start_kyoku', bakaze: 'E', dora_marker: '3s', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [], tehais: [] }),
      e({ type: 'tsumo', actor: 0, pai: '1m' }),
    ]
    const rs = [r({ type: 'dahai', actor: 0, pai: '9p', tsumogiri: false })]
    ev.push(e({ type: 'dahai', actor: 0, pai: '1m', tsumogiri: false }))
    ev.push(e({ type: 'reach', actor: 1 }))
    ev.push(e({ type: 'dahai', actor: 1, pai: '5p', tsumogiri: false }))
    ev.push(e({ type: 'pon', actor: 2, target: 1, pai: '5p', consumed: ['5p', '5p'] }))

    const f = buildFeed(ev, rs, 0)
    expect(f.map((x) => x.kind)).toEqual(['start', 'deviate', 'riichi', 'call'])
    expect(f[1].bot?.pai).toBe('9p')
    expect(f[1].ours?.pai).toBe('1m')
    expect(f[2].tiles).toEqual(['5p'])
    expect(f[3].turn).toBe(1)
  })
})
