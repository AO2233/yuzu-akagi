import { create } from 'zustand'
import { Mahgen } from 'mahgen'
import { TILE_LABELS_34, mjaiToMahgen } from '@/lib/tileIdx'

// One picture per tile, drawn once. The Game page shows the same ~40 tiles
// over and over; a <mah-gen> element per tile re-requested its image on every
// mount (dozens per event), blank until it arrived, then faded in — the page
// flickered with each update. Here a tile is a plain <img> on a cached data
// URL: changing it swaps `src` to a picture the browser has already decoded.

type TileImages = { urls: Record<string, string> }

export const useTileImages = create<TileImages>(() => ({ urls: {} }))

const requested = new Set<string>()

function request(seq: string) {
  if (!seq || requested.has(seq)) return
  requested.add(seq)
  Mahgen.render(seq, false).then(
    (url) => useTileImages.setState((s) => ({ urls: { ...s.urls, [seq]: url } })),
    () => requested.delete(seq),
  )
}

let warmed = false
/** Draw every tile up front, so the first hand doesn't fill in tile by tile. */
function warm() {
  if (warmed) return
  warmed = true
  for (const t of [...TILE_LABELS_34, '5mr', '5pr', '5sr', '?']) request(mjaiToMahgen([t]))
}

/** The picture of one tile (mjai), or undefined while it is first drawn. */
export function useTileUrl(tile: string): { seq: string; url: string | undefined } {
  warm()
  const seq = mjaiToMahgen([tile])
  const url = useTileImages((s) => s.urls[seq])
  if (url === undefined) request(seq)
  return { seq, url }
}
