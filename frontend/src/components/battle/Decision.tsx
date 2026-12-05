import { useTranslation } from 'react-i18next'
import { ActionMark } from './ActionMark'
import { Risk } from './bits'
import { Section, Tile } from './Tile'
import { useAnalysis, useDecision } from '@/lib/battle/useBattle'
import { useBotHoraScore } from '@/lib/botHoraScore'
import { tileIdx } from '@/lib/tileIdx'

/**
 * The AI's pick, as numbers: the action and its tiles, the probability, the
 * lead over the runner-up, and the pick's deal-in risk.
 */
export function Decision({ className }: { className?: string }) {
  const { t } = useTranslation()
  const d = useDecision()
  const a = useAnalysis()

  const r = d?.response
  const isHora = r?.type === 'hora'
  const score = useBotHoraScore(!!isHora, isHora ? r.actor : 0, isHora ? r.actor === r.target : false, r?._seq ?? 0)

  if (!d) {
    return (
      <Section title={t('battle.sec.decision')} className={className}>
        <p className="py-3 font-mono text-sm text-muted-foreground">{t('battle.waiting')}</p>
      </Section>
    )
  }

  const c = d.candidates
  const p1 = c[0]?.prob ?? null
  const p2 = c[1]?.prob ?? null
  const tiles = isHora && score ? [score.win_tile] : d.tiles
  const pick = d.kind === 'dahai' || d.kind === 'reach' ? tiles[0] : undefined
  const pickRisk = a && pick && tileIdx(pick) >= 0 ? a.mixed_risk[tileIdx(pick)] : null

  return (
    <Section title={t('battle.sec.decision')} className={className}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <ActionMark kind={d.kind} size="lg" />
          {tiles.length > 0 && <Tile tiles={tiles} size={d.kind === 'dahai' ? 'xl' : 'lg'} />}
        </div>

        <dl className="flex items-end gap-6 font-mono tabular-nums">
          {isHora && score ? (
            <>
              <Stat label={t('battle.col.value')}>
                <span className="text-4xl font-semibold">{score.points.toLocaleString()}</span>
              </Stat>
              <Stat label={t('battle.hanfu', { han: score.han, fu: score.fu })}>
                <span className="text-xl">{score.yakuman ? t('battle.limit.yakuman') : `${score.han}/${score.fu}`}</span>
              </Stat>
            </>
          ) : (
            <>
              <Stat label={t('battle.prob')}>
                <span className="text-5xl font-semibold leading-none text-ai">
                  {p1 == null ? '—' : Math.round(p1 * 100)}
                  <span className="text-xl text-muted-foreground">%</span>
                </span>
              </Stat>
              {p1 != null && p2 != null && (
                <Stat label={t('battle.lead_2nd')}>
                  <span className="text-2xl">+{Math.round((p1 - p2) * 100)}</span>
                </Stat>
              )}
              {pick && (
                <Stat label={t('battle.risk')}>
                  <Risk value={pickRisk} className="text-2xl" />
                </Stat>
              )}
            </>
          )}
        </dl>
      </div>
    </Section>
  )
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="font-sans text-[11px] leading-none text-muted-foreground">{label}</dt>
      <dd className="leading-none">{children}</dd>
    </div>
  )
}
