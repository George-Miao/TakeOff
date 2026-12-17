import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query';
import type { PublicProfile } from '@shared/http';
import { paths } from '@shared/navigation';
import { Shell } from '@/components/Shell';
import { Flights } from '@/pages/Flights';
import { Logbook } from '@/pages/Logbook';
import { api, RequestError } from '@/utils/api';

export function Profile() {
  const { pathname } = useLocation();
  const mobile = useMediaQuery('(max-width: 760px)', { noSsr: true });
  const [view, setView] = useState<PublicProfile>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    let serial = 0;
    let expiry: number | undefined;
    async function update() {
      const request = ++serial;
      if (document.hidden || !navigator.onLine) {
        setView(undefined);
        setError('Connect to view this page.');
        return;
      }
      try {
        const data = await api<PublicProfile>('/api/profile');
        if (!current || request !== serial) return;
        setView(data);
        setError('');
        clearTimeout(expiry);
        let deadline = Infinity;
        for (const trip of data.trips ?? []) {
          for (const leg of trip) {
            if (leg.report) deadline = Math.min(deadline, Date.parse(leg.report.validUntil));
          }
        }
        if (Number.isFinite(deadline))
          expiry = window.setTimeout(
            () => {
              setView(undefined);
              void update();
            },
            Math.max(1000, deadline - Date.now()),
          );
      } catch (e) {
        if (!current || request !== serial) return;
        setView(undefined);
        setError(
          e instanceof RequestError && e.status === 404
            ? 'This profile is not shared.'
            : 'Cannot reach this profile.',
        );
      }
    }
    void update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    for (const event of ['pageshow', 'offline', 'online']) window.addEventListener(event, update);
    return () => {
      current = false;
      clearInterval(timer);
      clearTimeout(expiry);
      document.removeEventListener('visibilitychange', update);
      for (const event of ['pageshow', 'offline', 'online']) window.removeEventListener(event, update);
    };
  }, []);
  const logbook = pathname === paths.profileLogbook;
  if (view && logbook && !view.years) return <Navigate replace to={paths.profile} />;
  return (
    <Shell mobile={mobile} page={pathname} profile={{ name: view?.name, showTabs: !!(view?.trips && view.years) }}>
      {!view ? (
        <p role="status">{error || 'Loading profile...'}</p>
      ) : view.years && (logbook || !view.trips) ? (
        <Logbook years={view.years} />
      ) : view.trips && (
        <Flights trips={view.trips} />
      )}
    </Shell>
  );
}
