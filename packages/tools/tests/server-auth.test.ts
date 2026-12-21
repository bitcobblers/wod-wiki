import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { toScopedNotebookId, type AccessGrant, type ActorContext, type Note } from '@bitcobblers/wod-wiki-core';
import { buildTestNote } from '@bitcobblers/wod-wiki-core/testing';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { createHandler } from '../src/server/app';

const TOKENS: Record<string, ActorContext> = {
  'token-a': { actorId: 'principal-a', memberOf: [] },
  'token-b': { actorId: 'principal-b', memberOf: ['group:cohort-1'] },
};

async function createTestServer() {
  const client = createClient({ url: ':memory:' });
  const db = libsqlDatabase(client);
  const storage = new SqlStorage(db);
  await storage.ready();

  const handler = createHandler(db, {
    playgroundDist: '',
    authenticate: async (req) => {
      const auth = req.headers.get('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
      return TOKENS[token] ?? null;
    },
    mountRoutes: async (req, ctx) => {
      if (ctx.url.pathname === '/api/custom/whoami' && req.method === 'GET') {
        return new Response(JSON.stringify({ actor: ctx.actor }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return null;
    },
  });

  return { db, handler };
}

function authReq(path: string, token?: string, init?: RequestInit): Request {
  const headers = new Headers(init?.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Request(`http://localhost:3000${path}`, { ...init, headers });
}

describe('Multi-user server authentication & ScopedStorage enforcement', () => {
  it('enforces 401 unauthenticated, 403 cross-tenant writes, scoped reads/query/MCP, tenant-safe wipe, and mountRoutes', async () => {
    const { handler } = await createTestServer();

    // 1. /api/health is public; /api/v1/* and /api/mcp require auth
    const health = await handler(authReq('/api/health'));
    expect(health.status).toBe(200);

    const unauthNotes = await handler(authReq('/api/v1/notes/all'));
    expect(unauthNotes.status).toBe(401);

    const unauthMcp = await handler(
      authReq('/api/mcp', undefined, {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    expect(unauthMcp.status).toBe(401);

    // 2. mountRoutes receives resolved actor
    const whoami = await handler(authReq('/api/custom/whoami', 'token-a'));
    expect(whoami.status).toBe(200);
    expect((await whoami.json()).actor.actorId).toBe('principal-a');

    // 3. Principal A creates a shared notebook note and a private note
    const sharedNb = toScopedNotebookId('program', 'principal-a');
    const sharedNote: Note = buildTestNote({
      id: 'note-shared-1',
      title: 'Shared Workout',
      rawContent: '# Shared Workout\n\n```wod\n10 Push-ups\n```\n',
      notebookId: sharedNb,
      notebookIds: [sharedNb],
      visibility: 'shared',
    }).note;
    const privateNote: Note = buildTestNote({
      id: 'note-private-1',
      title: 'Private Note',
      rawContent: '# Private Note\n',
      visibility: 'private',
    }).note;

    const putShared = await handler(
      authReq('/api/v1/notes', 'token-a', {
        method: 'PUT',
        body: JSON.stringify({ value: sharedNote }),
      }),
    );
    expect(putShared.status).toBe(200);

    const putPrivate = await handler(
      authReq('/api/v1/notes', 'token-a', {
        method: 'PUT',
        body: JSON.stringify({ value: privateNote }),
      }),
    );
    expect(putPrivate.status).toBe(200);

    // Principal B sees 0 notes before grant and gets 403 attempting to overwrite Principal A's note
    const bNotesBefore = await handler(authReq('/api/v1/notes/all', 'token-b'));
    expect(bNotesBefore.status).toBe(200);
    expect(await bNotesBefore.json()).toEqual([]);

    const bOverwrite = await handler(
      authReq('/api/v1/notes', 'token-b', {
        method: 'PUT',
        body: JSON.stringify({ value: { ...privateNote, title: 'Hacked' } }),
      }),
    );
    expect(bOverwrite.status).toBe(403);

    // 4. Principal A creates an AccessGrant sharing `sharedNb` to `group:cohort-1`
    const grant: AccessGrant = {
      id: 'grant-a-cohort',
      grantorId: 'principal-a',
      granteeId: 'group:cohort-1',
      target: { kind: 'notebook', notebookId: sharedNb, ownerId: 'principal-a' },
      capabilities: ['note:read', 'notebook:subscribe'],
      status: 'active',
      createdAt: 1002,
    };
    const putGrant = await handler(
      authReq('/api/v1/access_grants', 'token-a', {
        method: 'PUT',
        body: JSON.stringify({ value: grant }),
      }),
    );
    expect(putGrant.status).toBe(200);

    // Principal B now sees ONLY the shared note via /api/v1/notes/all
    const bNotesAfter = await handler(authReq('/api/v1/notes/all', 'token-b'));
    expect(bNotesAfter.status).toBe(200);
    const bList = (await bNotesAfter.json()) as Note[];
    expect(bList.map((n) => n.id)).toEqual(['note-shared-1']);

    // Principal B sees ONLY the shared note via /api/v1/query SQL pushdown
    const bDomainQuery = await handler(
      authReq('/api/v1/query', 'token-b', {
        method: 'POST',
        body: JSON.stringify({ plan: 'notes' }),
      }),
    );
    expect(bDomainQuery.status).toBe(200);
    const bDomainJson = (await bDomainQuery.json()) as { rows: Note[] };
    expect(bDomainJson.rows.map((n) => n.id)).toEqual(['note-shared-1']);

    // Principal B calls /api/mcp wod_note_list and sees ONLY the shared note
    const bMcpCall = await handler(
      authReq('/api/mcp', 'token-b', {
        method: 'POST',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'wod_note_list', arguments: {} },
        }),
      }),
    );
    expect(bMcpCall.status).toBe(200);
    const bMcpJson = (await bMcpCall.json()) as {
      result?: { structuredContent?: { notes?: Array<{ id: string }> } };
    };
    expect(bMcpJson.result?.structuredContent?.notes?.map((n) => n.id)).toEqual(['note-shared-1']);

    // 5. Principal B creates own note and calls /api/v1/wipe — ONLY Principal B's data is wiped
    const bOwnNote: Note = {
      id: 'note-b-own',
      title: 'B Own Note',
      rawContent: '# B Own\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1005,
    };
    expect(
      (
        await handler(
          authReq('/api/v1/notes', 'token-b', {
            method: 'PUT',
            body: JSON.stringify({ value: bOwnNote }),
          }),
        )
      ).status,
    ).toBe(200);

    const bWipe = await handler(authReq('/api/v1/wipe', 'token-b', { method: 'POST' }));
    expect(bWipe.status).toBe(204);

    // Principal A's notes are completely untouched
    const aNotesAfterBWipe = await handler(authReq('/api/v1/notes/all', 'token-a'));
    const aList = (await aNotesAfterBWipe.json()) as Note[];
    expect(aList.map((n) => n.id).sort()).toEqual(['note-private-1', 'note-shared-1']);
  });

  it('preserves unauthenticated local single-user mode when authenticate is omitted', async () => {
    const client = createClient({ url: ':memory:' });
    const db = libsqlDatabase(client);
    const storage = new SqlStorage(db);
    await storage.ready();

    const handler = createHandler(db, { playgroundDist: '' });
    const res = await handler(authReq('/api/v1/notes/all'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });
});
