import { useTranslation } from 'react-i18next'
import { Section } from './Tile'
import { useRatingStore } from '@/stores/ratingStore'
import { fmtRp } from '@/lib/battle/values'
import type { HandRating } from '@/lib/battle/rating'
import { kyokuLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Every decision's best value across the game, one hand after another. */
function Trend({ hands }: { hands: HandRating[] }) {
  const pts = hands.flatMap((h, hi) => h.points.map((p) => ({ v: p.v, hand: hi })))
  if (pts.length < 2) return null
  const W = 300
  const H = 56
  const lo = Math.min(-0.1, ...pts.map((p) => p.v))
  const hi = Math.max(0.1, ...pts.map((p) => p.v))
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')
  // A tick where each hand starts.
  const starts = pts.map((p, i) => (i > 0 && p.hand !== pts[i - 1].hand ? i : -1)).filter((i) => i > 0)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-14 w-full" aria-hidden>
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {starts.map((i) => (
        <line key={i} x1={x(i)} x2={x(i)} y1={0} y2={H} className="stroke-border" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      ))}
      <polyline points={line} fill="none" className="stroke-ai" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * Our play from Epsilon's values: expected rank points now and how this hand
 * moved them, the trend over the game, and what moves away from the AI cost
 * this hand and over the game.
 */
export function Rating({ className }: { className?: string }) {
  const { t } = useTranslation()
  const hands = useRatingStore((s) => s.hands)
  const cur = hands[hands.length - 1]
  const any = hands.some((h) => h.points.length > 0)

  if (!any) {
    return (
      <Section title={t('battle.rating.title')} className={className}>
        <p className="font-mono text-xs text-muted-foreground">{t('battle.rating.none')}</p>
      </Section>
    )
  }

  const now = cur?.points[cur.points.length - 1]?.v ?? null
  const first = cur?.points[0]?.v ?? null
  const delta = now != null && first != null ? now - first : null

  const sum = (f: (h: HandRating) => number) => hands.reduce((a, h) => a + f(h), 0)
  const game = {
    loss: sum((h) => h.loss),
    dev: sum((h) => h.deviations),
    dec: sum((h) => h.decisions),
  }
  const hand = cur ? { loss: cur.loss, dev: cur.deviations, dec: cur.decisions } : null

  const meta = cur && <span>{kyokuLabel(cur.bakaze, cur.kyoku)}</span>

  const th = 'px-1.5 pb-1 text-[10px] font-normal text-muted-foreground'
  const td = 'border-t border-border px-1.5 py-1'
  const row = (label: string, r: { loss: number; dev: number; dec: number } | null) => (
    <tr>
      <th scope="row" className={cn(td, 'text-left font-sans font-normal text-muted-foreground')}>{label}</th>
      <td className={cn(td, 'text-right', r && r.loss > 0 && 'text-warn')}>{r ? `−${r.loss.toFixed(3)}` : '—'}</td>
      <td className={cn(td, 'text-right')}>{r ? `${r.dev}` : '—'}</td>
      <td className={cn(td, 'text-right')}>{r && r.dec > 0 ? `${Math.round(((r.dec - r.dev) / r.dec) * 100)}%` : '—'}</td>
    </tr>
  )

  return (
    <Section title={t('battle.rating.title')} meta={meta} className={className}>
      <div className="flex items-end gap-5 font-mono tabular-nums">
        <div className="flex flex-col gap-1" title={t('battle.rating.rp_hint')}>
          <span className="text-[10px] leading-none text-muted-foreground">{t('battle.rating.rp')}</span>
          <span className={cn('text-2xl font-semibold leading-none', now != null && now < 0 ? 'text-bad' : 'text-ai')}>{fmtRp(now)}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] leading-none text-muted-foreground">{t('battle.rating.delta')}</span>
          <span className={cn('text-base leading-none', delta != null && (delta > 0 ? 'text-good' : delta < 0 ? 'text-bad' : ''))}>
            {fmtRp(delta)}
          </span>
        </div>
      </div>

      <div className="mt-2">
        <Trend hands={hands} />
      </div>

      <table className="mt-1 w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
        <thead>
          <tr>
            <th className={th} />
            <th className={cn(th, 'text-right')} title={t('battle.rating.loss_hint')}>{t('battle.rating.loss')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.rating.dev')}</th>
            <th className={cn(th, 'text-right')}>{t('battle.rating.agree')}</th>
          </tr>
        </thead>
        <tbody>
          {row(t('battle.rating.hand'), hand)}
          {row(t('battle.rating.game'), game)}
        </tbody>
      </table>
    </Section>
  )
}
