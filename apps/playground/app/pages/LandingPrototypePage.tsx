import type React from 'react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Moon, Sun } from 'lucide-react';
import { Switch, SwitchThumb } from '@bitcobblers/wod-wiki-ui/primitives';
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { useTheme } from '@/contexts/ThemeProvider';
import { ROUTE_PATTERNS } from '../lib/routes';
import { LandingShowcase } from './landing-proto/LandingShowcase';

export interface LandingPrototypePageProps {
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
}

export function LandingPrototypePage({ editorSlot }: LandingPrototypePageProps = {}) {
  const { theme, setTheme } = useTheme();

  const isDarkMode = useMemo(() => {
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }, [theme]);

  return (
    <div className="min-h-dvh overflow-x-clip bg-background text-foreground pb-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pt-4 sm:px-6 lg:px-8 lg:pt-5">
        {/* Compact Header */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={ROUTE_PATTERNS.home}
              className="inline-flex items-center gap-2 rounded-lg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <img
                src={`${import.meta.env.BASE_URL}favicon.svg`}
                alt=""
                className="size-7 sm:size-8 shrink-0 rounded-lg"
              />
              <span className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                WOD<span className="font-mono font-medium text-primary">.wiki</span>
              </span>
            </Link>
            <p className="hidden md:block truncate border-l border-border pl-3 text-sm text-muted-foreground">
              Write workouts as Markdown. Run them on a clock. Analyze what actually happened.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
              <Sun className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <Switch
                checked={isDarkMode}
                onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
                aria-label="Toggle dark mode"
              >
                <SwitchThumb />
              </Switch>
              <Moon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </div>

            <Link
              to={ROUTE_PATTERNS.journal}
              className="inline-flex min-h-9 sm:min-h-10 items-center gap-1 rounded-full border border-border bg-card px-3 sm:px-3.5 py-1 text-xs font-semibold text-foreground no-underline transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>Open App</span>
              <ArrowUpRight className="size-3.5 text-primary" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <p className="text-xs text-muted-foreground md:hidden leading-snug">
          Write workouts as Markdown. Run them on a clock. Analyze what actually happened.
        </p>

        <LandingShowcase
          showWalkthrough={true}
          theme={isDarkMode ? 'dark' : 'vs'}
          editorSlot={editorSlot}
        />
      </div>
    </div>
  );
}

export default LandingPrototypePage;
