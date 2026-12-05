import { Hint } from '@/components/Hint'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import type { MsRange } from '@/types'

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label className="flex items-center gap-1.5">{label}{hint && <Hint text={hint} />}</Label>
      {children}
    </div>
  )
}

/** A `[min, max]` duration on one two-thumb slider: each decision draws a
 *  value between the two. `max` is the slider's usual reach; a hand-edited
 *  config beyond it widens the slider instead of being clamped. */
export function RangeField({
  label,
  hint,
  value,
  max,
  step,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  value: MsRange
  max: number
  step: number
  onChange: (v: MsRange) => void
  disabled?: boolean
}) {
  const [lo, hi] = value
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label className="flex items-center gap-1.5">{label}{hint && <Hint text={hint} />}</Label>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {lo === hi ? `${lo} ms` : `${lo} – ${hi} ms`}
        </span>
      </div>
      <Slider
        min={0}
        max={Math.max(max, hi)}
        step={step}
        value={[lo, hi]}
        onValueChange={(v) => onChange([v[0] ?? lo, v[1] ?? hi])}
        aria-label={label}
        disabled={disabled}
      />
    </div>
  )
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between">
      <Label className="flex items-center gap-1.5">{label}{hint && <Hint text={hint} />}</Label>
      <Switch checked={value} onCheckedChange={onChange} />
    </div>
  )
}
