import React from 'react';
import { Loader2 } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLS: Record<ButtonVariant, string> = {
  primary: 'nx-btn-primary',
  secondary: 'nx-btn-secondary',
  ghost: 'nx-btn-ghost',
  danger: 'nx-btn-danger',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', loading = false, disabled, className = '', children, ...rest }, ref) => {
    const sizeCls =
      size === 'sm'
        ? 'px-3 py-1.5 text-xs min-h-[36px] sm:min-h-[32px]'
        : 'px-4 py-2 text-sm min-h-[42px] sm:min-h-[38px]';
    const base =
      'inline-flex items-center justify-center gap-2 font-medium nx-control disabled:opacity-50 disabled:cursor-not-allowed select-none';

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={`${base} ${sizeCls} ${VARIANT_CLS[variant]} ${className}`}
        {...rest}
      >
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
