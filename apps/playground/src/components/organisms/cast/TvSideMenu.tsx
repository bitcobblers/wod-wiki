/**
 * TvSideMenu — 10-foot Chromecast side drawer & top-right trigger button.
 *
 * Accessible from every TV screen (Library, Notebook, Preview, Idle, Ready,
 * Active, Review) via D-pad focus on `<TvMenuButton />` or the remote Menu key.
 *
 * Provides:
 *   - Back to Library (Top): escapes any stuck/unavailable route immediately
 *   - Appearance toggle: Light (Mineral) / Dark (Arctic Frost)
 *   - Control mode toggle: Navigation / USB Keypad
 *   - Key check dialog launcher
 *   - Exit & Disconnect: notifies the connected sender and stops the receiver
 */

import React from 'react';
import {
    Home,
    Keyboard,
    LogOut,
    Menu,
    Moon,
    SlidersHorizontal,
    Sun,
    X,
} from 'lucide-react';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import type { CastReceiverTheme } from '@/services/cast/rpc/RpcMessages';
import type { ClockKeyMode } from '@/clock/clockCommands';

export interface TvMenuButtonProps {
    onOpen: () => void;
    getFocusProps?: (id: string) => FocusProps;
    className?: string;
}

export const TvMenuButton: React.FC<TvMenuButtonProps> = ({
    onOpen,
    getFocusProps,
    className,
}) => (
    <button
        type="button"
        {...(getFocusProps ? getFocusProps('tv-menu-toggle') : {})}
        onClick={onOpen}
        aria-label="TV settings menu"
        title="TV menu (Menu / M)"
        className={
            className ??
            'tv-focusable inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/60'
        }
    >
        <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Menu</span>
    </button>
);

export interface TvSideMenuProps {
    open: boolean;
    theme: CastReceiverTheme;
    controlMode: ClockKeyMode;
    canReturnHome: boolean;
    onClose: () => void;
    onBackToLibrary: () => void;
    onToggleTheme: () => void;
    onToggleControlMode: () => void;
    onOpenKeyCheck: () => void;
    onDisconnect: () => void;
    getFocusProps?: (id: string) => FocusProps;
}

export const TvSideMenu: React.FC<TvSideMenuProps> = ({
    open,
    theme,
    controlMode,
    canReturnHome,
    onClose,
    onBackToLibrary,
    onToggleTheme,
    onToggleControlMode,
    onOpenKeyCheck,
    onDisconnect,
    getFocusProps,
}) => {
    if (!open) return null;

    const focus = (id: string) => (getFocusProps ? getFocusProps(id) : {});
    const isDark = theme === 'dark';

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="TV settings menu"
            data-tv-focus-scope="true"
            className="fixed inset-0 z-[90] flex justify-end bg-background/75"
        >
            <div className="flex h-full w-full max-w-md flex-col justify-between border-l border-border bg-card p-8 text-foreground shadow-2xl">
                <div className="flex flex-col gap-5">
                    <div className="flex items-center justify-between border-b border-border pb-4">
                        <div className="flex items-center gap-2.5">
                            <SlidersHorizontal className="h-5 w-5 text-primary" aria-hidden="true" />
                            <h2 className="text-xl font-bold tracking-tight text-foreground">
                                TV Menu
                            </h2>
                        </div>
                        <button
                            type="button"
                            {...focus('tv-menu-close')}
                            onClick={onClose}
                            aria-label="Close TV menu"
                            className="tv-focusable inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                        >
                            <X className="h-5 w-5" aria-hidden="true" />
                        </button>
                    </div>

                    <div className="flex flex-col gap-3">
                        <button
                            type="button"
                            {...focus('tv-menu-home')}
                            onClick={onBackToLibrary}
                            className="tv-focusable flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3.5 text-left transition-colors hover:border-primary/60"
                        >
                            <span className="flex items-center gap-3">
                                <Home className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                <span className="flex flex-col">
                                    <span className="text-base font-semibold text-foreground">
                                        Back to Library
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {canReturnHome
                                            ? 'Return to top-level notebooks'
                                            : 'Reset view to library home'}
                                    </span>
                                </span>
                            </span>
                        </button>

                        <button
                            type="button"
                            {...focus('tv-menu-theme')}
                            onClick={onToggleTheme}
                            className="tv-focusable flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3.5 text-left transition-colors hover:border-primary/60"
                        >
                            <span className="flex items-center gap-3">
                                {isDark ? (
                                    <Moon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                ) : (
                                    <Sun className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                )}
                                <span className="flex flex-col">
                                    <span className="text-base font-semibold text-foreground">
                                        Appearance
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        Switch to {isDark ? 'Light' : 'Dark'} mode
                                    </span>
                                </span>
                            </span>
                            <span className="rounded-full bg-primary/15 px-3 py-1 font-mono text-xs font-semibold text-primary">
                                {isDark ? 'Dark' : 'Light'}
                            </span>
                        </button>

                        <button
                            type="button"
                            {...focus('tv-menu-control-mode')}
                            onClick={onToggleControlMode}
                            className="tv-focusable flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3.5 text-left transition-colors hover:border-primary/60"
                        >
                            <span className="flex items-center gap-3">
                                <Keyboard className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                <span className="flex flex-col">
                                    <span className="text-base font-semibold text-foreground">
                                        Remote Mode
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        Toggle Navigation / USB Keypad
                                    </span>
                                </span>
                            </span>
                            <span className="rounded-full bg-muted px-3 py-1 font-mono text-xs font-semibold text-foreground">
                                {controlMode === 'keypad' ? 'Keypad' : 'Nav'}
                            </span>
                        </button>

                        <button
                            type="button"
                            {...focus('tv-menu-key-check')}
                            onClick={onOpenKeyCheck}
                            className="tv-focusable flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3.5 text-left transition-colors hover:border-primary/60"
                        >
                            <span className="flex items-center gap-3">
                                <SlidersHorizontal className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="flex flex-col">
                                    <span className="text-base font-semibold text-foreground">
                                        Key Check
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        Inspect TV remote &amp; keypad buttons
                                    </span>
                                </span>
                            </span>
                        </button>
                    </div>
                </div>

                <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <button
                        type="button"
                        {...focus('tv-menu-disconnect')}
                        onClick={onDisconnect}
                        className="tv-focusable flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl border border-destructive/40 bg-destructive/15 px-4 py-3.5 text-left transition-colors hover:border-destructive"
                    >
                        <span className="flex items-center gap-3">
                            <LogOut className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
                            <span className="flex flex-col">
                                <span className="text-base font-semibold text-destructive">
                                    Exit &amp; Disconnect
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    End casting on the connected device
                                </span>
                            </span>
                        </span>
                    </button>

                    <p className="text-center font-mono text-xs text-muted-foreground">
                        D-Pad Move · Select Activate · Back Close
                    </p>
                </div>
            </div>
        </div>
    );
};
