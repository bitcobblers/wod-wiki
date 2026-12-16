import { useEffect, useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { Play } from 'lucide-react';
import {
  sectionField,
  sectionGeometry,
  type EditorSection,
  type SectionRect,
} from '@bitcobblers/wod-wiki-ui/extensions';
import { FrontmatterCompanion } from '@/components/organisms/editor/FrontmatterCompanion';
import { WhiteboardCompanion } from '@/components/organisms/editor/WhiteboardCompanion';
import { WidgetCompanion, type WidgetRegistry } from '@/components/organisms/editor/WidgetCompanion';
import { OverlayTrack } from '@/components/organisms/editor/OverlayTrack';
import type { SectionOverlayState } from '@/components/Editor/overlays/useOverlayWidthState';
import type { ScriptCommand } from '@/components/Editor/overlays/ScriptCommand';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const COMPANION_DOC = [
  '---',
  'title: Companion Showcase',
  'source_url: https://wod.wiki/docs/syntax',
  '---',
  '',
  '# Companion Showcase',
  '',
  '```time',
  '(3)',
  '  10 Power Cleans 135lb',
  '  12 Pull-ups',
  '  *1:00 Rest',
  '```',
  '',
  '```widget:summary',
  '{"headline":"Weekly Conditioning","metric":"4 sessions · 118 min"}',
  '```',
  '',
].join('\n');

const SAMPLE_REGISTRY: WidgetRegistry = new Map([
  [
    'summary',
    ({ config }) => (
      <div className="space-y-1 p-3 text-xs text-foreground">
        <div className="font-semibold">{String(config.headline ?? 'Summary Widget')}</div>
        <div className="font-mono text-muted-foreground">
          {String(config.metric ?? 'Ready')}
        </div>
      </div>
    ),
  ],
]);

const SAMPLE_COMMANDS: ScriptCommand[] = [
  {
    id: 'run',
    label: 'Run',
    icon: <Play className="size-3.5" />,
    primary: true,
    onClick: () => {},
  },
];

function useMockEditorView(doc: string): {
  hostRef: React.RefObject<HTMLDivElement | null>;
  view: EditorView | null;
  sections: EditorSection[];
} {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const [sections, setSections] = useState<EditorSection[]>([]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cmView = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [sectionField, sectionGeometry, EditorView.lineWrapping],
      }),
      parent: host,
    });
    setView(cmView);
    setSections(cmView.state.field(sectionField).sections);
    return () => {
      cmView.destroy();
      setView(null);
    };
  }, [doc]);

  return { hostRef, view, sections };
}

interface EditorCompanionsArgs {
  companion: 'whiteboard' | 'frontmatter' | 'widget' | 'overlayTrack';
  isActive: boolean;
  registeredWidget: boolean;
}

function EditorCompanionsWorkbench({ companion, isActive, registeredWidget }: EditorCompanionsArgs) {
  const { hostRef, view, sections } = useMockEditorView(COMPANION_DOC);

  const timeSection = useMemo(() => sections.find((s) => s.type === 'time'), [sections]);
  const frontmatterSection = useMemo(() => sections.find((s) => s.type === 'frontmatter'), [sections]);
  const widgetSection = useMemo(() => sections.find((s) => s.type === 'widget'), [sections]);

  const widths = useMemo(() => {
    const map = new Map<string, SectionOverlayState>();
    for (const sec of sections) {
      map.set(sec.id, {
        widthPercent: isActive ? 35 : 18,
        mode: isActive ? 'active' : 'inactive',
      } as unknown as SectionOverlayState);
    }
    return map;
  }, [sections, isActive]);

  const syntheticRect: SectionRect = {
    sectionId: timeSection?.id ?? 'time-0',
    type: 'time',
    top: 0,
    height: 180,
    firstLineHeight: 22,
  };

  return (
    <WorkbenchStage
      title="Editor Companions & OverlayTrack"
      description="Section-aligned overlay companions bound to live CodeMirror 6 sectionField state."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Companion', value: companion, tone: 'primary' },
            { label: 'Active', value: isActive ? 'expanded' : 'compact' },
            { label: 'Sections parsed', value: sections.length },
          ]}
        />
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="relative min-h-[260px] overflow-hidden rounded-lg border border-border bg-background p-3 font-mono text-xs">
          <div ref={hostRef} />
          {companion === 'overlayTrack' && view && (
            <OverlayTrack
              view={view}
              widths={widths}
              activeSectionId={timeSection?.id ?? null}
              cursorLine={timeSection ? timeSection.startLine + 2 : 1}
              renderSlot={(slot) => (
                <div className="pointer-events-auto rounded-md border border-border bg-card/95 px-2.5 py-1.5 text-[11px] font-medium text-foreground shadow-sm">
                  {slot.sectionType} · {slot.isActive ? 'active' : 'idle'}
                </div>
              )}
            />
          )}
        </div>

        <div className="min-h-[260px] rounded-lg border border-border bg-card p-3">
          {view && companion === 'whiteboard' && timeSection && (
            <div className="relative h-[220px]">
              <WhiteboardCompanion
                sectionId={timeSection.id}
                view={view}
                isActive={isActive}
                widthPercent={isActive ? 35 : 18}
                cursorLine={timeSection.startLine + 2}
                stickyTopOffset={0}
                isPanelHovered={isActive}
                rect={syntheticRect}
                docVersion={1}
                commands={SAMPLE_COMMANDS}
              />
            </div>
          )}
          {view && companion === 'frontmatter' && frontmatterSection && (
            <FrontmatterCompanion
              sectionId={frontmatterSection.id}
              section={{
                ...frontmatterSection,
                type: 'embed',
                embed: {
                  type: 'link',
                  url: 'https://wod.wiki/docs/syntax',
                  label: 'Whiteboard Script Reference',
                },
              }}
              view={view}
              isActive={isActive}
              widthPercent={35}
              docVersion={1}
            />
          )}
          {view && companion === 'widget' && widgetSection && (
            <WidgetCompanion
              sectionId={widgetSection.id}
              widgetName={registeredWidget ? 'summary' : 'unknown-widget'}
              view={view}
              registry={SAMPLE_REGISTRY}
              docVersion={1}
            />
          )}
          {companion === 'overlayTrack' && (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              OverlayTrack renders scroll-synced section slots directly over the CM6 viewport on the left.
            </div>
          )}
        </div>
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<EditorCompanionsArgs> = {
  title: '3. Organisms/Editor & Authoring/Editor Companions',
  component: EditorCompanionsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    companion: 'whiteboard',
    isActive: true,
    registeredWidget: true,
  },
  argTypes: {
    companion: {
      control: 'select',
      options: ['whiteboard', 'frontmatter', 'widget', 'overlayTrack'],
      description: 'Which section companion organism to inspect',
    },
    isActive: { control: 'boolean', description: 'Expanded active cursor state vs compact idle strip' },
    registeredWidget: { control: 'boolean', description: 'Toggle registered vs fallback WidgetCompanion state' },
  },
};

export default meta;
type Story = StoryObj<EditorCompanionsArgs>;

export const Workbench: Story = {
  render: (args) => <EditorCompanionsWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <CompanionsMatrix />,
};

function CompanionsMatrix() {
  const { hostRef, view, sections } = useMockEditorView(COMPANION_DOC);
  const timeSection = sections.find((s) => s.type === 'time');
  const frontmatterSection = sections.find((s) => s.type === 'frontmatter');
  const widgetSection = sections.find((s) => s.type === 'widget');
  const rect: SectionRect = {
    sectionId: timeSection?.id ?? 'time-0',
    type: 'time',
    top: 0,
    height: 160,
    firstLineHeight: 22,
  };

  return (
    <div className="space-y-4">
      <div className="sr-only" ref={hostRef} />
      <VariantMatrix
        title="Editor Section Companions"
        description="FrontmatterCompanion, WhiteboardCompanion, WidgetCompanion (registered + fallback), and OverlayTrack."
        columns={2}
      >
        <MatrixCell label="FrontmatterCompanion (Embed Link)" meta="isActive={true}" align="stretch">
          {view && frontmatterSection ? (
            <div className="h-36">
              <FrontmatterCompanion
                sectionId={frontmatterSection.id}
                section={{
                  ...frontmatterSection,
                  type: 'embed',
                  embed: {
                    type: 'link',
                    url: 'https://wod.wiki/docs/syntax',
                    label: 'Whiteboard Script Reference',
                  },
                }}
                view={view}
                isActive
                widthPercent={35}
                docVersion={1}
              />
            </div>
          ) : null}
        </MatrixCell>
        <MatrixCell label="WhiteboardCompanion" meta="time fence" align="stretch">
          {view && timeSection ? (
            <div className="relative h-36">
              <WhiteboardCompanion
                sectionId={timeSection.id}
                view={view}
                isActive
                widthPercent={35}
                cursorLine={timeSection.startLine + 2}
                stickyTopOffset={0}
                isPanelHovered
                rect={rect}
                docVersion={1}
                commands={SAMPLE_COMMANDS}
              />
            </div>
          ) : null}
        </MatrixCell>
        <MatrixCell label="WidgetCompanion (Registered)" meta="widget:summary" align="stretch">
          {view && widgetSection ? (
            <WidgetCompanion
              sectionId={widgetSection.id}
              widgetName="summary"
              view={view}
              registry={SAMPLE_REGISTRY}
              docVersion={1}
            />
          ) : null}
        </MatrixCell>
        <MatrixCell label="WidgetCompanion (Unregistered)" meta="widget:missing" align="stretch">
          {view && widgetSection ? (
            <WidgetCompanion
              sectionId={widgetSection.id}
              widgetName="missing"
              view={view}
              registry={SAMPLE_REGISTRY}
              docVersion={1}
            />
          ) : null}
        </MatrixCell>
      </VariantMatrix>
    </div>
  );
}
