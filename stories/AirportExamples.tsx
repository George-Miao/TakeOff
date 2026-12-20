import { memo, useState } from 'react';
import { fn } from 'storybook/test';
import type { Flight, FlightActions } from '@shared/model';
import { statistics } from '@shared/stats';
import type { TripChoice } from '@shared/trips';
import { Conflicts } from '@/components/Conflicts';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { Globe } from '@/components/Globe';
import { Entries } from '@/history/Entries';
import { ownerRoutes } from '@/history/routes';
import { Ranking } from '@/history/Summary';
import { StatusRefresh } from '@/pages/Settings';
import { AirportField } from '@/travel/AirportField';
import { FlightBoard, Timeline } from '@/travel/Board';
import { FlightEditor } from '@/travel/Editor';
import { FlightDetail, FlightTitle } from '@/travel/FlightDetail';
import { initialTimes, TimeFields } from '@/travel/TimeFields';
import { TripFields, tripPlan } from '@/travel/Trip';
import { api } from '@/utils/api';
import { diverted, unlisted } from './editor';
import { EditorFrame } from './EditorFrame';
import { connection, history, now } from './fixtures';
import { booked } from './flightCases';
import { detailFrame } from './FlightFrames';
import { csv, diverted as imported } from './importData';
import { cases, InteractiveRow } from './InteractiveRow';
import { overview, useFlights, type Scenario } from './store';

const separate = [booked, { ...connection[1], tripId: undefined }];
export const airportSession = {
  flights: [...separate, diverted, unlisted],
  conflicts: [{ id: diverted.id, fields: ['from', 'to'], mine: diverted, server: { ...diverted, from: 'EWR', to: 'LGW' } }],
} satisfies Scenario;
const stats = statistics(history);
const routes = ownerRoutes(history, {});
const plan = tripPlan(booked, separate);
const review = cases(csv(imported));

function EditorExamples() {
  const [flight, setFlight] = useState(diverted);
  const [fields, setFields] = useState(() => initialTimes(flight));
  const [choice, setChoice] = useState<TripChoice>({ action: '' });
  return (
    <>
      <section className="panel stack mono-example">
        <h2>Flight editor</h2>
        <EditorFrame>
          <div className="tf-pair">
            <AirportField label="From" manual value={flight.from} onChange={(from) => setFlight({ ...flight, from })} />
            <AirportField label="To" manual value={flight.to} onChange={(to) => setFlight({ ...flight, to })} />
          </div>
          <TimeFields flight={flight} fields={fields} change={setFields} />
        </EditorFrame>
      </section>
      <section className="panel stack mono-example">
        <h2>Trip editor</h2>
        <EditorFrame><TripFields plan={plan} choice={choice} change={setChoice} /></EditorFrame>
      </section>
    </>
  );
}

// Slider changes only affect CSS. Keep the globe, open menus and edits alive while tuning.
export const AirportExamples = memo(function AirportExamples() {
  const { flights, conflicts, resolve, sync, save } = useFlights();
  const [selected, select] = useState<string>();
  const [editing, edit] = useState<Flight>();
  const detail = flights.find((flight) => flight.id === selected);
  const actions: FlightActions = {
    flights, save, sync, online: true, reports: overview.reports, tracks: overview.tracks,
    inspect: (flight) => select(flight.id), edit,
  };
  const editor = editing && (
    <FlightEditor
      {...actions} flight={editing} searchEnabled close={() => edit(undefined)}
      checks={{ defaultFrequency: overview.settings.checkFrequency, provider: overview.usage.provider, alerts: overview.health.alerts }}
    />
  );
  return (
    <div className="mono-inner mono-gallery">
      <section className="mono-grid" aria-label="Flights">
        <div className="tf-layout">
          <FlightBoard flight={booked} now={now} />
        </div>
        <div className="mono-column mono-routes">
          <Globe routes={routes} />
          <Timeline trips={[connection]} now={now} />
        </div>
      </section>
      <section className="lb" aria-label="Logbook">
        <div className="lb-rankings">
          <Ranking title="Top routes" rows={stats.routes} />
          <Ranking title="Top airports" rows={stats.airports} />
        </div>
        <Entries flights={flights} inspect={actions.inspect} />
      </section>
      <div className="mono-grid">
        <div className="mono-column">
          <section className="panel tf-detail" style={detailFrame} aria-label="Flight details">
            <div className="tf-detail-body"><FlightBoard flight={diverted} now={now} detail /></div>
          </section>
          <section className="panel stack mono-example">
            <h2>Import review</h2>
            <div className="ti-import ti-list">
              <InteractiveRow item={review.item} edit={fn()} choose={fn()} />
            </div>
          </section>
          <section className="panel stack mono-example">
            <h2>Sources</h2>
            <StatusRefresh flights={connection} data={overview} disabled={false} onRefresh={(id) => api('/api/refresh', { id })} />
          </section>
        </div>
        <div className="mono-column">
          <EditorExamples />
          <section className="panel stack mono-example">
            <h2>Sync conflict</h2>
            <Conflicts list={conflicts} decide={resolve} />
          </section>
        </div>
      </div>
      <DialogPresence>
        {detail ? (
          <Dialog key={detail.id} title={<FlightTitle flight={detail} />} close={() => select(undefined)}>
            <FlightDetail {...actions} flight={detail} />
            <DialogPresence>{editor}</DialogPresence>
          </Dialog>
        ) : editor}
      </DialogPresence>
    </div>
  );
});
