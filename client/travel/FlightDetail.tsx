import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ScrollArea } from '@base-ui/react/scroll-area';
import { BellOff, EyeOff, Pencil, Share2 } from 'lucide-react';
import { resolve } from '@shared/live';
import type { Flight, FlightActions, Report } from '@shared/model';
import { paths } from '@shared/navigation';
import { tripUpdates } from '@shared/trips';
import { Button } from '@/components/Button';
import { DialogPresence } from '@/components/Dialog';
import { Globe } from '@/components/Globe';
import { TrackPanel } from '@/components/TrackPanel';
import { FlightBoard, legRoute, RouteMap, Timeline } from '@/travel/Board';
import { Carrier, FlightNumber } from '@/travel/Itinerary';
import { ShareTrip } from '@/travel/ShareTrip';
import { TripEditor, tripPlan } from '@/travel/Trip';
import { dateLabel, useNow } from '@/travel/timing';
import { needsReview } from '@/travel/review';

export function FlightTitle({ flight }: { flight?: Flight }) {
  if (!flight) return 'Flight details';
  return (
    <span className="tf-detail-title">
      <span className="visually-hidden">Flight details</span>
      <FlightNumber flight={flight} compact />
      <time dateTime={flight.date}>{dateLabel(flight.date)}</time>
    </span>
  );
}

export function MissingFlight() {
  return (
    <div className="empty-state">
      <h3>Flight not found</h3>
      <p>This flight isn’t in your logbook on this device.</p>
      <Link className="btn" to={paths.logbook} replace>Open logbook</Link>
    </div>
  );
}

function ConfirmOutcome({ flight, save }: Pick<FlightActions, 'save'> & { flight: Flight }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function record(outcome: Flight['outcome']) {
    setBusy(true);
    setError('');
    try {
      await save([{ ...flight, outcome }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your choice.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tf-detail-section">
      <h3>Did you take this flight?</h3>
      <div className="tf-actions">
        <Button variant="primary" disabled={busy} onClick={() => record('flown')}>
          Mark as arrived
        </Button>
        <Button disabled={busy} onClick={() => record('canceled')}>
          Canceled
        </Button>
        <Button disabled={busy} onClick={() => record('skipped')}>
          Skipped
        </Button>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}

function AircraftFact({ label, saved, reported }: { label: string; saved?: string; reported?: string }) {
  if (!saved && !reported) return null;
  return (
    <div>
      <dt>{reported ? `Reported ${label.toLowerCase()}` : label}</dt>
      <dd>{reported || saved}</dd>
      {saved && reported && saved !== reported && <dd className="tf-saved">Saved: {saved}</dd>}
    </div>
  );
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button aria-label={label} aria-haspopup="dialog" onClick={onClick}>
      <Pencil size={14} aria-hidden /> Edit
    </Button>
  );
}

function RecordDetails({ flight, report, edit }: { flight: Flight; report?: Report; edit: () => void }) {
  return (
    <section className="tf-detail-section">
      <header className="tf-detail-row">
        <h3 className="tf-carrier"><Carrier flight={flight} /></h3>
        <EditButton label="Edit flight" onClick={edit} />
      </header>
      <dl className="tf-facts">
        {flight.operatingNumber && <div><dt>Operating flight</dt><dd>{flight.operatingNumber}</dd></div>}
        {flight.seat && <div><dt>Seat</dt><dd>{flight.seat}</dd></div>}
        {flight.cabin && <div><dt>Cabin</dt><dd>{flight.cabin}</dd></div>}
        <AircraftFact label="Aircraft" saved={flight.aircraft} reported={report?.aircraft} />
        <AircraftFact label="Registration" saved={flight.registration} reported={report?.registration} />
      </dl>
      {flight.notes && (
        <div className="tf-notes">
          <h4>Notes</h4>
          <p>{flight.notes}</p>
        </div>
      )}
    </section>
  );
}

function DetailScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollArea.Root className="tf-detail-scroll">
      <ScrollArea.Viewport className="tf-detail">
        <ScrollArea.Content style={{ minWidth: 0 }}>{children}</ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar className="tf-detail-scrollbar">
        <ScrollArea.Thumb className="tf-detail-thumb" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}

export function FlightDetail({
  flight,
  flights,
  reports,
  tracks,
  online,
  save,
  sync,
  edit,
  inspect,
  inline = false,
  updatesLimited,
}: FlightActions & { flight: Flight; inline?: boolean; updatesLimited?: boolean }) {
  const now = useNow();
  const report = resolve(reports[flight.id] ?? [], now);
  const [tripPanel, setTripPanel] = useState<'edit' | 'share'>();
  const plan = useMemo(() => tripPlan(flight, flights), [flight, flights]);
  const { mine, suggestions } = plan;
  const hidden = mine.some((leg) => leg.hidden);
  const muted = mine.some((leg) => leg.muted);
  const routes = useMemo(() => inline && mine.map((leg) =>
    legRoute(leg, resolve(reports[leg.id] ?? [], now), tracks[leg.id]),
  ), [inline, mine, reports, tracks, now]);
  const body = (
    <div className="tf-detail-body">
      <FlightBoard flight={flight} reports={reports[flight.id]} now={now} detail updatesLimited={updatesLimited} />
      {needsReview(flight, report, now) && <ConfirmOutcome flight={flight} save={save} />}
      <RecordDetails flight={flight} report={report} edit={() => edit(flight)} />
      <section className="tf-detail-section">
        <header className="tf-detail-row tf-trip-row">
          <h3>
            Trip <span className="tf-detail-meta">· {mine.length} {mine.length === 1 ? 'flight' : 'flights'}</span>
          </h3>
          <Button aria-label="Share trip" aria-haspopup="dialog" onClick={() => setTripPanel('share')}>
            <Share2 size={14} aria-hidden /> <span>Share</span>
          </Button>
          <EditButton label="Edit trip" onClick={() => setTripPanel('edit')} />
        </header>
        {(suggestions.size > 0 || hidden || muted) && (
          <div className="tf-options">
            {suggestions.size > 0 && (
              <span>
                Possible connection{' '}
                <b>
                  {Array.from(suggestions, ([id, connection], index) => (
                    <Fragment key={id}>
                      {index > 0 && ' or '}{connection.duration} at <abbr>{connection.airport}</abbr>
                    </Fragment>
                  ))}
                </b>
              </span>
            )}
            {hidden && <span><EyeOff size={14} aria-hidden /> Hidden</span>}
            {muted && <span><BellOff size={14} aria-hidden /> Muted</span>}
          </div>
        )}
        {mine.length > 1 && (
          <Timeline trips={[mine]} reports={reports} inspect={inspect} now={now} current={flight.id} />
        )}
        <DialogPresence>
          {tripPanel === 'share' ? (
            <ShareTrip legs={mine} online={online} edit={() => setTripPanel('edit')} close={() => setTripPanel(undefined)} />
          ) : tripPanel === 'edit' && (
            <TripEditor
              plan={plan}
              save={(choice) => save(tripUpdates(flight, plan, choice))}
              close={() => setTripPanel(undefined)}
            />
          )}
        </DialogPresence>
      </section>
      <TrackPanel flight={flight} info={tracks[flight.id]} online={online} sync={sync} />
    </div>
  );
  if (routes) {
    return (
      <>
        <Globe routes={routes} viewKey={`trip:${flight.tripId ?? flight.id}`} />
        <div className="tf-detail">{body}</div>
      </>
    );
  }
  return (
    <DetailScroll>
      <RouteMap flight={flight} report={report} info={tracks[flight.id]} />
      {body}
    </DetailScroll>
  );
}
