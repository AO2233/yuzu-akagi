import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/components/ui/sonner'
import { useConfigStore } from '@/stores/configStore'
import { useGameStore } from '@/stores/gameStore'
import { TopBar } from '@/components/battle/TopBar'
import { DecisionCard } from '@/components/battle/DecisionCard'
import { HandLens } from '@/components/battle/HandLens'
import { ThreatPanel } from '@/components/battle/ThreatPanel'
import { StandingPanel } from '@/components/battle/StandingPanel'
import { isLateGame } from '@/lib/battle/scoring'
import { TrackPanel } from '@/components/battle/TrackPanel'
import { cn } from '@/lib/utils'

const BOT_DISABLED_TOAST_ID = 'bot-disabled-warning'

// The Game page: a fixed cockpit, read top-down —
//   the answer (decision)  |  the hand it's about (risk, ranks, flow)
//   who's dangerous        |  where we stand       |  how we've played this hand
// From the South round on, placement decides more than the hand does, so the
// standing panel moves forward and widens.
export function GameDashboard() {
  const { t } = useTranslation()
  const botEnabled = useConfigStore((s) => s.config?.bot.enabled)
  const late = useGameStore((s) => isLateGame(s.game?.bakaze))

  // botEnabled is undefined while config is still loading — wait for a real value.
  useEffect(() => {
    if (botEnabled === false) {
      toast.warning(t('game.bot_disabled_title'), {
        id: BOT_DISABLED_TOAST_ID,
        description: t('game.bot_disabled_desc'),
        duration: Infinity,
      })
    } else if (botEnabled === true) {
      toast.dismiss(BOT_DISABLED_TOAST_ID)
    }
    return () => {
      toast.dismiss(BOT_DISABLED_TOAST_ID)
    }
  }, [botEnabled, t])

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="flex-1 overflow-auto">
        <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-12">
          <DecisionCard className="lg:col-span-4" />
          <HandLens className="lg:col-span-8" />
          <ThreatPanel className={cn('lg:col-span-5', late && 'lg:order-1 lg:col-span-4')} />
          <StandingPanel className={cn('lg:col-span-4', late && 'lg:order-0 lg:col-span-5')} />
          <TrackPanel className="lg:order-2 lg:col-span-3" />
        </div>
      </div>
    </div>
  )
}
