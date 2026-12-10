import { Link } from 'react-router-dom';
import { Search, Check } from 'lucide-react';
import clsx from 'clsx';

/* Briques de mise en page communes à toutes les pages. */

const TONE = {
  brand:  { text: 'text-brand',       bar: 'bg-brand-600',   line: 'from-brand-600' },
  green:  { text: 'text-emerald-400', bar: 'bg-emerald-400', line: 'from-emerald-400' },
  amber:  { text: 'text-amber-400',   bar: 'bg-amber-400',   line: 'from-amber-400' },
  red:    { text: 'text-red-400',     bar: 'bg-red-400',     line: 'from-red-400' },
  violet: { text: 'text-accent',      bar: 'bg-accent',      line: 'from-accent' },
  muted:  { text: 'text-ink-50',      bar: 'bg-ink-450',     line: 'from-ink-500' },
};

export function PageHead({ title, sub, actions }) {
  return (
    <div className="ds-section">
      <div>
        <h1 className="ds-section-title">{title}</h1>
        {sub && <p className="ds-section-sub">{sub}</p>}
      </div>
      {actions && <div className="ds-section-actions flex-wrap">{actions}</div>}
    </div>
  );
}

/** Grand nombre + libellé, souligné d'un filet ; `active` allume la carte. */
export function StatTile({ value, label, tone = 'brand', active = false, to, onClick }) {
  const t = TONE[tone] || TONE.brand;
  const Tag = to ? Link : onClick ? 'button' : 'div';
  return (
    <Tag to={to} onClick={onClick} type={onClick && !to ? 'button' : undefined}
      className={clsx('ds-card block w-full text-left px-6 pt-5 pb-4 min-w-0', active && '!border-brand-600/60', (to || onClick) && 'hover:bg-ink-650 transition-colors')}>
      <p className="flex items-baseline gap-2.5 min-w-0">
        <span className={clsx('text-[30px] leading-none font-bold tabular-nums whitespace-nowrap', active ? t.text : 'text-ink-50')}>{value}</span>
        <span className="text-sm text-ink-200 truncate">{label}</span>
      </p>
      <div className={clsx('mt-4 h-px bg-gradient-to-r to-transparent', active ? t.line : 'from-ink-500')} />
    </Tag>
  );
}

export function Panel({ title, extra, children, className, bodyClass = 'p-5', danger = false }) {
  return (
    <section className={clsx('ds-card overflow-hidden', danger && '!border-red-500/40', className)}>
      {title && (
        <div className="flex items-center justify-between gap-3 px-5 min-h-[56px] border-b border-ink-500">
          <h3 className="text-[15px] font-semibold text-ink-50">{title}</h3>
          {extra && <div className="flex items-center gap-2 text-sm text-ink-300">{extra}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

/** Panneau avec pastille d'icône carrée dans l'en-tête (pages de réglages). */
export function IconPanel({ id, icon: Icon, title, children, danger = false, bodyClass = 'p-6' }) {
  return (
    <section id={id} className={clsx('ds-card overflow-hidden scroll-mt-4', danger && '!border-red-500/40')}>
      <div className="flex items-center gap-4 px-6 py-5 border-b border-ink-500">
        <span className={clsx('w-10 h-10 rounded-md bg-ink-800 border border-ink-500 flex items-center justify-center shrink-0', danger ? 'text-red-400' : 'text-brand')}>
          <Icon size={18} />
        </span>
        <h2 className="text-lg font-semibold text-ink-50">{title}</h2>
      </div>
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

/** Menu vertical de gauche, regroupé par libellés ; élément actif à barre cyan. */
export function SubNav({ groups, value, onChange }) {
  return (
    <nav className="space-y-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400">{g.label}</p>
          {g.items.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => onChange(id)} aria-current={value === id ? 'true' : undefined}
              className={clsx('relative w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm font-medium text-left transition-colors',
                value === id ? 'bg-ink-600 text-ink-50' : 'text-ink-300 hover:text-ink-50 hover:bg-ink-600/50')}>
              {value === id && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-brand-600" />}
              {Icon && <Icon size={16} className="shrink-0" />}
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function SearchField({ value, onChange, placeholder, className }) {
  return (
    <div className={clsx('relative w-full sm:w-80', className)}>
      <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300 pointer-events-none" />
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        aria-label={placeholder} className="ds-input h-11 !pl-10" />
    </div>
  );
}

export function ProgressBar({ value, max = 100, tone = 'brand', className }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={clsx('h-1.5 rounded-full bg-ink-600 overflow-hidden', className)}>
      <div className={clsx('h-full rounded-full transition-all duration-500', (TONE[tone] || TONE.brand).bar)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Ligne de liste à barre colorée : titre, ligne secondaire, éléments à droite. */
export function BarRow({ tone = 'brand', lead, title, sub, children }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4 border-b border-ink-500/60 last:border-b-0 hover:bg-ink-600/30 transition-colors">
      <span className={clsx('w-[3px] self-stretch rounded-full shrink-0', (TONE[tone] || TONE.brand).bar)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2.5 min-w-0">
          {lead && <span className="text-sm text-brand shrink-0">{lead}</span>}
          <span className="text-[15px] font-semibold text-ink-50 truncate">{title}</span>
        </div>
        {sub && <p className="text-sm text-ink-400 mt-1 truncate">{sub}</p>}
      </div>
      {children && <div className="flex items-center gap-2 shrink-0">{children}</div>}
    </div>
  );
}

export function CheckItem({ done, title, desc, to }) {
  return (
    <Link to={to} className="flex items-start gap-3 py-2.5 group">
      <span className={clsx('mt-0.5 w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center shrink-0',
        done ? 'bg-brand-600 border-brand-600 text-white' : 'border-ink-450')}>
        {done && <Check size={12} strokeWidth={3} />}
      </span>
      <span className="min-w-0">
        <span className={clsx('block text-[15px]', done ? 'text-ink-400 line-through' : 'text-ink-50 group-hover:text-brand')}>{title}</span>
        {!done && desc && <span className="block text-sm text-ink-400 mt-0.5">{desc}</span>}
      </span>
    </Link>
  );
}
