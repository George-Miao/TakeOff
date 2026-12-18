import { useEffect, useState } from 'react';
import { Route, Routes, useLocation, useMatch, useNavigate } from 'react-router';
import { CircleAlert, CloudCheck, CloudOff, Plus, RefreshCw, X } from 'lucide-react';
import type { Overview } from '@shared/http';
import type { Flight, FlightActions } from '@shared/model';
import { flightPath, flightRoute, paths } from '@shared/navigation';
import { Conflicts } from '@/components/Conflicts';
import { Dialog } from '@/components/Dialog';
import { Shell } from '@/components/Shell';
import { useDashboard } from '@/hooks/useDashboard';
import { ImportFlights } from '@/import/ImportFlights';
import { Flights } from '@/pages/Flights';
import { Logbook } from '@/pages/Logbook';
import { Preferences } from '@/pages/Settings';
import { FlightEditor } from '@/travel/Editor';
import { FlightDetail, FlightTitle } from '@/travel/FlightDetail';
import { api } from '@/utils/api';
import { useMediaQuery } from '@base-ui/react/unstable-use-media-query';

type Overlay = { type: 'edit'; flight?: Flight } | { type: 'import' } | { type: 'conflicts' };

type SyncProps = Pick<ReturnType<typeof useDashboard>, 'store' | 'online' | 'busy' | 'sync'> & { pending: boolean };

function SyncButton({ store, online, busy, sync, pending }: SyncProps) {
  const [hold, setHold] = useState(false);
  const syncing = online && (busy || !store.ready || (hold && !store.error && !pending));

  // Time the visible spin, not the request. Other sync callers never have to wait.
  useEffect(() => {
    setHold(syncing);
    if (!syncing) return;
    const timer = window.setTimeout(() => setHold(false), 500);
    return () => window.clearTimeout(timer);
  }, [syncing]);

  const badge = !online
    ? 'Offline'
    : syncing
      ? 'Syncing'
      : store.error
        ? 'Sync failed'
        : pending
          ? 'Pending changes'
          : 'Synced';
  const iconOnly = syncing || badge === 'Synced';
  const hint = `${badge}${store.pending ? ` · ${store.pending} pending` : ''}. Refresh now`;
  return (
    <button
      className="btn sync-button"
      data-synced={badge === 'Synced'}
      disabled={busy || syncing}
      title={syncing ? undefined : hint}
      aria-label={syncing ? 'Syncing' : hint}
      onClick={sync}
    >
      {iconOnly ? (
        <>
          <CloudCheck className="sync-cloud" />
          <RefreshCw className="spin" />
        </>
      ) : (
        <>
          {!online ? <CloudOff /> : pending ? <RefreshCw /> : <CloudCheck />}
          <span>{badge}</span>
        </>
      )}
    </button>
  );
}

export function Dashboard({ initial, exit, worker }: { initial: Overview; exit: () => void; worker: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const mobile = useMediaQuery('(max-width: 760px)', { noSsr: true });
  const flightId = useMatch(flightRoute)?.params.flightId;
  // A copied link has no background page. In-app links keep the original list and filters mounted.
  const from: string | undefined = flightId && location.state?.from;
  const page = flightId ? from ?? paths.flights : location.pathname;
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const { store, data, online, cached, error, setError, busy, sync, onChange, logout } = useDashboard(
    initial,
    exit,
    (id) => navigate(flightPath(id)),
  );

  useEffect(() => {
    setOverlay(null);
  }, [location.key]);

  function closeOverlay() {
    setOverlay(null);
  }
  function closeFlight() {
    if (from) void navigate(-1);
    else void navigate(paths.flights, { replace: true });
  }
  const props: FlightActions = {
    provider: data.usage.enabled ? data.usage.provider : undefined,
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
    async refresh(flight) {
      await store.sync();
      await api('/api/refresh', { id: flight.id });
      await sync();
    },
  };
  const detail = flightId ? store.flights.find((f) => f.id === flightId) : undefined;
  let panel;
  switch (overlay?.type) {
    case 'edit':
      panel = (
        <Dialog title={overlay.flight ? 'Edit flight' : 'Add flight'} close={closeOverlay}>
          <FlightEditor {...props} flight={overlay.flight} close={closeOverlay} />
        </Dialog>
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
  const pending = store.pending > 0 || store.conflicts.length > 0;
  const actions = (
    <div className="row flight-actions" role="group" aria-label="Flight actions">
      <SyncButton store={store} online={online} busy={busy} sync={sync} pending={pending} />
      <button className="btn primary" aria-label="Add flight" title="Add flight" onClick={() => props.edit()} disabled={!store.ready}>
        <Plus size={18} aria-hidden />
        <span>Add flight</span>
      </button>
    </div>
  );
  const pageActions = mobile ? actions : null;
  return (
    <>
      <Shell mobile={mobile} page={page} actions={actions}>
        {!online && (
          <div className="notice row" role="status">
            <CloudOff size={17} />
            Offline. Changes sync when you reconnect.
          </div>
        )}
        {store.conflicts.length > 0 && (
          <div className="notice row between">
            <span>{store.conflicts.length} conflicting changes</span>
            <button className="btn" onClick={() => setOverlay({ type: 'conflicts' })}>
              Review changes
            </button>
          </div>
        )}
        {(error || store.error) && (
          <div className="notice row error" role="alert">
            <CircleAlert size={18} />
            {error || store.error}
            {error && (
              <button className="icon-btn" aria-label="Dismiss" onClick={() => setError('')}>
                <X size={16} />
              </button>
            )}
          </div>
        )}
        {data.health.message && page === paths.flights && store.flights.some((f) => f.outcome === 'planned') && (
          <div className="notice row">
            <CircleAlert size={18} />
            {data.health.message}
          </div>
        )}
        {!store.ready ? (
          <p role="status">Opening logbook...</p>
        ) : (
          <Routes location={page}>
            <Route path={paths.flights} element={<Flights {...props} actions={pageActions} />} />
            <Route path={paths.logbook} element={<Logbook {...props} actions={pageActions} />} />
            <Route
              path={paths.settings}
              element={
                <Preferences
                  mobile={mobile}
                  actions={pageActions}
                  data={data}
                  online={online}
                  pending={pending}
                  offlineReady={worker && cached}
                  onChange={onChange}
                  onImport={() => setOverlay({ type: 'import' })}
                  onLogout={logout}
                />
              }
            />
          </Routes>
        )}
      </Shell>
      {store.ready && (flightId ? (
        <Dialog key={flightId} close={closeFlight} title={<FlightTitle flight={detail} />}>
          {detail ? <FlightDetail {...props} flight={detail} /> : <p>This flight isn’t in your logbook.</p>}
          {panel}
        </Dialog>
      ) : panel)}
    </>
  );
}
