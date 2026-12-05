import { useTranslation } from 'react-i18next'
import { LayoutGrid, Sparkles } from 'lucide-react'
import { AutoplayChip } from './AutoplayChip'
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
  const used = 1 - left / total
  // The last quarter of the wall is where pushing gets expensive.
  const late = left / total <= 0.25
  return (
    <div className="flex min-w-[14rem] max-w-md flex-1 items-center gap-2.5" title={t('battle.wall')}>
      <span className="font-mono text-xs tabular-nums text-muted-foreground" title={t('battle.turn')}>
        {t('battle.turn_n', { n: ourTurn(game) })}
      </span>
      <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500', late ? 'bg-amber-500' : 'bg-sky-500')}
          style={{ width: `${used * 100}%` }}
        />
        <span className="absolute inset-y-0 left-3/4 w-px bg-background" />
      </span>
      <span className="font-mono text-xs tabular-nums">
        <b className={cn('text-sm', late && 'text-amber-600 dark:text-amber-400')}>{left}</b>
        <span className="text-muted-foreground">/{total}</span>
      </span>
    </div>
  )
}

export function TopBar() {
  const { t } = useTranslation()
  const game = useGameStore((s) => s.game)

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-5 py-2.5">
      <h1 className="text-xl font-bold tracking-tight">{game ? kyokuLabel(game.bakaze, game.kyoku) : t('nav.game')}</h1>

      {game && (
        <>
          <div className="flex items-center gap-3 rounded-full border border-border px-3 py-1" title={t('battle.sticks')}>
            <span className="flex items-center gap-1">
              <img src="/100_mini.svg" alt={t('battle.honba')} className="h-5" />
              <span className="font-mono text-sm">{game.honba}</span>
            </span>
            <span className="flex items-center gap-1">
              <img src="/1000_mini.svg" alt={t('battle.kyotaku')} className="h-5" />
              <span className="font-mono text-sm">{game.kyotaku}</span>
            </span>
          </div>
          {game.dora_markers.length > 0 && (
            <div className="flex items-center gap-1.5" title={t('tile.dora')}>
              <Sparkles className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
              <Tile tiles={game.dora_markers} size="sm" />
            </div>
          )}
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
