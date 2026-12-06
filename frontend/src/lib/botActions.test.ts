import { describe, expect, it } from 'vitest'
import { actionText, groupByHand, handName, whoCounts } from './botActions'
import type { InspectorEntry } from '@/types'

const kyoku = (ts: number, kyoku: number, honba = 0): InspectorEntry =>
  ({
    kind: 'mjai_event',
    ts_ms: ts,
    event: { type: 'start_kyoku', bakaze: 'E', kyoku, honba, kyotaku: 0, oya: 0, dora_marker: '1m', scores: [], tehais: [] },
  }) as InspectorEntry

const react = (ts: number, engine: string | undefined, action: object, bot = 'akagi-native'): InspectorEntry =>
  ({
    kind: 'bot_reaction',
    ts_ms: ts,
    bot,
    engine,
    actor_id: 0,
    trigger: { type: 'none' },
    action,
    reaction_ms: 20,
  }) as InspectorEntry

describe('bot actions log', () => {
  it('groups answers under their hand, in time order, ignoring other entries', () => {
    const hands = groupByHand([
      react(30, 'cnn-fallback', { type: 'dahai', pai: '9s' }),
      kyoku(10, 1),
      react(20, 'epsilon', { type: 'dahai', pai: '1m' }),
      { kind: 'mjai_event', ts_ms: 25, event: { type: 'tsumo', actor: 0, pai: '2m' } } as InspectorEntry,
      kyoku(40, 2, 1),
      react(50, 'epsilon', { type: 'reach', pai: '3p' }),
    ])
    expect(hands.map(handName)).toEqual(['東1局', '東2局'])
    expect(hands[0].steps.map((s) => s.engine)).toEqual(['epsilon', 'cnn-fallback'])
    expect(hands[1].honba).toBe(1)
  })

  it('keeps answers seen before any hand started', () => {
    const hands = groupByHand([react(5, 'epsilon', { type: 'none' })])
    expect(handName(hands[0])).toBe('—')
    expect(hands[0].steps).toHaveLength(1)
  })

  it('counts who answered, passes excluded, other bots without an engine', () => {
    const [h] = groupByHand([
      kyoku(1, 1),
      react(2, 'epsilon', { type: 'dahai', pai: '1m' }),
      react(3, 'epsilon', { type: 'dahai', pai: '2m' }),
      react(4, 'cnn-fallback', { type: 'dahai', pai: '3m' }),
      react(5, 'epsilon', { type: 'none' }),
      react(6, undefined, { type: 'dahai', pai: '4m' }, 'my-zip-bot'),
    ])
    expect(whoCounts(h.steps)).toEqual([
      { bot: 'akagi-native', engine: 'epsilon', n: 2 },
      { bot: 'akagi-native', engine: 'cnn-fallback', n: 1 },
      { bot: 'my-zip-bot', engine: null, n: 1 },
    ])
  })

  it('writes actions short', () => {
    expect(actionText({ type: 'dahai', actor: 0, pai: '5mr', tsumogiri: false } as never)).toBe('dahai 5mr')
    expect(actionText({ type: 'pon', actor: 0, target: 1, pai: 'E', consumed: ['E', 'E'] } as never)).toBe('pon E E E')
    expect(actionText({ type: 'none' } as never)).toBe('—')
    expect(actionText({ type: 'hora', actor: 0, target: 0 } as never)).toBe('hora')
  })
})
