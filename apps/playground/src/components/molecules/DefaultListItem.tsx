import { cn } from '@/lib/utils';
import type { IListItem, ListItemContext } from './types';
import { ShortcutBadge } from '@/components/atoms/ShortcutBadge';

interface DefaultListItemProps<TPayload> {
  item: IListItem<TPayload>;
  ctx: ListItemContext;
  /** Optional explicit DOM id for the role="option" element (defaults to item.id). */
  optionId?: string;
}

export function DefaultListItem<TPayload>({ item, ctx, optionId }: DefaultListItemProps<TPayload>) {
  const primaryAction = ctx.actions.find(a => a.isPrimary);
  const secondaryActions = ctx.actions.filter(a => !a.isPrimary);
  const hasActions = Boolean(primaryAction) || secondaryActions.length > 0;

  const optionEl = (
    <div
      id={optionId ?? item.id}
      role="option"
      aria-selected={ctx.isSelected}
      className={cn(
        'flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer select-none',
        hasActions && 'min-w-0 flex-1',
        'text-sm transition-colors motion-reduce:transition-none',
        ctx.isActive || ctx.isSelected
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-muted text-foreground',
        item.isDisabled && 'opacity-40 pointer-events-none',
        item.depth && item.depth > 0 ? `pl-${Math.min(item.depth * 4 + 3, 16)}` : '',
      )}
      onClick={item.isDisabled ? undefined : ctx.onSelect}
    >
      {/* Leading icon */}
      {item.icon && (
        <span className="shrink-0 text-muted-foreground w-4 h-4 flex items-center justify-center">
          {item.icon}
        </span>
      )}

      {/* Label + subtitle */}
      <span className="flex flex-col min-w-0 flex-1">
        <span className="truncate font-medium leading-tight">{item.label}</span>
        {item.subtitle && (
          <span className="truncate text-xs text-muted-foreground leading-tight mt-0.5">
            {item.subtitle}
          </span>
        )}
      </span>

      {/* Badge */}
      {item.badge !== undefined && (
        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
          {item.badge}
        </span>
      )}

      {/* Shortcut */}
      {item.shortcut && item.shortcut.length > 0 && (
        <ShortcutBadge tokens={item.shortcut} />
      )}
    </div>
  );

  if (!hasActions) {
    return optionEl;
  }

  return (
    <div className="flex items-center gap-1">
      {optionEl}

      {/* Secondary actions (non-nested siblings outside role="option") */}
      {secondaryActions.length > 0 && (
        <span className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity">
          {secondaryActions.map(action => (
            <button
              key={action.id}
              type="button"
              title={action.label}
              aria-label={action.label}
              className="rounded p-1 hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={e => {
                e.stopPropagation();
                ctx.executeAction(action.action);
              }}
            >
              {action.icon ?? action.label}
            </button>
          ))}
        </span>
      )}

      {/* Primary action button (non-nested sibling outside role="option") */}
      {primaryAction && (
        <button
          type="button"
          title={primaryAction.label}
          className="shrink-0 rounded px-2 py-1 text-xs bg-primary text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={e => {
            e.stopPropagation();
            ctx.executeAction(primaryAction.action);
          }}
        >
          {primaryAction.icon ?? primaryAction.label}
        </button>
      )}
    </div>
  );
}
