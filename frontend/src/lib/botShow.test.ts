import { describe, expect, it } from 'vitest'

import { pickShow } from './botShow'
import type { ShowItem } from '@/types'

const row = (label: string, pais?: string[]): ShowItem => ({ label, pais, value: '50%' })

describe('pickShow', () => {
  it('returns the show block of a bot response meta', () => {
    const show = pickShow({ show: { title: 'Akagi', items: [row('Discard', ['1m'])] } })
    expect(show?.title).toBe('Akagi')
    expect(show?.items).toHaveLength(1)
  })

  it('rejects metas with nothing to render', () => {
    // A bare `none` reaction, a bot that emits no `show`, and a `show` with an
    // empty list all have to be indistinguishable from "no suggestion" —
    // otherwise the Game page would blank out its last real suggestion.
    expect(pickShow(undefined)).toBeNull()
    expect(pickShow(null)).toBeNull()
    expect(pickShow({})).toBeNull()
    expect(pickShow({ show: {} })).toBeNull()
    expect(pickShow({ show: { items: [] } })).toBeNull()
    expect(pickShow({ show: { items: 'nope' } })).toBeNull()
  })
})
