import type { ComponentProps } from 'react';
import { Check } from 'lucide-react';

type ButtonProps = ComponentProps<'button'> & { confirmed?: boolean } & (
  | { variant?: 'default' | 'primary' | 'quiet' | 'danger' }
  | { variant: 'icon'; 'aria-label': string }
);

export function Button({ variant = 'default', type = 'button', className, confirmed, disabled, children, ...props }: ButtonProps) {
  const base = variant === 'icon' ? 'icon-btn' : variant === 'default' ? 'btn' : `btn ${variant}`;
  return (
    <button
      {...props} type={type} className={className ? `${base} ${className}` : base}
      data-confirmed={confirmed} disabled={disabled || confirmed}
    >
      {confirmed === undefined ? children : (
        <>
          <span className="btn-content">{children}</span>
          <Check className="btn-check" size={20} strokeWidth={2.5} aria-hidden />
        </>
      )}
    </button>
  );
}
