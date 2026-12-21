import { Fragment, useId, useRef, useState } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { ChevronDown } from 'lucide-react';
import type { Source, SourceChange, SourceResult, Sources } from '@shared/http';
import type { CheckFrequency, Provider } from '@shared/model';
import { monthlyUnits, statusUnits } from '@shared/status-checks';
import { Button } from '@/components/Button';
import { FrequencyPicker } from '@/components/FrequencyPicker';
import { StatusBadge } from '@/components/StatusBadge';
import { useSettingsAction } from '@/components/useSettingsAction';
import '@/components/source-editor.css';

const choices: Source[] = ['None', 'FlightAware', 'AeroDataBox'];
const links = {
  FlightAware: 'https://www.flightaware.com/aeroapi/signup/personal',
  AeroDataBox: 'https://aerodatabox.com/pricing',
};

interface Props {
  active: Source;
  sources: Sources;
  disabled: boolean;
  pending: boolean;
  save: (change: SourceChange) => Promise<SourceResult>;
  defaultFrequency: CheckFrequency;
  alerts: boolean;
  onFrequencyChange: (value: CheckFrequency) => void;
}

// The panel stays open when switching providers or retrying a match.
function measureFields(fields: HTMLDivElement) {
  const panel = fields.parentElement!;
  const observer = new ResizeObserver(([entry]) => {
    panel.style.setProperty('--source-height', `${entry.borderBoxSize[0].blockSize}px`);
  });
  observer.observe(fields, { box: 'border-box' });
  return () => observer.disconnect();
}

function MatchCost({ provider, count }: { provider: Provider; count: number }) {
  return (
    <small className="muted">
      Up to {count} {count === 1 ? 'search' : 'searches'} · {provider === 'FlightAware'
        ? `${count} to ${count * 4} units for one page each (1 live, 4 scheduled). Extra pages cost more.`
        : `${count * statusUnits.AeroDataBox} units (${statusUnits.AeroDataBox} per search).`}
    </small>
  );
}

function MatchResult({ result }: { result: SourceResult }) {
  const { matched, missing, ambiguous, failed } = result;
  const total = matched + missing + ambiguous + failed;
  const issues = [
    { label: 'Not found', count: missing },
    { label: 'Ambiguous', count: ambiguous },
    { label: 'Failed', count: failed },
  ].filter(issue => issue.count > 0);
  const mixed = issues.length + Number(matched > 0) > 1;
  const label = mixed ? `${matched} of ${total} matched`
    : !total ? 'No flights to match'
    : matched ? `${matched} matched` : `${total} ${issues[0].label.toLowerCase()}`;
  const tone = !total ? 'neutral' : failed === total ? 'danger' : issues.length ? 'warning' : 'positive';
  return (
    <Collapsible.Root className="source-result">
      <div className="row between">
        <span role="status"><StatusBadge label={label} tone={tone} /></span>
        {mixed && (
          <Collapsible.Trigger render={<Button variant="quiet" />} aria-label="Match details">
            Details <ChevronDown size={16} aria-hidden />
          </Collapsible.Trigger>
        )}
      </div>
      {mixed && (
        <Collapsible.Panel className="collapsible-panel">
          <dl className="source-grid">
            {issues.map(({ label, count }) => (
              <Fragment key={label}><dt>{label}</dt><dd>{count}</dd></Fragment>
            ))}
          </dl>
        </Collapsible.Panel>
      )}
    </Collapsible.Root>
  );
}

export function SourceEditor({
  active, sources, disabled, pending, save, defaultFrequency, alerts, onFrequencyChange,
}: Props) {
  const id = useId();
  const keyField = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<Source>();
  const [entered, setEntered] = useState(false);
  const [limit, setLimit] = useState<string>();
  const [draftFrequency, setDraftFrequency] = useState<CheckFrequency>();
  const [matchCount, setMatchCount] = useState(0);
  const [result, setResult] = useState<SourceResult>();
  const action = useSettingsAction();
  const selected = choice ?? active;
  const switching = selected !== active;
  const info = selected === 'None' ? undefined : sources.providers[selected];
  const affected = info?.affected ?? 0;
  const match = switching && affected > 0 && affected === matchCount;
  const locked = disabled || !!action.working;
  const changed = entered || (limit !== undefined && Number(limit) !== info?.limit);
  const canSave = selected === 'None' ? switching : sources.writable && (switching ? entered : changed);
  const remove = action.button('remove');
  const showForm = selected !== 'None' || switching || remove.confirmed || action.working === 'remove';
  const budget = limit ? Number(limit) : undefined;

  function select(provider: Source) {
    action.clear();
    setChoice(provider);
    setDraftFrequency(undefined);
    setLimit(undefined);
    setMatchCount(0);
    setEntered(false);
    setResult(undefined);
  }

  function submit(matchOnly: boolean) {
    const matching = matchOnly || match;
    if (locked || (matching && pending) || (!matchOnly && !canSave)) return;
    const change: SourceChange = { provider: selected };
    if (matching) change.match = true;
    if (!matchOnly && info) {
      if (budget !== undefined) change.limit = budget;
      if (switching && draftFrequency && draftFrequency !== defaultFrequency) change.checkFrequency = draftFrequency;
      // Never put the key in React state, persisted settings or the sync queue.
      const field = keyField.current;
      if (entered && field?.value) {
        change.key = field.value.trim();
        field.value = '';
        setEntered(false);
      }
    }
    void action.run(matchOnly ? 'match' : info ? 'save' : 'remove', async () => {
      const outcome = await save(change);
      setChoice(undefined);
      setDraftFrequency(undefined);
      setLimit(undefined);
      setMatchCount(0);
      if (matching) setResult(outcome);
    });
  }

  return (
    <form className="source-editor" autoComplete="off" onSubmit={(event) => {
      event.preventDefault();
      submit(false);
    }}>
      <div role="radiogroup" aria-label="Flight data provider" className="source-choices">
        {choices.map((provider) => {
          const usage = provider !== 'None' && sources.providers[provider];
          return (
            <label key={provider}>
              <input type="radio" name={id} value={provider} checked={selected === provider}
                aria-label={provider} aria-describedby={`${id}-${provider}`} disabled={locked}
                onChange={() => select(provider)} />
              {provider}
              <small id={`${id}-${provider}`}>
                {active === provider && <span className="visually-hidden">Current source. </span>}
                {usage ? `${usage.used.toLocaleString()} / ${usage.limit.toLocaleString()} units` : 'No paid updates'}
              </small>
            </label>
          );
        })}
      </div>
      {!sources.writable && <small className="muted">Key storage is unavailable on this server.</small>}
      <Collapsible.Root open={showForm}>
        <Collapsible.Panel className="collapsible-panel source-panel" inert={!showForm}>
          <div key={selected} ref={measureFields} className="source-fields stack">
            {selected !== 'None' && info ? (
              <>
                <div className="stack source-key">
                  <div className="row between">
                    <label className="field" htmlFor={`${id}-key`}>API key</label>
                    <a href={links[selected]} target="_blank" rel="noreferrer">
                      Get a key
                    </a>
                  </div>
                  <input
                    ref={keyField} id={`${id}-key`} type="password" required={switching}
                    placeholder={switching ? `${selected} key` : 'New key (optional)'}
                    autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    disabled={locked || !sources.writable}
                    onChange={(event) => {
                      action.clear();
                      setEntered(!!event.currentTarget.value.trim());
                    }}
                  />
                </div>
                <label className="field">
                  <span>
                    Monthly limit
                    <small id={`${id}-plan`} className="muted">
                      {selected === 'FlightAware'
                        ? `Personal: up to $5 free (${monthlyUnits.FlightAware.toLocaleString()} units)`
                        : `Basic: ${monthlyUnits.AeroDataBox.toLocaleString()} units free (up to ${monthlyUnits.AeroDataBox / statusUnits.AeroDataBox} checks)`}
                    </small>
                  </span>
                  <input type="number" aria-label="Monthly limit" aria-describedby={`${id}-plan`} min={0} required
                    value={limit ?? info.limit} disabled={locked || !sources.writable}
                    onChange={(event) => {
                      action.clear();
                      setLimit(event.currentTarget.value);
                    }} />
                </label>
                <FrequencyPicker
                  provider={selected}
                  defaultFrequency={draftFrequency ?? defaultFrequency}
                  alerts={!switching && alerts}
                  monthlyLimit={budget !== undefined && budget >= 0 && Number.isSafeInteger(budget) ? budget : info.limit}
                  disabled={locked || !sources.writable}
                  onChange={(value = defaultFrequency) => switching ? setDraftFrequency(value) : onFrequencyChange(value)}
                />
                {switching && active !== 'None' && (
                  <small className="muted">Removes your {active} key.</small>
                )}
                {(affected > 0 || result) && (
                  <div className="source-matches stack">
                    {result ? <MatchResult result={result} /> : (
                      <b>{affected} upcoming {affected === 1 ? 'flight needs' : 'flights need'} a match for {selected} updates</b>
                    )}
                    {switching && (
                      <div role="radiogroup" aria-label="Upcoming flights">
                        <label>
                          <input type="radio" name={`${id}-match`} disabled={locked} checked={!match}
                            onChange={() => setMatchCount(0)} />
                          Keep existing flights as-is
                        </label>
                        <label>
                          <input type="radio" name={`${id}-match`} disabled={locked || pending || !sources.writable}
                            checked={match} onChange={() => setMatchCount(affected)} />
                          Match all affected upcoming flights
                        </label>
                      </div>
                    )}
                    {affected > 0 && <MatchCost provider={selected} count={affected} />}
                    {affected > 0 && pending && <small className="muted">Finish syncing edits before matching.</small>}
                    {affected > 0 && !switching && (
                      <Button {...action.button('match')} disabled={locked || pending || changed}
                        onClick={() => submit(true)}>
                        {result ? 'Retry matching' : 'Match all affected upcoming flights'}
                      </Button>
                    )}
                  </div>
                )}
                <Button type="submit" variant="primary" {...action.button('save')}
                  disabled={locked || !canSave || (match && pending)}>Save source</Button>
              </>
            ) : (
              <>
                {switching && <small>Remove your {active} key and stop paid updates? Your flights stay in the logbook.</small>}
                <Button type="submit" variant="danger" {...remove} disabled={locked || !canSave}>Remove key</Button>
              </>
            )}
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
      {action.error && <small className="error" role="alert">{action.error}</small>}
    </form>
  );
}
