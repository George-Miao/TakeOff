import { useCallback, useEffect, useRef, useState } from 'react';
import type { Overview } from '@shared/http';
import type { Settings } from '@shared/model';
import { clearFlights, useFlights } from '@/hooks/useFlights';
import { api, RequestError } from '@/utils/api';
import { forgetDevice, saveDevice } from '@/utils/device';

export function useDashboard(initial: Overview, exit: () => void) {
  const { account } = initial;
  const store = useFlights(initial);
  const [data, setData] = useState(initial);
  const [connection, setConnection] = useState<'online' | 'offline' | 'failed'>(navigator.onLine ? 'online' : 'offline');
  const [cached, setCached] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const active = useRef(true);
  const { sync: syncStore } = store;
  const sync = useCallback(async () => {
    if (!navigator.onLine || !active.current) {
      setConnection('offline');
      return;
    }
    const n = ++generation.current;
    setBusy(true);
    try {
      const result = await api<Overview>('/api/overview', undefined, account);
      if (n !== generation.current || !active.current) return;
      await syncStore();
      if (n !== generation.current || !active.current) return;
      setData(result);
      setConnection(navigator.onLine ? 'online' : 'offline');
      setError('');
      try {
        await saveDevice(result);
        setCached(true);
      } catch {
        setCached(false);
        setError('Could not save this device’s offline copy. Check available storage.');
      }
    } catch (err) {
      if (n === generation.current) {
        if (navigator.onLine && err instanceof RequestError) {
          setConnection('failed');
          setError(err.message);
        } else {
          setConnection('offline');
        }
      }
    } finally {
      if (n === generation.current) setBusy(false);
    }
  }, [account, syncStore]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!store.ready) return;
    function refreshVisible() {
      if (!document.hidden) void sync();
    }
    function offline() {
      setConnection('offline');
      setBusy(false);
    }
    refreshVisible();
    const interval = window.setInterval(refreshVisible, 60_000);
    window.addEventListener('offline', offline);
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [store.ready, sync]);

  async function onChange(value: Partial<Settings>) {
    const next = await api<Settings>('/api/settings', value, account);
    if (!active.current) return;
    generation.current++;
    setBusy(false);
    const changed = { ...data, settings: next };
    setData(changed);
    await saveDevice(changed);
  }
  async function logout() {
    active.current = false;
    generation.current++;
    setBusy(false);
    try {
      await clearFlights(account, async () => {
        const reg = await navigator.serviceWorker?.getRegistration('/');
        const subscription = await reg?.pushManager?.getSubscription();
        if (subscription) {
          const status = await api<{ subscribed: boolean }>('/api/push/status', subscription, account);
          if (status.subscribed) {
            await api('/api/unsubscribe', { endpoint: subscription.endpoint }, account);
          }
        }
        await api('/api/logout', {}, account);
        await forgetDevice(account);
      });
      exit();
    } catch (e) {
      active.current = true;
      throw e;
    }
  }

  const online = connection !== 'offline';
  const failed = connection === 'failed' || !!store.error || !cached;
  return { store, data, online, cached, error, setError, busy, failed, sync, onChange, logout };
}
