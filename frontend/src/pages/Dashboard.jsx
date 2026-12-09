import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { HardDrive, Shield, Activity, Wifi, RefreshCw } from 'lucide-react';
import { useHostMetrics } from '../hooks/useHostMetrics';
import { backupsApi } from '../services/api';
import UploadZone from '../components/UploadZone';
import BackupRow from '../components/BackupRow';
import Button from '../components/ui/Button';
import MetricCard from '../components/dashboard/MetricCard';
import ClusterOverview from '../components/dashboard/ClusterOverview';
import BackupSizesChart from '../components/dashboard/BackupSizesChart';
import ThroughputChart from '../components/dashboard/ThroughputChart';
import OngoingJobs from '../components/dashboard/OngoingJobs';
import SystemHealth from '../components/dashboard/SystemHealth';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

function formatSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1048576)    return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

// Sur les 12 derniers jours : nombre de sauvegardes créées par jour et volume cumulé
function dailyBackupSeries(backups) {
  const DAY = 86_400_000;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const counts = []; const cumul = [];
  for (let i = 11; i >= 0; i -= 1) {
    const from = today.getTime() - i * DAY;
    const to = from + DAY;
    let n = 0; let size = 0;
    for (const b of backups) {
      const t = new Date(b.timestamp).getTime();
      if (t >= from && t < to) n += 1;
      if (t < to) size += b.fileSize || 0;
    }
    counts.push(n); cumul.push(size);
  }
  return { counts, cumul };
}

const fadeUp  = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };
const stagger = { hidden: {}, visible: { transition: { staggerChildren: 0.06 } } };

export default function Dashboard() {
  const [backups, setBackups] = useState([]);
  const [health,  setHealth]  = useState(null);
  const [loading, setLoading] = useState(true);
  const [chartKey, setChartKey] = useState(0);

  const { current: hostNow, history: hostHistory } = useHostMetrics();

  const load = async () => {
    setLoading(true);
    try {
      const [bRes, hRes] = await Promise.allSettled([backupsApi.list(), backupsApi.health()]);
      if (bRes.status === 'fulfilled') setBackups(bRes.value.data);
      if (hRes.status === 'fulfilled') setHealth(hRes.value.data);
    } finally { setLoading(false); setChartKey((k) => k + 1); }
  };

  useEffect(() => { load(); }, []);

  const totalSize = backups.reduce((s, b) => s + (b.fileSize || 0), 0);
  const fabricOk  = health?.fabric === 'ok';
  const ipfsOk    = health?.ipfs   === 'ok';
  const networkOk = fabricOk && ipfsOk;

  const daily = dailyBackupSeries(backups);
  const sparkBackups   = daily.counts;
  const sparkStorage   = daily.cumul;
  const sparkNetwork   = hostHistory.map((p) => p.nodesOnline ?? 0);
  const sparkChaincode = hostHistory.map((p) => p.fabricMs ?? 0);
  const backupsToday   = daily.counts[daily.counts.length - 1];

  return (
    <div className="p-6 space-y-6">

      {/* Page header */}
      <div className="ds-section">
        <div>
          <h2 className="ds-section-title">Vue d'ensemble</h2>
          <p className="ds-section-sub">État de votre infrastructure de sauvegarde et activité récente</p>
        </div>
        <div className="ds-section-actions">
          <Button onClick={load} disabled={loading} variant="primary" size="sm" className="flex items-center gap-1.5">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Mise à jour…' : 'Actualiser'}
          </Button>
        </div>
      </div>

      {/* Cluster overview */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp}>
        <ClusterOverview />
      </motion.div>

      {/* Metric cards */}
      <motion.div initial="hidden" animate="visible" variants={stagger} className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <motion.div variants={fadeUp}>
          <MetricCard label="Sauvegardes" value={loading ? '—' : backups.length} icon={HardDrive} color="cyan" sparkData={sparkBackups} change={`+${backupsToday} aujourd'hui`} trend={backupsToday > 0 ? 'up' : 'neutral'} />
        </motion.div>
        <motion.div variants={fadeUp}>
          <MetricCard label="Stockage IPFS" value={loading ? '—' : formatSize(totalSize)} icon={Activity} color="purple" sparkData={sparkStorage} sub="AES-256 chiffré" />
        </motion.div>
        <motion.div variants={fadeUp}>
          <MetricCard label="Réseau" value={loading ? '—' : networkOk ? 'OK' : 'ERR'} icon={Wifi} color={loading ? 'cyan' : networkOk ? 'green' : 'amber'} sparkData={sparkNetwork} change={networkOk ? 'Fabric + IPFS' : 'Vérifier les services'} trend={networkOk ? 'up' : 'down'} />
        </motion.div>
        <motion.div variants={fadeUp}>
          <MetricCard label="Chaincode" value="backup-cc" icon={Shield} color="indigo" sparkData={sparkChaincode} sub={hostNow?.fabricMs != null ? `backupchannel · ${Math.round(hostNow.fabricMs)} ms` : 'backupchannel'} />
        </motion.div>
      </motion.div>

      {/* Jobs + health */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-1 xl:grid-cols-3 gap-5" style={{ minHeight: 280 }}>
        <div className="xl:col-span-2"><OngoingJobs key={chartKey} /></div>
        <SystemHealth />
      </motion.div>

      {/* Charts */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-1 xl:grid-cols-2 gap-5" style={{ minHeight: 240 }}>
        <BackupSizesChart key={chartKey} />
        <ThroughputChart history={hostHistory} />
      </motion.div>

      {/* Recent backups table + Upload */}
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="grid grid-cols-1 lg:grid-cols-3 gap-5">

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Sauvegardes récentes</CardTitle>
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-300 font-mono">{backups.length} total</span>
              <Button onClick={load} disabled={loading} variant="ghost" size="sm" className="p-1.5 text-ink-400 hover:text-brand hover:bg-brand/10 rounded-lg transition-colors">
                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              </Button>
            </div>
          </CardHeader>
            {loading ? (
              <div className="p-8 text-center">
                <div className="ds-skeleton w-10 h-10 rounded-full mx-auto mb-3" />
                <p className="text-ink-300 text-xs mt-3">Chargement…</p>
              </div>
            ) : backups.length === 0 ? (
              <div className="ds-empty">
                <HardDrive size={24} className="ds-empty-icon" />
                <p className="ds-empty-title">Aucune sauvegarde</p>
                <p className="ds-empty-desc">Déposez un fichier pour créer votre première sauvegarde chiffrée AES-256.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="ds-table">
                  <thead>
                    <tr>
                      <th>Fichier</th>
                      <th className="text-right">Taille</th>
                      <th className="text-right">Date</th>
                      <th>Statut</th>
                      <th className="text-right w-12" />
                    </tr>
                  </thead>
                  <tbody>
                    {[...backups].reverse().slice(0, 6).map((b) => (
                      <BackupRow key={b.backupId} backup={b} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Nouvelle sauvegarde</CardTitle>
              <p className="text-[11px] text-ink-400 mt-0.5 font-mono">AES-256 + IPFS Cluster</p>
            </div>
          </CardHeader>
          <CardBody>
            <UploadZone onSuccess={load} />
          </CardBody>
        </Card>
      </motion.div>
    </div>
  );
}
