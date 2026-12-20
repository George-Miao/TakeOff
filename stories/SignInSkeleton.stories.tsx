import type { Meta } from '@storybook/react-vite';
import { SignInSkeleton } from '@/components/Skeleton';

const meta = {
  title: 'Components/Shared/SignInSkeleton', component: SignInSkeleton,
  render: () => (
    <div className="login-right">
      <div className="login-form"><SignInSkeleton /></div>
    </div>
  ),
} satisfies Meta<typeof SignInSkeleton>;
export default meta;

export const Playground = { name: 'SignInSkeleton' };
