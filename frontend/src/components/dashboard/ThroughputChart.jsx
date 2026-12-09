import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Activity } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { rgba } from '../../theme/palette';
import { Card, CardHeader, CardTitle, CardBody } from '../ui/Card';

import { metricSeries } from '../../hooks/useHostMetrics';

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-ink-800 border border-ink-600 rounded-lg p-3 text-xs shadow-xl">
      <p className="text-ink-300 mb-1 font-mono">{label}</p>
      <p className="text-brand font-semibold">{payload[0]?.value} req/min</p>
    </div>
  );
};

// history : échantillons de /api/network/metrics (fournis par la page parente)
export default function ThroughputChart({ history = [] }) {
  const { chart } = useTheme();
  const data = metricSeries(history, 'reqPerMin');

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Activity size={13} className="text-accent" /> Requêtes API (req/min)</CardTitle>
        <span className="flex items-center gap-1.5 text-xs text-emerald-400">
          <span className="dot-live" /> Live
        </span>
      </CardHeader>
      <CardBody className="flex-1 p-4 min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <defs>
              <linearGradient id="grad-accent" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={chart.accent} stopOpacity={0.3} />
                <stop offset="100%" stopColor={chart.accent} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="t" tick={{ fontSize: 8, fill: chart.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 9, fill: chart.tick }} tickLine={false} axisLine={false} />
            <Tooltip content={<CustomTooltip />} cursor={{ stroke: rgba(chart.accent, 0.35), strokeWidth: 1 }} />
            <Area type="monotone" dataKey="v" stroke={chart.accent} strokeWidth={2}
              fill="url(#grad-accent)" dot={false}
              activeDot={{ r: 3, strokeWidth: 0, fill: chart.accent }} />
          </AreaChart>
        </ResponsiveContainer>
      </CardBody>
    </Card>
  );
}
