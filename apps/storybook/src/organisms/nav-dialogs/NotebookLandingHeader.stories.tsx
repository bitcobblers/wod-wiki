import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { getNotebookCapabilities } from '@bitcobblers/wod-wiki-core';
import { expect, userEvent, within } from 'storybook/test';
import { TEST_IDS } from '@/lib/testIds';
import type { LayoutMode } from '@app/lib/viewSettingsStorage';
import {
  experienceModeDefaultLayout,
  NotebookLandingHeader,
} from '@app/views/stream/NotebookLandingHeader';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface NotebookLandingHeaderWorkbenchArgs {
  slug: string;
  title: string;
  icon: string;
  description: string;
  origin: 'user' | 'default' | 'feed';
  isPublic: boolean;
  layout: LayoutMode;
  memberCount: number;
  datedCount: number;
  overrideCount: number;
  showReadme: boolean;
  publishing: boolean;
}

function NotebookLandingHeaderHarness({
  slug,
  title,
  icon,
  description,
  origin,
  isPublic: initialPublic,
  layout: initialLayout,
  memberCount,
  datedCount,
  overrideCount,
  showReadme,
  publishing,
}: NotebookLandingHeaderWorkbenchArgs) {
  const [layout, setLayout] = useState<LayoutMode>(initialLayout);
  const [isPublic, setIsPublic] = useState(initialPublic);
  const [readmeBody, setReadmeBody] = useState(
    'Focus on crisp barbell positions every Monday and Friday; log all working sets with explicit load units.',
  );
  const [lastEvent, setLastEvent] = useState('none');

  useEffect(() => {
    setLayout(initialLayout);
  }, [initialLayout]);

  useEffect(() => {
    setIsPublic(initialPublic);
  }, [initialPublic]);

  const caps = getNotebookCapabilities({ slug, origin });
  const clampedDated = Math.min(datedCount, memberCount);
  const undatedCount = Math.max(0, memberCount - clampedDated);

  return (
    <WorkbenchStage
      title="NotebookLandingHeader"
      description="Unified notebook workspace header with capability-gated visibility/publish/edit/delete controls, inline README editor, and Wiki/Calendar mode toggle."
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'origin', value: origin },
            { label: 'layout', value: layout, tone: 'primary' },
            { label: 'public', value: String(isPublic), tone: isPublic ? 'success' : 'default' },
            { label: 'lastEvent', value: lastEvent },
          ]}
        />
      }
    >
      <NotebookLandingHeader
        slug={slug}
        title={title}
        icon={icon || undefined}
        description={description || undefined}
        readmeBody={readmeBody}
        isPublic={isPublic}
        origin={origin}
        caps={caps}
        memberCount={memberCount}
        datedCount={clampedDated}
        undatedCount={undatedCount}
        overrideCount={overrideCount}
        layout={layout}
        publishing={publishing}
        onModeChange={(nextMode) => {
          setLayout(experienceModeDefaultLayout(nextMode));
          setLastEvent(`mode:${nextMode}`);
        }}
        onAddNote={() => setLastEvent('add-note')}
        onAddPage={() => setLastEvent('add-page')}
        onTogglePublic={() => {
          setIsPublic((prev) => !prev);
          setLastEvent('toggle-public');
        }}
        onEditNotebook={() => setLastEvent('edit-notebook')}
        onDeleteNotebook={() => setLastEvent('delete-notebook')}
        onOpenPublish={(targetSlug) => setLastEvent(`publish:${targetSlug}`)}
        onSaveReadme={async (next) => {
          setReadmeBody(next);
          setLastEvent('save-readme');
        }}
        renderedReadme={
          showReadme ? (
            <p className="text-sm text-foreground leading-relaxed">{readmeBody}</p>
          ) : undefined
        }
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof NotebookLandingHeader> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/NotebookLandingHeader',
  component: NotebookLandingHeader,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<NotebookLandingHeaderWorkbenchArgs> = {
  args: {
    slug: 'barbell-club',
    title: 'Barbell Club Q4',
    icon: '🏋️',
    description: '12-week snatch, clean & jerk, and front squat strength progression.',
    origin: 'user',
    isPublic: false,
    layout: 'cards',
    memberCount: 24,
    datedCount: 16,
    overrideCount: 3,
    showReadme: true,
    publishing: false,
  },
  argTypes: {
    slug: { control: 'text', description: 'Notebook slug (try "journal" or "guides" for built-in policies)' },
    title: { control: 'text' },
    icon: { control: 'text' },
    description: { control: 'text' },
    origin: {
      control: 'inline-radio',
      options: ['user', 'default', 'feed'],
    },
    isPublic: { control: 'boolean' },
    layout: {
      control: 'select',
      options: ['cards', 'rows', 'feed', 'agenda', 'planner'],
    },
    memberCount: { control: { type: 'number', min: 0, max: 200 } },
    datedCount: { control: { type: 'number', min: 0, max: 200 } },
    overrideCount: { control: { type: 'number', min: 0, max: 50 } },
    showReadme: { control: 'boolean' },
    publishing: { control: 'boolean' },
  },
  render: (args) => <NotebookLandingHeaderHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const calendarBtn = canvas.getByTestId(TEST_IDS.NOTEBOOK_MODE_CALENDAR);
    await userEvent.click(calendarBtn);
    await expect(calendarBtn).toHaveAttribute('aria-pressed', 'true');
    const editReadmeBtn = canvas.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN);
    await userEvent.click(editReadmeBtn);
    await expect(canvas.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toBeVisible();
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="NotebookLandingHeader Origin & Capability States"
      description="Compares private user notebooks, published user notebooks, built-in editable journal, and read-only community feeds."
      columns={1}
    >
      <MatrixCell label="User Notebook (Private, Wiki Mode)" meta="origin=user · canEdit/Delete/Publish" align="stretch">
        <NotebookLandingHeader
          slug="garage-conditioning"
          title="Garage Conditioning"
          icon="🔥"
          description="Short, repeatable 15-minute metcons and density EMOMs."
          isPublic={false}
          origin="user"
          caps={getNotebookCapabilities({ slug: 'garage-conditioning', origin: 'user' })}
          memberCount={18}
          datedCount={12}
          undatedCount={6}
          overrideCount={2}
          layout="cards"
          onModeChange={() => {}}
          onAddNote={() => {}}
          onAddPage={() => {}}
          onTogglePublic={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={() => {}}
          onOpenPublish={() => {}}
          onSaveReadme={async () => {}}
        />
      </MatrixCell>

      <MatrixCell label="Published User Notebook (With README)" meta="isPublic=true · renderedReadme" align="stretch">
        <NotebookLandingHeader
          slug="kettlebell-ballistics"
          title="Kettlebell Ballistics"
          icon="🔔"
          description="Public swing, snatch, and long-cycle benchmark templates."
          isPublic
          origin="user"
          caps={getNotebookCapabilities({ slug: 'kettlebell-ballistics', origin: 'user' })}
          memberCount={14}
          datedCount={4}
          undatedCount={10}
          overrideCount={1}
          layout="feed"
          onModeChange={() => {}}
          onAddNote={() => {}}
          onAddPage={() => {}}
          onTogglePublic={() => {}}
          onEditNotebook={() => {}}
          onDeleteNotebook={() => {}}
          onOpenPublish={() => {}}
          onSaveReadme={async () => {}}
          renderedReadme={
            <p className="text-sm text-muted-foreground">
              Benchmark protocols standardized at 24 kg (men) / 16 kg (women) competition bells.
            </p>
          }
        />
      </MatrixCell>

      <MatrixCell label="Built-In Journal Notebook" meta="isBuiltIn=true · cannot delete" align="stretch">
        <NotebookLandingHeader
          slug="journal"
          title="Workout Journal"
          icon="📓"
          description="Daily scheduled sessions, notes, and logged results."
          isPublic={false}
          origin="default"
          caps={getNotebookCapabilities({ slug: 'journal', origin: 'default' })}
          memberCount={84}
          datedCount={80}
          undatedCount={4}
          overrideCount={0}
          layout="agenda"
          onModeChange={() => {}}
          onAddNote={() => {}}
          onAddPage={() => {}}
          onEditNotebook={() => {}}
          onSaveReadme={async () => {}}
        />
      </MatrixCell>

      <MatrixCell label="Subscribed Community Feed Notebook" meta="origin=feed · read-only" align="stretch">
        <NotebookLandingHeader
          slug="crossfit-girls"
          title="CrossFit Girls"
          icon="⚡"
          description="Read-only benchmark catalog synced from sport-crossfit."
          isPublic
          origin="feed"
          caps={getNotebookCapabilities({ slug: 'crossfit-girls', origin: 'feed' })}
          memberCount={28}
          datedCount={0}
          undatedCount={28}
          overrideCount={4}
          layout="cards"
          onModeChange={() => {}}
          onAddNote={() => {}}
          onAddPage={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
