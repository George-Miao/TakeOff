import { useEffect, useState } from 'react';
import type { Overview } from '@shared/http';
import { Brand } from '@/components/Shell';
import { Dashboard } from '@/components/Dashboard';
import { SignIn } from '@/pages/SignIn';
import { api } from '@/utils/api';
import { readDevice, saveDevice } from '@/utils/device';

export function Owner() {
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
      try {
        const cached = await readDevice();
        if (cached) setInitial(cached);
        else {
          setInitial(null);
        }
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
  if (initial === undefined)
    return (
      <div className="loading">
        <Brand />
      </div>
    );
  return initial ? (
    <Dashboard initial={initial} worker={worker} exit={() => setInitial(null)} />
  ) : (
    <SignIn onLogin={load} reason={reason} />
  );
}
