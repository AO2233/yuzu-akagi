import { LRUCache } from 'lru-cache'
import pLimit from 'p-limit'

// `mahgen` draws every tile string in a brand-new Web Worker, with no cache
// and no limit. A busy game (or a replay) ran hundreds of workers at once: the
// webview grew to gigabytes and ~1000 open files, then froze or went white.
// Wrapped: one cached result per tile string (in-flight requests shared by
// LRUCache.fetch), at most a couple of workers at a time.

type Render = (seq: string, river: boolean) => Promise<string>

export function limitRender(render: Render, { maxCache = 500, maxActive = 2 } = {}): Render {
  const limit = pLimit(maxActive)
  const cache = new LRUCache<string, string>({
    max: maxCache,
    fetchMethod: (key) => limit(() => render(key.slice(2), key[0] === '1')),
  })
  return async (seq, river) => {
    const url = await cache.fetch(`${river ? 1 : 0}|${seq}`)
    if (url === undefined) throw new Error(`mahgen: no image for "${seq}"`)
    return url
  }
}
