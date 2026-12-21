import { type FormEvent, useId, useMemo, useState } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { Tooltip } from '@base-ui/react/tooltip';
import { ArrowLeft, BriefcaseBusiness, Info, Search, Trash2 } from 'lucide-react';
import { flightSchema, type Flight, type FlightActions } from '@shared/model';
import { tripUpdates, type TripChoice } from '@shared/trips';
import { Button } from '@/components/Button';
import { Dialog, DialogPresence } from '@/components/Dialog';
import { Dropdown } from '@/components/Dropdown';
import { FrequencyPicker, type CheckPreferences } from '@/components/FrequencyPicker';
import { NotesField } from '@/components/NotesField';
import { AirportField } from '@/travel/AirportField';
import { outcomes } from '@/travel/Itinerary';
import { Lookup, manualFlight } from '@/travel/Lookup';
import { initialTimes, instant, TimeFields, withTimes } from '@/travel/TimeFields';
import { TripEditor, tripPlan } from '@/travel/Trip';
import { dateLabel, today } from '@/travel/timing';
import '@/travel/editor.css';

type EditorProps = FlightActions & { flight?: Flight; searchEnabled: boolean; checks: CheckPreferences; close: () => void };
type TextField =
  | 'number' | 'operatingNumber' | 'airline'
  | 'departureTerminal' | 'arrivalTerminal' | 'departureGate' | 'arrivalGate'
  | 'seat' | 'cabin' | 'aircraft' | 'registration';
const records = flightSchema.shape.outcome.options.map((value) => ({ value, label: outcomes[value] }));

function Entry({
  seed,
  back,
  online,
  searchEnabled,
  flights,
  checks,
  save,
  close,
}: Pick<EditorProps, 'flights' | 'checks' | 'save' | 'close' | 'online' | 'searchEnabled'> & {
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
  const schedule = useMemo(() => {
    const leg = { ...initial, date, from, to };
    return {
      departure: instant('departure', initial, leg, fields),
      arrival: instant('arrival', initial, leg, fields),
    };
  }, [initial, date, from, to, fields]);
  const connections = useMemo(() => {
    // A new flight can join another trip before its tripId is assigned on save.
    const target = adding ? choice.action && snapshot.flights.find((f) => f.id === choice.action) : initial;
    if (!target) return;
    const key = target.tripId ?? target.id;
    return snapshot.flights.filter((f) => f.id !== initial.id && (f.tripId ?? f.id) === key);
  }, [snapshot, initial, adding, choice.action]);
  function openTrip() {
    const leg = { ...draft, ...schedule, outcome };
    for (const key of ['actualDeparture', 'actualArrival'] as const) {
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
    const uppercase = key === 'number' || key === 'operatingNumber' || key === 'registration' ||
      key === 'seat' || key === 'departureGate' || key === 'arrivalGate';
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
            {online && searchEnabled ? (
              <Button autoFocus variant="quiet" onClick={back}>
                <ArrowLeft size={16} aria-hidden />
                Back to search
              </Button>
            ) : (
              <Button variant="quiet" disabled>
                <Search size={16} aria-hidden />
                Search flights
              </Button>
            )}
            <strong>{manual ? 'Manual entry' : 'Review flight'}</strong>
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
            onChange={(value) => {
              if (value !== from) setDraft({ ...draft, from: value, departureTerminal: undefined, departureGate: undefined });
            }}
            manual
          />
          <AirportField
            label="To"
            value={to}
            onChange={(value) => {
              if (value !== to) setDraft({ ...draft, to: value, arrivalTerminal: undefined, arrivalGate: undefined });
            }}
            manual
          />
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
        <Collapsible.Root open={outcome === 'planned' && checks.provider !== 'None'}>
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
          <Collapsible.Panel className="collapsible-panel" inert={outcome !== 'planned'}>
            <FrequencyPicker
              {...checks}
              flight={{ ...draft, ...schedule }}
              connections={connections}
              onChange={(checkFrequency) => setDraft({ ...draft, checkFrequency })}
            />
          </Collapsible.Panel>
        </Collapsible.Root>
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
            {text('departureTerminal', 'Departure terminal')}
            {text('arrivalTerminal', 'Arrival terminal')}
          </div>
          <div className="tf-pair">
            {text('departureGate', 'Departure gate')}
            {text('arrivalGate', 'Arrival gate')}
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
          <Button onClick={openTrip} aria-haspopup="dialog">
            <BriefcaseBusiness size={16} aria-hidden /> Trip settings
          </Button>
        )}
        <DialogPresence>
          {plan && <TripEditor plan={plan} initial={choice} save={setChoice} close={() => setPlan(undefined)} />}
        </DialogPresence>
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
              Delete {initial.number || <><abbr>{initial.from}</abbr> to <abbr>{initial.to}</abbr></>} on {dateLabel(initial.date)}?
            </b>
            <span>This removes the flight and its recorded track. Other flights in the trip will stay.</span>
            <div className="tf-actions">
              <Button onClick={() => setDeleting(false)}>
                Keep flight
              </Button>
              <Button variant="danger" onClick={remove}>
                {busy ? 'Deleting…' : 'Confirm deletion'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="tf-actions tf-submit">
            {!adding && (
              <Button
                variant="danger"
                onClick={() => {
                  setDeleting(true);
                  setError('');
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                Delete flight
              </Button>
            )}
            <Button type="submit" variant="primary" className="tf-action-main">
              {busy
                ? 'Saving…'
                : !adding
                  ? 'Save changes'
                  : !manual
                    ? 'Confirm flight'
                    : outcome === 'flown'
                      ? 'Add as arrived'
                      : 'Add flight'}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

function SearchAllowance() {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger
        type="button"
        className="tf-allowance"
        aria-label="Search allowance"
        aria-describedby={open ? id : undefined}
        delay={200}
        closeOnClick={false}
        onClick={() => setOpen(!open)}
      >
        <Info size={18} aria-hidden />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={12} collisionPadding={12}>
          <Tooltip.Popup className="tf-allowance-tip" role="tooltip" id={id}>
            <Tooltip.Arrow className="tf-allowance-arrow" />
            Searches count toward the monthly allowance.
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function FlightEditor({ flight, ...props }: EditorProps) {
  const [selection, setSelection] = useState<Flight | undefined>(() =>
    !flight && (!props.online || !props.searchEnabled) ? manualFlight(today('')) : undefined,
  );
  const entry = flight ?? selection;
  return (
    <Dialog
      title={flight ? 'Edit flight' : 'Add flight'}
      titleAction={!entry && props.online && props.searchEnabled && <SearchAllowance />}
      close={props.close}
    >
      {!flight && (
        <Lookup online={props.online} searchEnabled={props.searchEnabled} choose={setSelection} hidden={!!selection} />
      )}
      {entry && (
        <Entry key={entry.id} seed={entry} back={flight ? undefined : () => setSelection(undefined)} {...props} />
      )}
    </Dialog>
  );
}
