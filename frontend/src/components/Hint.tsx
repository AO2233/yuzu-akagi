import { Info } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

/** Help text, kept out of the layout: an (i) that shows it on hover. */
export function Hint({ text }: { text: string }) {
  return (
    <TooltipProvider>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help text-muted-foreground/60 hover:text-foreground" aria-label={text}>
            <Info className="h-3.5 w-3.5" />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs whitespace-normal">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
