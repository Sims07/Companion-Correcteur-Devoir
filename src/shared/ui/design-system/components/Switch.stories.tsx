import type { Meta, StoryObj } from '@storybook/react';
import { Switch } from './Switch.tsx';

const meta = {
  title: 'Composants/Switch',
  component: Switch,
  tags: ['autodocs'],
  args: { 'aria-label': 'Mode Laboratoire' },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Desactive: Story = { args: { defaultChecked: false } };
export const Active: Story = { args: { defaultChecked: true } };
export const Indisponible: Story = { args: { disabled: true, defaultChecked: false } };
export const ActiveVerrouille: Story = { args: { disabled: true, defaultChecked: true } };
