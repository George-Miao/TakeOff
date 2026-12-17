import type { ComponentProps } from 'react';

export function NotesField(props: ComponentProps<'textarea'>) {
  return (
    <label className="field">
      Notes
      <span className="notes-input">
        <textarea rows={3} {...props} />
      </span>
    </label>
  );
}
