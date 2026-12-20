import { type ReactElement, type ReactNode, useState } from 'react';
import { Button } from '@/components/Button';
import { DialogPresence } from '@/components/Dialog';

export function EditorFrame({ children }: { children: ReactNode }) {
  return (
    <div className="tf-entry" style={{ width: '100%', maxWidth: 624, margin: '0 auto' }}>
      <fieldset className="tf-form-reset">{children}</fieldset>
    </div>
  );
}

// The app normally owns dismissal. Keep a way to reopen a dismissed example in isolation.
export function EditorDialog({ label, close, summary, children }: {
  label: string;
  close: () => void;
  summary?: ReactNode;
  children: (dismiss: () => void) => ReactElement;
}) {
  const [open, setOpen] = useState(true);
  function dismiss() {
    setOpen(false);
    close();
  }
  return (
    <>
      {!open && (
        <EditorFrame>
          <Button variant="primary" onClick={() => setOpen(true)}>
            {label}
          </Button>
          {summary}
        </EditorFrame>
      )}
      <DialogPresence>{open && children(dismiss)}</DialogPresence>
    </>
  );
}
