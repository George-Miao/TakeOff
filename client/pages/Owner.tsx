import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import type { Overview } from '@shared/http';
import { PageSkeleton } from '@/components/Skeleton';
import { Dashboard } from '@/components/Dashboard';
import { SignIn } from '@/pages/SignIn';
import { api } from '@/utils/api';
import { mockPreview, readDevice, saveDevice } from '@/utils/device';

export function Owner() {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const [initial, setInitial] = useState<Overview | null>();
  const [reason, setReason] = useState('');
  const [worker, setWorker] = useState(false);
  async function load() {
    const data = await api<Overview>('/api/overview');
    await saveDevice(data);
    setReason('');
    setInitial(data);
    void navigator.storage?.persist?.();
  }
  useEffect(() => {
    if (navigator.serviceWorker) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => setWorker(true))
        .catch(() => setWorker(false));
    }
    const channel = new BroadcastChannel('take-off-owner');
    channel.onmessage = (e) => {
      if (e.data === 'logout') {
        setInitial(null);
        setReason('');
      }
    };
    const reconnect = () => {
      setReason('Sign in again to sync this device. Saved changes will be kept.');
      setInitial(null);
    };
    window.addEventListener('needs-login', reconnect);
    void (async () => {
      const result = params.get('oidc');
      if (result) {
        setParams({}, { replace: true });
        if (result === 'success') {
          try {
            await load();
            return;
          } catch {
            setReason('Could not open your logbook. Connect and sign in again.');
          }
        } else {
          setReason('OpenID Connect sign-in failed. Try again with the owner account.');
        }
        setInitial(null);
        return;
      }
      try {
        const saved = await readDevice();
        if (!saved && mockPreview) await load();
        else setInitial(saved ?? null);
      } catch {
        setReason('Enable browser storage to open TakeOff.');
        setInitial(null);
      }
    })();
    return () => {
      channel.close();
      window.removeEventListener('needs-login', reconnect);
    };
  }, []);
  if (initial === undefined) return <PageSkeleton page={pathname} variant="opening" />;
  return initial ? (
    <Dashboard initial={initial} worker={worker} exit={() => setInitial(null)} />
  ) : (
    <SignIn onLogin={load} reason={reason} />
  );
}
