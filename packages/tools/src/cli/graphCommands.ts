import {
  computeImpact,
  findOrphans,
  getGraphStats,
  loadGraphIndex,
  searchNodes,
  traceNode,
  type GraphLevel,
} from '../graph/graphQuery';
import type { CliParsedArgs } from './runner';

export interface GraphCliExecutionEnv {
  parsed: CliParsedArgs;
  writeOut: (text: string) => void;
  writeErr: (text: string) => void;
}

function emitResult(env: GraphCliExecutionEnv, payload: unknown, summaryText?: string): void {
  if (env.parsed.json || env.parsed.format === 'json' || !summaryText) {
    env.writeOut(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    env.writeOut(`${summaryText}\n`);
  }
}

export function runGraphCommand(env: GraphCliExecutionEnv): number {
  const action = env.parsed.target ?? 'stats';
  const loaded = loadGraphIndex({ graphPath: env.parsed.graphPath });
  const graph = loaded.graph;

  if (action === 'stats') {
    const stats = getGraphStats(graph);
    const summary = `Graph ${stats.project} (${loaded.path}, schema ${stats.schemaVersion}): ${stats.totalNodes} nodes, ${stats.totalEdges} edges | layers: ${JSON.stringify(stats.byLayer)}`;
    emitResult(env, { indexPath: loaded.path, ...stats }, summary);
    return 0;
  }

  if (action === 'orphans') {
    const level = env.parsed.level as GraphLevel | undefined;
    const orphans = findOrphans(graph, { level });
    const summary = [
      `Orphans (${loaded.path}):`,
      `  unreferencedViews: ${orphans.unreferencedViews.length}`,
      `  unlinkedDomainClasses: ${orphans.unlinkedDomainClasses.length}`,
      `  unverifiedWorkflows: ${orphans.unverifiedWorkflows.length}`,
      `  unownedCode: ${orphans.unownedCode.length}`,
    ].join('\n');
    emitResult(env, orphans, summary);
    return 0;
  }

  if (action === 'search') {
    const query = env.parsed.target2 ?? env.parsed.search ?? '';
    const level = env.parsed.level as GraphLevel | undefined;
    const hits = searchNodes(graph, query, { level, limit: env.parsed.limit });
    const summary = hits.map((h) => `[${h.level}/${h.kind}] ${h.id} — ${h.label}`).join('\n') || '(no matches)';
    emitResult(env, { query, count: hits.length, matches: hits }, summary);
    return 0;
  }

  if (action === 'trace') {
    const nodeId = env.parsed.target2;
    if (!nodeId) {
      env.writeErr('[wod graph] Usage: wod graph trace <nodeId> [--hops N] [--direction in|out|both] [--levels a,b] [--json]');
      return 1;
    }
    const levels = env.parsed.levels
      ? (env.parsed.levels.split(',').map((s) => s.trim()).filter(Boolean) as GraphLevel[])
      : undefined;
    const direction = env.parsed.direction as 'in' | 'out' | 'both' | undefined;
    const traced = traceNode(graph, nodeId, {
      hops: env.parsed.hops,
      direction,
      levels,
    });
    if (!traced) {
      env.writeErr(`[wod graph] Node not found: ${nodeId}`);
      return 1;
    }
    const summary = `${traced.root.id} (${traced.nodes.length} nodes, ${traced.edges.length} edges)`;
    emitResult(env, traced, summary);
    return 0;
  }

  if (action === 'impact') {
    const targets = [
      env.parsed.target2,
      env.parsed.target3,
      ...env.parsed.extraPositionals,
    ].filter((t): t is string => Boolean(t));
    if (targets.length === 0) {
      env.writeErr('[wod graph] Usage: wod graph impact <file-or-route-or-nodeId...> [--hops N] [--json]');
      return 1;
    }
    const impact = computeImpact(graph, targets, { hops: env.parsed.hops });
    const summary = [
      `Impact for ${targets.join(', ')} (${impact.seeds.length} seed(s)):`,
      `  domain classes: ${impact.impactedDomainClasses.length}, workflows: ${impact.impactedWorkflows.length}, views: ${impact.impactedViews.length}`,
      `  recommended tests: T1=${impact.recommendedTests.tier1.length}, T2=${impact.recommendedTests.tier2.length}, T3=${impact.recommendedTests.tier3.length}`,
      `  delivery drivers: gates=${impact.recommendedGates.length}, skills=${impact.recommendedSkills.length}, targets=${impact.impactedTargets.length}`,
    ].join('\n');
    emitResult(env, impact, summary);
    return 0;
  }

  env.writeErr(
    '[wod graph] Unknown action. Expected: stats | search | trace | impact | orphans',
  );
  return 1;
}
