/** Risk is a percentage; one decimal reads as precision we don't have past 10. */
export function fmtRisk(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '—'
  return v >= 10 ? v.toFixed(0) : v.toFixed(1)
}
