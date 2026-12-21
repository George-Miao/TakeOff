import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import type { Overview } from '@shared/http';
import { flightPath, paths } from '@shared/navigation';
import { PageSkeleton } from '@/components/Skeleton';
import { Dashboard } from '@/components/Dashboard';
import { SignIn } from '@/pages/SignIn';
import { api, bindAccount, RequestError } from '@/utils/api';
import { currentAccount, readDevice, saveDevice } from '@/utils/device';

const expired = 'Sign in again to sync this device. Saved changes will be kept.';
const unavailable = 'Could not open your logbook. Connect and sign in again.';

export function Owner() {
  const { pathname, hash } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [initial, setInitial] = useState<Overview | null>();
  const [reason, setReason] = useState('');
  const [worker, setWorker] = useState(false);

  useEffect(() => {
    if (navigator.serviceWorker) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => setWorker(true))
        .catch(() => setWorker(false));
    }
    const result = params.get('oidc');
    const notification = params.has('notification') ? new URLSearchParams(hash.slice(1)) : undefined;
    if (result || notification) void navigate(pathname, { replace: true });
    let channel: BroadcastChannel | undefined;
    let stopped = false;

    function signOut(message = '') {
      stopped = true;
      channel?.close();
      setInitial(null);
      setReason(message);
    }
    const reconnect = () => signOut(expired);
    function resume(event: PageTransitionEvent) {
      // Back/forward cache restores a frozen document with its previous account.
      if (!event.persisted) return;
      setInitial(undefined);
      window.location.reload();
    }

    async function open() {
      if (result && result !== 'success') return signOut('OpenID Connect sign-in failed. Try again.');
      const previous = await currentAccount();
      let data: Overview | undefined;
      if (navigator.onLine) {
        try {
          // Do not send the previous user's account or show their cache while
          // the browser's (possibly changed) session is being identified.
          data = await api<Overview>('/api/overview', undefined, null);
        } catch (error) {
          if (error instanceof RequestError) {
            if (error.status === 401 && !result) return signOut(previous ? expired : '');
            return signOut(unavailable);
          }
          if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))) {
            return signOut(unavailable);
          }
        }
      }
      if (stopped) return;
      if (notification && (!data || data.account !== notification.get('account'))) return signOut();
      if (data) {
        try {
          await saveDevice(data, { previous });
        } catch (error) {
          // An existing copy still works at quota. Dashboard reports storage
          // failures on sync; a different user must never open that copy.
          if (previous !== data.account) throw error;
        }
        void navigator.storage?.persist?.();
      } else {
        if (result) return signOut(unavailable);
        data = await readDevice();
        if (!data) return signOut('Connect to your server to sign in.');
      }
      if (stopped) return;
      const { account } = data;
      channel = new BroadcastChannel(`take-off-owner:${account}`);
      channel.onmessage = (event) => {
        signOut();
        if (event.data === 'switch') window.location.replace(paths.flights);
      };
      if (await currentAccount() !== account) return signOut();
      if (stopped) return;
      bindAccount(account);
      if (notification) {
        void navigate(flightPath(notification.get('flight') ?? undefined), { replace: true });
      } else if (previous && previous !== account && pathname.startsWith(`${paths.flights}/`)) {
        window.location.replace(paths.flights);
        return;
      }
      setInitial(data);
    }

    window.addEventListener('needs-login', reconnect);
    window.addEventListener('pageshow', resume);
    void open().catch(() => {
      if (!stopped) signOut('Enable browser storage to open TakeOff.');
    });
    return () => {
      stopped = true;
      channel?.close();
      window.removeEventListener('needs-login', reconnect);
      window.removeEventListener('pageshow', resume);
    };
  }, []);
  if (initial === undefined) return <PageSkeleton page={pathname} variant="opening" />;
  return initial ? (
    <Dashboard key={initial.account} initial={initial} worker={worker} exit={() => setInitial(null)} />
  ) : (
    <SignIn reason={reason} />
  );
}
