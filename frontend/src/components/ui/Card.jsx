import { clsx } from 'clsx';

export function Card({ className = '', children, ...props }) {
  return (
    <div
      {...props}
      className={clsx(
        'ds-card',
        className,
      )}
    >
      {children}
    </div>
  );
}

Card.displayName = 'Card';

export function CardHeader({ className = '', children, ...props }) {
  return (
    <div
      {...props}
      className={clsx(
        'ds-card-header',
        className,
      )}
    >
      {children}
    </div>
  );
}

CardHeader.displayName = 'CardHeader';

export function CardTitle({ className = '', children, ...props }) {
  return (
    <h3
      {...props}
      className={clsx('ds-card-title', className)}
    >
      {children}
    </h3>
  );
}

CardTitle.displayName = 'CardTitle';

export function CardBody({ className = '', children, ...props }) {
  return (
    <div
      {...props}
      className={clsx('ds-card-body', className)}
    >
      {children}
    </div>
  );
}

CardBody.displayName = 'CardBody';
