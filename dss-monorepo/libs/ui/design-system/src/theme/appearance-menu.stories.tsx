import type { Meta, StoryObj } from '@storybook/react-vite';
import { AppearanceMenu } from './appearance-menu';

const meta = {
  title: 'Theme/AppearanceMenu',
  component: AppearanceMenu,
  tags: ['autodocs'],
  parameters: { layout: 'centered' },
} satisfies Meta<typeof AppearanceMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="flex min-h-24 items-center gap-4 rounded-xl border border-border bg-background p-8 text-foreground">
      <span className="text-sm">Apariencia</span>
      <AppearanceMenu />
    </div>
  ),
};
