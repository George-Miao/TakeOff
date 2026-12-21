import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useSplitView } from '@/hooks/useSplitView';
import type { PublicProfile } from '@shared/http';
import { paths, profilePath, publicPage } from '@shared/navigation';
import { Button } from '@/components/Button';
import { Shell, StatusPage } from '@/components/Shell';
import { PageSkeleton } from '@/components/Skeleton';
import { Flights } from '@/pages/Flights';
import { Logbook } from '@/pages/Logbook';
import { api, RequestError } from '@/utils/api';

export function Profile() {
  const { pathname } = useLocation();
  const page = publicPage(pathname);
  if (!page) return <StatusPage variant="missing" />;
  const token = page === paths.trip ? pathname.slice(paths.trip.length + 1) : undefined;
  const handle = token === undefined ? pathname.split('/')[2].toLowerCase() : undefined;
  return <PublicPage key={token ?? handle} pathname={page} handle={handle} token={token} />;
}

function PublicPage({ pathname, handle, token }: { pathname: string; handle?: string; token?: string }) {
  const mobile = !useSplitView();
  const [result, setResult] = useState<PublicProfile | 'offline' | 'unshared' | 'unreachable' | 'retrying'>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let serial = 0;
    let expiry: number | undefined;
    async function update() {
      const request = ++serial;
      if (document.hidden || !navigator.onLine) {
        setResult(document.hidden ? undefined : 'offline');
        return;
      }
      try {
        const data = token === undefined
          ? await api<PublicProfile>(`/api/profile/${handle}`)
          : await api<PublicProfile>('/api/trip', { token });
        if (!current || request !== serial) return;
        setResult(data);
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
              setResult(undefined);
              void update();
            },
            Math.max(1000, deadline - Date.now()),
          );
      } catch (e) {
        if (!current || request !== serial) return;
        setResult(e instanceof RequestError && e.status === 404 ? 'unshared' : 'unreachable');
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
  }, [handle, token, attempt]);

  const trip = token !== undefined;
  if (result === 'unshared') {
    return trip ? (
      <StatusPage title="Trip link unavailable">Ask the traveler to send you a new link.</StatusPage>
    ) : (
      <StatusPage title="Private profile">Ask the traveler for a link to a specific trip.</StatusPage>
    );
  }
  if (result === 'offline') {
    return (
      <StatusPage title="You’re offline">
        This {trip ? 'trip' : 'profile'} will open when you reconnect.
      </StatusPage>
    );
  }
  if (result === 'unreachable' || result === 'retrying') {
    const retrying = result === 'retrying';
    const retry = () => {
      setResult('retrying');
      setAttempt(attempt + 1);
    };
    return (
      <StatusPage
        title={trip ? 'Can’t load this trip' : 'Can’t load this profile'}
        action={
          <Button variant="primary" onClick={retry} disabled={retrying}>
            {retrying ? 'Trying again…' : 'Try again'}
          </Button>
        }
      >
        TakeOff will keep checking while this page is open.
      </StatusPage>
    );
  }

  const logbook = pathname === paths.profileLogbook;
  if (handle && result && logbook && !result.years) return <Navigate replace to={profilePath(handle)} />;
  return (
    <Shell
      mobile={mobile}
      page={pathname}
      profile={{ handle, name: result?.name, avatar: result?.avatar, showTabs: !!(result?.trips && result.years) }}
    >
      {!result ? (
        <PageSkeleton page={pathname} />
      ) : result.years && (logbook || !result.trips) ? (
        <Logbook years={result.years} />
      ) : result.trips && (
        <Flights trips={result.trips} link={trip ? { token, publicKey: result.publicKey } : undefined} />
      )}
    </Shell>
  );
}
