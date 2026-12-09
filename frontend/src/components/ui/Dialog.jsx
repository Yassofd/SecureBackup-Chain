import { createPortal } from 'react';

export const Dialog = ({ open, onClose, children, ...props }) => {
  if (!open) return null;
  return createPortal(
    <>
      <div
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={onClose}
      />
      <div
        {...props}
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        {children}
      </div>
    </>,
    document.getElementById('root') || document.body,
  );
};

Dialog.displayName = 'Dialog';

export const DialogContent = ({ className = '', children, ...props }) => (
  <div
    {...props}
    className={`backdrop-veil shadow-glass-md w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden ${className}`}
  >
    {children}
  </div>
);

DialogContent.displayName = 'DialogContent';

export const DialogHeader = ({ className = '', children, ...props }) => (
  <div
    {...props}
    className={`flex items-center justify-between p-5 border-b border-ink-500/50 ${className}`}
  >
    {children}
  </div>
);

DialogHeader.displayName = 'DialogHeader';

export const DialogTitle = ({ className = '', children, ...props }) => (
  <h2
    {...props}
    className={`text-lg font-semibold text-ink-50 tracking-tight ${className}`}
  >
    {children}
  </h2>
);

DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = ({ className = '', children, ...props }) => (
  <p
    {...props}
    className={`text-sm text-ink-300 mt-1 ${className}`}
  >
    {children}
  </p>
);

DialogDescription.displayName = 'DialogDescription';

export const DialogBody = ({ className = '', children, ...props }) => (
  <div
    {...props}
    className={`p-5 overflow-y-auto max-h-[60vh] ${className}`}
  >
    {children}
  </div>
);

DialogBody.displayName = 'DialogBody';

export const DialogFooter = ({ className = '', children, ...props }) => (
  <div
    {...props}
    className={`flex items-center justify-end gap-2 p-4 border-t border-ink-500/50 bg-ink-800/50 ${className}`}
  >
    {children}
  </div>
);

DialogFooter.displayName = 'DialogFooter';
