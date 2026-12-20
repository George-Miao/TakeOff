import { useEffect, useState } from 'react';
import { CloudAlert, CloudCheck, CloudOff, CloudUpload, RefreshCw } from 'lucide-react';
import { Button } from '@/components/Button';
import '@/components/sync-button.css';

const indicators = {
  offline: { icon: CloudOff, label: 'Offline', color: 'var(--color-text-danger)' },
  failed: { icon: CloudAlert, label: 'Sync failed', color: 'var(--color-text-danger)' },
  pending: { icon: CloudUpload, label: 'Pending changes', color: 'var(--color-text-subtle)' },
  synced: { icon: CloudCheck, label: 'Synced', color: 'var(--color-text-positive)' },
};

interface Props {
  online: boolean;
  busy: boolean;
  failed: boolean;
  pending: number;
  onSync: () => void;
}

export function SyncButton({ online, busy, failed, pending, onSync }: Props) {
  const [hold, setHold] = useState(false);
  const spinning = busy || hold;

  // Keep a short sync visible without delaying the request or its callers.
  useEffect(() => {
    if (!spinning) return;
    setHold(true);
    const timer = window.setTimeout(() => setHold(false), 500);
    return () => window.clearTimeout(timer);
  }, [spinning]);

  const result = !online ? 'offline' : failed ? 'failed' : pending ? 'pending' : 'synced';
  // Fade out the previous result, not a speculative check mark during a retry.
  const [shown, setShown] = useState<keyof typeof indicators>(result);
  if (!spinning && shown !== result) setShown(result);
  const { icon: Icon, label, color } = indicators[shown];
  const hint = `${label}${pending ? ` (${pending})` : ''}. Refresh now`;
  return (
    <Button
      variant="icon" className="sync-button"
      disabled={spinning}
      aria-busy={spinning}
      aria-label={spinning ? 'Syncing' : hint}
      title={spinning ? undefined : hint}
      onClick={onSync}
    >
      <span aria-hidden><Icon size={18} color={color} /></span>
      <RefreshCw className="spin" size={18} aria-hidden />
    </Button>
  );
}
