import { Autocomplete } from '@base-ui/react/autocomplete';
import { useId, useMemo, useState } from 'react';
import { airport, findAirports, type Airport } from '@shared/airports';
import '@/components/dropdown.css';

export function airportName(item: Airport) {
  return [item.city, item.name !== item.city && item.name, item.country].filter(Boolean).join(' · ');
}

export function AirportField({
  label,
  value,
  onChange,
  optional = false,
  manual = false,
  describe = airportName,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
  optional?: boolean;
  manual?: boolean;
  describe?: (item: Airport) => string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const exact = airport(value);
  const matches = useMemo(
    () => (open && value.trim() ? findAirports(value.trim()).slice(0, 8) : []),
    [open, value],
  );
  const showing = matches.length > 0;
  const code = /^[A-Z0-9]{3,4}$/.test(value);
  return (
    <div className="field tf-airport-field">
      <label htmlFor={id}>{label}</label>
      <Autocomplete.Root
        id={id}
        required={!optional}
        value={value}
        onValueChange={(next, details) => {
          if (details.reason === 'escape-key') {
            details.cancel();
            return;
          }
          const text = next.trimStart();
          onChange(text.length <= 4 ? text.toUpperCase() : text);
        }}
        open={showing}
        onOpenChange={setOpen}
        items={matches}
        filter={null}
        itemToStringValue={(item) => item.code}
        loopFocus={false}
      >
        <Autocomplete.Input
          aria-describedby={`${id}-name`}
          autoCapitalize="characters"
          maxLength={100}
          placeholder="City or code"
          pattern="[A-Z0-9]{3,4}"
          title="Select an airport or enter its three or four character code."
          onFocus={() => setOpen(!exact)}
          onBlur={() => setOpen(false)}
        />
        <Autocomplete.Portal>
          <Autocomplete.Positioner
            className="dropdown-positioner tf-airport-positioner"
            positionMethod="fixed"
            align="start"
            sideOffset={3}
          >
            <Autocomplete.Popup className="dropdown-popup tf-airport-popup">
              <Autocomplete.List className="dropdown-list tf-suggestions" aria-label={label}>
                {(item: Airport, index) => (
                  <Autocomplete.Item key={item.code} value={item} index={index}>
                    <abbr>{item.code}</abbr>
                    <span>{airportName(item)}</span>
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
      <small id={`${id}-name`} className="muted">
        {exact
          ? describe(exact)
          : !value
            ? ''
            : code && manual
              ? 'Unknown code. Times use UTC.'
              : !showing && !code
                ? 'Choose an airport or enter its code.'
                : ''}
      </small>
    </div>
  );
}
