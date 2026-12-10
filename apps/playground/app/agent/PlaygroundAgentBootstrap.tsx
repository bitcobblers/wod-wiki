import './patchNativeModelContext';
import '@mcp-b/global';
import { useEffect } from 'react';
import { markAgentBridgeReady } from '@/agent/surfaceBridges';
import { PlaygroundAgentProvider } from './PlaygroundAgentProvider';

export function PlaygroundAgentBootstrap() {
  useEffect(() => {
    markAgentBridgeReady();
  }, []);
  return <PlaygroundAgentProvider />;
}
