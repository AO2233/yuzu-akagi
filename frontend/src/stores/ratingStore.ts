import { create } from 'zustand'
import { rateHand, type HandRating } from '@/lib/battle/rating'
import { useGameStore } from './gameStore'
import { useNotifyStore } from './notifyStore'

// Our play, rated hand by hand for the whole game. The notify store keeps
// only the last ~two hands of events, so each hand's rating is kept here as
// it is played and the list is cleared when a new game starts.

/** How the rating reads Epsilon's values: rank chances or expected rank. */
export type RatingMode = 'prob' | 'exp'

const MODE_KEY = 'akagi.battle.ratingMode'

function loadMode(): RatingMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'exp' ? 'exp' : 'prob'
  } catch {
    return 'prob'
  }
}

type RatingStore = {
  /** Seq of the start_game these hands belong to (null: not seen yet). */
  game: number | null
  hands: HandRating[]
  /** The mode picked; reads as 'exp' while there are no rates (see `useRatingMode`). */
  mode: RatingMode
}

export const useRatingStore = create<RatingStore>(() => ({ game: null, hands: [], mode: loadMode() }))

export function setRatingMode(mode: RatingMode) {
  useRatingStore.setState({ mode })
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {
    // Not persisted; the choice still holds for this session.
  }
}

/**
 * Whether rank chances are available: always in 4p (the fallback places the
 * value on a score spread), in 3p only from the sidecar's rank head.
 */
export function useHasRates(): boolean {
  const n = useGameStore((s) => s.game?.num_players ?? 4)
  const has = useRatingStore((s) => s.hands.some((h) => h.points.some((p) => p.first != null)))
  return n !== 3 || has
}

/** The mode in effect: 'exp' while rank chances are unavailable. */
export function useRatingMode(): RatingMode {
  const mode = useRatingStore((s) => s.mode)
  return useHasRates() ? mode : 'exp'
}

function sync() {
  const { events, responses, standings } = useNotifyStore.getState()
  const g = useGameStore.getState().game
  const ourSeat = g?.our_seat ?? null
  const players = g?.num_players === 3 ? 3 : 4

  let game: number | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'start_game') {
      game = events[i]._seq
      break
    }
  }
  const hand = rateHand(events, responses, ourSeat, players, standings)

  useRatingStore.setState((s) => {
    let hands = s.hands
    let current = s.game
    if (game != null && game !== s.game) {
      current = game
      hands = []
    }
    if (hand) {
      const i = hands.findIndex((h) => h.key === hand.key)
      hands = i >= 0 ? hands.map((h, j) => (j === i ? hand : h)) : [...hands, hand]
    }
    return hands === s.hands && current === s.game ? s : { game: current, hands }
  })
}

useNotifyStore.subscribe((s, prev) => {
  if (s.events !== prev.events || s.responses !== prev.responses || s.standings !== prev.standings) sync()
})
// Our seat or the player count can land after the hand's events.
useGameStore.subscribe((s, prev) => {
  if (s.game?.our_seat !== prev.game?.our_seat || s.game?.num_players !== prev.game?.num_players) sync()
})
