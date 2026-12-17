import { useRef, useState, type FormEvent } from 'react';
import { Dropdown } from '@/components/Dropdown';
import { NotesField } from '@/components/NotesField';
import { events, fields, type Values } from '@/import/csv';
import { readFlight, type Candidate } from '@/import/flight';
import { AirportField } from '@/travel/AirportField';

interface Props {
  record: Candidate;
  now: number;
  apply: (candidate: Candidate) => void;
  cancel: () => void;
}

export function Correction({ record, now, apply, cancel }: Props) {
  const [values, setValues] = useState(record.input.values);
  const [errors, setErrors] = useState(record.errors);
  const summary = useRef<HTMLDivElement>(null);
  function change(key: keyof Values, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = readFlight({ ...record.input, values }, now);
    if (next.flight) apply(next);
    else {
      setErrors(next.errors);
      summary.current?.focus();
    }
  }
  const canceled = /^(true|yes|1)$/i.test(values.canceled)
    ? 'true'
    : /^(false|no|0)?$/i.test(values.canceled)
      ? 'false'
      : '';
  return (
    <form className="stack ti-import" noValidate onSubmit={submit}>
      <div className="row between">
        <strong>Correct row {record.input.row}</strong>
        <button type="button" autoFocus className="btn quiet" onClick={cancel}>
          Back to preview
        </button>
      </div>
      <div className="ti-message" tabIndex={-1} ref={summary} role="alert">
        {errors.map((error) => (
          <p key={error} className="error">
            {error}
          </p>
        ))}
      </div>
      <div className="ti-fields">
        <label className="field">
          Departure date
          <input
            value={values.date}
            placeholder={record.flight?.date ?? 'YYYY-MM-DD'}
            onChange={(event) => change('date', event.target.value)}
          />
        </label>
        <label className="field">
          Flight number
          <input value={values.number} onChange={(event) => change('number', event.target.value)} />
        </label>
        {(['from', 'to', 'divertedTo'] as const).map((key) => (
          <AirportField
            key={key}
            label={fields[key]}
            optional={key === 'divertedTo'}
            value={values[key]}
            onChange={(value) => change(key, value)}
            describe={(item) => `${item.name} · ${item.tz}`}
          />
        ))}
        <div className="field">
          <Dropdown
            label="Canceled"
            showLabel
            items={[
              ...(!canceled ? [{ value: '', label: 'Choose status', disabled: true }] : []),
              { value: 'false', label: 'No' },
              { value: 'true', label: 'Yes' },
            ]}
            value={canceled}
            onChange={(value) => change('canceled', value)}
          />
        </div>
      </div>
      <section className="ti-section">
        <strong>Local dates and times</strong>
        <p className="muted">
          Use YYYY-MM-DD HH:mm at each airport. Include an offset for a repeated clock hour. Actual arrivals use
          the diversion airport. Leave unknown times blank.
        </p>
        <div className="ti-fields">
          {events.map(([key, label]) => (
            <label key={key} className="field">
              {label}
              <input
                value={values[key]}
                placeholder="YYYY-MM-DD HH:mm"
                onChange={(event) => change(key, event.target.value)}
              />
            </label>
          ))}
        </div>
      </section>
      <section className="ti-section">
        <strong>Flight details</strong>
        <div className="ti-fields">
          {(['airline', 'operatingNumber', 'aircraft', 'registration', 'seat', 'cabin'] as const).map((key) => (
            <label key={key} className="field">
              {fields[key]}
              <input value={values[key]} onChange={(event) => change(key, event.target.value)} />
            </label>
          ))}
        </div>
        <NotesField value={values.notes} onChange={(event) => change('notes', event.target.value)} />
      </section>
      <div className="ti-actions">
        <button type="button" className="btn quiet" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary">
          Apply to preview
        </button>
      </div>
    </form>
  );
}
