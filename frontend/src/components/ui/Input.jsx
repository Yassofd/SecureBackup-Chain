import { forwardRef } from 'react';

export const Input = forwardRef(({ className = '', disabled, ...props }, ref) => (
  <input
    ref={ref}
    disabled={disabled}
    className={`ds-input ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    {...props}
  />
));

Input.displayName = 'Input';

export const Textarea = forwardRef(({ className = '', disabled, ...props }, ref) => (
  <textarea
    ref={ref}
    disabled={disabled}
    className={`ds-input ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    {...props}
  />
));

Textarea.displayName = 'Textarea';

export const Select = forwardRef(({ className = '', disabled, ...props }, ref) => (
  <select
    ref={ref}
    disabled={disabled}
    className={`ds-input ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    {...props}
  />
));

Select.displayName = 'Select';
