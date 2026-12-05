import type { ShowItem } from '@/types'

// One visual identity per action: a colour and a short label, rendered by
// <ActionMark>. Colours are mid-tones so the same hex reads on both themes.

export type ActionKind =
  | 'dahai' | 'reach' | 'chi' | 'pon' | 'daiminkan' | 'kakan' | 'ankan'
  | 'tsumo' | 'ron' | 'ryukyoku' | 'kita' | 'none'

export type ActionStyle = {
  color: string
  /** Whether the action tints the decision card (discards and passes don't). */
  wash: boolean
  /** Short mark text (`battle.act.*`). */
  shortKey: string
  /** Full name for tooltips / screen readers. */
  labelKey: string
}

const NEUTRAL = '#8b8b95'
const KAN = '#a855f7'

export const ACTION_STYLE: Record<ActionKind, ActionStyle> = {
  dahai: { color: NEUTRAL, wash: false, shortKey: 'battle.act.dahai', labelKey: 'mahjong.dahai' },
  reach: { color: '#ea7a2e', wash: true, shortKey: 'battle.act.reach', labelKey: 'mahjong.reach' },
  chi: { color: '#22b866', wash: true, shortKey: 'battle.act.chi', labelKey: 'mahjong.chi' },
  pon: { color: '#3b8ef0', wash: true, shortKey: 'battle.act.pon', labelKey: 'mahjong.pon' },
  daiminkan: { color: KAN, wash: true, shortKey: 'battle.act.kan', labelKey: 'mahjong.daiminkan' },
  kakan: { color: KAN, wash: true, shortKey: 'battle.act.kan', labelKey: 'mahjong.kakan' },
  ankan: { color: KAN, wash: true, shortKey: 'battle.act.kan', labelKey: 'mahjong.ankan' },
  tsumo: { color: '#ec4899', wash: true, shortKey: 'battle.act.tsumo', labelKey: 'mahjong.tsumo' },
  ron: { color: '#e5484d', wash: true, shortKey: 'battle.act.ron', labelKey: 'mahjong.ron' },
  ryukyoku: { color: '#8b7fb0', wash: true, shortKey: 'battle.act.ryukyoku', labelKey: 'mahjong.ryukyoku' },
  kita: { color: '#d9579a', wash: true, shortKey: 'battle.act.kita', labelKey: 'mahjong.kita' },
  none: { color: NEUTRAL, wash: false, shortKey: 'battle.act.none', labelKey: 'mahjong.none' },
}

/** A bot's ranked option, normalised from `meta.show` rows. */
export type Candidate = {
  kind: ActionKind
  /** mjai tiles the option is about (the discard, the called set…). */
  tiles: string[]
  /** 0..1, or null when the bot gives no number. */
  prob: number | null
  /** The bot's own text, for rows we can't classify. */
  label: string
}

const LABEL_KIND: Record<string, ActionKind> = {
  discard: 'dahai', dahai: 'dahai',
  riichi: 'reach', reach: 'reach',
  chi: 'chi', pon: 'pon',
  kan: 'daiminkan', daiminkan: 'daiminkan', kakan: 'kakan', ankan: 'ankan',
  hora: 'ron', ron: 'ron', tsumo: 'tsumo',
  ryukyoku: 'ryukyoku', kita: 'kita',
  pass: 'none', none: 'none', skip: 'none',
}

function kindOf(it: ShowItem): ActionKind | null {
  const byType = it.type ? LABEL_KIND[it.type.toLowerCase()] : undefined
  if (byType) return byType
  const byLabel = it.label ? LABEL_KIND[it.label.trim().toLowerCase()] : undefined
  return byLabel ?? null
}

function probOf(it: ShowItem): number | null {
  if (typeof it.prob === 'number' && Number.isFinite(it.prob)) return it.prob
  const m = it.value ? /(-?\d+(?:\.\d+)?)\s*%/.exec(it.value) : null
  return m ? Number(m[1]) / 100 : null
}

/**
 * Show rows → candidates. `hora` is split into tsumo/ron by whether we're the
 * one to move (`selfTurn`): the show row carries no target.
 */
export function toCandidates(items: ShowItem[], selfTurn: boolean): Candidate[] {
  return items.map((it) => {
    let kind = kindOf(it) ?? 'dahai'
    if (kind === 'ron' && selfTurn) kind = 'tsumo'
    return {
      kind,
      tiles: it.pais ?? [],
      prob: probOf(it),
      label: it.label ?? '',
    }
  })
}

/** The action kind of a bot `type`, with hora resolved by actor/target. */
export function kindOfResponse(type: string, actor?: number, target?: number): ActionKind | null {
  if (type === 'hora') return actor === target ? 'tsumo' : 'ron'
  return (LABEL_KIND[type] as ActionKind | undefined) ?? null
}

/** "#aabbcc" → "rgba(…, a)"; undefined for anything else (CSS vars). */
export function hexAlpha(hex: string | null | undefined, alpha: number): string | undefined {
  if (!hex) return undefined
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return undefined
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${alpha})`
}
