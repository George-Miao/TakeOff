import { useEffect, useState } from 'react';
import { Bell, BellRing, LoaderCircle } from 'lucide-react';
import { paths } from '@shared/navigation';
import { api } from '@/utils/api';
import { Banner } from './Banner';
import { Button } from './Button';

const scope = `${paths.trip}/`;
const denied = 'Allow notifications for this site in your device settings.';

function supported() {
  return 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator;
}

async function currentSubscription() {
  if (!supported() || Notification.permission !== 'granted') return null;
  const registration = await navigator.serviceWorker.getRegistration(scope);
  // getRegistration can also return the owner's less-specific root worker.
  if (registration?.scope !== new URL(scope, location.origin).href) return null;
  return registration.pushManager.getSubscription();
}

async function subscribe(publicKey: string) {
  if (!supported()) throw new Error('Web Push isn’t available here. On iPhone, open this trip from the Home Screen.');
  if (await Notification.requestPermission() !== 'granted') throw new Error(denied);
  const registration = await navigator.serviceWorker.register('/trip-sw.js', { scope });
  if (!registration.active) {
    const worker = registration.installing ?? registration.waiting;
    if (!worker) throw new Error('Could not start trip alerts.');
    await new Promise<void>((resolve, reject) => {
      const changed = () => {
        if (worker.state === 'activated') resolve();
        else if (worker.state === 'redundant') reject(new Error('Could not start trip alerts.'));
        else return;
        worker.removeEventListener('statechange', changed);
      };
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  const existing = await registration.pushManager.getSubscription();
  const key = existing?.options.applicationServerKey;
  if (existing && key) {
    const encoded = btoa(String.fromCharCode(...new Uint8Array(key))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    if (encoded === publicKey) return existing;
    // A replaced server (or restarted demo) cannot send to the old signing key.
    await existing.unsubscribe();
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

async function change(token: string, action: 'status' | 'subscribe' | 'unsubscribe', subscription: PushSubscription) {
  const result = await api<{ subscribed: boolean }>('/api/trip/push', { token, action, subscription });
  return result.subscribed;
}

export function TripAlerts({ token, publicKey }: { token: string; publicKey: string }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const subscription = await currentSubscription();
        const active = subscription && await change(token, 'status', subscription);
        if (current) setEnabled(!!active);
      } catch {
        if (current) setError('Could not check trip alerts.');
      } finally {
        if (current) setBusy(false);
      }
    }
    void load();
    return () => { current = false; };
  }, [token]);

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      // Other trips may still use this browser subscription. Remove only this link.
      const subscription = enabled ? await currentSubscription() : await subscribe(publicKey);
      setEnabled(subscription ? await change(token, enabled ? 'unsubscribe' : 'subscribe', subscription) : false);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotAllowedError') setError(denied);
      else if (e instanceof Error && !(e instanceof DOMException)) setError(e.message);
      else setError('Could not change trip alerts. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="icon" className="trip-alerts" aria-label="Trip alerts" aria-pressed={enabled} aria-busy={busy}
        disabled={busy} title={enabled ? 'Turn off trip alerts' : 'Turn on trip alerts'} onClick={toggle}>
        <Bell size={18} aria-hidden data-visible={!busy && !enabled} />
        <BellRing size={18} aria-hidden data-visible={!busy && enabled} />
        <LoaderCircle size={18} aria-hidden className={busy ? 'spin' : undefined} data-visible={busy} />
      </Button>
      <Banner message={error} error />
    </>
  );
}
