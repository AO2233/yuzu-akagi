import { describe, expect, it } from 'vitest'
import { buildTrack } from './track'
import type { BotResponse, MjaiEvent } from '@/types'

let seq = 0
const e = (v: MjaiEvent) => ({ ...v, _seq: ++seq, _ts: 0 })
const r = (v: BotResponse) => ({ ...v, _seq: ++seq, _ts: 0 })

describe('buildTrack', () => {
  it('marks followed and deviated discards, and missed calls', () => {
    seq = 0
    const events: ReturnType<typeof e>[] = []
    const responses: ReturnType<typeof r>[] = []
    events.push(e({ type: 'start_kyoku', bakaze: 'E', dora_marker: '1m', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [], tehais: [] }))
    events.push(e({ type: 'tsumo', actor: 0, pai: '5m' }))
    responses.push(r({ type: 'dahai', actor: 0, pai: '9p', tsumogiri: false }))
    events.push(e({ type: 'dahai', actor: 0, pai: '9p', tsumogiri: false }))
    events.push(e({ type: 'dahai', actor: 1, pai: '3s', tsumogiri: true }))
    responses.push(r({ type: 'pon', actor: 0, target: 1, pai: '3s', consumed: ['3s', '3s'] }))
    events.push(e({ type: 'tsumo', actor: 2, pai: '?' }))
    events.push(e({ type: 'tsumo', actor: 0, pai: 'E' }))
    responses.push(r({ type: 'dahai', actor: 0, pai: '1s', tsumogiri: false }))
    events.push(e({ type: 'dahai', actor: 0, pai: '9m', tsumogiri: false }))

    const t = buildTrack(events, responses, 0)
    expect(t.map((s) => s.followed)).toEqual([true, false, false])
    expect(t[1].ours).toBeNull()
    expect(t[2].bot.pai).toBe('1s')
    expect(t[2].ours?.pai).toBe('9m')
    expect(t[2].turn).toBe(2)
  })

  it('ignores the previous hand', () => {
    seq = 0
    const events = [
      e({ type: 'tsumo', actor: 0, pai: '5m' }),
      e({ type: 'dahai', actor: 0, pai: '5m', tsumogiri: true }),
      e({ type: 'start_kyoku', bakaze: 'E', dora_marker: '1m', kyoku: 2, honba: 0, kyotaku: 0, oya: 1, scores: [], tehais: [] }),
    ]
    expect(buildTrack(events, [], 0)).toEqual([])
  })
})
