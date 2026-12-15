import { z } from 'zod';
import { agentTools } from '@ui-sdk/react/agent';
import {
  zodSchemaToJsonSchema,
  type AgentUiToolManifestEntry,
} from '@bitcobblers/wod-wiki-engine/agent';

export const uiGetViewContextSchema = z.strictObject({
  includeSampleEntries: z
    .boolean()
    .optional()
    .describe('Include up to 50 unbatched stream entries when on a stream route (default true).'),
});

export const uiNavigateSchema = z.strictObject({
  path: z
    .string()
    .min(1)
    .describe(
      'Internal app path (with optional ?query and #hash) to navigate to, e.g. "/journal", "/day/2026-11-11", "/note/<id>", "/notebooks", "/dashboards".',
    ),
  replace: z.boolean().optional().describe('Replace current history entry instead of pushing.'),
});

export const uiCastControlSchema = z.strictObject({
  action: z
    .enum(['status', 'disconnect'])
    .describe('Inspect active Chromecast/receiver session status or disconnect an active session.'),
});

export const uiSetStreamQuerySchema = z.strictObject({
  query: z
    .string()
    .optional()
    .describe('WQL query string to apply to the mounted stream view (e.g. ":note{tags:benchmark}").'),
  layout: z
    .enum(['cards', 'rows', 'feed', 'agenda', 'planner'])
    .optional()
    .describe('Switch stream layout mode and sync ?layout= in URL.'),
  groupBy: z
    .string()
    .nullable()
    .optional()
    .describe('Grouping dimension (e.g. "date", "week", "notebook") or null to clear.'),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM calendar month')
    .optional()
    .describe('Calendar month anchor in YYYY-MM format (syncs ?month= on calendar/journal views).'),
  resetToDefault: z
    .boolean()
    .optional()
    .describe('Undo custom stream filter and restore the route default WQL query.'),
});

export const uiEditorDraftSchema = z.strictObject({
  operation: z
    .enum(['read', 'replace', 'append', 'undo'])
    .describe('Read live editor buffer, replace document content, append Markdown/workout block, or undo last edit.'),
  content: z
    .string()
    .optional()
    .describe('Markdown or Whiteboard Script content for replace / append operations.'),
  save: z
    .boolean()
    .optional()
    .describe('Flush and persist the draft to storage immediately after applying the edit (default false).'),
});

export const uiStartLiveWorkoutSchema = z.strictObject({
  blockId: z
    .string()
    .optional()
    .describe('Optional workout block ID in the active Note editor (defaults to first ```time block).'),
  autoStart: z
    .boolean()
    .optional()
    .describe('Automatically start the timer after mounting the workout clock (default true).'),
});

export const uiClockControlSchema = z.strictObject({
  command: z
    .enum([
      'next',
      'playback',
      'stop-request',
      'stop-confirm',
      'stop-cancel',
      'values-open',
      'entry-cancel',
      'entry-save',
      'entry-skip',
      'reps-adjust',
      'reps-set',
      'reps-select',
      'choice-select',
      'ready-start',
      'dismiss',
      'status',
    ])
    .describe('Live workout clock command to dispatch (or "status" to read current ClockSnapshot).'),
  fieldId: z.string().optional().describe('Target fieldId for entry-save, entry-skip, or choice-select.'),
  value: z.number().optional().describe('Numeric value for entry-save or reps-set.'),
  occurrenceId: z
    .string()
    .optional()
    .describe('Rep occurrenceId for reps-adjust, reps-set, or reps-select.'),
  delta: z
    .union([z.literal(1), z.literal(-1)])
    .optional()
    .describe('+1 or -1 delta for reps-adjust.'),
  index: z.number().int().min(0).optional().describe('Zero-based alternative index for choice-select.'),
});

export const uiPreferencesSchema = z.strictObject({
  action: z
    .enum(['get', 'set'])
    .describe('Read current Playground UI preferences ("get") or update preferences ("set").'),
  theme: z
    .enum(['light', 'dark', 'system'])
    .optional()
    .describe('Color theme preference (`light`, `dark`, or `system`).'),
  audioEnabled: z
    .boolean()
    .optional()
    .describe('Enable or mute workout timer audio cues.'),
  debugMode: z
    .boolean()
    .optional()
    .describe('Enable or disable global runtime debug mode.'),
  analyticsUnit: z
    .enum(['kg', 'lb'])
    .optional()
    .describe('Preferred display unit for analytics charts (`kg` or `lb`).'),
  leftDrawerOpen: z
    .boolean()
    .optional()
    .describe('Open or close the primary navigation drawer on mobile/tablet.'),
  rightDrawerOpen: z
    .boolean()
    .optional()
    .describe('Open or close the secondary L3 context drawer on mobile/tablet.'),
});

export const uiSetExplorerQuerySchema = z.strictObject({
  query: z
    .string()
    .optional()
    .describe('WQL aggregate or find query string to set on the Metric Explorer (`/dashboards`), e.g. "sum:totalVolume{} by {week}".'),
  submit: z
    .boolean()
    .optional()
    .describe('Execute/submit the query immediately (default true when `query` is provided).'),
  weeks: z
    .union([z.literal(4), z.literal(8), z.literal(16), z.literal('all')])
    .optional()
    .describe('Analytics lookback range in weeks (`4`, `8`, `16`) or `"all"` for unbounded history.'),
  openSaveDialog: z
    .boolean()
    .optional()
    .describe('Open the "Save to dashboard" dialog for the active query.'),
  openQuerySettings: z
    .boolean()
    .optional()
    .describe('Open the surface query settings dialog on `/dashboards`.'),
});

export const uiEditorInspectorSchema = z.strictObject({
  action: z
    .enum(['get_state', 'open_popover', 'close_popover', 'open_drawer', 'close_drawer', 'toggle_drawer'])
    .describe('Inspect cursor line tokens & lint fixes, open/close the anchored Option A popover, or toggle the Option B right inspector drawer.'),
  mode: z
    .enum(['token', 'add', 'block', 'wiki', 'prose-tag', 'query', 'markdown'])
    .optional()
    .describe('Optional inspector view mode when opening the popover or drawer.'),
  tokenIndex: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('Zero-based index of the token on the current cursor line to target.'),
});

export const uiResultsControlSchema = z.strictObject({
  activeTab: z
    .enum(['splits', 'movement', 'compare', 'raw'])
    .optional()
    .describe('Switch the active results workbook tab.'),
  mobileViewMode: z
    .enum(['grid', 'cards'])
    .optional()
    .describe('Switch the mobile results presentation mode (`grid` or `cards`).'),
  sourceDrawerOpen: z
    .boolean()
    .optional()
    .describe('Open or close the Pinned Workout Source & History drawer.'),
  openAddToDashboard: z
    .boolean()
    .optional()
    .describe('Open the 2-step Add to Dashboard promotion sheet for the session.'),
  closeModals: z
    .boolean()
    .optional()
    .describe('Close any open source drawer or dashboard dialog on the results workbench.'),
});

export const uiPeekEntitySchema = z.strictObject({
  action: z
    .enum(['status', 'open', 'close'])
    .describe('Read active Entity Peek Drawer state ("status"), open a preview for a target entity ("open"), or dismiss it ("close").'),
  kind: z
    .enum(['effort', 'equipment', 'tag', 'unrecognized', 'note', 'notebook', 'day', 'schedule', 'session', 'guide'])
    .optional()
    .describe('Target entity kind when action="open".'),
  slug: z
    .string()
    .optional()
    .describe('Canonical slug when kind is "effort", "equipment", "notebook", or "guide".'),
  label: z
    .string()
    .optional()
    .describe('Tag label (required when kind="tag") or optional display label for effort/equipment.'),
  tagType: z
    .string()
    .optional()
    .describe('Optional tag category/type when kind="tag" (e.g. "domain", "format", "general").'),
  term: z
    .string()
    .optional()
    .describe('Unrecognized term to quick-define when kind="unrecognized".'),
  noteId: z
    .string()
    .optional()
    .describe('Target Note ID when kind="note".'),
  scheduleId: z
    .string()
    .optional()
    .describe('Target ScheduleItem ID (or "adhoc:<sessionId>") when kind="schedule".'),
  sessionId: z
    .string()
    .optional()
    .describe('Target Session ID when kind="session".'),
  title: z
    .string()
    .optional()
    .describe('Optional display title hint when kind is "note", "notebook", "session", or "guide".'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD civil date')
    .optional()
    .describe('Civil date (YYYY-MM-DD) when kind="day".'),
});

export function exportPlaygroundUiToolsManifest(): AgentUiToolManifestEntry[] {
  return [
    {
      name: 'ui_get_view_context',
      title: 'Get Active UI View Context',
      description:
        'Read the current browser route, hydration/loading state, unbatched stream results, active editor metadata, active settings snapshot (when on `/settings/*`), and live workout clock snapshot.',
      tier: 0,
      surfaces: ['webmcp'],
      mountScope: 'always (Playground shell)',
      mountedOnHome: true,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiGetViewContextSchema),
    },
    {
      name: 'ui_navigate',
      title: 'Navigate Playground Route',
      description:
        'Navigate the React Router SPA to any WOD Wiki route (`/journal`, `/day/:date`, `/note/:id`, `/notebooks`, `/dashboards`, `/run/:id?note=:noteId`) and wait for UI commit.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'always (Playground shell)',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiNavigateSchema),
    },
    {
      name: 'ui_cast_control',
      title: 'Inspect or Disconnect Cast Session',
      description:
        'Check active Chromecast / receiver display session state or cleanly disconnect an active Cast session.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'always (Playground shell)',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiCastControlSchema),
    },
    {
      name: 'ui_set_stream_query',
      title: 'Set Live Stream WQL Query or Layout',
      description:
        'Update the live WQL query, layout (`cards`, `rows`, `feed`, `agenda`, `planner`), grouping, or calendar `month` (`YYYY-MM`) on the currently mounted stream view, or reset to the route default.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted stream routes (/journal, /notes, /notebooks, /sessions, /efforts, /tags, /feeds)',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiSetStreamQuerySchema),
    },
    {
      name: 'ui_editor_draft',
      title: 'Read, Edit, or Undo Live Note Editor Buffer',
      description:
        'Inspect or edit the live CodeMirror 6 Note buffer (`read`, `replace`, `append`, `undo`) with full undo history and optional immediate persistence.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted Note / Home (`/`) / Journal / Playground editor surfaces',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiEditorDraftSchema),
    },
    {
      name: 'ui_start_live_workout',
      title: 'Start Live Interactive Workout Timer',
      description:
        'Launch the live interactive workout clock on screen from a workout block in the active Note editor so the human athlete and agent can co-drive the session.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted Note / Home (`/`) / Journal / Playground editor surfaces',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiStartLiveWorkoutSchema),
    },
    {
      name: 'ui_clock_control',
      title: 'Control Live Workout Clock',
      description:
        'Dispatch commands (`next`, `playback`, `ready-start`, `entry-save`, `reps-set`, `stop-request`, `stop-confirm`, `dismiss`, etc.) to the active on-screen workout clock and return the updated ClockSnapshot.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted live workout timer (FullscreenTimer / RuntimeTimerPanel)',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiClockControlSchema),
    },
    {
      name: 'ui_preferences',
      title: 'Get or Set Playground UI Preferences',
      description:
        'Read or update global Playground UI preferences (`theme`, `audioEnabled`, `debugMode`, `analyticsUnit`, and mobile navigation drawers).',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'always (Playground shell)',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiPreferencesSchema),
    },
    {
      name: 'ui_set_explorer_query',
      title: 'Set or Run Analytics Explorer WQL Query',
      description:
        'Set or execute an aggregate or find WQL query on the Metric Explorer (`/dashboards`), change the week window (`4`, `8`, `16`, or `"all"`), or open the Save-to-Dashboard / Query Settings dialogs.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted Metric Explorer route (/dashboards)',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiSetExplorerQuerySchema),
    },
    {
      name: 'ui_editor_inspector',
      title: 'Inspect or Control Whiteboard Token Inspector & Drawer',
      description:
        'Read parsed cursor-line tokens and inline lint fixes, open or close the Option A anchored token inspector popover (`Alt+.`), or toggle the Option B right inspector drawer (`Ctrl+Alt+I` / `Cmd+Alt+I`).',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted Note editor (NoteEditor, including Home `/`)',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiEditorInspectorSchema),
    },
    {
      name: 'ui_results_control',
      title: 'Control Session Results Workbench',
      description:
        'Switch workbook tabs (`splits`, `movement`, `compare`, `raw`), mobile layout (`grid`, `cards`), or open the Source & History drawer and Add-to-Dashboard promotion sheet on `/results/:sessionId`.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted session results workbench (/results/:sessionId)',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiResultsControlSchema),
    },
    {
      name: 'ui_peek_entity',
      title: 'Inspect, Open, or Close Entity Peek Drawer',
      description:
        'Read the active URL-backed `?peek=` Entity Peek Drawer state (`status`), open a non-destructive 340px right-edge preview for an effort, equipment, tag, unrecognized term, note, notebook, day, schedule, session, or guide (`open`), or dismiss the drawer (`close`). Mutually exclusive with the Whiteboard Token Inspector drawer.',
      tier: 1,
      surfaces: ['webmcp'],
      mountScope: 'mounted Playground shell / Home (`/`) / Note editor / Entity Peek surfaces (AppContent / NoteEditor / EntityPeekDrawer)',
      mountedOnHome: true,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: zodSchemaToJsonSchema(uiPeekEntitySchema),
    },
    ...agentTools.map(
      (tool): AgentUiToolManifestEntry => ({
        name: tool.name,
        title: `UI-SDK ${tool.name[0]!.toUpperCase()}${tool.name.slice(1)}`,
        description: tool.description,
        tier: tool.name === 'act' ? 1 : 0,
        surfaces: ['webmcp'],
        mountScope: 'always (Playground shell via @ui-sdk/react/agent)',
        mountedOnHome: true,
        annotations: {
          readOnlyHint: tool.name !== 'act',
          destructiveHint: false,
          idempotentHint: tool.name !== 'act',
          openWorldHint: false,
        },
        inputSchema: tool.inputSchema as Record<string, unknown>,
      }),
    ),
  ];
}
