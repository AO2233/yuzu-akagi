import type { GameStateSnapshot } from '@/types'

/** Live-wall size after the deal: 136 − 14 dead − 13×4 (4p); 108 − 14 − 13×3 (3p). */
export function liveWallSize(numPlayers: number): number {
  return numPlayers === 3 ? 55 : 70
}

/**
 * Tiles left in the live wall, derived from the public table alone.
 *
 * Every draw is eventually followed by a discard, so draws = discards, with
 * three corrections:
 * - chi/pon: a discard with no draw before it (−1 each);
 * - ankan/kakan/kita: a replacement draw with no extra discard (+1 each; the
 *   dead wall is topped up from the live wall, so it shrinks just the same).
 *   Daiminkan needs none: its rinshan draw *is* the draw before its discard;
 * - a drawn tile not yet discarded (+1).
 *
 * The river keeps claimed tiles (`called`), so its length counts them too.
 */
export function wallLeft(game: GameStateSnapshot): number {
  let draws = 0
  for (const p of game.players) {
    draws += p.river.length
    for (const m of p.melds) {
      if (m.kind === 'chi' || m.kind === 'pon') draws -= 1
      else if (m.kind === 'ankan' || m.kind === 'kakan') draws += 1
    }
    draws += p.kita_tiles?.length ?? 0
    if (p.drawn_tile) draws += 1
  }
  return Math.max(0, liveWallSize(game.num_players) - draws)
}

/** Our own turn number (巡目): discards we've made, +1 while it's our turn. */
export function ourTurn(game: GameStateSnapshot): number {
  const seat = game.our_seat
  if (seat == null) return 0
  const p = game.players[seat]
  if (!p) return 0
  return p.river.length + (p.drawn_tile ? 1 : 0)
}
