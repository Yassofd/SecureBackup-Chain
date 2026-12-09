import { clsx } from 'clsx';
import { Check } from 'lucide-react';

/**
 * Étape numérotée d'un formulaire (pastille + filet vertical + contenu).
 * `done` remplace le numéro par une coche ; `last` retire le filet et l'espacement final.
 */
export function Step({ n, title, hint, done = false, last = false, children }) {
  return (
    <section className="flex gap-4">
      <div className="flex flex-col items-center">
        <span
          aria-hidden="true"
          className={clsx(
            'w-7 h-7 shrink-0 rounded-full border flex items-center justify-center text-xs font-semibold transition-colors',
            done
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              : 'bg-brand/10 border-brand/30 text-brand',
          )}
        >
          {done ? <Check size={13} /> : n}
        </span>
        {!last && <span className="flex-1 w-px bg-ink-line mt-2" />}
      </div>
      <div className={clsx('flex-1 min-w-0', !last && 'pb-7')}>
        <h4 className="text-sm font-semibold text-ink-50 leading-7">{title}</h4>
        {hint && <p className="text-xs text-ink-300 -mt-0.5">{hint}</p>}
        <div className="mt-3">{children}</div>
      </div>
    </section>
  );
}

Step.displayName = 'Step';

/**
 * Sélecteur à segments (onglets en pastille).
 * options : [{ value, label, icon: Icon }]
 */
export function Segmented({ value, onChange, options, label }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex gap-1 p-1 rounded-lg bg-ink-800 border border-ink-line"
    >
      {options.map(({ value: v, label: text, icon: Icon }) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(v)}
            className={clsx(
              'inline-flex items-center gap-2 px-4 py-1.5 rounded-md text-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50',
              active
                ? 'bg-ink-700 text-brand shadow-sm border border-ink-500/60'
                : 'text-ink-300 hover:text-ink-50 border border-transparent',
            )}
          >
            {Icon && <Icon size={14} />} {text}
          </button>
        );
      })}
    </div>
  );
}

Segmented.displayName = 'Segmented';
