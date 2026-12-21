import { useId, useState } from 'react';
import { handlePattern } from '@shared/model';
import { profilePath } from '@shared/navigation';
import { Button } from '@/components/Button';
import { useSettingsAction } from '@/components/useSettingsAction';

interface Props {
  handle?: string;
  disabled: boolean;
  save: (handle: string) => Promise<void>;
}

export function ProfileHandle({ handle = '', disabled, save }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const action = useSettingsAction();
  const value = draft ?? handle;
  const next = value.trim().toLowerCase();
  const dirty = next !== handle && !!next;
  const locked = disabled || !!action.working;

  return (
    <form className="profile-handle stack" onSubmit={(event) => {
      event.preventDefault();
      if (locked || !dirty) return;
      void action.run('handle', async () => {
        await save(next);
        setDraft(undefined);
      });
    }}>
      <label className="field" htmlFor={id}>Profile handle</label>
      <div className="row">
        <input
          id={id} aria-describedby={`${id}-hint`} value={value} required
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          disabled={locked} onChange={(event) => {
            action.clear();
            const field = event.currentTarget;
            const name = field.value.trim();
            field.setCustomValidity(handlePattern.test(name) ? '' : name.toLowerCase() === 'logbook'
              ? 'This handle is reserved.'
              : 'Use 3 to 32 letters, digits, hyphens or underscores. Start with a letter or digit.');
            setDraft(field.value);
          }}
        />
        <Button type="submit" {...action.button('handle')} disabled={locked || !dirty}>Save handle</Button>
      </div>
      <small className="muted" id={`${id}-hint`}>
        {handle ? <><b>{profilePath(handle)}</b> · Renaming retires this link. The old handle stays yours.</> :
          'Save a handle to enable sharing. Use 3 to 32 letters, digits, hyphens or underscores. Start with a letter or digit.'}
      </small>
      {action.error && <small role="alert" className="error">{action.error}</small>}
    </form>
  );
}
