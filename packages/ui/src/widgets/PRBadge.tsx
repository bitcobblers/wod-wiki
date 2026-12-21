import { Trophy } from 'lucide-react';
import { cn } from '../utils/cn';

export interface PRBadgeProps {
  isPR?: boolean;
  label?: string;
  improvement?: number;
  unit?: string;
  className?: string;
}

export function PRBadge({
  isPR = true,
  label,
  improvement,
  unit,
  className,
}: PRBadgeProps) {
  if (!isPR) return null;

  const formattedDelta =
    improvement !== undefined
      ? `${improvement > 0 ? '+' : ''}${improvement}${unit ? ` ${unit}` : ''}`
      : null;

  return (
    <span
      data-testid="pr-badge"
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-bold bg-warning/15 text-warning border border-warning/40 shadow-xs',
        className,
      )}
    >
      <Trophy size={13} className="text-warning shrink-0" aria-hidden="true" />
      <span>PR!</span>
      {label && <span className="font-medium text-foreground">{label}</span>}
      {formattedDelta && (
        <span className="font-mono text-xs tabular-nums text-warning font-semibold">
          ({formattedDelta})
        </span>
      )}
    </span>
  );
}
