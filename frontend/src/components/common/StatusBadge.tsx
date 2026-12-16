import { Badge } from '@/components/ui/badge'
import { cn } from 'cn'

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

const TONE_CLASSES: Record<Tone, string> = {
  success: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  danger: 'border-destructive/25 bg-destructive/10 text-destructive',
  info: 'border-primary/25 bg-primary/10 text-primary',
  neutral: 'border-border bg-muted text-muted-foreground',
}

export function toneForStatus(status?: string | null): Tone {
  switch (status) {
    case 'APPROVED':
    case 'VERIFIED':
    case 'DELIVERED':
    case 'ACTIVE':
      return 'success'
    case 'PENDING':
    case 'RESTRICTED':
    case 'MOCK_DELIVERED':
      return 'warning'
    case 'REJECTED':
    case 'REVOKED':
    case 'FAILED':
    case 'NFZ':
    case 'TFR_UVR':
      return 'danger'
    case 'COMPLETED':
    case 'STATIC':
      return 'info'
    default:
      return 'neutral'
  }
}

export function StatusBadge({
  status,
  label,
  tone,
  className,
}: {
  status?: string | null
  label: string
  tone?: Tone
  className?: string
}) {
  const resolvedTone = tone ?? toneForStatus(status)
  return (
    <Badge
      variant="outline"
      className={cn('font-medium', TONE_CLASSES[resolvedTone], className)}
    >
      {label}
    </Badge>
  )
}
