import { useTranslation } from 'react-i18next'
import { LayoutGrid } from 'lucide-react'
import { AutoplayChip } from './AutoplayChip'
import { Bar } from './bits'
import { BoardView } from './BoardView'
import { Tile } from './Tile'
import { OverlayToggle } from '@/components/OverlayToggle'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useGameStore } from '@/stores/gameStore'
import { liveWallSize, ourTurn, wallLeft } from '@/lib/battle/wall'
import { kyokuLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

function WallClock() {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)
  if (!game) return null
  const total = liveWallSize(game.num_players)
  const left = wallLeft(game)
  // The last quarter of the wall is where pushing gets expensive.
  const late = left / total <= 0.25
  return (
    <div className="flex min-w-[12rem] max-w-sm flex-1 items-center gap-2.5" title={t('battle.wall')}>
      <span className="text-muted-foreground" title={t('battle.turn')}>
        {t('battle.turn_n', { n: ourTurn(game) })}
      </span>
      <Bar value={(1 - left / total) * 100} className="flex-1" tone={late ? 'text-warn' : 'text-foreground/50'} />
      <span>
        <b className={cn('text-sm', late && 'text-warn')}>{left}</b>
        <span className="text-muted-foreground">/{total}</span>
      </span>
    </div>
  )
}

const Sep = () => <span className="h-4 w-px bg-border" aria-hidden />

export function TopBar() {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2 font-mono text-xs tabular-nums">
      <h1 className="font-sans text-lg font-bold">{game ? kyokuLabel(game.bakaze, game.kyoku) : t('nav.game')}</h1>

      {game && (
        <>
          <span title={t('battle.sticks')}>
            {t('battle.honba_n', { n: game.honba })} · {t('battle.kyotaku_n', { n: game.kyotaku })}
          </span>
          <Sep />
          {game.dora_markers.length > 0 && (
            <span className="flex items-center gap-1.5" title={t('tile.dora')}>
              <span className="text-muted-foreground">{t('tile.dora')}</span>
              <Tile tiles={game.dora_markers} size="xs" />
            </span>
          )}
          <Sep />
          <WallClock />
        </>
      )}

      <div className="ml-auto flex items-center gap-1.5">
        <AutoplayChip />
        <OverlayToggle />
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon-sm" title={t('battle.board')} aria-label={t('battle.board')}>
              <LayoutGrid className="size-4" />
            </Button>
          </SheetTrigger>
          <SheetContent
            side="right"
            className="p-4 pt-12 data-[side=right]:w-[min(92vw,calc(100vh-4rem))] data-[side=right]:sm:max-w-none"
          >
            <SheetTitle className="sr-only">{t('battle.board')}</SheetTitle>
            <div className="h-full min-h-0">
              <BoardView />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  )
}
