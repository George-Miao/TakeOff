import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Overview } from '@shared/http';
import type { Settings } from '@shared/model';
import { clearFlights, useFlights } from '@/hooks/useFlights';
import { api, RequestError } from '@/utils/api';
import { forgetDevice, saveDevice } from '@/utils/device';

export function useDashboard(initial: Overview, exit: () => void, onFlight: (id?: string) => void) {
  const store = useFlights();
  const [data, setData] = useState(initial);
  const [connection, setConnection] = useState<'online' | 'offline' | 'failed'>(navigator.onLine ? 'online' : 'offline');
  const [cached, setCached] = useState(true);
  const [error, setError] = useState('');
  const openNotification = useEffectEvent(onFlight);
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
      await syncStore();
      const result = await api<Overview>('/api/overview');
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
  }, [syncStore]);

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
    function openFlight(event: MessageEvent) {
      if (event.data?.type !== 'flight') return;
      openNotification(event.data.id);
      void sync();
    }
    refreshVisible();
    const interval = window.setInterval(refreshVisible, 60_000);
    window.addEventListener('offline', offline);
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    navigator.serviceWorker?.addEventListener('message', openFlight);
    return () => {
      clearInterval(interval);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      navigator.serviceWorker?.removeEventListener('message', openFlight);
    };
  }, [store.ready, sync]);

  async function onChange(value: Partial<Settings>) {
    const next = await api<Settings>('/api/settings', value);
    generation.current++;
    setBusy(false);
    const changed = { ...data, settings: next };
    setData(changed);
    await saveDevice(changed);
  }
  async function logout() {
    active.current = false;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const subscription = await reg?.pushManager?.getSubscription();
      if (subscription) {
        await api('/api/unsubscribe', { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      await api('/api/logout', {});
      const channel = new BroadcastChannel('take-off-owner');
      channel.postMessage('logout');
      channel.close();
      await Promise.all([clearFlights(), forgetDevice()]);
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
