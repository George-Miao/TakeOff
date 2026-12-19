import type { StoryObj } from '@storybook/react-vite';
import { monoLab } from './MonoLab';
import './victor-mono.css';

const meta = {
  title: 'Design Token/Victor Mono',
  ...monoLab('Victor Mono'),
};

export default meta;
export const Playground: StoryObj<typeof meta> = { name: 'Victor Mono' };
