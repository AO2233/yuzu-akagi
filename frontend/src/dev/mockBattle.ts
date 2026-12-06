// Dev-only: fill the stores with one mid-hand position so the Game page can be
// designed in a plain browser (`npm run dev`, then `/?mock=battle#/game`, or
// `?mock=battle-late` for an All Last). Loaded from main.tsx only under
// `import.meta.env.DEV`, so it never ships.

import { useAnalysisStore } from '@/stores/analysisStore'
import { useCaptureStore } from '@/stores/captureStore'
import { useConfigStore } from '@/stores/configStore'
import mockConfig from './mockConfig.json'
import { useGameStore } from '@/stores/gameStore'
import { useNotifyStore } from '@/stores/notifyStore'
import { TILE_LABELS_34, mjaiToMahgen, tileIdx } from '@/lib/tileIdx'
import type {
  AnalysisResult,
  AppConfig,
  BotResponse,
  DiscardEntry,
  GameStateSnapshot,
  Hand13Result,
  MjaiEvent,
  Standing,
} from '@/types'

const US = 1

const river = (tiles: string[], riichiAt = -1): DiscardEntry[] =>
  tiles.map((tile, i) => ({ tile, tedashi: i % 3 !== 0, is_riichi: i === riichiAt }))

function risk34(pairs: Record<string, number>, base = 1.5): number[] {
  return TILE_LABELS_34.map((t) => pairs[t] ?? base)
}

function h13(p: Partial<Hand13Result>): Hand13Result {
  return {
    shanten: 1,
    waits: [],
    waits_total: 0,
    next_shanten_waits_count: {},
    avg_next_shanten_waits: 0,
    mixed_waits_score: 0,
    avg_agari_rate: 0,
    is_furiten: false,
    furiten_rate: 0,
    improves: [],
    improve_way_count: 0,
    avg_improve_waits_count: 0,
    dama_point: 0,
    riichi_point: 0,
    mixed_round_point: 0,
    yaku_ids: [],
    ...p,
  }
}

const counts = (pairs: Record<string, number>) =>
  Object.fromEntries(Object.entries(pairs).map(([t, n]) => [tileIdx(t), n]))

/**
 * The tiles that advance the hand with their unseen copies, as the backend
 * sends them: `waits` / `waits_total` are the acceptance; each tile's
 * `next_shanten_waits_count` is the acceptance one step later, not a count.
 */
const accept = (pairs: Record<string, number>, next = 20) => ({
  waits: Object.entries(pairs).map(([tile, left]) => ({ tile, left, agari_rate: null })),
  waits_total: Object.values(pairs).reduce((a, b) => a + b, 0),
  next_shanten_waits_count: counts(Object.fromEntries(Object.keys(pairs).map((t, i) => [t, next - (i % 4) * 2]))),
})

/**
 * `?mock=replay[&at=N]`: a recorded game (events and bot responses, values and
 * rank chances included) streamed into the stores as if live, up to item N.
 * The fixture is local only (`src/dev/replay.local.json`, gitignored).
 */
async function installReplay() {
  const files = import.meta.glob('./replay.local.json')
  const load = files['./replay.local.json']
  if (!load) {
    console.warn('mock=replay needs src/dev/replay.local.json')
    return
  }
  const items = ((await load()) as { default: { e?: MjaiEvent; r?: BotResponse; s?: Standing }[] }).default
  const at = Number(new URLSearchParams(location.search).get('at') ?? items.length)
  const start = items.find((x) => x.e?.type === 'start_game')?.e as { id?: number; num_players?: number } | undefined
  const g = useGameStore.getState().game
  if (g) useGameStore.getState().setGame({ ...g, our_seat: start?.id ?? 0, num_players: start?.num_players ?? 4 })
  const notify = useNotifyStore.getState()
  for (const x of items.slice(0, at)) {
    if (x.e) notify.pushEvent(x.e)
    if (x.r) notify.pushResponse(x.r)
    if (x.s) notify.pushStanding(x.s)
  }
}

export function installMock(kind: string) {
  if (kind === 'replay') {
    installMock('battle-late')
    useNotifyStore.setState({ events: [], responses: [], standings: [] })
    void installReplay()
    return
  }
  const late = kind === 'battle-late'
  const tehai = ['2m', '3m', '4m', '5m', '7m', '8m', '4p', '5p', '9p', '3s', '4s', '5s', 'E', 'E']
  const game: GameStateSnapshot = {
    bakaze: late ? 'S' : 'E',
    kyoku: late ? 4 : 2,
    honba: 1,
    kyotaku: 1,
    oya: late ? 3 : 1,
    current_player: US,
    turn_count: 8,
    phase: 'wait_act',
    is_done: false,
    num_players: 4,
    our_seat: US,
    dora_markers: ['3s'],
    players: [
      {
        seat: 0, tehai: Array(7).fill('?'), score: 23600, riichi_declared: false, riichi_stage: false,
        double_riichi: false, riichi_declaration_index: null, kita_tiles: [],
        melds: [
          { kind: 'pon', tiles: ['P', 'P', 'P'], from_who: 2, called_tile: 'P' },
          { kind: 'chi', tiles: ['6s', '7s', '8s'], from_who: 3, called_tile: '6s' },
        ],
        river: river(['N', '1p', '9s', 'W', '2p', '8m']),
      },
      {
        seat: 1, tehai, score: late ? 28100 : 25300, riichi_declared: false, riichi_stage: false,
        double_riichi: false, riichi_declaration_index: null, kita_tiles: [], melds: [],
        river: river(['N', 'C', '1s', '9m', 'F', '1p', '6p']), drawn_tile: '9p',
      },
      {
        seat: 2, tehai: Array(13).fill('?'), score: 18700, riichi_declared: false, riichi_stage: false,
        double_riichi: false, riichi_declaration_index: null, kita_tiles: [], melds: [],
        river: river(['S', 'W', '9p', '1m', '2s', '7p', '6m']),
      },
      {
        seat: 3, tehai: Array(13).fill('?'), score: late ? 29400 : 31400, riichi_declared: true, riichi_stage: true,
        double_riichi: false, riichi_declaration_index: 5, kita_tiles: [], melds: [],
        river: river(['E', '1m', '9s', '2p', '8s', '6p', '3p'], 5),
      },
    ],
  }

  const view = {
    num_players: 4,
    dora_indicators: mjaiToMahgen(game.dora_markers),
    players: game.players.map((p) => ({
      seat: p.seat,
      hand: mjaiToMahgen(p.tehai),
      melds: p.melds.map((m) => mjaiToMahgen(m.tiles)),
      river: mjaiToMahgen(p.river.map((r) => r.tile)),
    })),
  }

  const handRisk = {
    '2m': 8.4, '3m': 6.0, '4m': 9.5, '5m': 12.8, '7m': 9.5, '8m': 5.1,
    '4p': 9.5, '5p': 12.8, '9p': 3.1, '3s': 4.8, '4s': 9.5, '5s': 11.2, E: 0,
  }
  const analysis: AnalysisResult = {
    seat: US,
    turn: 8,
    shanten: 1,
    state: 'discard14',
    hand13: null,
    hand14: {
      shanten: 1,
      maintain: [
        { discard: '9p', result: h13({ ...accept({ '3p': 4, '6p': 3, '6m': 3, '9m': 4, '2s': 4, '6s': 3 }), avg_agari_rate: 31, mixed_round_point: 5200 }) },
        { discard: '5m', result: h13({ ...accept({ '3p': 4, '6p': 3, '6m': 3, '9m': 4, '3s': 2 }), avg_agari_rate: 26, mixed_round_point: 3900 }) },
        { discard: '2m', result: h13({ ...accept({ '3p': 4, '6p': 3, '6m': 3, '9m': 4, '6s': 3 }), avg_agari_rate: 24, mixed_round_point: 5200, is_furiten: false }) },
      ],
      backwards: [
        { discard: 'E', result: h13({ shanten: 2, ...accept({ '1m': 3, '6m': 3, '9m': 4 }), avg_agari_rate: 12, mixed_round_point: 1800 }) },
      ],
    },
    opponents: [
      { seat: 2, tenpai_rate: 18, is_riichi: false, risk: risk34({ '5m': 3, '5p': 3, '4s': 2 }, 1) },
      { seat: 3, tenpai_rate: 100, is_riichi: true, risk: risk34(handRisk) },
      { seat: 0, tenpai_rate: 41, is_riichi: false, risk: risk34({ '5m': 7, '5p': 8, '4p': 6, '7m': 5 }, 2.5) },
    ],
    mixed_risk: risk34(handRisk),
    best_attack_discard: '9p',
    best_defence_discard: 'E',
  }
  // Epsilon's reading (what the runner lays over the table numbers when the
  // reading source is Epsilon): seat 3 in riichi on 5m-8m / 2s-5s, seat 0 two
  // calls in, plausibly tenpai on 3p-6p; seat 2 far.
  const tiles34 = (pairs: Record<string, number>, base = 0) => TILE_LABELS_34.map((t) => pairs[t] ?? base)
  const reading = [
    {
      seat: 2, tenpai: 0.09, shanten: [0.09, 0.38, 0.37, 0.16],
      waits: tiles34({ '3m': 0.06, '6s': 0.05 }, 0.01),
      danger: tiles34({ '5m': 0.012, '5p': 0.01, '4s': 0.008 }, 0.002),
      danger_points: tiles34({}, 3200),
    },
    {
      seat: 3, tenpai: 1, shanten: [1, 0, 0, 0],
      waits: tiles34({ '5m': 0.46, '8m': 0.41, '2s': 0.28, '5s': 0.25, '4p': 0.07 }, 0.004),
      danger: tiles34({ '5m': 0.33, '8m': 0.29, '5s': 0.21, '4p': 0.05, '7m': 0.03, '4m': 0.02, '2m': 0.015, '4s': 0.02 }, 0.003),
      danger_points: tiles34({}, 7700),
    },
    {
      seat: 0, tenpai: 0.47, shanten: [0.47, 0.39, 0.12, 0.02],
      waits: tiles34({ '3p': 0.38, '6p': 0.35, '9m': 0.12 }, 0.01),
      danger: tiles34({ '4p': 0.03, '5p': 0.02, '9p': 0.04 }, 0.004),
      danger_points: tiles34({}, 3900),
    },
  ]
  if (new URLSearchParams(location.search).get('reading') !== 'table') {
    analysis.reading = reading
    for (const o of analysis.opponents) {
      const r = reading.find((x) => x.seat === o.seat)!
      o.tenpai_rate = 100 * r.tenpai
      o.risk = r.danger.map((d) => 100 * d)
    }
    analysis.mixed_risk = TILE_LABELS_34.map((_, i) => 100 * (1 - reading.reduce((k, r) => k * (1 - r.danger[i]), 1)))
  }

  // Event + response streams for this hand's track: matched discards, one
  // deviation on turn 4, and a pon the AI wanted that went by.
  const notify = useNotifyStore.getState()
  const ev = (e: MjaiEvent) => notify.pushEvent(e)
  const rs = (r: BotResponse) => notify.pushResponse(r)
  ev({ type: 'start_kyoku', bakaze: game.bakaze, dora_marker: '3s', kyoku: game.kyoku, honba: 1, kyotaku: 1, oya: game.oya, scores: game.players.map((p) => p.score), tehais: [] })
  const ours = ['N', 'C', '1s', '9m', 'F', '1p', '6p']
  const bots = ['N', 'C', '1s', '1s', 'F', '1p', '6p']
  // Epsilon values: our standing drifts, and the turn-4 deviation costs.
  const base = [0.12, 0.13, 0.11, 0.1, 0.06, 0.05, 0.04]
  const vals = (best: string, v: number, alt: string, cost: number) => ({
    greedy: 0,
    cands: [
      { type: 'dahai', pai: best, p: 0.7, v },
      { type: 'dahai', pai: alt, p: 0.3, v: v - cost },
    ],
  })
  ours.forEach((pai, i) => {
    ev({ type: 'tsumo', actor: US, pai: '?' })
    rs({
      type: 'dahai', actor: US, pai: bots[i], tsumogiri: false,
      meta: { values: vals(bots[i], base[i], pai === bots[i] ? 'S' : pai, pai === bots[i] ? 0.03 : 0.041) },
    })
    ev({ type: 'dahai', actor: US, pai, tsumogiri: false })
    if (i === 2) ev({ type: 'pon', actor: 0, target: 2, pai: 'P', consumed: ['P', 'P'] })
    if (i === 3) ev({ type: 'chi', actor: 0, target: 3, pai: '6s', consumed: ['7s', '8s'] })
    if (i === 5) {
      ev({ type: 'reach', actor: 3 })
      ev({ type: 'dahai', actor: 3, pai: '6p', tsumogiri: false })
      ev({ type: 'reach_accepted', actor: 3 })
    }
    if (i === 4) {
      ev({ type: 'dahai', actor: 0, pai: 'E', tsumogiri: false })
      rs({
        type: 'pon', actor: US, target: 0, pai: 'E', consumed: ['E', 'E'],
        meta: { values: { greedy: 0, cands: [{ type: 'pon', pai: 'E', consumed: ['E', 'E'], p: 0.6, v: 0.07 }, { type: 'none', p: 0.4, v: 0.052 }] } },
      })
      ev({ type: 'tsumo', actor: 2, pai: '?' })
    }
  })
  ev({ type: 'tsumo', actor: US, pai: '9p' })
  rs({
    type: 'dahai', actor: US, pai: '9p', tsumogiri: true,
    meta: {
      show: {
        title: 'Epsilon-Prism',
        items: [
          { label: 'Discard', type: 'dahai', pais: ['9p'], value: '62%', prob: 0.62 },
          { label: 'Discard', type: 'dahai', pais: ['5m'], value: '24%', prob: 0.24 },
          { label: 'Discard', type: 'dahai', pais: ['2m'], value: '9%', prob: 0.09 },
          { label: 'Discard', type: 'dahai', pais: ['E'], value: '3%', prob: 0.03 },
          { label: 'Riichi', type: 'reach', pais: ['9p'], value: '2%', prob: 0.02 },
        ],
      },
      values: {
        greedy: 0,
        cands: [
          { type: 'dahai', pai: '9p', p: 0.62, v: 0.031 },
          { type: 'dahai', pai: '5m', p: 0.24, v: 0.024 },
          { type: 'dahai', pai: '2m', p: 0.09, v: 0.009 },
          { type: 'dahai', pai: 'E', p: 0.03, v: -0.022 },
          { type: 'reach', pai: '9p', p: 0.02, v: -0.04 },
          { type: 'dahai', pai: '6s', p: 0.0, v: 0.018 },
        ],
      },
    },
  })
  notify.pushToast({ level: 'warn', title: 'Online API slow', body: 'Fell back to local inference' } as never)
  notify.pushToast({ level: 'success', title: 'Capture started' } as never)

  useGameStore.getState().setGame(game)
  useGameStore.getState().setView(view as never)
  useAnalysisStore.getState().set(analysis)
  useCaptureStore.getState().set({ state: 'running', kind: 'mitm', descriptor: '127.0.0.1:23410' })
  // The full default config, so every Settings tab renders off it.
  useConfigStore.getState().setConfig({
    ...mockConfig,
    general: { ...mockConfig.general, first_run_completed: true },
  } as unknown as AppConfig)
}
