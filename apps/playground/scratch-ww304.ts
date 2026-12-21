/**
 * WW-304 reproduction scratch — simulates the SyncSection toggle flow
 * against the real feedSubscriptions/feedSync functions.
 */
import { resetFeedSubscriptionsForTest, setFeedSubscribed, setNotebookSubscribed, isNotebookSubscribed, getFeedSubscriptionMode, getSubscribedNotebooks } from './src/services/feed/feedSubscriptions';
import { toggleNotebookSubscription } from './src/services/feed/feedSync';
import { InMemoryFeedStorage } from './src/services/feed/FeedImportStorage';
import { InMemoryFeedSource } from './src/services/feed/InMemoryFeedSource';
import { compileSeedRow } from '../../packages/tools/src/seedbuild/compiler';
import { SEED_SCHEMA } from './src/types/seed';

const FEED = 'sport-crossfit';
// 41 manifest notebooks: 4 registry ones + 37 year chunks
const CHUNKS = [
  'notebook.crossfit-games',
  'notebook.crossfit-girls',
  'notebook.crossfit-heroes',
  'notebook.crossfit-programming',
  ...Array.from({ length: 37 }, (_, i) => `notebook.crossfit-games-${2008 + i}`),
];

function manifest() {
  return {
    schema: SEED_SCHEMA,
    version: 1,
    builtAt: new Date(1).toISOString(),
    chunks: CHUNKS.map((id) => ({ id, path: `chunks/${id}.json`, sha256: 'a'.repeat(64), bytes: 10, count: 0 })),
    notebooks: CHUNKS.map((id) => ({
      notebookId: id,
      label: id,
      indexPath: `indexes/${id}.json`,
      version: 1,
      commit: 'c',
      builtAt: new Date(1).toISOString(),
      sha256: 'a'.repeat(64),
      bytes: 10,
      count: 0,
    })),
  };
}

async function makeDeps() {
  const storage = new InMemoryFeedStorage();
  const source = new InMemoryFeedSource(manifest(), {});
  const sources = [{ id: FEED, label: 'CrossFit', source, url: 'https://test/seed/', embeddedVersion: 0 }];
  return { sources, storage, isEnabled: () => true };
}

function report(tag: string) {
  const checked = CHUNKS.filter((c) => isNotebookSubscribed(FEED, c));
  console.log(`${tag}: mode=${getFeedSubscriptionMode(FEED)} checked=${checked.length} list=${JSON.stringify(getSubscribedNotebooks(FEED))}`);
}

async function main() {
  // Scenario A: full subscribed, uncheck ONE manifest chunk
  {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    setFeedSubscribed(FEED, true);
    report('A0 start full');
    const deps = await makeDeps();
    await toggleNotebookSubscription(FEED, 'notebook.crossfit-games-2008', false, deps);
    report('A1 after uncheck one');
  }

  // Scenario B: partial (2 checked), check ONE unchecked manifest chunk
  {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    setNotebookSubscribed(FEED, 'notebook.crossfit-games', true);
    setNotebookSubscribed(FEED, 'notebook.crossfit-girls', true);
    report('B0 start 2 checked');
    const deps = await makeDeps();
    await toggleNotebookSubscription(FEED, 'notebook.crossfit-games-2008', true, deps);
    report('B1 after check one');
  }

  // Scenario C: partial with 2 checked incl. registry pairs, check 3rd + 4th registry
  {
    localStorage.clear();
    resetFeedSubscriptionsForTest();
    for (const c of ['notebook.crossfit-games', 'notebook.crossfit-girls', 'notebook.crossfit-heroes']) {
      setNotebookSubscribed(FEED, c, true);
    }
    report('C0 start 3 checked');
    setNotebookSubscribed(FEED, 'notebook.crossfit-programming', true);
    report('C1 after check 4th registry (fold?)');
  }
}

void main();
