import React from 'react';
import { Loader2 } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', loading = false, disabled, className = '', children, ...rest }, ref) => {
    const sizeCls =
      size === 'sm'
        ? 'px-2.5 py-1.5 text-xs min-h-[36px] sm:min-h-[32px]'
        : 'px-3.5 py-2 text-sm min-h-[42px] sm:min-h-[38px]';
    const base =
      'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-[background-color,border-color,filter,transform] duration-100 active:translate-y-[0.5px] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-y-0 select-none';

    const styleMap: Record<ButtonVariant, React.CSSProperties> = {
      primary: {
        backgroundColor: 'var(--nx-accent)',
        color: 'var(--nx-accent-contrast)',
        border: '1px solid transparent',
      },
      secondary: {
        backgroundColor: 'var(--nx-bg-surface)',
        color: 'var(--nx-text-primary)',
        border: '1px solid var(--nx-border)',
      },
      ghost: {
        backgroundColor: 'transparent',
        color: 'var(--nx-text-secondary)',
        border: '1px solid transparent',
      },
      danger: {
        backgroundColor: 'var(--nx-danger-fill)',
        color: '#ffffff',
        border: '1px solid transparent',
      },
    };

    const hoverCls =
      variant === 'primary' || variant === 'danger'
        ? 'hover:brightness-110'
        : 'hover:bg-[color:var(--nx-bg-hover)]';

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        style={styleMap[variant]}
        className={`${base} ${sizeCls} ${hoverCls} ${className}`}
        {...rest}
      >
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
