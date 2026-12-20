import type { ComponentProps } from 'react';

type ButtonProps = ComponentProps<'button'> & (
  | { variant?: 'default' | 'primary' | 'quiet' | 'danger' }
  | { variant: 'icon'; 'aria-label': string }
);

export function Button({ variant = 'default', type = 'button', className, ...props }: ButtonProps) {
  const base = variant === 'icon' ? 'icon-btn' : variant === 'default' ? 'btn' : `btn ${variant}`;
  return <button {...props} type={type} className={className ? `${base} ${className}` : base} />;
}
