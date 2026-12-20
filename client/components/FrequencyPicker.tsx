import { useId } from 'react';
import { Settings } from 'lucide-react';
import { flightNumber } from '@shared/flight-number';
import { supportsUpdates } from '@shared/live';
import { checkFrequency, type CheckFrequency, type Flight, type Provider } from '@shared/model';
import { estimatedRequests, flightAwareUnits, monthlyFlights } from '@shared/status-checks';
import { minutes } from '@/travel/timing';
import '@/components/frequency-picker.css';

export interface CheckPreferences {
  defaultFrequency: CheckFrequency;
  provider: Provider;
  alerts: boolean;
}

interface Props extends CheckPreferences {
  flight?: Flight;
  connections?: Flight[];
  disabled?: boolean;
  onChange: (value: CheckFrequency | undefined) => void;
}

export const frequencyLabels = { low: 'Low', mid: 'Mid', high: 'High' };
const flightOptions = [undefined, ...checkFrequency.options];
const exampleMinutes = 180;

const gaugePercent = { low: 20, mid: 50, high: 80 };
const arc = 'M3.34 19a10 10 0 1 1 17.32 0';

function FrequencyIcon({ level }: { level?: CheckFrequency }) {
  if (!level) return <Settings size={22} aria-hidden />;
  const percent = gaugePercent[level];
  // The dial sweeps 240 degrees, with Mid pointing straight up.
  const angle = (percent - 50) * 2.4;
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={arc} stroke="var(--color-border-strong)" />
      <path d={arc} pathLength="100" strokeDasharray={`${percent} 100`} />
      <path d="M12 14V8" transform={`rotate(${angle} 12 14)`} />
      <circle cx="12" cy="14" r="1" fill="currentColor" />
    </svg>
  );
}

function duration(flight: Flight, provider: Provider) {
  if (!supportsUpdates(flight, provider) || !flightNumber(flight.operatingNumber?.trim() || flight.number)) return 0;
  if (flight.departure && flight.arrival) {
    const length = minutes(flight.departure, flight.arrival);
    if (length > 0) return length;
  }
}

export function FrequencyPicker({ defaultFrequency, provider, alerts, flight, connections, disabled, onChange }: Props) {
  const id = useId();
  const value = flight ? flight.checkFrequency : defaultFrequency;
  const mode = provider === 'AeroDataBox' && alerts ? 'webhook' : provider;
  const length = flight && duration(flight, provider);
  let assumed = length === undefined;
  let requests = length === 0 ? 0 : estimatedRequests(value ?? defaultFrequency, length ?? exampleMinutes, mode);
  let legs = 1;
  if (connections) {
    for (const leg of connections) {
      if (leg.outcome !== 'planned') continue;
      const time = duration(leg, provider);
      if (time === 0) continue;
      legs++;
      assumed ||= time === undefined;
      requests += estimatedRequests(leg.checkFrequency ?? defaultFrequency, time ?? exampleMinutes, mode);
    }
  }
  return (
    <div className="frequency-picker" role="radiogroup" aria-labelledby={id} aria-describedby={`${id}-estimate`}>
      <span id={id}>Status check frequency</span>
      <div className="frequency-options">
        {(flight ? flightOptions : checkFrequency.options).map((level) => {
          const label = level ? frequencyLabels[level] : `Default (${frequencyLabels[defaultFrequency]})`;
          return (
            <label key={level ?? 'default'} title={label}>
              <input type="radio" name={id} value={level ?? 'default'} aria-label={label}
                checked={value === level} disabled={disabled} onChange={() => onChange(level)} />
              <FrequencyIcon level={level} />
            </label>
          );
        })}
      </div>
      <small id={`${id}-estimate`} className="muted" aria-live="polite" aria-atomic="true">
        {requests > 0 && 'About '}<strong key={requests}>{requests}</strong> requests per trip
        {!flight ? ' · One 3h flight' : legs > 1 && ` · ${legs} flights`}
        {!flight && provider === 'FlightAware' && (
          <>
            <br />
            <strong key={defaultFrequency}>{monthlyFlights[defaultFrequency]}</strong> flights/month at {flightAwareUnits.toLocaleString()} units
          </>
        )}
        {flight && assumed && ' · 3h for unknown durations'}
        {flight && length === 0 && (supportsUpdates(flight, provider)
          ? ' · Add a valid flight number to check this flight.'
          : ' · This flight needs its original provider.')}
      </small>
    </div>
  );
}
