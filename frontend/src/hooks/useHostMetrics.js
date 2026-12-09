import { useState, useEffect } from 'react';
import { networkApi } from '../services/api';

const METRICS_POLL_MS = 10_000;

// Métriques réelles (hôte + services) exposées par /api/network/metrics, historique 30 min
export function useHostMetrics() {
  const [metrics, setMetrics] = useState({ current: null, history: [] });
  useEffect(() => {
    let alive = true;
    const load = () => networkApi.metrics()
      .then(({ data }) => { if (alive) setMetrics(data); })
      .catch(() => {});
    load();
    const iv = setInterval(load, METRICS_POLL_MS);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  return metrics;
}

// Série { t: 'HH:MM', v } pour recharts
export function metricSeries(history, key) {
  return history.map((p) => ({
    t: new Date(p.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    v: p[key],
  }));
}
