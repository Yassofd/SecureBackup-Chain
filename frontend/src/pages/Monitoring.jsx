import { useState, useEffect } from 'react';
import { useAutoRefresh } from '../lib/auto-refresh';
import { motion } from 'framer-motion';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import {
  Cpu, HardDrive, Wifi, Activity, CheckCircle, XCircle,
  AlertTriangle, Bell, X, RefreshCw, Loader2,
} from 'lucide-react';
import clsx from 'clsx';
import { useTheme } from '../context/ThemeContext';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { backupsApi, networkApi, notificationsApi } from '../services/api';
import { useHostMetrics, metricSeries as series } from '../hooks/useHostMetrics';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/* ── Custom tooltip ──────────────────────────────────────────────────────── */
function ChartTooltip({ active, payload, label, unit = '' }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-ink-800 border border-ink-600 rounded-lg p-3 text-xs shadow-xl">
      <p className="text-ink-300 font-mono mb-1">{label}</p>
      <p className="text-brand font-semibold">{payload[0]?.value}{unit}</p>
    </div>
  );
}

/* ── Live metric gauge ───────────────────────────────────────────────────── */
function MetricGauge({ label, value, unit, warn, crit, color, icon: Icon }) {
  const { status } = useTheme();
  const known = typeof value === 'number';
  const pct = known ? Math.min(100, (value / crit) * 100) : 0;
  const severity = !known ? 'ok' : value >= crit ? 'crit' : value >= warn ? 'warn' : 'ok';
  const barColor = severity === 'crit' ? status.crit : severity === 'warn' ? status.warn : color;
  const textColor = severity === 'crit' ? 'text-red-400' : severity === 'warn' ? 'text-amber-400' : 'text-ink-100';

  return (
    <div className="flex items-center gap-3 px-5 py-4 border-b border-ink-line last:border-0">
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: `${barColor}15` }}>
        <Icon size={16} style={{ color: barColor }} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-medium text-ink-200">{label}</span>
          <span className={clsx('text-sm font-bold font-mono tabular-nums', textColor)}>
            {known ? `${value}${unit}` : '—'}
          </span>
        </div>
        <div className="h-1.5 bg-ink-700 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${pct}%`, minWidth: pct > 0 ? 6 : 0, background: barColor, boxShadow: `0 0 8px ${barColor}60` }}
          />
        </div>
        <div className="flex justify-between mt-1 text-[10px] text-ink-400 font-mono">
          <span>warn {warn}{unit}</span>
          <span>crit {crit}{unit}</span>
        </div>
      </div>
    </div>
  );
}

/* ── Alert feed ──────────────────────────────────────────────────────────── */
// Alertes réelles = notifications d'incident de l'utilisateur (nœuds, planifications, intégrité)
const ALERT_TYPES = {
  node_alert:        { source: 'monitoring', sev: (n) => (n.title.includes('hors ligne') ? 'critical' : 'warning') },
  integrity_failure: { source: 'vérification', sev: () => 'critical' },
  schedule_error:    { source: 'planificateur', sev: () => 'warning' },
};

function toAlerts(notifications) {
  return notifications
    .filter((n) => ALERT_TYPES[n.type])
    .map((n) => ({
      id: n.id,
      sev: ALERT_TYPES[n.type].sev(n),
      title: n.title,
      message: n.message,
      source: ALERT_TYPES[n.type].source,
      time: new Date(n.createdAt),
      ack: n.read,
    }));
}

const SEV_CFG = {
  critical: { color: 'text-red-400',    bg: 'bg-red-500/10',    icon: XCircle,       border: 'border-red-500/20', badgeVariant: 'danger' },
  warning:  { color: 'text-amber-400',  bg: 'bg-amber-500/10',  icon: AlertTriangle, border: 'border-amber-500/20', badgeVariant: 'warning' },
  info:     { color: 'text-brand',      bg: 'bg-brand/10',      icon: Bell,          border: 'border-brand/20',      badgeVariant: 'info' },
};

function AlertFeed({ alerts, onAck, onDismiss }) {
  const unread = alerts.filter((a) => !a.ack).length;
  return (
    <Card className="flex flex-col h-full">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Bell size={13} className="text-amber-400" />
          <CardTitle>Alertes actives</CardTitle>
          {unread > 0 && (
            <Badge variant="danger" size="sm">{unread}</Badge>
          )}
        </div>
        <span className="text-xs text-ink-300 font-mono">{alerts.length} total</span>
      </CardHeader>
      <CardBody className="flex-1 overflow-y-auto divide-y divide-ink-line">
        {alerts.map((a) => {
          const cfg = SEV_CFG[a.sev];
          const Icon = cfg.icon;
          return (
            <div key={a.id} className={clsx('flex items-start gap-3 px-5 py-3.5 hover:bg-ink-ghost/10 transition-colors', !a.ack && 'bg-brand/[0.02]')}>
              <div className={clsx('w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5', cfg.bg, 'border', cfg.border)}>
                <Icon size={14} className={cfg.color} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={cfg.badgeVariant} size="sm">{a.sev.toUpperCase()}</Badge>
                  <span className="text-sm font-medium text-ink-100">{a.title}</span>
                </div>
                {a.message && <p className="text-xs text-ink-300 mt-0.5 truncate" title={a.message}>{a.message}</p>}
                <div className="flex items-center gap-3 mt-1 text-[10px] text-ink-400 font-mono">
                  <span>{a.source}</span>
                  <span>·</span>
                  <span>{a.time.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  {a.ack && <span className="text-emerald-400 flex items-center gap-0.5"><CheckCircle size={10} /> Acquitté</span>}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!a.ack && (
                  <Button onClick={() => onAck(a.id)} variant="outline" size="sm" className="h-7 px-2.5 text-[11px] font-medium rounded-md">
                    Acquitter
                  </Button>
                )}
                <Button onClick={() => onDismiss(a.id)} variant="ghost" size="sm"
                  className="w-7 h-7 rounded-md flex items-center justify-center text-ink-400 hover:text-ink-100 hover:bg-ink-600 transition-colors">
                  <X size={13} />
                </Button>
              </div>
            </div>
          );
        })}
        {alerts.length === 0 && (
          <div className="ds-empty">
            <CheckCircle className="ds-empty-icon" size={24} />
            <p className="ds-empty-title">Aucune alerte active</p>
            <p className="ds-empty-desc">Tout fonctionne normalement</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/* ── Main page ───────────────────────────────────────────────────────────── */
const fadeUp = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };

export default function Monitoring() {
  const [health, setHealth]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts]   = useState([]);

  /* Real metric series */
  const { current, history } = useHostMetrics();
  const cpuData  = series(history, 'cpu');
  const ramData  = series(history, 'ram');
  const diskData = series(history, 'disk');
  const latData  = series(history, 'fabricMs');
  const gauges = {
    cpu: current?.cpu, ram: current?.ram, disk: current?.disk, lat: current?.fabricMs,
  };

  async function loadAlerts() {
    try {
      const { data } = await notificationsApi.list();
      setAlerts(toAlerts(data.notifications));
    } catch (_) {}
  }
  async function ackAlert(id) {
    await notificationsApi.markRead(id).catch(() => {});
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, ack: true } : a)));
  }
  async function dismissAlert(id) {
    await notificationsApi.remove(id).catch(() => {});
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }

  /* Real health data */
  async function loadHealth() {
    try {
      const [sysRes, netRes] = await Promise.allSettled([backupsApi.health(), networkApi.health()]);
      setHealth({
        sys: sysRes.status === 'fulfilled' ? sysRes.value.data : null,
        net: netRes.status === 'fulfilled' ? netRes.value.data : null,
      });
    } finally { setLoading(false); }
  }

  const { chart, metric, status } = useTheme();

  useEffect(() => {
    loadHealth(); loadAlerts();
  }, []);
  useAutoRefresh(() => { loadHealth(); loadAlerts(); });

  return (
    <div className="p-6 space-y-5">

      {/* Header */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="ds-section">
        <div>
          <h2 className="ds-section-title">Monitoring</h2>
          <p className="ds-section-sub">Métriques système en temps réel — mise à jour toutes les 10 s</p>
        </div>
        <div className="ds-section-actions flex items-center gap-3">
          <Badge variant="success" className="flex items-center gap-1.5">
            <span className="dot-live" /> Live
          </Badge>
          <Button onClick={loadHealth} disabled={loading} variant="outline" className="flex items-center gap-1.5">
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Actualiser
          </Button>
        </div>
      </motion.div>

      {/* Real-time service status */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Hyperledger Fabric', ok: health?.sys?.fabric === 'ok', loading },
          { label: 'IPFS Cluster',       ok: health?.sys?.ipfs   === 'ok', loading },
          { label: 'Base de données',    ok: health?.sys?.database !== 'error', loading },
          { label: `Réseau (${health?.net?.online ?? '?'}/${health?.net?.total ?? '?'})`, ok: health?.net?.status === 'healthy', loading },
        ].map(({ label, ok, loading: l }) => (
          <Card key={label} className={clsx('px-4 py-3 flex items-center gap-3', ok ? 'border-emerald-500/20' : 'border-red-500/20')}>
            {l ? <Loader2 size={14} className="animate-spin text-ink-400" /> :
              ok ? <CheckCircle size={14} className="text-emerald-400 shrink-0" /> : <XCircle size={14} className="text-red-400 shrink-0" />}
            <span className="text-xs font-medium text-ink-100 truncate">{label}</span>
            <Badge variant={ok ? 'success' : 'danger'} size="sm">{ok ? 'OK' : 'KO'}</Badge>
          </Card>
        ))}
      </motion.div>

      {/* Gauge cards */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp}>
        <Card>
          <CardHeader>
            <CardTitle>Ressources système</CardTitle>
            <span className="flex items-center gap-1.5 text-xs text-emerald-400"><span className="dot-live" /> Temps réel</span>
          </CardHeader>
          <CardBody className="grid grid-cols-1 sm:grid-cols-2">
            <MetricGauge label="CPU" value={gauges.cpu} unit="%" warn={75} crit={90} color={metric.cpu} icon={Cpu} />
            <MetricGauge label="Mémoire" value={gauges.ram} unit="%" warn={80} crit={95} color={metric.ram} icon={Activity} />
            <MetricGauge label="I/O disque" value={gauges.disk} unit=" MB/s" warn={400} crit={480} color={metric.disk} icon={HardDrive} />
            <MetricGauge label="Latence Fabric" value={gauges.lat} unit=" ms" warn={1000} crit={3000} color={metric.lat} icon={Wifi} />
          </CardBody>
        </Card>
      </motion.div>

      {/* Live charts grid */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {[
          { title: 'Utilisation CPU', data: cpuData, color: metric.cpu, unit: '%', warn: 75, crit: 90, gradId: 'grad-cpu' },
          { title: 'Utilisation mémoire', data: ramData, color: metric.ram, unit: '%', warn: 80, crit: 95, gradId: 'grad-ram' },
        ].map(({ title, data, color, unit, warn, crit, gradId }) => (
          <Card key={title} className="flex flex-col" style={{ minHeight: 220 }}>
            <CardHeader>
              <div>
                <CardTitle>{title}</CardTitle>
                <p className="text-[10px] text-ink-400 mt-0.5">30 dernières minutes</p>
              </div>
              <span className={clsx('text-lg font-bold font-mono tabular-nums', data[data.length - 1]?.v >= crit ? 'text-red-400' : data[data.length - 1]?.v >= warn ? 'text-amber-400' : 'text-ink-100')}>
                {data[data.length - 1]?.v ?? '—'}{data[data.length - 1]?.v != null ? unit : ''}
              </span>
            </CardHeader>
            <CardBody className="flex-1 p-4 min-h-0" style={{ height: 160 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                      <stop offset="100%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="t" tick={{ fontSize: 9, fill: chart.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 9, fill: chart.tick }} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: `${color}40`, strokeWidth: 1 }} />
                  <ReferenceLine y={warn} stroke={status.warn} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <ReferenceLine y={crit} stroke={status.crit} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${gradId})`} dot={false} activeDot={{ r: 3, strokeWidth: 0, fill: color }} />
                </AreaChart>
              </ResponsiveContainer>
            </CardBody>
          </Card>
        ))}
      </motion.div>

      {/* Disk I/O + Latency */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {[
          { title: 'I/O disque', data: diskData, color: metric.disk, unit: ' MB/s', warn: 400, crit: 480, gradId: 'grad-disk' },
          { title: 'Latence Fabric (requête peer)', data: latData, color: metric.lat, unit: ' ms', warn: 1000, crit: 3000, gradId: 'grad-lat' },
        ].map(({ title, data, color, unit, warn, crit, gradId }) => (
          <Card key={title} className="flex flex-col" style={{ minHeight: 220 }}>
            <CardHeader>
              <div>
                <CardTitle>{title}</CardTitle>
                <p className="text-[10px] text-ink-400 mt-0.5">30 dernières minutes</p>
              </div>
              <span className="text-lg font-bold font-mono tabular-nums text-ink-100">
                {data[data.length - 1]?.v ?? '—'}{data[data.length - 1]?.v != null ? unit : ''}
              </span>
            </CardHeader>
            <CardBody className="flex-1 p-4 min-h-0" style={{ height: 160 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                      <stop offset="100%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="t" tick={{ fontSize: 9, fill: chart.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 9, fill: chart.tick }} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: `${color}40`, strokeWidth: 1 }} />
                  <ReferenceLine y={warn} stroke={status.warn} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <ReferenceLine y={crit} stroke={status.crit} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#${gradId})`} dot={false} activeDot={{ r: 3, strokeWidth: 0, fill: color }} />
                </AreaChart>
              </ResponsiveContainer>
            </CardBody>
          </Card>
        ))}
      </motion.div>

      {/* Alert feed */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} style={{ minHeight: 320 }}>
        <AlertFeed
          alerts={alerts}
          onAck={ackAlert}
          onDismiss={dismissAlert}
        />
      </motion.div>
    </div>
  );
}