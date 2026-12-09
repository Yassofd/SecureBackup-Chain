import { forwardRef } from 'react';

export const Checkbox = forwardRef(({ className = '', disabled, ...props }, ref) => (
  <input
    ref={ref}
    type="checkbox"
    disabled={disabled}
    className={`w-4 h-4 rounded border-ink-500/70 text-brand bg-ink-600/80 focus:ring-0 cursor-pointer transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    {...props}
  />
));

Checkbox.displayName = 'Checkbox';

export const Switch = forwardRef(({ className = '', disabled, ...props }, ref) => (
  <input
    ref={ref}
    type="checkbox"
    disabled={disabled}
    className={`peer sr-only ${className}`}
    {...props}
  />
));

Switch.displayName = 'Switch';

export const SwitchTrack = ({ children, className = '', ...props }) => (
  <span
    {...props}
    className={`relative inline-block w-10 h-5 mr-3 ${className}`}
  >
    {children}
  </span>
);

SwitchTrack.displayName = 'SwitchTrack';

export const SwitchThumb = ({ className = '', ...props }) => (
  <span
    {...props}
    className={`inline-block w-3 h-3 rounded-full bg-white shadow ring-0 transition-all duration-200 ${className}`}
  />
);

SwitchThumb.displayName = 'SwitchThumb';

export const RadioGroup = ({ options, value, onChange, className = '', ...props }) => (
  <div
    {...props}
    className={`flex flex-col gap-2 ${className}`}
  >
    {options.map((opt) => (
      <label key={opt.value} className="flex items-center gap-2 cursor-pointer text-sm text-ink-200 hover:text-ink-50 transition-colors duration-150 disabled:opacity-50">
        <input
          type="radio"
          name={props.name || 'radiogroup'}
          value={opt.value}
          checked={value === opt.value}
          onChange={(e) => onChange(e.target.value)}
          className="w-4 h-4 rounded-full border-ink-500/70 text-brand bg-ink-600/80 focus:ring-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        />
        {opt.label}
      </label>
    ))}
  </div>
);

RadioGroup.displayName = 'RadioGroup';
