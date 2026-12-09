import { clsx } from 'clsx';

const VARIANTS = {
  default: 'ds-badge-secondary',
  primary: 'ds-badge-primary',
  secondary: 'ds-badge-secondary',
  success: 'ds-badge-success',
  warning: 'ds-badge-warning',
  danger: 'ds-badge-danger',
  info: 'ds-badge-info',
};

const SIZES = {
  sm: 'px-2 py-0.5 text-[10px]',
  md: 'px-3 py-1 text-xs',
  lg: 'px-4 py-1.5 text-sm',
};

export function Badge({ variant = 'default', size = 'md', className = '', children, ...props }) {
  return (
    <span
      {...props}
      className={clsx(
        'ds-badge',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {children}
    </span>
  );
}

Badge.displayName = 'Badge';
