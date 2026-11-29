import React, { createContext, useState } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { X } from 'lucide-react';
import { TEST_IDS } from '@/lib/testIds';

/**
 * Portal target for centered telemetry/status content in FocusedDialog's
 * header bar (between the workout title and right-side actions).
 */
export const FocusedDialogHeaderCenterContext = createContext<HTMLDivElement | null>(null);

export interface FocusedDialogProps {
  title?: string;
  ariaLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
  closeButtonClassName?: string;
  floatingClose?: boolean;
  variant?: 'default' | 'minimal';
  actions?: React.ReactNode;
  closeLabel?: string;
}

export const FocusedDialog: React.FC<FocusedDialogProps> = ({
  title,
  ariaLabel,
  onClose,
  children,
  closeButtonClassName,
  floatingClose = false,
  variant = 'default',
  actions,
  closeLabel,
}) => {
  const isMinimal = variant === 'minimal';
  const [headerCenterSlot, setHeaderCenterSlot] = useState<HTMLDivElement | null>(null);
  const isImpeccableLive =
    import.meta.env.DEV &&
    typeof document !== 'undefined' &&
    Boolean(document.querySelector('script[src*="/live.js?token="]'));

  const closeBtnClass =
    closeButtonClassName ??
    `rounded-pill border-0 transition-colors shadow-[rgba(0,0,0,0.06)_0px_1px_2px] ${isMinimal ? 'bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground' : 'bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground'} ${
      closeLabel ? 'flex h-11 min-w-[44px] items-center justify-center px-3 sm:px-4 text-sm font-medium hover:text-foreground' : 'flex h-11 min-w-[44px] items-center justify-center p-2'
    }`;

  const closeBtn = isImpeccableLive ? (
    <button
      type="button"
      onClick={onClose}
      aria-label={closeLabel ? undefined : 'Close'}
      title={closeLabel ?? 'Close'}
      data-testid={TEST_IDS.FOCUSED_DIALOG_CLOSE}
      className={closeBtnClass}
    >
      {closeLabel ?? <X className="h-5 w-5" aria-hidden="true" />}
    </button>
  ) : (
    <DialogClose
      aria-label={closeLabel ? undefined : 'Close'}
      title={closeLabel ?? 'Close'}
      data-testid={TEST_IDS.FOCUSED_DIALOG_CLOSE}
      className={closeBtnClass}
    >
      {closeLabel ?? <X className="h-5 w-5" aria-hidden="true" />}
    </DialogClose>
  );

  const shellClassName =
    'fixed inset-0 z-[100] m-0 w-full max-w-none h-dvh max-h-none p-0 gap-0 rounded-none border-0 shadow-none flex flex-col overflow-x-hidden bg-background text-foreground outline-none';

  const headerAndBody = (
    <>
      {floatingClose || (isMinimal && !title) ? (
        <>
          {title && (isImpeccableLive ? <h2 className="sr-only">{title}</h2> : <DialogTitle className="sr-only">{title}</DialogTitle>)}
          <div className="absolute top-4 right-4 z-[110] flex items-center gap-2">
            {actions}
            {closeBtn}
          </div>
        </>
      ) : title ? (
        <div className={`flex min-w-0 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6 py-3 sm:py-4 border-b border-border overflow-hidden ${isMinimal ? 'bg-muted/10' : 'bg-muted/30'} shrink-0`}>
          {isImpeccableLive ? (
            <h2 className={`min-w-0 flex-1 md:flex-initial truncate text-lg ${isMinimal ? 'font-black tracking-tight uppercase text-[11px] text-muted-foreground' : 'font-semibold'}`}>
              {title}
            </h2>
          ) : (
            <DialogTitle className={`min-w-0 flex-1 md:flex-initial truncate text-lg ${isMinimal ? 'font-black tracking-tight uppercase text-[11px] text-muted-foreground' : 'font-semibold'}`}>
              {title}
            </DialogTitle>
          )}
          <div
            ref={setHeaderCenterSlot}
            className="hidden md:flex flex-1 min-w-0 items-center justify-center px-2"
          />
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {actions}
            {closeBtn}
          </div>
        </div>
      ) : null}

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        <FocusedDialogHeaderCenterContext.Provider value={headerCenterSlot}>
          {children}
        </FocusedDialogHeaderCenterContext.Provider>
      </div>
    </>
  );

  if (isImpeccableLive) {
    return (
      <div
        role="dialog"
        aria-label={ariaLabel ?? title ?? 'Workout'}
        className={shellClassName}
      >
        {headerAndBody}
      </div>
    );
  }

  return (
    <Dialog
      open
      dismissible={false}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        initialFocus="content"
        aria-label={ariaLabel ?? title ?? 'Workout'}
        className={shellClassName}
      >
        {headerAndBody}
      </DialogContent>
    </Dialog>
  );
};
