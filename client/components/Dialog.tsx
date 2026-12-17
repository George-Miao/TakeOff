import type { ReactNode } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

export function Dialog({ title, close, children }: { title: ReactNode; close: () => void; children: ReactNode }) {
  return (
    <BaseDialog.Root open onOpenChange={(open) => !open && close()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="dialog-backdrop" forceRender />
        <BaseDialog.Popup className="dialog">
          <div className="dialog-head row between">
            <BaseDialog.Title>{title}</BaseDialog.Title>
            <BaseDialog.Close className="icon-btn" aria-label="Close">
              <X />
            </BaseDialog.Close>
          </div>
          <div className="dialog-body">{children}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
