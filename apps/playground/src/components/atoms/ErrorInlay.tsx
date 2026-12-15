import { ExclamationTriangleIcon } from '@heroicons/react/20/solid'

import { cn } from '@/lib/utils'

export interface ErrorInlayProps {
  message: string
  className?: string
}

export function ErrorInlay({ message, className }: ErrorInlayProps) {
  return (
    <div
      role="alert"
      data-testid="widget-error-inlay"
      className={cn(
        'mt-3 flex items-start gap-2 rounded-xl border border-destructive/50 bg-card px-3 py-2 text-sm text-foreground shadow-sm',
        className,
      )}
    >
      <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold text-foreground">Widget JSON error</p>
        <p className="font-mono text-xs leading-5 text-muted-foreground">{message}</p>
      </div>
    </div>
  )
}
