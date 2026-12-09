import { clsx } from 'clsx';
import { Info, CheckCircle, AlertTriangle, AlertCircle } from 'lucide-react';

const ICONS = {
  default: Info,
  success: CheckCircle,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
};

const VARIANTS = {
  default: 'bg-ink-600/80 border border-ink-500/70 text-ink-50',
  success: 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400',
  warning: 'bg-amber-500/10 border border-amber-500/30 text-amber-400',
  danger: 'bg-red-500/10 border border-red-500/30 text-red-400',
  info: 'bg-brand/15 border border-brand/30 text-brand',
};

export function Alert({ variant = 'default', title, className = '', children, ...props }) {
  const Icon = ICONS[variant];
  return (
    <div
      {...props}
      className={clsx(
        'flex items-start gap-3 p-4 rounded-lg border text-sm',
        VARIANTS[variant],
        className,
      )}
    >
      <Icon className="mt-0.5 shrink-0 w-4 h-4" />
      <div className="flex-1">
        {title && <h4 className="font-semibold text-sm">{title}</h4>}
        {children && <p className="text-sm mt-0.5 opacity-90">{children}</p>}
      </div>
    </div>
  );
}

Alert.displayName = 'Alert';

export function Toast({ variant = 'default', title, message, onClose, className = '', ...props }) {
  const Icon = ICONS[variant];
  return (
    <div
      {...props}
      className={clsx(
        'flex items-start gap-3 p-4 rounded-lg border text-sm shadow-glass-md min-w-[320px]',
        VARIANTS[variant],
        className,
      )}
    >
      <div className="mt-0.5 shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1">
        {title && <h4 className="font-semibold text-sm">{title}</h4>}
        {message && <p className="text-sm mt-0.5 opacity-90">{message}</p>}
      </div>
      {onClose && (
        <button
          onClick={onClose}
          className="ml-2 shrink-0 text-ink-400 hover:text-ink-50 transition-colors"
          aria-label="Fermer la notification"
        >
          ✕
        </button>
      )}
    </div>
  );
}

Toast.displayName = 'Toast';
