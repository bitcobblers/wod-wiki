import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface CardWorkbenchArgs {
  title: string;
  description: string;
  body: string;
  showBadge: boolean;
  showFooter: boolean;
}

const meta: Meta<typeof Card> = {
  title: '1. Atoms/Card',
  component: Card,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<CardWorkbenchArgs> = {
  args: {
    title: 'Fran Benchmark',
    description: '21-15-9 Thrusters (95 lb) & Pull-ups for time.',
    body: 'Quiet tonal focus plane lifted from the warm Mineral canvas by a 1px border hairline.',
    showBadge: true,
    showFooter: true,
  },
  argTypes: {
    title: { control: 'text' },
    description: { control: 'text' },
    body: { control: 'text' },
    showBadge: { control: 'boolean' },
    showFooter: { control: 'boolean' },
  },
  render: ({ title, description, body, showBadge, showFooter }) => (
    <Card className="max-w-lg">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          {showBadge && <Badge variant="secondary">Benchmark</Badge>}
        </div>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <p className="text-sm text-foreground leading-relaxed">{body}</p>
      </CardContent>
      {showFooter && (
        <CardFooter className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm">
            Inspect
          </Button>
          <Button size="sm">Start Timer</Button>
        </CardFooter>
      )}
    </Card>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl grid grid-cols-1 gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Standard Card</CardTitle>
          <CardDescription>Header, description, body, and action footer.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Ideal for workout summaries, WQL widget frames, and preference panels.
          </p>
        </CardContent>
        <CardFooter className="justify-end gap-2">
          <Button variant="ghost" size="sm">
            Cancel
          </Button>
          <Button size="sm">Save</Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Compact Info Card</CardTitle>
            <Badge variant="outline">Read-only</Badge>
          </div>
          <CardDescription>No footer when actions are not required.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            Last synced 2026-04-12 · 42 notes indexed
          </p>
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle>
            Long Wrapping Header Title for Periodized 12-Week Olympic Lifting and Metcon Cycle
          </CardTitle>
          <CardDescription>
            Verifies graceful line wrapping and spacing without horizontal overflow on 375px mobile viewports.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Badge>Olympic</Badge>
            <Badge variant="secondary">12 Weeks</Badge>
            <Badge variant="outline">4 Days / Week</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  ),
};
