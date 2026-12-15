import type { Preview } from '@storybook/react-vite';
import { useEffect } from 'react';
import { WodOverlayHost } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  StoryDomainStateProvider,
  isDomainStatePresetName,
  type StoryDomainStateSpec,
} from '../src/testing/domainStates';
import { CompareLayout } from '../src/testing/workbench';
import '../src/index.css';

type CompareMode = 'single' | 'theme-split' | 'viewport-split';

const WOD_VIEWPORTS = {
  mobilePortrait: {
    name: 'Phone Portrait (375×812)',
    styles: { width: '375px', height: '812px' },
    type: 'mobile' as const,
  },
  mobileLandscape: {
    name: 'Phone Landscape (812×375)',
    styles: { width: '812px', height: '375px' },
    type: 'mobile' as const,
  },
  tablet: {
    name: 'Tablet (768×1024)',
    styles: { width: '768px', height: '1024px' },
    type: 'tablet' as const,
  },
  desktop: {
    name: 'Desktop (1440×900)',
    styles: { width: '1440px', height: '900px' },
    type: 'desktop' as const,
  },
  wideShell: {
    name: 'Wide 4-Zone Shell (1600×960)',
    styles: { width: '1600px', height: '960px' },
    type: 'desktop' as const,
  },
  chromecastTv: {
    name: 'Chromecast TV 16:9 (1920×1080)',
    styles: { width: '1920px', height: '1080px' },
    type: 'desktop' as const,
  },
};

function resolveCompareMode(value: unknown): CompareMode {
  if (value === 'theme-split' || value === 'viewport-split') return value;
  return 'single';
}

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Mineral (Light) or Arctic Frost (Dark) palette on <html>',
      toolbar: {
        title: 'Theme',
        icon: 'paintbrush',
        items: [
          { value: 'light', icon: 'sun', title: 'Light' },
          { value: 'dark', icon: 'moon', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
    compareMode: {
      description: 'Compare Mineral vs Arctic Frost or Phone 375px vs Desktop side-by-side',
      toolbar: {
        title: 'Compare',
        icon: 'sidebyside',
        items: [
          { value: 'single', icon: 'browser', title: 'Single' },
          { value: 'theme-split', icon: 'sidebyside', title: 'Light vs Dark' },
          { value: 'viewport-split', icon: 'mobile', title: 'Phone 375 vs Desktop' },
        ],
        dynamicTitle: true,
      },
    },
    domainStateOverride: {
      description: 'Override parameters.domainState preset for targeted testing',
      toolbar: {
        title: 'State',
        icon: 'database',
        items: [
          { value: 'story-default', title: 'State: Default' },
          { value: 'empty', title: 'State: Empty' },
          { value: 'populatedJournal', title: 'State: Journal' },
          { value: 'activeSession', title: 'State: Active' },
          { value: 'scopedPropertyOverride', title: 'State: Override' },
          { value: 'skippedDependencyDiagnostic', title: 'State: Diagnostic' },
          { value: 'readOnlyFeedNote', title: 'State: Feed' },
        ],
        dynamicTitle: true,
      },
    },
    reducedMotion: {
      description: 'Simulate prefers-reduced-motion for animation & timer testing',
      toolbar: {
        title: 'Motion',
        icon: 'play',
        items: [
          { value: 'no-preference', title: 'Motion: Full' },
          { value: 'reduce', title: 'Motion: Reduced' },
        ],
        dynamicTitle: true,
      },
    },
    ontology: {
      description: 'Show Ontology Explorer deep-link overlay',
      toolbar: {
        title: 'Ontology',
        icon: 'sharealt',
        items: [
          { value: 'off', title: 'Ontology: Off' },
          { value: 'on', title: 'Ontology: On' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: 'light',
    compareMode: 'single',
    domainStateOverride: 'story-default',
    reducedMotion: 'no-preference',
    ontology: 'off',
  },
  decorators: [
    // Unified shell decorator:
    // 1. Enforces the Root-Host Dark Mode Rule on `<html>` in Single & Viewport Compare
    //    modes; keeps `<html>` in Mineral Light during `Light vs Dark` Compare Mode so
    //    both side-by-side panes resolve their own `@theme inline` tokens cleanly.
    // 2. Hydrates opt-in `parameters.domainState` once per story so side-by-side
    //    Compare panes share a single deterministic in-memory world.
    (Story, context) => {
      const theme = context.globals?.theme === 'dark' ? 'dark' : 'light';
      const compareMode = resolveCompareMode(context.globals?.compareMode);
      const reducedMotion = context.globals?.reducedMotion === 'reduce';
      const rootTheme: 'light' | 'dark' = compareMode === 'theme-split' ? 'light' : theme;

      useEffect(() => {
        document.documentElement.classList.toggle('dark', rootTheme === 'dark');
        return () => document.documentElement.classList.remove('dark');
      }, [rootTheme]);

      useEffect(() => {
        if (reducedMotion) {
          document.documentElement.setAttribute('data-reduced-motion', 'true');
        } else {
          document.documentElement.removeAttribute('data-reduced-motion');
        }
        return () => document.documentElement.removeAttribute('data-reduced-motion');
      }, [reducedMotion]);

      const isBleed =
        context.parameters?.layout === 'fullscreen' || context.parameters?.canvas === 'none';
      const showOntology = context.globals?.ontology === 'on';
      const storyFile =
        typeof context.parameters?.fileName === 'string'
          ? context.parameters.fileName.replace(/^\.\//, '')
          : '';
      const ontologyMeta = (context.parameters?.ontology ?? {}) as {
        classes?: string[];
        journeys?: string[];
      };
      const resolveOntologyBase = () => {
        if (typeof window === 'undefined') return 'https://wod.wiki/ontology';
        const host = window.location.hostname || '';
        const m = host.match(/^([a-z0-9-]+)\.story\.wod\.wiki$/i);
        if (m) return `https://${m[1]}.preview.wod.wiki/ontology`;
        if (host === 'story.wod.wiki') return 'https://wod.wiki/ontology';
        return 'https://main.preview.wod.wiki/ontology';
      };
      const ontBase = showOntology ? resolveOntologyBase() : '';

      const storyDomainState = context.parameters?.domainState as StoryDomainStateSpec | undefined;
      const globalOverride = context.globals?.domainStateOverride;
      const hasOverrideRequest =
        typeof globalOverride === 'string' &&
        globalOverride !== 'story-default' &&
        isDomainStatePresetName(globalOverride);
      const domainState: StoryDomainStateSpec | undefined =
        storyDomainState !== undefined && hasOverrideRequest
          ? globalOverride
          : storyDomainState;
      const ignoredDomainOverride = storyDomainState === undefined && hasOverrideRequest;
      const storyRoute = context.parameters?.route as string | undefined;
      const storyRoutePath = context.parameters?.routePath as string | undefined;

      const stage =
        compareMode === 'single' ? (
          <div className={`min-h-screen bg-background text-foreground ${isBleed ? '' : 'p-4 '}font-sans`}>
            <Story />
          </div>
        ) : (
          <CompareLayout
            mode={compareMode}
            bleed={isBleed}
            className="font-sans"
            renderPane={() => <Story />}
          />
        );

      const content =
        domainState !== undefined ? (
          <StoryDomainStateProvider
            spec={domainState}
            route={storyRoute}
            routePath={storyRoutePath}
            theme={rootTheme}
          >
            {stage}
          </StoryDomainStateProvider>
        ) : (
          stage
        );

      return (
        <>
          {content}
          <WodOverlayHost />
          {ignoredDomainOverride && (
            <div
              role="status"
              data-testid="storybook-domain-override-notice"
              className="fixed left-3 bottom-3 z-[9998] rounded-lg border border-warning/50 bg-popover/95 px-3 py-1.5 font-mono text-xs text-popover-foreground shadow-sm"
            >
              Domain State &ldquo;{globalOverride}&rdquo; ignored — this story renders static props without{' '}
              <code>parameters.domainState</code>.
            </div>
          )}
          {showOntology && (
            <div className="fixed right-3 bottom-3 z-[9999] flex flex-wrap items-center gap-2 rounded-lg border border-primary bg-popover/95 px-2.5 py-1.5 font-mono text-xs text-popover-foreground shadow-sm">
              <span className="text-muted-foreground">Ontology:</span>
              {storyFile && (
                <a
                  href={`${ontBase}/#/file/${storyFile.split('/').map(encodeURIComponent).join('/')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2"
                >
                  Story File ↗
                </a>
              )}
              {(ontologyMeta.classes ?? []).map((cls) => (
                <a
                  key={cls}
                  href={`${ontBase}/#/class/${encodeURIComponent(cls)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-metric-effort underline underline-offset-2"
                >
                  {cls} ↗
                </a>
              ))}
              {(ontologyMeta.journeys ?? []).map((jid) => (
                <a
                  key={jid}
                  href={`${ontBase}/#/journey/${encodeURIComponent(jid)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-metric-action underline underline-offset-2"
                >
                  {jid} ↗
                </a>
              ))}
              <a
                href={ontBase}
                target="_blank"
                rel="noopener noreferrer"
                className="text-metric-rounds underline underline-offset-2"
              >
                Explorer ↗
              </a>
            </div>
          )}
        </>
      );
    },
  ],
  parameters: {
    layout: 'padded',
    backgrounds: {
      disable: true,
    },
    viewport: {
      options: WOD_VIEWPORTS,
    },
    options: {
      storySort: {
        order: [
          '0. Foundations',
          ['Introduction', 'Design Tokens', 'Brand & Identity', 'Component Guidelines', '*'],
          '1. Atoms',
          ['*'],
          '2. Molecules',
          ['*'],
          '3. Organisms',
          ['Editor & Authoring', 'Timer & Cast', 'Analytics & WQL', 'Navigation, Streams & Dialogs', '*'],
          '4. Templates',
          ['*'],
          '5. Pages',
          ['*'],
          '6. Engine Workbench',
          ['Inside the Runtime', 'Language Workbench', 'Runtime Scenarios', 'Runtime Debug Panel', 'Fixtures & Gallery', '*'],
          '*',
        ],
      },
    },
    controls: {
      expanded: true,
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    a11y: { test: 'todo' },
  },
};

export default preview;
