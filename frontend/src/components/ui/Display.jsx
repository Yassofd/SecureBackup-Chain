import { clsx } from 'clsx';

export function Avatar({ src, alt, size = 'md', className = '', ...props }) {
  const sizes = {
    sm: 'w-6 h-6 text-xs',
    md: 'w-8 h-8 text-sm',
    lg: 'w-10 h-10 text-base',
    xl: 'w-12 h-12 text-lg',
  };
  return (
    <div
      {...props}
      className={clsx(
        'flex items-center justify-center rounded-full border border-ink-500/50 bg-ink-500/20 text-ink-200 font-medium overflow-hidden',
        sizes[size],
        className,
      )}
    >
      {src ? <img src={src} alt={alt} className="w-full h-full object-cover" /> : alt}
    </div>
  );
}

Avatar.displayName = 'Avatar';

export function Skeleton({ className = '', ...props }) {
  return (
    <div
      {...props}
      className={clsx(
        'animate-shimmer rounded-lg bg-ink-600/50',
        className,
      )}
    />
  );
}

Skeleton.displayName = 'Skeleton';

export function Pagination({ page, totalPages, onChange, className = '', ...props }) {
  if (totalPages <= 1) return null;
  const pages = [];
  for (let i = 1; i <= totalPages; i++) pages.push(i);
  return (
    <nav
      {...props}
      className={clsx('flex items-center gap-1', className)}
      aria-label="Pagination"
    >
      <button
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        className="px-3 py-1.5 rounded-lg text-sm text-ink-300 hover:text-ink-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        aria-label="Page précédente"
      >
        ‹
      </button>
      {pages.map((p) => (
        <button
          key={p}
          onClick={() => onChange(p)}
          className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
            p === page
              ? 'bg-brand text-white'
              : 'text-ink-300 hover:text-ink-50 hover:bg-ink-550'
          }`}
          aria-label={`Page ${p}`}
          aria-current={p === page ? 'page' : undefined}
        >
          {p}
        </button>
      ))}
      <button
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        className="px-3 py-1.5 rounded-lg text-sm text-ink-300 hover:text-ink-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        aria-label="Page suivante"
      >
        ›
      </button>
    </nav>
  );
}

Pagination.displayName = 'Pagination';

export function Breadcrumb({ items, className = '', ...props }) {
  return (
    <nav
      {...props}
      className={clsx('flex items-center gap-1 text-xs text-ink-300', className)}
      aria-label="Fil d'Ariane"
    >
      {items.map((item, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="mx-1">›</span>}
          {item.href ? (
            <a
              href={item.href}
              onClick={item.onClick}
              className="hover:text-ink-50 transition-colors"
            >
              {item.label}
            </a>
          ) : (
            <span className="text-ink-50">{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

Breadcrumb.displayName = 'Breadcrumb';

export function Tabs({ items, activeId, onChange, className = '', ...props }) {
  return (
    <div
      {...props}
      className={clsx('flex gap-0 border-b border-ink-500/60', className)}
      role="tablist"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            onClick={() => onChange(item.id)}
            role="tab"
            aria-selected={active}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              active
                ? 'border-brand text-brand'
                : 'border-transparent text-ink-300 hover:text-ink-50 hover:border-ink-500/50'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

Tabs.displayName = 'Tabs';
