// Deal-in risk (%) → colour. One ramp for every surface that paints risk (hand
// lens, candidate chips, per-opponent strips, overlay) so a colour means the
// same number everywhere.
//
// The curve is piecewise-linear, anchored to the thresholds that matter for
// defence: mixed_risk's decision-critical band sits in ~0..16%, so a plain
// linear 0..20 map left genuinely dangerous tiles (~13%) looking green and
// almost never reached red. The anchors line up with the engine's own risk
// table (src/analysis/data/risk.rs): suji ~2-5%, no-suji 3/7 ~9.5%, no-suji 5
// ~12.8%, with dora/late/ippatsu/multi-tenpai pushing 16%+.
const RISK_HUE_ANCHORS: ReadonlyArray<readonly [risk: number, hue: number]> = [
  [0, 225], // blue  — genbutsu / guaranteed safe
  [5, 130], // green — suji, low risk
  [10, 45], // amber — no-suji 3/7, moderate
  [16, 0], //  red   — no-suji 5 + dora, late, ippatsu, multi-tenpai
]

/** Upper end of the ramp; the legend runs 0..RISK_MAX. */
export const RISK_MAX = 16

export function riskHue(v: number): number {
  const a = RISK_HUE_ANCHORS
  if (v <= a[0][0]) return a[0][1]
  for (let i = 1; i < a.length; i++) {
    const [v0, h0] = a[i - 1]
    const [v1, h1] = a[i]
    if (v <= v1) return h0 + ((h1 - h0) * (v - v0)) / (v1 - v0)
  }
  return a[a.length - 1][1]
}

export type RiskColor = { ring: string; glow: string; chip: string; cell: string }

const NEUTRAL: RiskColor = {
  ring: 'hsl(0 0% 45%)',
  glow: 'hsl(0 0% 45% / 0)',
  chip: 'hsl(0 0% 32%)',
  cell: 'hsl(0 0% 28%)',
}

export function riskColor(value: number | null | undefined): RiskColor {
  if (value == null || Number.isNaN(value)) return NEUTRAL
  const h = riskHue(value)
  return {
    ring: `hsl(${h} 80% 55%)`,
    glow: `hsl(${h} 85% 55% / 0.35)`,
    // Dark enough that white text stays legible across the whole ramp.
    chip: `hsl(${h} 70% 38%)`,
    cell: `hsl(${h} 75% 50%)`,
  }
}

/** CSS gradient for the legend, sampled from the same anchors. */
export const RISK_GRADIENT = `linear-gradient(90deg, ${RISK_HUE_ANCHORS.map(
  ([v, h]) => `hsl(${h} 75% 50%) ${((v / RISK_MAX) * 100).toFixed(0)}%`,
).join(', ')})`

/** Risk is a percentage; one decimal reads as precision we don't have past 10. */
export function fmtRisk(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '—'
  return v >= 10 ? v.toFixed(0) : v.toFixed(1)
}
