import { createContext, useContext, type ReactNode } from 'react';
import type { WodHostConfig } from './types';

export type {
  HostNavChildItem,
  HostNavItem,
  HostRoute,
  WodHostConfig,
  WodWikiAppProps,
} from './types';

export {
  getHostActor,
  getHostActorDisplayName,
  getHostRuntimeSnapshot,
  resetHostRuntimeSnapshot,
  resolveHostPrincipalLabel,
  setHostRuntimeSnapshot,
} from '@/services/hostRuntime';

const DEFAULT_HOST_CONFIG: WodHostConfig = {};

const WodHostContext = createContext<WodHostConfig>(DEFAULT_HOST_CONFIG);

export function WodHostProvider({
  value,
  children,
}: {
  value?: WodHostConfig;
  children: ReactNode;
}) {
  return (
    <WodHostContext.Provider value={value ?? DEFAULT_HOST_CONFIG}>
      {children}
    </WodHostContext.Provider>
  );
}

export function useWodHost(): WodHostConfig {
  return useContext(WodHostContext);
}
