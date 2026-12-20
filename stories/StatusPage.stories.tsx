import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Button } from '@/components/Button';
import { StatusPage } from '@/components/Shell';
import { scenarios } from './scenarios';

type Example = {
  title: string;
  message: string;
  action: string;
  disabled: boolean;
  onAction: () => void;
};

const meta = {
  title: 'Components/Shared/StatusPage',
  args: {
    title: 'Private profile', message: 'Ask the traveler for a link to a specific trip.',
    action: '', disabled: false, onAction: fn(),
  },
  render: ({ title, message, action, disabled, onAction }) => (
    <StatusPage title={title} action={action && (
      <Button variant="primary" onClick={onAction} disabled={disabled}>{action}</Button>
    )}>
      {message}
    </StatusPage>
  ),
} satisfies Meta<Example>;
export default meta;

const unavailable = {
  title: 'Can’t load this profile', message: 'TakeOff will keep checking while this page is open.',
};
const examples = {
  PrivateProfile: {},
  PageNotFound: { render: () => <StatusPage variant="missing" /> },
  TripLinkUnavailable: { args: { title: 'Trip link unavailable', message: 'Ask the traveler to send you a new link.' } },
  Offline: { args: { title: 'You’re offline', message: 'This profile will open when you reconnect.' } },
  Unreachable: { args: { ...unavailable, action: 'Try again' } },
  Retrying: { args: { ...unavailable, action: 'Trying again…', disabled: true } },
  LogbookError: { args: { title: 'Can’t open your logbook', message: 'Unable to load flights.', action: 'Reload' } },
} satisfies Record<string, StoryObj<typeof meta>>;

export const Playground = { name: 'StatusPage', ...scenarios(examples, meta.args) };
