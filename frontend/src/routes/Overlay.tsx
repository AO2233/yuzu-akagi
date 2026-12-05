import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bot, X } from 'lucide-react'
import { ActionMark } from '@/components/battle/ActionMark'
import { AI_BLUE, CandidateBars } from '@/components/battle/DecisionCard'
import { Mahgen } from '@/components/Mahgen'
import { ACTION_STYLE, hexAlpha } from '@/lib/battle/actions'
import { decisionFrom, type Decision } from '@/lib/battle/useBattle'
import { mjaiToMahgen } from '@/lib/tileIdx'
import { invoke, listen } from '@/lib/tauri'
import type { AnalysisResult, AppConfig, BotResponse, OverlayConfig } from '@/types'

// The always-on-top overlay window's entire UI: the Game page's decision card,
// pared down. Mounted by main.tsx instead of the router when the window label
// is `overlay` — no sidebar, no route tree, and deliberately no
// `useTauriBridge`: this window wants two events, not the whole app's state.
//
// The window is transparent; the rounded card is the only thing drawn.
// Everything inside it is `pointer-events: none` so a mousedown anywhere lands
// on the drag region and moves the window — except the close button.

// Only used if `get_config` fails — a blank overlay would be worse than a
// default-looking one. Mirrors `OverlayConfig::default()`.
const FALLBACK: OverlayConfig = {
  enabled: true,
  top_n: 3,
  opacity: 0.95,
  always_on_top: true,
}

let seq = 0

/** `preview` seeds the card (dev mock only); live events replace it. */
export function Overlay({ preview }: { preview?: { decision: Decision | null; analysis: AnalysisResult | null } } = {}) {
  const { t } = useTranslation()
  const [decision, setDecision] = useState<Decision | null>(preview?.decision ?? null)
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(preview?.analysis ?? null)
  const [cfg, setCfg] = useState<OverlayConfig>(FALLBACK)
  // The lead tile sizes off this row's height (`overlay-show` kind).
  const leadRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unlistens: Array<() => void> = []
    let cancelled = false

    // The window is opened by the backend, so config is already on disk;
    // `overlay-config` keeps us in step with later edits in Settings.
    invoke<AppConfig>('get_config')
      .then((c) => {
        if (!cancelled) setCfg(c.overlay)
      })
      .catch(() => {})

    listen<BotResponse>('bot-response', (r) => {
      const d = decisionFrom({ ...r, _seq: ++seq })
      // Responses that aren't a decision (e.g. a bare `none`) must not wipe
      // the last real suggestion off the screen.
      if (d) setDecision(d)
    }).then((u) => unlistens.push(u))
    listen<AnalysisResult>('analysis-result', (a) => setAnalysis(a)).then((u) => unlistens.push(u))
    listen<OverlayConfig>('overlay-config', (c) => setCfg(c)).then((u) => unlistens.push(u))

    return () => {
      cancelled = true
      unlistens.forEach((u) => u())
    }
  }, [])

  // Closing the overlay persists `enabled = false`, so it stays closed across
  // restarts. Settings (or the Game page toggle) is the way back.
  const close = () => {
    void invoke('set_overlay_enabled', { enabled: false }).catch(() => {})
  }

  const st = decision ? ACTION_STYLE[decision.kind] : null
  const tint = st?.wash ? st.color : AI_BLUE
  const lead = decision?.candidates[0]
  const rest = decision ? decision.candidates.slice(1, Math.max(1, cfg.top_n)) : []

  return (
    <div data-tauri-drag-region className="h-screen w-screen cursor-grab select-none overflow-hidden p-1 active:cursor-grabbing">
      <div
        data-tauri-drag-region
        className="relative flex h-full w-full flex-col gap-2 overflow-hidden rounded-xl border bg-background p-2.5 shadow-lg [&_*]:pointer-events-none"
        style={{
          opacity: cfg.opacity,
          borderColor: hexAlpha(tint, 0.4),
          backgroundImage: `linear-gradient(180deg, ${hexAlpha(tint, 0.18)} 0%, transparent 70%)`,
        }}
      >
        <button
          type="button"
          onClick={close}
          aria-label={t('overlay.close')}
          title={t('overlay.close')}
          className="absolute right-1.5 top-1.5 z-10 cursor-pointer text-muted-foreground hover:text-foreground"
          style={{ pointerEvents: 'auto' }}
        >
          <X className="size-3.5" />
        </button>

        {!decision ? (
          <div data-tauri-drag-region className="flex flex-1 items-center justify-center">
            <Bot className="size-8 text-muted-foreground/30" aria-label={t('overlay.empty')} />
          </div>
        ) : (
          <>
            <div ref={leadRef} data-tauri-drag-region className="flex min-h-0 flex-1 items-center gap-3">
              {decision.kind !== 'dahai' && <ActionMark kind={decision.kind} size="lg" />}
              {decision.tiles.length > 0 && (
                <Mahgen seq={mjaiToMahgen(decision.tiles)} kind="overlay-show" containerRef={leadRef} />
              )}
              {lead?.prob != null && (
                <span className="ml-auto pr-3 font-mono text-3xl font-semibold tabular-nums">
                  {Math.round(lead.prob * 100)}
                  <span className="text-base text-muted-foreground">%</span>
                </span>
              )}
            </div>
            {rest.length > 0 && <CandidateBars candidates={rest} analysis={analysis} limit={rest.length} highlightFirst={false} />}
          </>
        )}
      </div>
    </div>
  )
}
