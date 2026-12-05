import type { Cause } from '@/lib/battle/trace'

/** Stroke per cause; colour is backed by width / dash (never colour alone). */
export const CAUSE_STYLE: Record<Cause, { stroke: string; width: number; dash?: string; swatch: string; text: string }> = {
  choice: { stroke: 'stroke-cause-choice', width: 2.75, swatch: 'bg-cause-choice', text: 'text-cause-choice' },
  others: { stroke: 'stroke-cause-others', width: 2, swatch: 'bg-cause-others', text: 'text-cause-others' },
  draw: { stroke: 'stroke-cause-draw', width: 2, swatch: 'bg-cause-draw', text: 'text-cause-draw' },
  play: { stroke: 'stroke-muted-foreground/70', width: 1.5, swatch: 'bg-muted-foreground/70', text: 'text-muted-foreground' },
  settle: { stroke: 'stroke-muted-foreground', width: 1.5, dash: '3 3', swatch: 'bg-muted-foreground', text: 'text-muted-foreground' },
}
