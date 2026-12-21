import { lazy, Suspense, type RefObject, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ROUTE_PATTERNS, LEGACY_REDIRECT_PATTERNS } from './lib/routes';
import { AppContent } from './AppContent';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlanRedirect, PlaygroundsRedirect, ReviewRedirect, SegmentsRedirect, TrackerRedirect } from './lib/routeRedirects';
import { PlaygroundRedirect } from './pages/PlaygroundRedirect';
import type { CanvasRoute } from './canvas/canvasRoutes';
import type { HostRoute } from './host/types';

const CalcAuthoringPrototypePage = lazy(() => import('./pages/CalcAuthoringPrototypePage'));
const QueryBlockComposerPrototypePage = lazy(() => import('./pages/QueryBlockComposerPrototypePage'));
const LandingPrototypePage = lazy(() => import('./pages/LandingPrototypePage'));
const CastLibraryPrototypePage = lazy(() => import('./pages/CastLibraryPrototypePage'));
const PlaygroundLandingPage = lazy(() => import('./pages/PlaygroundLandingPage').then((m) => ({ default: m.PlaygroundLandingPage })));
const SyntaxView = lazy(() => import('./views/SyntaxView').then((m) => ({ default: m.SyntaxView })));
const SubscribePage = lazy(() => import('./pages/SubscribePage').then((m) => ({ default: m.SubscribePage })));
const WallClockPage = lazy(() => import('./pages/WallClockPage').then((m) => ({ default: m.WallClockPage })));
const LoadZipPage = lazy(() => import('./pages/LoadZipPage').then((m) => ({ default: m.LoadZipPage })));
const JournalZipLoadPage = lazy(() => import('./pages/JournalZipLoadPage').then((m) => ({ default: m.JournalZipLoadPage })));

const ROUTE_FALLBACK = <div className="flex-1 flex items-center justify-center text-muted-foreground">Loading…</div>;

function withLazyRoute(element: ReactNode): ReactNode {
  return <Suspense fallback={ROUTE_FALLBACK}>{element}</Suspense>;
}

export interface AppRoutesProps {
  searchHandlerRef?: RefObject<(() => void) | null>;
  canvasRouteList?: CanvasRoute[];
  rootUnavailable?: ReactNode;
  pageSettlingFallback?: ReactNode;
  defaultHomeRoute?: string;
  extraRoutes?: readonly HostRoute[];
}

function GuideLegacyRedirect() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const normalizedSlug = slug?.startsWith('guide-') ? slug : `guide-${slug ?? 'start'}`;
  return (
    <Navigate
      to={`/page/${encodeURIComponent(normalizedSlug)}${location.search}${location.hash}`}
      replace
    />
  );
}

export function AppRoutes({
  searchHandlerRef,
  canvasRouteList = [],
  rootUnavailable,
  pageSettlingFallback,
  defaultHomeRoute,
  extraRoutes = [],
}: AppRoutesProps) {
  return (
    <Routes>
      <Route
        path={ROUTE_PATTERNS.home}
        element={
          defaultHomeRoute && defaultHomeRoute !== '/' ? (
            <Navigate to={defaultHomeRoute} replace />
          ) : (
            <AppContent searchHandlerRef={searchHandlerRef} />
          )
        }
      />
      {extraRoutes.map((hostRoute) => (
        <Route
          key={hostRoute.path}
          path={hostRoute.path}
          element={
            hostRoute.shell === 'none' ? (
              hostRoute.element
            ) : (
              <AppContent searchHandlerRef={searchHandlerRef} hostRoute={hostRoute} />
            )
          }
        />
      ))}
      <Route
        path="*"
        element={rootUnavailable ?? <NotFoundPage />}
      />
      <Route path="/proto/calc-authoring" element={withLazyRoute(<CalcAuthoringPrototypePage />)} />
      <Route path="/proto/query-block-composer" element={withLazyRoute(<QueryBlockComposerPrototypePage />)} />
      <Route path="/proto/landing" element={withLazyRoute(<LandingPrototypePage />)} />
      <Route path="/proto/cast-library" element={withLazyRoute(<CastLibraryPrototypePage />)} />

      <Route path="/settings" element={<Navigate to="/settings/appearance" replace />} />
      <Route path="/settings/appearance" element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.settingsProfile} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={LEGACY_REDIRECT_PATTERNS.settingsData} element={<Navigate to={ROUTE_PATTERNS.settingsStorage} replace />} />
      <Route path={LEGACY_REDIRECT_PATTERNS.settingsDatabase} element={<Navigate to={ROUTE_PATTERNS.settingsStorage} replace />} />
      <Route path={ROUTE_PATTERNS.settingsStorage} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.settingsSync} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/settings/system" element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.settingsQueries} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.settingsTags} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.settingsSoundProfiles} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/settings/library/calcs" element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/legacy" element={withLazyRoute(<PlaygroundLandingPage />)} />
      <Route path="/syntax" element={withLazyRoute(<SyntaxView />)} />
      <Route path={ROUTE_PATTERNS.plan} element={<PlanRedirect />} />
      <Route path={ROUTE_PATTERNS.feeds} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/feed" element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.feed} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.notebooks} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.notebook} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.notebookTarget} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.notebookItem} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.subscribe} element={withLazyRoute(<SubscribePage />)} />
      <Route path={ROUTE_PATTERNS.pages} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.page} element={pageSettlingFallback ?? <AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/guide/:slug" element={<GuideLegacyRedirect />} />
      <Route path={ROUTE_PATTERNS.load} element={withLazyRoute(<LoadZipPage />)} />
      <Route path={ROUTE_PATTERNS.loadJournal} element={withLazyRoute(<JournalZipLoadPage />)} />
      <Route path={ROUTE_PATTERNS.loadJournalDate} element={withLazyRoute(<JournalZipLoadPage />)} />
      <Route path={ROUTE_PATTERNS.playgroundRoot} element={<PlaygroundRedirect />} />
      <Route path={ROUTE_PATTERNS.playground} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={LEGACY_REDIRECT_PATTERNS.playgrounds} element={<PlaygroundsRedirect />} />
      <Route path={ROUTE_PATTERNS.notes} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.note} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.journal} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.day} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.run} element={withLazyRoute(<WallClockPage />)} />
      <Route path={ROUTE_PATTERNS.tracker} element={<TrackerRedirect />} />
      <Route path="/results/segments" element={<SegmentsRedirect />} />
      <Route path={ROUTE_PATTERNS.sessionDetail} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.sessions} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.sessionDate} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path="/review/:runtimeId" element={<ReviewRedirect />} />
      <Route path="/note/:noteId/review" element={<ReviewRedirect />} />
      <Route path="/note/:noteId/review/:sectionId" element={<ReviewRedirect />} />
      <Route path="/note/:noteId/review/:sectionId/:resultId" element={<ReviewRedirect />} />
      <Route path={ROUTE_PATTERNS.efforts} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.effort} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.equipment} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.equipmentSlug} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.tags} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.tagCategory} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.tag} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.dashboards} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      <Route path={ROUTE_PATTERNS.dashboardView} element={<AppContent searchHandlerRef={searchHandlerRef} />} />
      {canvasRouteList.map(({ route }) => (
        <Route
          key={route}
          path={route}
          element={<AppContent searchHandlerRef={searchHandlerRef} />}
        />
      ))}
    </Routes>
  );
}
