/**
 * 3. Organisms / Analytics & WQL / WQL Example Gallery
 *
 * Canonical live WQL showcase executing every query card through QueryService
 * over the seeded corpus journals (`inMemoryEventStore` -> QueryService -> renderer).
 */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { GallerySectionView } from './gallery/GalleryCard';
import { SECTION_ORDER, type GallerySection } from './gallery/galleryManifest';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

interface WqlGalleryWorkbenchArgs {
  section: GallerySection;
}

const meta: Meta<WqlGalleryWorkbenchArgs> = {
  title: '3. Organisms/Analytics & WQL/WQL Example Gallery',
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: {
    section: 'auto',
  },
  argTypes: {
    section: {
      control: 'select',
      options: [...SECTION_ORDER],
      description: 'WQL gallery section to execute live against seeded journals',
    },
  },
};

export default meta;
type Story = StoryObj<WqlGalleryWorkbenchArgs>;

export const Workbench: Story = {
  render: (args) => (
    <WorkbenchStage
      title="WQL Example Gallery"
      description="Live-executed WQL gallery cards across all widget types, aggregators, and query families."
      maxWidth="full"
      footer={
        <StateBar
          items={[
            { label: 'section', value: args.section, tone: 'primary' },
            { label: 'sections', value: SECTION_ORDER.length },
          ]}
        />
      }
    >
      <GallerySectionView section={args.section} />
    </WorkbenchStage>
  ),
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WQL Gallery Highlights"
      description="Representative live query cards spanning auto-inference, KPI values, timeseries, and edge states."
      columns={1}
    >
      <MatrixCell label="Auto Inference" meta="section=auto" align="stretch">
        <GallerySectionView section="auto" />
      </MatrixCell>
      <MatrixCell label="KPI Value" meta="section=value" align="stretch">
        <GallerySectionView section="value" />
      </MatrixCell>
      <MatrixCell label="Edge States" meta="section=edge" align="stretch">
        <GallerySectionView section="edge" />
      </MatrixCell>
    </VariantMatrix>
  ),
};

function sectionStory(section: GallerySection): Story {
  return {
    parameters: { controls: { disable: true } },
    render: () => <GallerySectionView section={section} />,
  };
}

export const AutoInference: Story = sectionStory('auto');
export const ValueSection: Story = sectionStory('value');
export const TimeseriesSection: Story = sectionStory('timeseries');
export const BarSection: Story = sectionStory('bar');
export const TopListSection: Story = sectionStory('toplist');
export const StackedBarSection: Story = sectionStory('stacked-bar');
export const GoalRingsSection: Story = sectionStory('goal-rings');
export const ZoneDistributionSection: Story = sectionStory('zone-distribution');
export const TableSection: Story = sectionStory('table');
export const SummarySection: Story = sectionStory('summary');
export const RowsFindSection: Story = sectionStory('rows');
export const FindSection: Story = sectionStory('find');
export const EdgeStatesSection: Story = sectionStory('edge');
