import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { notify } from '@/lib/notify'
import { useConfigStore } from '@/stores/configStore'
import { TopBar } from '@/components/battle/TopBar'
import { Decision } from '@/components/battle/Decision'
import { HandRow } from '@/components/battle/HandRow'
import { CandidateTable } from '@/components/battle/CandidateTable'
import { Opponents } from '@/components/battle/Opponents'
import { Reading } from '@/components/battle/Reading'
import { Situation } from '@/components/battle/Situation'
import { Rating } from '@/components/battle/Rating'
import { Feed } from '@/components/battle/Feed'

const BOT_DISABLED_TOAST_ID = 'bot-disabled-warning'

// The Game page, terminal style: data only, laid out for a second screen.
//   main  — the AI's pick, the hand (AI% over, risk under each tile), every
//           option as a flow (AI% → shanten → acceptance → win → value → risk),
//           the rating, then this hand's log filling the rest of the column
//   rail  — opponents, then the standing
// Sections keep their height as the hand changes (the table reserves its
// rows), so nothing below them jumps from one decision to the next.
// The page is a size container: below 64rem the rail drops under the main
// column and everything scrolls as one, the hand's log last (the main column
// is `contents` there, so its sections are items of the page grid); the table
// sheds its acceptance tiles when its own column narrows.
export function GameDashboard() {
  const { t } = useTranslation()
  const botEnabled = useConfigStore((s) => s.config?.bot.enabled)

  // botEnabled is undefined while config is still loading — wait for a real value.
  useEffect(() => {
    if (botEnabled === false) {
      notify.warning(t('game.bot_disabled_title'), {
        id: BOT_DISABLED_TOAST_ID,
        description: t('game.bot_disabled_desc'),
        sticky: true,
      })
    } else if (botEnabled === true) {
      notify.dismiss(BOT_DISABLED_TOAST_ID)
    }
    return () => {
      notify.dismiss(BOT_DISABLED_TOAST_ID)
    }
  }, [botEnabled, t])

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="@container/page min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-1 gap-3 p-3 @5xl/page:h-full @5xl/page:grid-cols-[minmax(0,1fr)_minmax(22rem,30%)]">
          <div className="contents min-w-0 @5xl/page:flex @5xl/page:flex-col @5xl/page:gap-3 @5xl/page:overflow-y-auto">
            <Decision />
            <HandRow />
            <CandidateTable />
            <Rating />
            <Feed className="order-last min-h-56 flex-1 @5xl/page:order-none" />
          </div>
          <aside className="grid min-w-0 grid-cols-1 content-start gap-3 @3xl/page:grid-cols-2 @5xl/page:flex @5xl/page:min-h-0 @5xl/page:flex-col @5xl/page:overflow-y-auto">
            <Opponents />
            <Reading />
            <Situation />
          </aside>
        </div>
      </div>
    </div>
  )
}
