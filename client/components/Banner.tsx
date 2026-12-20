import { type ReactNode, useState } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { CircleAlert } from 'lucide-react';

export function Banner({ message, error, children }: {
  message?: string;
  error?: boolean;
  children?: ReactNode;
}) {
  // Preserve the text and its line breaks while the panel collapses.
  const [lastMessage, setLastMessage] = useState(message);
  if (message && message !== lastMessage) setLastMessage(message);
  return (
    <Collapsible.Root className="banner" open={!!message}>
      <Collapsible.Panel inert={!message}>
        <div className={error ? 'notice row error' : 'notice row'} role={error ? 'alert' : 'status'}>
          <CircleAlert size={18} aria-hidden />
          <span>{message || lastMessage}</span>
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
