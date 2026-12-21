import { useEffect, useState } from 'react';
import { RequestError } from '@/utils/api';
import '@/components/settings-actions.css';

// Keep feedback on the initiating button, including when one form has several actions.
export function useSettingsAction() {
  const [working, setWorking] = useState<string>();
  const [confirmed, setConfirmed] = useState<string>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!confirmed) return;
    const timer = window.setTimeout(() => setConfirmed(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [confirmed]);

  function clear() {
    setError('');
    setConfirmed(undefined);
  }

  async function run(action: string, submit: () => Promise<void>) {
    clear();
    setWorking(action);
    try {
      await submit();
      setConfirmed(action);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save changes. Check your connection.');
    } finally {
      setWorking(undefined);
    }
  }

  function button(action: string) {
    return {
      className: 'settings-action',
      'aria-busy': working === action,
      'aria-live': 'polite' as const,
      'aria-label': confirmed === action ? 'Saved' : undefined,
      confirmed: confirmed === action,
    };
  }

  return { working, error, clear, run, button };
}
