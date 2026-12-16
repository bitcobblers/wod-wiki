import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TokenInspectorPanel } from '@/components/organisms/editor/whiteboard-inspector/TokenInspectorPanel';
import { TokenScrubber, type ScrubberOption } from '@/components/organisms/editor/whiteboard-inspector/TokenScrubber';
import { WhiteboardInspectorDrawer } from '@/components/organisms/editor/whiteboard-inspector/WhiteboardInspectorDrawer';
import { WhiteboardInspectorPopover } from '@/components/organisms/editor/whiteboard-inspector/WhiteboardInspectorPopover';
import type {
  InspectorMode,
  InspectorToken,
  LineInspection,
} from '@/components/organisms/editor/whiteboard-inspector/tokenModel';
import type { NotebookScopeSnapshot } from '@/components/organisms/editor/wheelSources';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const SAMPLE_DOC = [
  '```time',
  '(3)',
  '  10:00 15 Kettlebell Swing @24kg',
  '  *1:00 Rest',
  '```',
].join('\n');

const EMPTY_SCOPE: NotebookScopeSnapshot = {
  tags: ['conditioning', 'kettlebell'],
  defaultEquipment: ['kettlebell'],
  customMetricTypes: [],
};

const DURATION_TOKEN: InspectorToken = {
  id: 'tok-duration-1',
  kind: 'duration',
  raw: '10:00',
  displayLabel: '10:00',
  from: 14,
  to: 19,
  lineNum: 3,
  durationMeta: { mode: 'countdown', mins: 10, secs: 0 },
};

const RESISTANCE_TOKEN: InspectorToken = {
  id: 'tok-resistance-1',
  kind: 'resistance',
  raw: '@24kg',
  displayLabel: '@24kg',
  from: 40,
  to: 45,
  lineNum: 3,
  resistanceMeta: { hasAt: true, amount: '24', altAmount: null, unit: 'kg' },
};

const EFFORT_TOKEN: InspectorToken = {
  id: 'tok-effort-1',
  kind: 'effort',
  raw: 'Kettlebell Swing',
  displayLabel: 'Kettlebell Swing',
  from: 23,
  to: 39,
  lineNum: 3,
  refKind: 'effort',
  refSlug: 'kettlebell-swing',
};

const SAMPLE_INSPECTION: LineInspection = {
  contextKind: 'workout',
  section: null,
  focus: null,
  lineNum: 3,
  lineFrom: 12,
  lineTo: 45,
  lineText: '  10:00 15 Kettlebell Swing @24kg',
  tokens: [DURATION_TOKEN, EFFORT_TOKEN, RESISTANCE_TOKEN],
  lintFixes: [],
};

const MINUTE_OPTIONS: ScrubberOption[] = Array.from({ length: 12 }, (_, idx) => ({
  id: `min-${idx + 1}`,
  label: `${idx + 1} min`,
  sublabel: idx === 9 ? 'default' : undefined,
  value: String(idx + 1),
}));

interface WhiteboardInspectorArgs {
  surface: 'panel' | 'scrubber' | 'drawer' | 'popover';
  tokenKind: 'duration' | 'resistance' | 'effort';
  mode: InspectorMode;
  useScrubber: boolean;
  compact: boolean;
}

function WhiteboardInspectorWorkbench({
  surface,
  tokenKind,
  mode,
  useScrubber,
  compact,
}: WhiteboardInspectorArgs) {
  const [selectedMinute, setSelectedMinute] = useState('10');
  const [scrubberEnabled, setScrubberEnabled] = useState(useScrubber);
  const [popoverOpen, setPopoverOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [lastToast, setLastToast] = useState('Ready');

  const activeToken = useMemo(() => {
    if (tokenKind === 'resistance') return RESISTANCE_TOKEN;
    if (tokenKind === 'effort') return EFFORT_TOKEN;
    return DURATION_TOKEN;
  }, [tokenKind]);

  return (
    <WorkbenchStage
      title="Whiteboard Inspector Family"
      description="TokenInspectorPanel, TokenScrubber, WhiteboardInspectorDrawer (inline), and WhiteboardInspectorPopover."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: surface, tone: 'primary' },
            { label: 'Token', value: activeToken.raw },
            { label: 'Selected Dial', value: `${selectedMinute} min` },
            { label: 'Status', value: lastToast },
          ]}
        />
      }
    >
      {surface === 'panel' && (
        <div className="max-w-md rounded-xl border border-border bg-card">
          <TokenInspectorPanel
            view={null}
            mode={mode}
            inspection={SAMPLE_INSPECTION}
            token={activeToken}
            scope={EMPTY_SCOPE}
            docText={SAMPLE_DOC}
            useScrubber={scrubberEnabled}
            onToggleScrubber={() => setScrubberEnabled((v) => !v)}
            compact={compact}
            showHeader
            showFooter
            showStepButtons
            onMutate={(_diff, msg) => setLastToast(msg)}
          />
        </div>
      )}

      {surface === 'scrubber' && (
        <div className="max-w-xs">
          <TokenScrubber
            label="Duration (Minutes)"
            options={MINUTE_OPTIONS}
            selectedValue={selectedMinute}
            onSelect={(opt) => {
              setSelectedMinute(opt.value);
              setLastToast(`Scrubbed to ${opt.label}`);
            }}
            compact={compact}
          />
        </div>
      )}

      {surface === 'drawer' && (
        <div className="max-w-md">
          <WhiteboardInspectorDrawer
            open={drawerOpen}
            layout="inline"
            view={null}
            mode={mode}
            inspection={SAMPLE_INSPECTION}
            token={activeToken}
            scope={EMPTY_SCOPE}
            docText={SAMPLE_DOC}
            lastEditDiff={{ from: '8:00', to: '10:00' }}
            onClose={() => setDrawerOpen(false)}
            onMutate={(_diff, msg) => setLastToast(msg)}
          />
          {!drawerOpen && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground"
            >
              Re-open Inspector Drawer
            </button>
          )}
        </div>
      )}

      {surface === 'popover' && (
        <div className="relative min-h-[360px] rounded-lg border border-border bg-background p-4">
          <button
            type="button"
            data-inspector-trigger="true"
            onClick={() => setPopoverOpen((v) => !v)}
            className="rounded-md border border-border bg-card px-3 py-1.5 font-mono text-xs font-medium text-foreground"
          >
            {activeToken.raw} ({popoverOpen ? 'Hide Popover' : 'Open Popover'})
          </button>
          <WhiteboardInspectorPopover
            open={popoverOpen}
            anchorRect={null}
            view={null}
            mode={mode}
            inspection={SAMPLE_INSPECTION}
            token={activeToken}
            scope={EMPTY_SCOPE}
            docText={SAMPLE_DOC}
            onClose={() => setPopoverOpen(false)}
            onMutate={(_diff, msg) => setLastToast(msg)}
          />
        </div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<WhiteboardInspectorArgs> = {
  title: '3. Organisms/Editor & Authoring/Whiteboard Inspector',
  component: WhiteboardInspectorWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'panel',
    tokenKind: 'duration',
    mode: 'token',
    useScrubber: false,
    compact: false,
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['panel', 'scrubber', 'drawer', 'popover'],
      description: 'Inspector organism to inspect',
    },
    tokenKind: {
      control: 'inline-radio',
      options: ['duration', 'resistance', 'effort'],
      description: 'Sample parsed Whiteboard token under inspection',
    },
    mode: {
      control: 'select',
      options: ['token', 'add', 'block', 'wiki', 'prose-tag', 'markdown'],
      description: 'Inspector editing mode',
    },
    useScrubber: { control: 'boolean', description: 'Expand tactile dial scrubber inside TokenInspectorPanel' },
    compact: { control: 'boolean', description: 'Compact layout density' },
  },
};

export default meta;
type Story = StoryObj<WhiteboardInspectorArgs>;

export const Workbench: Story = {
  render: (args) => <WhiteboardInspectorWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Whiteboard Inspector Modules"
      description="TokenInspectorPanel (Duration & Resistance), TokenScrubber, and WhiteboardInspectorDrawer inline."
      columns={2}
    >
      <MatrixCell label="TokenInspectorPanel — Duration" meta="10:00 countdown" align="stretch">
        <TokenInspectorPanel
          view={null}
          mode="token"
          inspection={SAMPLE_INSPECTION}
          token={DURATION_TOKEN}
          scope={EMPTY_SCOPE}
          docText={SAMPLE_DOC}
          showHeader
        />
      </MatrixCell>
      <MatrixCell label="TokenInspectorPanel — Resistance" meta="@24kg" align="stretch">
        <TokenInspectorPanel
          view={null}
          mode="token"
          inspection={SAMPLE_INSPECTION}
          token={RESISTANCE_TOKEN}
          scope={EMPTY_SCOPE}
          docText={SAMPLE_DOC}
          showHeader
        />
      </MatrixCell>
      <MatrixCell label="TokenScrubber" meta="vertical snap dial" align="stretch">
        <TokenScrubber
          label="Duration (Minutes)"
          options={MINUTE_OPTIONS}
          selectedValue="10"
          onSelect={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="WhiteboardInspectorDrawer" meta='layout="inline"' align="stretch">
        <WhiteboardInspectorDrawer
          open
          layout="inline"
          view={null}
          mode="token"
          inspection={SAMPLE_INSPECTION}
          token={EFFORT_TOKEN}
          scope={EMPTY_SCOPE}
          docText={SAMPLE_DOC}
          lastEditDiff={{ from: '12 KB Swings', to: '15 Kettlebell Swing' }}
          onClose={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
