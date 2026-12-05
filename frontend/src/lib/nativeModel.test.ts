import { describe, expect, it } from 'vitest'

import { NATIVE_3P, NATIVE_4P } from '@/lib/nativeBots'
import { applyChoice, currentChoice, effectiveModel, modelFor } from './nativeModel'
import type { AppConfig } from '@/types'

const base = (over: Partial<AppConfig['bot']> = {}): AppConfig['bot'] =>
  ({
    enabled: true,
    active_4p: NATIVE_4P,
    active_3p: NATIVE_3P,
    auto_sync: true,
    dir: 'mjai_bot',
    api: {} as AppConfig['bot']['api'],
    native_model: 'classic',
    ...over,
  }) as AppConfig['bot']

describe('per-mode bot choice', () => {
  it('reads an older config (no 3P model) as both modes on native_model', () => {
    const bot = base()
    expect(modelFor(bot, '4p')).toBe('classic')
    expect(modelFor(bot, '3p')).toBe('classic')
    expect(currentChoice(bot, '3p')).toEqual({ kind: 'native', model: 'classic' })
  })

  it('changing 4P leaves 3P where it was', () => {
    const bot = applyChoice(base(), '4p', { kind: 'native', model: 'epsilon' })
    expect(modelFor(bot, '4p')).toBe('epsilon')
    expect(modelFor(bot, '3p')).toBe('classic')
  })

  it('maps external bots and none to active names', () => {
    let bot = applyChoice(base(), '4p', { kind: 'external', name: 'mortal' })
    expect(bot.active_4p).toBe('mortal')
    expect(currentChoice(bot, '4p')).toEqual({ kind: 'external', name: 'mortal' })
    bot = applyChoice(bot, '3p', { kind: 'none' })
    expect(bot.active_3p).toBe('')
    expect(currentChoice(bot, '3p')).toEqual({ kind: 'none' })
    // Back to the built-in bot restores the mode's own name.
    bot = applyChoice(bot, '3p', { kind: 'native', model: 'epsilon' })
    expect(bot.active_3p).toBe(NATIVE_3P)
  })

  it('reports a fallback only when Epsilon is chosen but not installed', () => {
    const status = { epsilon_4p: true, epsilon_3p: false }
    expect(effectiveModel('epsilon', status, '4p')).toBe('epsilon')
    expect(effectiveModel('epsilon', status, '3p')).toBe('fallback')
    expect(effectiveModel('classic', status, '3p')).toBe('classic')
    expect(effectiveModel('epsilon', null, '3p')).toBe('epsilon')
  })
})
