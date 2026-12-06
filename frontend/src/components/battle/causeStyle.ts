import type { Cause } from '@/lib/battle/trace'

/** Stroke per cause; colour is backed by width / dash (never colour alone). */
/** `color`: the stroke as a CSS value, for recharts. */
export const CAUSE_STYLE: Record<Cause, { stroke: string; color: string; width: number; dash?: string; swatch: string; text: string }> = {
  choice: { stroke: 'stroke-cause-choice', color: 'var(--color-cause-choice)', width: 2.75, swatch: 'bg-cause-choice', text: 'text-cause-choice' },
  others: { stroke: 'stroke-cause-others', color: 'var(--color-cause-others)', width: 2, swatch: 'bg-cause-others', text: 'text-cause-others' },
  draw: { stroke: 'stroke-cause-draw', color: 'var(--color-cause-draw)', width: 2, swatch: 'bg-cause-draw', text: 'text-cause-draw' },
  play: { stroke: 'stroke-muted-foreground/70', color: 'color-mix(in oklab, var(--color-muted-foreground) 70%, transparent)', width: 1.5, swatch: 'bg-muted-foreground/70', text: 'text-muted-foreground' },
  settle: { stroke: 'stroke-muted-foreground', color: 'var(--color-muted-foreground)', width: 1.5, dash: '3 3', swatch: 'bg-muted-foreground', text: 'text-muted-foreground' },
}
