import type { BotResponse, MjaiEvent } from '@/types'
import { valuesOf, type EpsValues } from './values'

// "Did we play what the AI said?" for the current hand, rebuilt from the two
// tagged streams the notify store keeps (`mjai-event` and `bot-response` share
// one sequence counter, so merging by `_seq` restores their real order).

type Seq = { _seq: number }
type Tagged<T> = T & Seq

export type Move = { type: MjaiEvent['type']; pai?: string; consumed?: string[] }

export type TrackStep = {
  /** Our turn number when the decision came up (1-based). */
  turn: number
  followed: boolean
  bot: Move
  /** What we did instead; null = let a call go by. */
  ours: Move | null
  /** Stream position of our move, or of the event that passed the call by. */
  seq: number
  /** Epsilon's per-action values for this decision, when it sent them. */
  values: EpsValues | null
  /** Seq of the response those values came on. */
  valuesSeq: number | null
}

const ACTIONS = new Set<MjaiEvent['type']>([
  'dahai', 'chi', 'pon', 'daiminkan', 'kakan', 'ankan', 'reach', 'hora', 'kita', 'ryukyoku',
])
const CALLS = new Set<MjaiEvent['type']>(['chi', 'pon', 'daiminkan', 'hora'])

const plain = (p?: string) => (p ? p.replace(/r$/, '') : p)

function move(e: MjaiEvent): Move {
  const m: Move = { type: e.type }
  if ('pai' in e && typeof e.pai === 'string') m.pai = e.pai
  if ('consumed' in e && Array.isArray(e.consumed)) m.consumed = [...e.consumed]
  return m
}

function same(bot: Move, ours: Move): boolean {
  if (bot.type !== ours.type) return false
  // The reach response carries its predicted discard; the reach event itself
  // doesn't, so matching on type is all a reach can do.
  if (bot.type === 'reach') return true
  if (bot.type === 'ankan') return plain(bot.consumed?.[0]) === plain(ours.consumed?.[0])
  return plain(bot.pai) === plain(ours.pai)
}

const actorOf = (e: MjaiEvent): number | null =>
  'actor' in e && typeof e.actor === 'number' ? e.actor : null

export function buildTrack(
  events: Tagged<MjaiEvent>[],
  responses: Tagged<BotResponse>[],
  ourSeat: number | null,
): TrackStep[] {
  if (ourSeat == null) return []

  // Only the current hand.
  let startSeq = -1
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'start_kyoku') {
      startSeq = events[i]._seq
      break
    }
  }
  type Item = { kind: 'e'; v: Tagged<MjaiEvent> } | { kind: 'r'; v: Tagged<BotResponse> }
  const items: Item[] = [
    ...events.filter((e) => e._seq > startSeq).map((v) => ({ kind: 'e' as const, v })),
    ...responses.filter((r) => r._seq > startSeq).map((v) => ({ kind: 'r' as const, v })),
  ].sort((a, b) => a.v._seq - b.v._seq)

  const out: TrackStep[] = []
  let pending: Move | null = null
  let pendingValues: EpsValues | null = null
  let pendingSeq: number | null = null
  let turn = 0

  for (const it of items) {
    if (it.kind === 'r') {
      if (ACTIONS.has(it.v.type) || it.v.type === 'none') {
        pending = move(it.v)
        pendingValues = valuesOf(it.v)
        pendingSeq = it.v._seq
      }
      continue
    }
    const e = it.v
    const actor = actorOf(e)
    if (e.type === 'tsumo' && actor === ourSeat) turn += 1

    if (actor === ourSeat && ACTIONS.has(e.type)) {
      if (pending) {
        const ours = move(e)
        out.push({ turn: Math.max(1, turn), followed: same(pending, ours), bot: pending, ours, seq: e._seq, values: pendingValues, valuesSeq: pendingSeq })
      }
      pending = null
      continue
    }

    // Someone else moved on: a call the AI wanted has gone by.
    if (pending && actor !== ourSeat && e.type !== 'dora' && e.type !== 'reach_accepted') {
      if (CALLS.has(pending.type)) {
        out.push({ turn: Math.max(1, turn), followed: false, bot: pending, ours: null, seq: e._seq, values: pendingValues, valuesSeq: pendingSeq })
      }
      pending = null
    }
  }
  return out
}
