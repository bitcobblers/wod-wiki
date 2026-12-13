/**
 * Hooks Module
 * 
 * This module provides reusable React hooks for the WOD Wiki application.
 */

export { 
  useWorkoutEvents, 
  useWorkoutEmit, 
  useWorkoutEventBus 
} from './useWorkoutEvents';

export { 
  useWakeLock,
  type UseWakeLockOptions,
  type UseWakeLockResult 
} from './useWakeLock';

export {
  useSpatialNavigation,
  type SpatialNavigationOptions,
  type FocusProps,
} from './useSpatialNavigation';

export {
  useRuntimeParser,
  type UseRuntimeParserReturn,
} from './useRuntimeParser';

export {
  runtimeFactory,
} from './useRuntimeFactory';

export {
  useRuntimeDebug,
  type UseRuntimeDebugReturn,
} from './useRuntimeDebug';

export {
  useWorkbenchServices,
  type UseWorkbenchServicesReturn,
} from './useWorkbenchServices';

export {
  useActiveScrollSection,
  type UseActiveScrollSectionOptions,
} from './useActiveScrollSection';

export {
  useAsyncAction,
  useKeyedAsyncAction,
  type AsyncActionAriaProps,
  type UseAsyncActionResult,
  type UseKeyedAsyncActionOptions,
  type UseKeyedAsyncActionResult,
} from './useAsyncAction';


