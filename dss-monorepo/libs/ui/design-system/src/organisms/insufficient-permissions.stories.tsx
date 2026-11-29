import type { Meta, StoryObj } from '@storybook/react-vite';

import { InsufficientPermission } from './insufficient-permissions';

const meta: Meta<typeof InsufficientPermission> = {
  title: 'Organisms/InsufficientPermission',
  component: InsufficientPermission,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { portalName: 'de administración' },
};

export default meta;
type Story = StoryObj<typeof InsufficientPermission>;

export const Default: Story = {};
