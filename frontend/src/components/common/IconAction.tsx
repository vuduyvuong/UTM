import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface IconActionProps {
  label: string
  onClick?: () => void
  disabled?: boolean
  variant?: 'ghost' | 'outline' | 'secondary' | 'destructive' | 'default'
  className?: string
  children: React.ReactNode
}

export function IconAction({
  label,
  onClick,
  disabled,
  variant = 'ghost',
  className,
  children,
}: IconActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant={variant}
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
