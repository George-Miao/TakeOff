import type { StoryObj } from '@storybook/react-vite';
import { monoLab } from './MonoLab';
import './martian-mono.css';

const meta = {
  title: 'Typography/Martian Mono',
  ...monoLab('Martian Mono'),
};

export default meta;
export const Playground: StoryObj<typeof meta> = {};
