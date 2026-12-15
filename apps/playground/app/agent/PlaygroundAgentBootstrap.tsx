import './patchNativeModelContext';
import '@mcp-b/global';
import { useEffect } from 'react';
import { markAgentBridgeReady } from '@/agent/surfaceBridges';
import { installModelContextBridge } from './modelContextAdapter';
import { PlaygroundAgentProvider } from './PlaygroundAgentProvider';

if (typeof document !== 'undefined' && typeof navigator !== 'undefined') {
  installModelContextBridge({ document, navigator });
}

export function PlaygroundAgentBootstrap() {
  useEffect(() => {
    markAgentBridgeReady();
  }, []);
  return <PlaygroundAgentProvider />;
}
