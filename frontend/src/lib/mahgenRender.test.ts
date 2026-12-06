import { describe, expect, it } from 'vitest'
import { limitRender } from './mahgenRender'

/** A render whose calls stay open until released, counting how many run. */
function fakeRender() {
  const calls: { seq: string; resolve: (v: string) => void }[] = []
  let active = 0
  let peak = 0
  const render = (seq: string) =>
    new Promise<string>((resolve) => {
      active++
      peak = Math.max(peak, active)
      calls.push({
        seq,
        resolve: (v) => {
          active--
          resolve(v)
        },
      })
    })
  return { render, calls, peak: () => peak }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('limitRender', () => {
  it('never runs more than maxActive at once', async () => {
    const f = fakeRender()
    const r = limitRender(f.render, { maxActive: 2 })
    const out = ['1m', '2m', '3m', '4m', '5m'].map((s) => r(s, false))
    await tick()
    expect(f.calls).toHaveLength(2)
    while (f.calls.some((c) => c.seq)) {
      const c = f.calls.find((c) => c.seq)!
      c.resolve(`img:${c.seq}`)
      c.seq = ''
      await tick()
    }
    expect(await Promise.all(out)).toEqual(['img:1m', 'img:2m', 'img:3m', 'img:4m', 'img:5m'])
    expect(f.peak()).toBe(2)
  })

  it('renders a string once: concurrent and later asks share it', async () => {
    const f = fakeRender()
    const r = limitRender(f.render)
    const a = r('123m', false)
    const b = r('123m', false)
    await tick()
    expect(f.calls).toHaveLength(1)
    f.calls[0].resolve('img')
    expect(await a).toBe('img')
    expect(await b).toBe('img')
    expect(await r('123m', false)).toBe('img')
    expect(f.calls).toHaveLength(1)
    // River mode is a different picture.
    void r('123m', true)
    await tick()
    expect(f.calls).toHaveLength(2)
  })

  it('evicts the least recently used past maxCache', async () => {
    const f = fakeRender()
    const r = limitRender(f.render, { maxCache: 2, maxActive: 5 })
    for (const s of ['a', 'b']) {
      const p = r(s, false)
      await tick()
      f.calls.at(-1)!.resolve(s)
      await p
    }
    await r('a', false) // a is now the most recent
    const p = r('c', false)
    await tick()
    f.calls.at(-1)!.resolve('c')
    await p
    const before = f.calls.length
    await r('a', false) // still cached
    expect(f.calls.length).toBe(before)
    void r('b', false) // evicted: rendered again
    await tick()
    expect(f.calls.length).toBe(before + 1)
  })

  it('a failed render is not cached and frees its slot', async () => {
    let n = 0
    const r = limitRender(() => (n++ === 0 ? Promise.reject(new Error('bad')) : Promise.resolve('ok')), { maxActive: 1 })
    await expect(r('x', false)).rejects.toThrow('bad')
    expect(await r('x', false)).toBe('ok')
  })
})
