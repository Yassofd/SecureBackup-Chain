import clsx from 'clsx';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import MiniSparkline from './MiniSparkline';
import { useTheme } from '../../context/ThemeContext';
import { STAT } from '../../theme/palette';

export default function MetricCard({ label, value, icon: Icon, color = 'brand', sub, change, trend = 'neutral', sparkData }) {
  const { theme } = useTheme();
  const set = STAT[theme];
  const c = set[color] ?? set.brand;

  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;
  const trendColor = trend === 'up' ? 'text-emerald-400' : trend === 'down' ? 'text-red-400' : 'text-ink-400';

  return (
    <div
      className={clsx(
        'ds-card relative overflow-hidden group cursor-default',
        'hover:border-brand/40 transition-[border-color,box-shadow] duration-200',
      )}
      style={{
        background: 'rgb(var(--c-ink-700))',
        borderColor: 'rgb(var(--c-ink-500) / 0.6)',
        boxShadow: '0 1px 3px rgb(var(--c-shadow)), 0 1px 2px rgb(var(--c-shadow) / 0.06), inset 0 1px 0 rgb(var(--c-inset-top))',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = c.hoverBorder ?? 'rgb(var(--c-brand-500) / 0.4)';
        e.currentTarget.style.boxShadow = `${c.glow ?? '0 0 12px rgb(var(--c-brand-500) / 0.2)'}, 0 1px 3px rgb(var(--c-shadow)), inset 0 1px 0 rgb(var(--c-inset-top))`;
        e.currentTarget.style.transform = 'translateY(-1px)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'rgb(var(--c-ink-500) / 0.6)';
        e.currentTarget.style.boxShadow = '0 1px 3px rgb(var(--c-shadow)), 0 1px 2px rgb(var(--c-shadow) / 0.06), inset 0 1px 0 rgb(var(--c-inset-top))';
        e.currentTarget.style.transform = 'translateY(0)';
      }}
    >
      {/* Subtle gradient tint */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: c.gradient, opacity: 0.6 }} />
      {/* Accent top border */}
      <div className="absolute top-0 left-0 right-0 h-[1.5px] rounded-t-[var(--ds-radius-lg)]"
        style={{ background: `linear-gradient(90deg, ${c.accent} 0%, transparent 50%)` }} />

      <div className="relative z-10 px-5 pt-5 pb-4">
        {/* Header row */}
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-semibold text-ink-300 uppercase tracking-widest">{label}</p>
          <div className={clsx('p-1.5 rounded-lg', c.iconBg)}>
            <Icon size={13} className={c.icon} />
          </div>
        </div>

        {/* Value */}
        <p className={clsx('text-[24px] font-bold leading-none font-mono tracking-tight', c.icon)}>{value}</p>

        {/* Sparkline */}
        {sparkData && sparkData.length > 1 && (
          <div className="mt-4 -mx-1">
            <MiniSparkline data={sparkData} color={c.accent} height={34} />
          </div>
        )}

        {/* Footer: change + sub */}
        <div className="flex items-center justify-between mt-3">
          {change && (
            <span className={clsx('flex items-center gap-1 text-[11px] font-medium', trendColor)}>
              <TrendIcon size={10} />
              {change}
            </span>
          )}
          {sub && <p className="text-[11px] text-ink-300 truncate font-mono ml-auto">{sub}</p>}
        </div>
      </div>
    </div>
  );
}
