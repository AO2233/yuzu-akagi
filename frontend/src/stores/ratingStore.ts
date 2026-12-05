import { create } from 'zustand'
import { rateHand, type HandRating } from '@/lib/battle/rating'
import { useGameStore } from './gameStore'
import { useNotifyStore } from './notifyStore'

// Our play, rated hand by hand for the whole game. The notify store keeps
// only the last ~two hands of events, so each hand's rating is kept here as
// it is played and the list is cleared when a new game starts.

type RatingStore = {
  /** Seq of the start_game these hands belong to (null: not seen yet). */
  game: number | null
  hands: HandRating[]
}

export const useRatingStore = create<RatingStore>(() => ({ game: null, hands: [] }))

function sync() {
  const { events, responses } = useNotifyStore.getState()
  const ourSeat = useGameStore.getState().game?.our_seat ?? null

  let game: number | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'start_game') {
      game = events[i]._seq
      break
    }
  }
  const hand = rateHand(events, responses, ourSeat)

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
  if (s.events !== prev.events || s.responses !== prev.responses) sync()
})
