import type { BotResponse, MjaiEvent } from '@/types'
import { buildTrack } from './track'
import { handCtx, stepLoss, type Loss } from './rating'
import type { Players } from './standing'

// The hand as a log, newest last: what the table did that changes how we
// should play (riichi, calls, new dora, the end), and every move where we
// went against the AI. Rebuilt from the notify store's two streams.

type Tagged<T> = T & { _seq: number }

export type FeedKind =
  | 'start'
  | 'riichi'
  | 'call'
  | 'dora'
  | 'deviate'
  | 'missed_call'
  | 'win'
  | 'draw'

export type FeedItem = {
  seq: number
  /** Our turn when it happened (0 before our first draw). */
  turn: number
  kind: FeedKind
  seat?: number
  /** The action's mjai type, for calls and wins. */
  act?: string
  tiles?: string[]
  /** Deviations: what the move cost by Epsilon's values (null: unknown). */
  loss?: Loss | null
  /** Deviations: what the AI wanted vs. what we did. */
  bot?: { type: string; pai?: string }
  ours?: { type: string; pai?: string } | null
}

export function buildFeed(
  events: Tagged<MjaiEvent>[],
  responses: Tagged<BotResponse>[],
  ourSeat: number | null,
  players: Players = 4,
): FeedItem[] {
  let start = -1
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'start_kyoku') {
      start = i
      break
    }
  }
  if (start < 0) return []
  const hand = events.slice(start)
  const out: FeedItem[] = []
  let turn = 0
  // A riichi's declaration tile is the actor's next discard.
  const riichiOpen = new Map<number, FeedItem>()

  for (const e of hand) {
    switch (e.type) {
      case 'start_kyoku':
        out.push({ seq: e._seq, turn, kind: 'start', seat: e.oya, tiles: [e.dora_marker] })
        break
      case 'tsumo':
        if (e.actor === ourSeat) turn += 1
        break
      case 'reach': {
        const it: FeedItem = { seq: e._seq, turn, kind: 'riichi', seat: e.actor, tiles: [] }
        out.push(it)
        riichiOpen.set(e.actor, it)
        break
      }
      case 'dahai': {
        const r = riichiOpen.get(e.actor)
        if (r) {
          r.tiles = [e.pai]
          riichiOpen.delete(e.actor)
        }
        break
      }
      case 'chi':
      case 'pon':
      case 'daiminkan':
        out.push({ seq: e._seq, turn, kind: 'call', seat: e.actor, act: e.type, tiles: [e.pai, ...e.consumed] })
        break
      case 'kakan':
        out.push({ seq: e._seq, turn, kind: 'call', seat: e.actor, act: e.type, tiles: [e.pai] })
        break
      case 'ankan':
        out.push({ seq: e._seq, turn, kind: 'call', seat: e.actor, act: e.type, tiles: [...e.consumed] })
        break
      case 'dora':
        out.push({ seq: e._seq, turn, kind: 'dora', tiles: [e.dora_marker] })
        break
      case 'hora':
        out.push({ seq: e._seq, turn, kind: 'win', seat: e.actor, act: e.actor === e.target ? 'tsumo' : 'ron' })
        break
      case 'ryukyoku':
        out.push({ seq: e._seq, turn, kind: 'draw' })
        break
    }
  }

  const ctx = handCtx(events, ourSeat, players, responses)
  for (const s of buildTrack(events, responses, ourSeat)) {
    if (s.followed) continue
    out.push({
      seq: s.seq,
      turn: s.turn,
      kind: s.ours ? 'deviate' : 'missed_call',
      bot: { type: s.bot.type, pai: s.bot.pai },
      loss: stepLoss(s, ctx),
      ours: s.ours ? { type: s.ours.type, pai: s.ours.pai } : null,
    })
  }
  return out.sort((a, b) => a.seq - b.seq)
}
