import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { Check, Copy } from 'lucide-react';

export function CopyField({ label, value }: { label: string; value: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<boolean>();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopied(false);
    }
  }

  return (
    <>
      <div className="row">
        <input
          ref={input}
          aria-label={label}
          value={value}
          readOnly
          autoComplete="off"
          spellCheck={false}
          onClick={(event) => event.currentTarget.select()}
        />
        <Button variant="icon" aria-label={`Copy ${label}`} title={`Copy ${label}`} onClick={copy}>
          {copied ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
        </Button>
      </div>
      {copied && <span className="visually-hidden" role="status">{label} copied.</span>}
      {copied === false && <small role="alert" className="error">Clipboard blocked. Copy the selected {label} manually.</small>}
    </>
  );
}
