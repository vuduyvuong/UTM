import * as React from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface FilterPopoverProps {
  activeCount?: number
  onReset?: () => void
  children: React.ReactNode
}

export function FilterPopover({ activeCount = 0, onReset, children }: FilterPopoverProps) {
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Bộ lọc nâng cao"
                  className="relative"
                >
                  <SlidersHorizontal />
                  {activeCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                      {activeCount}
                    </span>
                  )}
                </Button>
              }
            />
          }
        />
        <TooltipContent>Bộ lọc nâng cao</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 p-3">
        <div className="flex items-center justify-between border-b pb-2">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Bộ lọc nâng cao
          </span>
          {onReset && activeCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="cursor-pointer text-xs font-medium text-primary hover:underline"
            >
              Đặt lại
            </button>
          )}
        </div>
        <div className="flex flex-col gap-3 pt-1">{children}</div>
      </PopoverContent>
    </Popover>
  )
}
