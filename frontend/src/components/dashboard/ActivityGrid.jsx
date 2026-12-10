import clsx from 'clsx';

/* Grille d'activité : une case par jour sur les 52 dernières semaines (lundi en haut). */

const LEVELS = ['border border-ink-500', 'bg-brand-600/25', 'bg-brand-600/45', 'bg-brand-600/70', 'bg-brand-600'];
const WEEKS = 52;

export const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function countByDay(backups) {
  const map = new Map();
  for (const b of backups) {
    const k = dayKey(new Date(b.timestamp));
    map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

export default function ActivityGrid({ counts }) {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - (WEEKS - 1) * 7);

  const weeks = Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (__, d) => {
    const date = new Date(start);
    date.setDate(start.getDate() + w * 7 + d);
    return date;
  }));
  const max = Math.max(1, ...counts.values());
  const columns = { gridTemplateColumns: `32px repeat(${WEEKS}, minmax(0, 1fr))` };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-300">Activité de sauvegarde</p>
        <div className="flex items-center gap-1.5 text-xs text-ink-400">
          Moins
          {LEVELS.map((c) => <span key={c} className={clsx('w-3 h-3 rounded-[3px]', c)} />)}
          Plus
        </div>
      </div>
      <div className="grid gap-[3px] mb-1.5" style={columns}>
        <span />
        {weeks.map((week, i) => {
          const month = week[0].getMonth();
          const isNew = i > 0 && i < WEEKS - 2 && weeks[i - 1][0].getMonth() !== month;
          return (
            <span key={week[0].getTime()} className="text-[10px] uppercase text-ink-400 whitespace-nowrap overflow-visible">
              {isNew ? week[0].toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') : ''}
            </span>
          );
        })}
      </div>
      {[0, 1, 2, 3, 4, 5, 6].map((d) => (
        <div key={d} className="grid gap-[3px] mb-[3px]" style={columns}>
          <span className="text-[10px] text-ink-400 self-center">{{ 0: 'Lun', 2: 'Mer', 4: 'Ven' }[d] || ''}</span>
          {weeks.map((week) => {
            const date = week[d];
            if (date > today) return <span key={d + date.getTime()} />;
            const n = counts.get(dayKey(date)) || 0;
            const level = n === 0 ? 0 : Math.max(1, Math.ceil((n / max) * 4));
            return (
              <span key={date.getTime()}
                title={`${date.toLocaleDateString('fr-FR')} : ${n} sauvegarde${n > 1 ? 's' : ''}`}
                className={clsx('aspect-square rounded-[3px]', LEVELS[level], dayKey(date) === dayKey(today) && 'ring-1 ring-brand')} />
            );
          })}
        </div>
      ))}
    </div>
  );
}
