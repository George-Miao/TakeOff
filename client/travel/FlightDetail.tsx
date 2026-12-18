import { useMemo, useState, type ReactNode } from 'react';
import { ScrollArea } from '@base-ui/react/scroll-area';
import { BellOff, BriefcaseBusiness, EyeOff, NotebookPen, Pencil, Plane } from 'lucide-react';
import { resolve } from '@shared/live';
import type { Flight, FlightActions, Report } from '@shared/model';
import { tripUpdates } from '@shared/trips';
import { TrackPanel } from '@/components/TrackPanel';
import { FlightBoard, RouteMap, Timeline } from '@/travel/Board';
import { carrierName, FlightNumber } from '@/travel/Itinerary';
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
        <button type="button" className="btn primary" disabled={busy} onClick={() => record('flown')}>
          Mark as arrived
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => record('canceled')}>
          Canceled
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => record('skipped')}>
          Skipped
        </button>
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

function RecordDetails({ flight, report, edit }: { flight: Flight; report?: Report; edit: () => void }) {
  return (
    <section className="tf-detail-section">
      <div className="tf-detail-row">
        <Plane className="tf-detail-icon" aria-hidden />
        <div>
          <h3>{carrierName(flight) || 'Flight'}</h3>
          {flight.operatingNumber && <small>Operating flight <b>{flight.operatingNumber}</b></small>}
        </div>
        <button type="button" className="btn quiet" onClick={edit}>
          <Pencil size={15} aria-hidden /> Edit flight
        </button>
      </div>
      <dl className="tf-facts">
        {flight.seat && <div><dt>Seat</dt><dd>{flight.seat}</dd></div>}
        {flight.cabin && <div><dt>Cabin</dt><dd>{flight.cabin}</dd></div>}
        <AircraftFact label="Aircraft" saved={flight.aircraft} reported={report?.aircraft} />
        <AircraftFact label="Registration" saved={flight.registration} reported={report?.registration} />
      </dl>
      {flight.notes && (
        <div className="tf-detail-row">
          <NotebookPen className="tf-detail-icon tf-note-icon" aria-hidden />
          <div>
            <h3>Notes</h3>
            <p className="tf-notes">{flight.notes}</p>
          </div>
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
  provider,
  flight,
  flights,
  reports,
  tracks,
  online,
  save,
  sync,
  refresh,
  edit,
  inspect,
}: FlightActions & { flight: Flight }) {
  const now = useNow();
  const report = resolve(reports[flight.id] ?? [], now);
  const [editingTrip, setEditingTrip] = useState(false);
  const plan = useMemo(() => tripPlan(flight, flights), [flight, flights]);
  const { mine, suggestions } = plan;
  const hidden = mine.some((leg) => leg.hidden || leg.source === 'flightaware');
  const muted = mine.some((leg) => leg.muted);
  return (
    <DetailScroll>
      <RouteMap flight={flight} report={report} info={tracks[flight.id]} online={online} now={now} />
      <div className="tf-detail-body">
        <FlightBoard
          provider={provider}
          flight={flight}
          reports={reports[flight.id]}
          online={online}
          now={now}
          refresh={refresh}
          detail
        />
        {needsReview(flight, report, now) && <ConfirmOutcome flight={flight} save={save} />}
        <RecordDetails flight={flight} report={report} edit={() => edit(flight)} />
        <section className="tf-detail-section">
          <div className="tf-detail-row">
            <BriefcaseBusiness className="tf-detail-icon tf-trip-icon" aria-hidden />
            <div>
              <h3>{mine.length > 1 ? `Trip · ${mine.length} flights` : 'Trip'}</h3>
              {suggestions.size > 0 && (
                <small>Possible connection <b>{[...suggestions.values()].join(' or ')}</b></small>
              )}
              {(hidden || muted) && (
                <div className="tf-options">
                  {hidden && <span><EyeOff size={14} aria-hidden /> Hidden</span>}
                  {muted && <span><BellOff size={14} aria-hidden /> Muted</span>}
                </div>
              )}
            </div>
            <button type="button" className="btn quiet" onClick={() => setEditingTrip(true)}>
              <Pencil size={15} aria-hidden /> Edit trip
            </button>
          </div>
          {mine.length > 1 && (
            <Timeline legs={mine} reports={reports} inspect={inspect} now={now} current={flight.id} />
          )}
          {editingTrip && (
            <TripEditor
              plan={plan}
              save={(choice) => save(tripUpdates(flight, plan, choice))}
              close={() => setEditingTrip(false)}
            />
          )}
        </section>
        <TrackPanel flight={flight} info={tracks[flight.id]} online={online} sync={sync} />
      </div>
    </DetailScroll>
  );
}
