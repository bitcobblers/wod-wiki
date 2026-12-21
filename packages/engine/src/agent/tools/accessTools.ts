import { z } from 'zod';
import {
  ALL_ACCESS_CAPABILITIES,
  DEFAULT_PRINCIPAL_ID,
  type AccessCapability,
  type AccessTarget,
} from '@bitcobblers/wod-wiki-core';
import {
  acceptAccessGrant,
  createAccessGrant,
  listGrantsByGrantor,
  listGrantsForGrantee,
  revokeAccessGrant,
  setResourceVisibility,
} from '../../access/grantService';
import { defineAgentTool, requireDestructiveConfirmation } from '../types';

const CAPABILITY_ENUM = z.enum(ALL_ACCESS_CAPABILITIES as [AccessCapability, ...AccessCapability[]]);

const AccessManageInput = z.strictObject({
  action: z.enum(['list', 'grant', 'accept', 'revoke', 'set-visibility']),
  grantId: z.string().optional().describe('Grant ID for accept/revoke actions.'),
  grantorId: z.string().optional().describe('Grantor principal ID (defaults to active actorId or default).'),
  granteeId: z.string().optional().describe('Grantee user or group principal ID for grant/list actions.'),
  targetKind: z.enum(['notebook', 'note', 'principal-data']).optional(),
  targetId: z.string().optional().describe('Notebook ID, Note ID, or Subject Principal ID.'),
  capabilities: z.array(CAPABILITY_ENUM).optional().describe('Capabilities to grant.'),
  relationKind: z.string().optional().describe('Optional opaque downstream relationship tag.'),
  expiresAt: z.number().optional().describe('Optional epoch-ms expiration timestamp.'),
  scope: z
    .strictObject({
      notebookIds: z.array(z.string()).optional(),
      noteKinds: z.array(z.string()).optional(),
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      telemetryLevel: z.enum(['none', 'summary', 'full']).optional(),
      onlySharedNotebookActivity: z.boolean().optional(),
    })
    .optional(),
  resourceStore: z.enum(['notes', 'sessions']).optional().describe('Store for set-visibility.'),
  visibility: z.enum(['private', 'shared', 'public']).optional().describe('Target visibility for set-visibility.'),
  activeOnly: z.boolean().optional().describe('When listing grants, filter to active grants only.'),
  confirmId: z.string().optional().describe('Explicit grantId confirming Tier 2 revoke.'),
});

export const wodAccessManageTool = defineAgentTool({
  name: 'wod_access_manage',
  title: 'Manage Access Grants & Visibility',
  description:
    'List, grant, accept, or revoke directional AccessGrants between Principals, or update Note/Notebook/Session visibility (private, shared, public).',
  tier: 2,
  domain: 'access',
  annotations: {
    title: 'Manage Access Grants & Visibility',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  inputSchema: AccessManageInput,
  cliEquivalent: 'wod access <list|grant|accept|revoke|visibility> --json',
  async execute(args, ctx) {
    const actorId = args.grantorId ?? ctx.actor?.actorId ?? DEFAULT_PRINCIPAL_ID;

    if (args.action === 'list') {
      const [grantedByMe, grantedToMe] = await Promise.all([
        listGrantsByGrantor(ctx.storage, actorId, { activeOnly: args.activeOnly }),
        listGrantsForGrantee(
          ctx.storage,
          args.granteeId ?? [actorId, ...(ctx.actor?.memberOf ?? [])],
          { activeOnly: args.activeOnly },
        ),
      ]);
      return { action: 'list', actorId, grantedByMe, grantedToMe };
    }

    if (args.action === 'grant') {
      if (!args.granteeId) throw new Error('grant requires granteeId.');
      if (!args.targetKind || !args.targetId) throw new Error('grant requires targetKind and targetId.');
      if (!args.capabilities?.length) throw new Error('grant requires at least one capability.');

      const target: AccessTarget =
        args.targetKind === 'notebook'
          ? { kind: 'notebook', notebookId: args.targetId, ownerId: actorId }
          : args.targetKind === 'note'
            ? { kind: 'note', noteId: args.targetId, ownerId: actorId }
            : {
                kind: 'principal-data',
                subjectId: args.targetId,
                ...(args.scope ? { scope: args.scope } : {}),
              };

      const grant = await createAccessGrant(ctx.storage, {
        grantorId: actorId,
        granteeId: args.granteeId,
        target,
        capabilities: args.capabilities,
        relationKind: args.relationKind,
        expiresAt: args.expiresAt,
      });
      await ctx.onMutated?.(['access_grants']);
      return { action: 'grant', grant };
    }

    if (args.action === 'accept') {
      if (!args.grantId) throw new Error('accept requires grantId.');
      const grant = await acceptAccessGrant(ctx.storage, args.grantId);
      await ctx.onMutated?.(['access_grants']);
      return { action: 'accept', grant };
    }

    if (args.action === 'revoke') {
      if (!args.grantId) throw new Error('revoke requires grantId.');
      await requireDestructiveConfirmation(
        ctx,
        {
          action: 'revoke-access-grant',
          targetId: args.grantId,
          summary: `Revoke AccessGrant '${args.grantId}'`,
        },
        args.confirmId,
      );
      const grant = await revokeAccessGrant(ctx.storage, args.grantId);
      await ctx.onMutated?.(['access_grants']);
      return { action: 'revoke', grant };
    }

    if (!args.targetId || !args.visibility) {
      throw new Error('set-visibility requires targetId and visibility.');
    }
    const store = args.resourceStore ?? 'notes';
    const updated = await setResourceVisibility(ctx.storage, {
      store,
      id: args.targetId,
      visibility: args.visibility,
    });
    await ctx.onMutated?.([store]);
    return { action: 'set-visibility', store, id: args.targetId, visibility: args.visibility, updated };
  },
});

export const ACCESS_AGENT_TOOLS = [wodAccessManageTool] as const;
