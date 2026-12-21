import { Activity, useCallback, useEffect, useState } from 'react';
import { Route, Routes, useLocation, useMatch, useNavigate } from 'react-router';
import { Plus, X } from 'lucide-react';
import type { Overview } from '@shared/http';
import type { Flight, FlightActions } from '@shared/model';
import { flightPath, flightRoute, paths } from '@shared/navigation';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Conflicts } from '@/components/Conflicts';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { Globe } from '@/components/Globe';
import { Shell, StatusPage } from '@/components/Shell';
import { PageSkeleton } from '@/components/Skeleton';
import { SyncButton } from '@/components/SyncButton';
import { useDashboard } from '@/hooks/useDashboard';
import { ImportFlights } from '@/import/ImportFlights';
import { Flights } from '@/pages/Flights';
import { Logbook } from '@/pages/Logbook';
import { Preferences } from '@/pages/Settings';
import { FlightEditor } from '@/travel/Editor';
import { FlightDetail, FlightTitle, MissingFlight } from '@/travel/FlightDetail';
import { api } from '@/utils/api';
import { useSplitView } from '@/hooks/useSplitView';

type Overlay = { type: 'edit'; flight?: Flight } | { type: 'import' } | { type: 'conflicts' };

export function Dashboard({ initial, exit, worker }: { initial: Overview; exit: () => void; worker: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useSplitView();
  const mobile = !wide;
  const flightId = useMatch(flightRoute)?.params.flightId;
  // A copied link has no background page. In-app links keep the original list and filters mounted.
  const from: string | undefined = flightId && location.state?.from;
  const page = flightId ? from ?? paths.flights : location.pathname;
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const { store, data, online, cached, error, setError, busy, failed, sync, onChange, logout } = useDashboard(initial, exit);

  // Drop nested editors before rendering the new route, not after its first paint.
  const [overlayKey, setOverlayKey] = useState(location.key);
  if (overlayKey !== location.key) {
    setOverlayKey(location.key);
    setOverlay(null);
  }

  function closeOverlay() {
    setOverlay(null);
  }
  const closeFlight = useCallback(() => {
    if (from) void navigate(-1);
    else void navigate(paths.flights, { replace: true });
  }, [from, navigate]);
  const inPanel = wide && !!flightId && store.ready;
  const updatesLimited = !!data.health.message && page === paths.flights && store.flights.some((f) => f.outcome === 'planned');
  useEffect(() => {
    if (!inPanel) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      closeFlight();
    }
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [inPanel, closeFlight]);
  if (!store.ready && store.error) {
    return (
      <StatusPage
        title="Can’t open your logbook"
        action={<Button variant="primary" onClick={() => window.location.reload()}>Reload</Button>}
      >
        {store.error}
      </StatusPage>
    );
  }
  const props: FlightActions = {
    flights: store.flights,
    reports: data.reports,
    tracks: data.tracks,
    online,
    sync,
    async save(flights, remove) {
      await store.save(flights, remove);
      if (flightId && remove?.includes(flightId)) closeFlight();
      if (online) void sync();
    },
    edit: (flight) => setOverlay({ type: 'edit', flight }),
    inspect: (flight) => navigate(flightPath(flight.id), {
      replace: !!flightId,
      state: flightId ? location.state : { from: page },
    }),
  };
  async function refreshFlight(id: string) {
    await store.sync();
    try {
      await api('/api/refresh', { id });
    } finally {
      // A lookup can use allowance even if the provider finds no match.
      await sync();
    }
  }
  const detail = flightId ? store.flights.find((f) => f.id === flightId) : undefined;
  const flightDetail = detail && (
    <FlightDetail
      {...props} flight={detail} inline={inPanel} updatesLimited={inPanel && updatesLimited}
      usage={data.usage} pending={store.pending > 0} onRefresh={refreshFlight}
    />
  );
  let panel;
  switch (overlay?.type) {
    case 'edit':
      panel = (
        <FlightEditor
          {...props} flight={overlay.flight} searchEnabled={data.usage.enabled && data.usage.used < data.usage.limit} close={closeOverlay}
          checks={{ defaultFrequency: data.settings.checkFrequency, provider: data.usage.provider, alerts: data.health.alerts }}
        />
      );
      break;
    case 'import':
      panel = (
        <Dialog title="Import flight history" close={closeOverlay}>
          <ImportFlights flights={store.flights} save={props.save} close={closeOverlay} />
        </Dialog>
      );
      break;
    case 'conflicts':
      panel = (
        <Dialog title="Review changes" close={closeOverlay}>
          <Conflicts list={store.conflicts} decide={store.resolve} />
        </Dialog>
      );
  }
  const actions = (
    <div className="row flight-actions" role="group" aria-label="Flight actions">
      <SyncButton online={online} busy={busy || (online && !store.ready)} failed={failed} pending={store.pending} onSync={sync} />
      <Button variant="primary" aria-label="Add flight" title="Add flight" onClick={() => props.edit()} disabled={!store.ready}>
        <Plus size={18} aria-hidden />
      </Button>
    </div>
  );
  return (
    <>
      <Shell mobile={mobile} page={page} actions={actions} detailId={inPanel ? flightId : undefined}>
        <Banner message={store.conflicts.length ? `${store.conflicts.length} conflicting changes` : undefined}>
          <Button onClick={() => setOverlay({ type: 'conflicts' })}>
            Review changes
          </Button>
        </Banner>
        <Banner message={error || store.error} error>
          {error && (
            <Button variant="icon" aria-label="Dismiss" onClick={() => setError('')}>
              <X size={16} />
            </Button>
          )}
        </Banner>
        {!store.ready ? (
          <PageSkeleton page={page} />
        ) : (
          <Activity mode={inPanel ? 'hidden' : 'visible'}>
            <Routes location={page}>
              <Route path={paths.flights} element={<Flights {...props} updatesLimited={updatesLimited} />} />
              <Route path={paths.logbook} element={<Logbook {...props} />} />
              <Route
                path={paths.settings}
                element={
                  <Preferences
                    mobile={mobile}
                    data={data}
                    online={online}
                    pending={store.pending > 0}
                    offlineReady={worker && cached}
                    onChange={onChange}
                    sync={sync}
                    onImport={() => setOverlay({ type: 'import' })}
                    onLogout={logout}
                  />
                }
              />
            </Routes>
          </Activity>
        )}
        {inPanel && (
          <section key={flightId} className="map-page tf-panel" aria-label="Flight details">
            <header className="tf-panel-head row between">
              <h1><FlightTitle flight={detail} /></h1>
              <Button variant="icon" aria-label="Close" onClick={closeFlight} autoFocus>
                <X aria-hidden />
              </Button>
            </header>
            {flightDetail ?? (
              <>
                <Globe routes={[]} viewKey="missing" />
                <MissingFlight />
              </>
            )}
          </section>
        )}
      </Shell>
      {store.ready && (
        <DialogPresence key={inPanel ? 'panel' : 'overlay'}>
          {flightId && !wide ? (
            <Dialog key={flightId} close={closeFlight} title={<FlightTitle flight={detail} />}>
              {flightDetail ?? <MissingFlight />}
              <DialogPresence>{panel}</DialogPresence>
            </Dialog>
          ) : panel}
        </DialogPresence>
      )}
    </>
  );
}
