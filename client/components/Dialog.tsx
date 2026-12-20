import { createContext, type ReactElement, type ReactNode, useContext, useRef, useState } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/Button';

const FinishExit = createContext<(() => void) | null>(null);

// Keep the last panel, including its form state, until Base UI finishes closing it.
// The selection can disappear from a history change as well as a dismiss action.
export function DialogPresence({ children }: { children: ReactElement | null | undefined | false }) {
  const parentClosing = useContext(FinishExit);
  const active = !parentClosing && children;
  const [panel, setPanel] = useState(active);
  if (active && active !== panel) setPanel(active);
  if (!active && !panel) return null;
  return <FinishExit value={active ? null : () => setPanel(null)}>{active || panel}</FinishExit>;
}

export function Dialog({ title, titleAction, close, children }: {
  title: ReactNode;
  titleAction?: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const finishExit = useContext(FinishExit);
  return (
    <BaseDialog.Root
      open={!finishExit}
      onOpenChange={(open) => { if (!open && !finishExit) close(); }}
      onOpenChangeComplete={(open) => { if (!open) finishExit?.(); }}
    >
      <BaseDialog.Portal className="dialog-layer">
        <BaseDialog.Backdrop className="dialog-backdrop" forceRender />
        <BaseDialog.Popup className="dialog" initialFocus={titleAction ? closeButton : undefined}>
          <div className="dialog-head row between">
            <BaseDialog.Title>{title}</BaseDialog.Title>
            {titleAction}
            <BaseDialog.Close ref={closeButton} render={<Button variant="icon" aria-label="Close" />}>
              <X />
            </BaseDialog.Close>
          </div>
          <div className="dialog-body">{children}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
