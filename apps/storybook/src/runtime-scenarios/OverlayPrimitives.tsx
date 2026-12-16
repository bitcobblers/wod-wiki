/**
 * Lightweight accessible Dialog (native <dialog>) and Popover primitives
 * for progressive disclosure in the Runtime Scenario workbench.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface ScenarioDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  'data-testid'?: string;
}

export function ScenarioDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  'data-testid': testId,
}: ScenarioDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      data-testid={testId}
      className="m-auto w-[min(92vw,720px)] max-h-[82vh] rounded-xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X size={15} />
        </button>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label={`${title} content`}
        className="max-h-[calc(82vh-60px)] overflow-auto p-4 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {children}
      </div>
    </dialog>
  );
}

export interface ScenarioPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  widthClass?: string;
}

export function ScenarioPopover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'right',
  widthClass = 'w-64',
}: ScenarioPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={containerRef} className="relative inline-block">
      {trigger}
      {open && (
        <div
          className={`absolute z-30 mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} ${widthClass} rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-lg`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
