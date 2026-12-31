/**
 * ChromecastRemoteControl — tactile physical Chromecast / Google TV remote
 * silhouette built strictly with Arctic Frost / Mineral semantic tokens.
 *
 * Designed for Storybook interactive demos and `/proto/cast-library`:
 *  - Circular 4-way D-Pad ring (Up/Down/Left/Right) around a central OK/Select puck
 *  - Secondary utility deck (Back, Home/Library, Play/Pause, Stop)
 *  - Passive keyboard activity mirroring + clean fallback KeyboardEvent dispatch
 *    so clicking remote buttons drives real `useSpatialNavigation` and `normalizeClockKey`
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Home,
  Pause,
  Play,
  Square,
  Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { TEST_IDS } from '@/lib/testIds';

export type RemoteDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';
export type RemoteVariant = 'full' | 'compact';

export interface ChromecastRemoteControlProps {
  /** Surface scale: `full` for sidebars/simulators, `compact` for floating TV overlays. */
  readonly variant?: RemoteVariant;
  /** Optional focused target id/label displayed in the readout pill (`full` variant). */
  readonly focusedLabel?: string | null;
  /** Reflects whether the live timer is currently running (toggles Play/Pause glyph). */
  readonly isPlaying?: boolean;
  /** Override D-Pad direction handler; defaults to dispatching real KeyboardEvent on `document`. */
  readonly onDirection?: (direction: RemoteDirection) => void;
  /** Override OK/Select handler; defaults to dispatching `Enter` on `document`. */
  readonly onSelect?: () => void;
  /** Override Back handler; defaults to dispatching `Escape` on `document`. */
  readonly onBack?: () => void;
  /** Override Play/Pause handler; defaults to dispatching `MediaPlayPause` on `document`. */
  readonly onPlayPause?: () => void;
  /** Override Stop handler; defaults to dispatching `Escape` on `document`. */
  readonly onStop?: () => void;
  /** Optional Home / Library root button handler (rendered when provided). */
  readonly onHome?: () => void;
  /** Optional extra classes on the outer chassis. */
  readonly className?: string;
}

type ActiveKeyId =
  | RemoteDirection
  | 'Select'
  | 'Back'
  | 'Home'
  | 'PlayPause'
  | 'Stop'
  | null;

function dispatchDocumentKey(key: string) {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    }),
  );
}

export const ChromecastRemoteControl: React.FC<ChromecastRemoteControlProps> = ({
  variant = 'full',
  focusedLabel,
  isPlaying = false,
  onDirection,
  onSelect,
  onBack,
  onPlayPause,
  onStop,
  onHome,
  className,
}) => {
  const [activeKey, setActiveKey] = useState<ActiveKeyId>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const pulseKey = useCallback((id: ActiveKeyId) => {
    if (pulseTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(pulseTimerRef.current);
    }
    setActiveKey(id);
    if (typeof window !== 'undefined') {
      pulseTimerRef.current = window.setTimeout(() => {
        setActiveKey(null);
        pulseTimerRef.current = null;
      }, 150);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  // Mirror physical keyboard input so hardware navigation highlights the matching button.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight':
          pulseKey(e.key);
          break;
        case 'Enter':
          pulseKey('Select');
          break;
        case 'Escape':
        case 'GoBack':
        case 'BrowserBack':
          pulseKey('Back');
          break;
        case 'MediaPlayPause':
        case '/':
          pulseKey('PlayPause');
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [pulseKey]);

  const handleDirection = (dir: RemoteDirection) => {
    pulseKey(dir);
    if (onDirection) {
      onDirection(dir);
    } else {
      dispatchDocumentKey(dir);
    }
  };

  const handleSelect = () => {
    pulseKey('Select');
    if (onSelect) {
      onSelect();
    } else {
      dispatchDocumentKey('Enter');
    }
  };

  const handleBack = () => {
    pulseKey('Back');
    if (onBack) {
      onBack();
    } else {
      dispatchDocumentKey('Escape');
    }
  };

  const handlePlayPause = () => {
    pulseKey('PlayPause');
    if (onPlayPause) {
      onPlayPause();
    } else {
      dispatchDocumentKey('MediaPlayPause');
    }
  };

  const handleStop = () => {
    pulseKey('Stop');
    if (onStop) {
      onStop();
    } else {
      dispatchDocumentKey('Escape');
    }
  };

  const handleHome = () => {
    pulseKey('Home');
    onHome?.();
  };

  const isCompact = variant === 'compact';

  const dpadBtnClass = (key: ActiveKeyId) =>
    cn(
      'inline-flex cursor-pointer items-center justify-center rounded-full border transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      activeKey === key
        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
        : 'border-transparent bg-card/85 text-foreground hover:border-border hover:bg-card',
    );

  const actionBtnClass = (key: ActiveKeyId, destructive = false) =>
    cn(
      'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border font-medium transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      isCompact ? 'min-h-11 px-2.5 text-[11px]' : 'min-h-11 px-3 text-xs',
      activeKey === key
        ? destructive
          ? 'border-destructive bg-destructive text-destructive-foreground'
          : 'border-primary bg-primary text-primary-foreground'
        : 'border-border bg-muted/70 text-foreground hover:border-primary/50 hover:bg-muted',
    );

  return (
    <section
      aria-label="Chromecast remote controller"
      data-testid={TEST_IDS.CHROMECAST_REMOTE_CONTROL}
      className={cn(
        'select-none border border-border bg-card/95 text-card-foreground shadow-xl',
        isCompact
          ? 'flex w-[196px] flex-col items-center gap-3 rounded-2xl p-3.5'
          : 'flex flex-col items-center gap-4 rounded-[1.75rem] p-5',
        className,
      )}
    >
      {/* Top Bar */}
      <div className="flex w-full items-center justify-between gap-2">
        <span
          className={cn(
            'font-semibold tracking-tight text-foreground',
            isCompact ? 'text-xs' : 'text-sm',
          )}
        >
          Chromecast Remote
        </span>
        {!isCompact && (
          <span className="rounded-full border border-border bg-muted px-2 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
            {focusedLabel ?? 'idle'}
          </span>
        )}
      </div>

      {/* Circular D-Pad Ring + Center Select Puck */}
      <div
        role="group"
        aria-label="Directional pad"
        className={cn(
          'relative flex items-center justify-center rounded-full border border-border bg-muted/75 shadow-inner',
          isCompact ? 'h-36 w-36' : 'h-44 w-44',
        )}
      >
        <button
          type="button"
          aria-label="Remote Up"
          onClick={() => handleDirection('ArrowUp')}
          className={cn(
            dpadBtnClass('ArrowUp'),
            'absolute left-1/2 -translate-x-1/2',
            isCompact ? 'top-1.5 min-h-11 w-11' : 'top-2 h-11 w-14',
          )}
        >
          <ChevronUp className={isCompact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Remote Left"
          onClick={() => handleDirection('ArrowLeft')}
          className={cn(
            dpadBtnClass('ArrowLeft'),
            'absolute top-1/2 -translate-y-1/2',
            isCompact ? 'left-1.5 h-11 w-9' : 'left-2 h-14 w-11',
          )}
        >
          <ChevronLeft className={isCompact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Remote Select"
          onClick={handleSelect}
          className={cn(
            'relative z-10 inline-flex cursor-pointer items-center justify-center rounded-full border font-sans font-bold tracking-wide transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isCompact ? 'h-12 w-12 text-[11px]' : 'h-16 w-16 text-xs',
            activeKey === 'Select'
              ? 'border-primary bg-primary text-primary-foreground shadow-md'
              : 'border-primary/40 bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground',
          )}
        >
          <span>OK</span>
        </button>

        <button
          type="button"
          aria-label="Remote Right"
          onClick={() => handleDirection('ArrowRight')}
          className={cn(
            dpadBtnClass('ArrowRight'),
            'absolute top-1/2 -translate-y-1/2',
            isCompact ? 'right-1.5 h-11 w-9' : 'right-2 h-14 w-11',
          )}
        >
          <ChevronRight className={isCompact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Remote Down"
          onClick={() => handleDirection('ArrowDown')}
          className={cn(
            dpadBtnClass('ArrowDown'),
            'absolute left-1/2 -translate-x-1/2',
            isCompact ? 'bottom-1.5 min-h-11 w-11' : 'bottom-2 h-11 w-14',
          )}
        >
          <ChevronDown className={isCompact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </button>
      </div>

      {/* Hardware Deck: Back, Home / Library, Play/Pause, Stop */}
      <div className="grid w-full grid-cols-2 gap-2">
        <button
          type="button"
          aria-label="Remote Back"
          onClick={handleBack}
          className={actionBtnClass('Back')}
        >
          <Undo2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Back</span>
        </button>

        {onHome ? (
          <button
            type="button"
            aria-label="Remote Home"
            onClick={handleHome}
            className={actionBtnClass('Home')}
          >
            <Home className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Library</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={isPlaying ? 'Remote Pause' : 'Remote Play'}
            onClick={handlePlayPause}
            className={actionBtnClass('PlayPause')}
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
        )}

        {(onHome || onPlayPause || onStop) && (
          <>
            {onHome && (
              <button
                type="button"
                aria-label={isPlaying ? 'Remote Pause' : 'Remote Play'}
                onClick={handlePlayPause}
                className={actionBtnClass('PlayPause')}
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Remote Stop"
              onClick={handleStop}
              className={cn(actionBtnClass('Stop', true), !onHome && 'col-span-2')}
            >
              <Square className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Stop</span>
            </button>
          </>
        )}
      </div>

      {!isCompact && (
        <p className="w-full border-t border-border/70 pt-2.5 text-center font-mono text-[10px] tracking-wide text-muted-foreground">
          Arrows Move · Enter OK · Esc Back · / Play
        </p>
      )}
    </section>
  );
};
