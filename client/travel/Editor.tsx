import { type FormEvent, useMemo, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, Trash2 } from 'lucide-react';
import { flightSchema, type Flight, type FlightActions } from '@shared/model';
import { tripUpdates, type TripChoice } from '@shared/trips';
import { Dropdown } from '@/components/Dropdown';
import { NotesField } from '@/components/NotesField';
import { AirportField } from '@/travel/AirportField';
import { origins } from '@/travel/Board';
import { outcomes } from '@/travel/Itinerary';
import { Lookup, manualFlight } from '@/travel/Lookup';
import { initialTimes, instant, TimeFields, withTimes } from '@/travel/TimeFields';
import { TripEditor, tripPlan } from '@/travel/Trip';
import { dateLabel, today } from '@/travel/timing';
import '@/travel/editor.css';

type EditorProps = FlightActions & { flight?: Flight; close: () => void };
type TextField = 'number' | 'operatingNumber' | 'airline' | 'seat' | 'cabin' | 'aircraft' | 'registration';
const records = flightSchema.shape.outcome.options.map((value) => ({ value, label: outcomes[value] }));

function Entry({
  seed,
  back,
  flights,
  save,
  close,
}: Pick<EditorProps, 'flights' | 'save' | 'close'> & {
  seed: Flight;
  back?: () => void;
}) {
  // Keep the save callback paired with the exact records used to seed this draft.
  const [snapshot] = useState(() => ({ initial: seed, flights, save }));
  const { initial } = snapshot;
  const adding = !!back;
  const manual = initial.source === 'manual';
  const [draft, setDraft] = useState(initial);
  const [fields, setFields] = useState(() => initialTimes(initial));
  const [choice, setChoice] = useState<TripChoice>({ action: '' });
  const [plan, setPlan] = useState<ReturnType<typeof tripPlan>>();
  const [outcomeEdited, setOutcomeEdited] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { date, from, to, number } = draft;
  const outcome: Flight['outcome'] =
    adding && !outcomeEdited && initial.outcome === 'planned' && date && date < today(from)
      ? manual
        ? 'flown'
        : 'review'
      : draft.outcome;
  function openTrip() {
    const leg = { ...draft, outcome };
    for (const key of ['departure', 'arrival', 'actualDeparture', 'actualArrival'] as const) {
      leg[key] = instant(key, initial, leg, fields);
    }
    setPlan(tripPlan(leg, snapshot.flights));
  }
  const duplicate = useMemo(() => {
    if (!adding || !number) return false;
    const normalized = number.toUpperCase().replace(/\s+/g, '');
    return snapshot.flights.some(
      (f) =>
        f.date === date &&
        f.from === from &&
        f.to === to &&
        f.number.toUpperCase().replace(/\s+/g, '') === normalized,
    );
  }, [adding, date, from, to, number, snapshot]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || deleting) return;
    setError('');
    setBusy(true);
    try {
      const record = withTimes(initial, { ...draft, number: number.trim().toUpperCase(), outcome }, fields);
      const parsed = flightSchema.safeParse(record);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`Check ${issue.path.join(' ')}: ${issue.message}`);
      }
      const flight = parsed.data;
      await snapshot.save(adding ? tripUpdates(flight, tripPlan(flight, snapshot.flights), choice) : [flight]);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save this flight.');
      setBusy(false);
    }
  }
  async function remove() {
    setError('');
    setBusy(true);
    try {
      await snapshot.save([], [initial.id]);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete this flight.');
      setBusy(false);
    }
  }
  function text(key: TextField, label: string, optional = false) {
    const uppercase = key === 'number' || key === 'operatingNumber' || key === 'registration' || key === 'seat';
    return (
      <label className="field">
        <span>
          {label}
          {optional && <small> · Optional</small>}
        </span>
        <input
          name={key}
          value={draft[key] ?? ''}
          maxLength={key === 'number' ? 16 : 130}
          autoCapitalize={uppercase ? 'characters' : 'words'}
          autoCorrect="off"
          autoComplete="off"
          onChange={(e) => {
            const value = uppercase ? e.currentTarget.value.toUpperCase() : e.currentTarget.value;
            setDraft({ ...draft, [key]: key === 'number' ? value : value || undefined });
          }}
        />
      </label>
    );
  }
  return (
    <form onSubmit={submit} className="tf-entry">
      <fieldset className="tf-form-reset" disabled={busy}>
        {back && (
          <div className="tf-entry-title">
            <button type="button" autoFocus className="btn quiet" onClick={back}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to search
            </button>
            <strong>{manual ? 'Manual entry' : `Review · ${origins[initial.source]}`}</strong>
          </div>
        )}
        {manual && adding && (
          <small className="muted">
            For a past flight, just enter the airports and local date. Check the outcome before saving.
          </small>
        )}
        <div className="tf-pair">
          <AirportField
            label="From"
            value={from}
            onChange={(value) => setDraft({ ...draft, from: value })}
            manual
          />
          <AirportField label="To" value={to} onChange={(value) => setDraft({ ...draft, to: value })} manual />
        </div>
        <div className="tf-pair">
          <label className="field">
            Departure date
            <input
              type="date"
              name="date"
              required
              value={date}
              onChange={(e) => setDraft({ ...draft, date: e.currentTarget.value })}
            />
            <small className="muted">At the departure airport</small>
          </label>
          {text('number', 'Flight number', true)}
        </div>
        <div className="field">
          <Dropdown
            label="Your flight record"
            showLabel
            name="outcome"
            items={records}
            value={outcome}
            onChange={(outcome) => {
              setOutcomeEdited(true);
              setDraft({ ...draft, outcome });
            }}
          />
          <small className="muted">Only flights marked as arrived count toward your logbook totals.</small>
        </div>
        <TimeFields flight={draft} fields={fields} change={setFields} />
        <section className="tf-extra">
          <h3>
            Flight details <small>Optional</small>
          </h3>
          <div className="tf-pair">
            {text('airline', 'Airline')}
            {text('operatingNumber', 'Operating flight')}
          </div>
          <div className="tf-pair">
            {text('aircraft', 'Aircraft')}
            {text('registration', 'Registration')}
          </div>
          <div className="tf-pair">
            {text('seat', 'Seat')}
            {text('cabin', 'Cabin')}
          </div>
          <AirportField
            label="Diverted to"
            value={draft.divertedTo ?? ''}
            optional
            manual
            onChange={(value) => setDraft({ ...draft, divertedTo: value || undefined })}
          />
          <NotesField
            name="notes"
            maxLength={10000}
            value={draft.notes ?? ''}
            onChange={(e) => setDraft({ ...draft, notes: e.currentTarget.value || undefined })}
          />
        </section>
        {adding && (
          <button type="button" className="btn" onClick={openTrip} aria-haspopup="dialog">
            <BriefcaseBusiness size={16} aria-hidden /> Trip settings
          </button>
        )}
        {plan && (
          <TripEditor plan={plan} initial={choice} save={setChoice} close={() => setPlan(undefined)} />
        )}
        {duplicate && (
          <div className="tf-advisory">
            A flight with this number, date and route is already saved. Saving again will add another record.
          </div>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        {deleting ? (
          <div className="tf-delete" role="alert">
            <b>
              Delete {initial.number || `${initial.from} to ${initial.to}`} on {dateLabel(initial.date)}?
            </b>
            <span>This removes the flight and its recorded track. Other flights in the trip will stay.</span>
            <div className="tf-actions">
              <button type="button" className="btn" onClick={() => setDeleting(false)}>
                Keep flight
              </button>
              <button type="button" className="btn danger" onClick={remove}>
                {busy ? 'Deleting…' : 'Confirm deletion'}
              </button>
            </div>
          </div>
        ) : (
          <div className="tf-actions tf-submit">
            {!adding && (
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  setDeleting(true);
                  setError('');
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                Delete flight
              </button>
            )}
            <button type="submit" className="btn primary tf-action-main">
              {busy
                ? 'Saving…'
                : !adding
                  ? 'Save changes'
                  : !manual
                    ? 'Confirm flight'
                    : outcome === 'flown'
                      ? 'Add as arrived'
                      : 'Add flight'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

export function FlightEditor({ flight, ...props }: EditorProps) {
  const [selection, setSelection] = useState<Flight | undefined>(() =>
    !flight && !props.online ? manualFlight(today('')) : undefined,
  );
  if (flight) return <Entry key={flight.id} seed={flight} {...props} />;
  return (
    <>
      <Lookup online={props.online} provider={props.provider} choose={setSelection} hidden={!!selection} />
      {selection && <Entry key={selection.id} seed={selection} back={() => setSelection(undefined)} {...props} />}
    </>
  );
}
