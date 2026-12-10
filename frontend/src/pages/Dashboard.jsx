import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { HardDrive, ShieldCheck, ShieldAlert, RefreshCw, Upload } from 'lucide-react';
import clsx from 'clsx';
import { useAutoRefresh } from '../lib/auto-refresh';
import { useHostMetrics } from '../hooks/useHostMetrics';
import { useAuth } from '../context/AuthContext';
import api, { authApi, backupsApi, networkApi, sshServersApi, sftpServersApi } from '../services/api';
import UploadZone from '../components/UploadZone';
import BackupRow from '../components/BackupRow';
import Button from '../components/ui/Button';
import ActivityGrid, { countByDay, dayKey } from '../components/dashboard/ActivityGrid';
import BackupSizesChart from '../components/dashboard/BackupSizesChart';
import ThroughputChart from '../components/dashboard/ThroughputChart';
import SystemHealth from '../components/dashboard/SystemHealth';
import { Panel, StatTile, CheckItem, ProgressBar, SearchField } from '../components/ui/Hax';
import { formatSize, formatDate } from '../lib/format';

const ROLE_LABEL = { admin: 'Admin', responsable: 'Responsable', auditeur: 'Auditeur' };
export default function Dashboard() {
  const { user } = useAuth();
  const [backups, setBackups]     = useState([]);
  const [health, setHealth]       = useState(null);
  const [net, setNet]             = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [servers, setServers]     = useState(0);
  const [mfa, setMfa]             = useState(false);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState('');
  const [chartKey, setChartKey]   = useState(0);
  const uploadRef = useRef(null);

  const { current: hostNow, history: hostHistory } = useHostMetrics();

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [b, h, n, s, ssh, sftp, me] = await Promise.allSettled([
        backupsApi.list(), backupsApi.health(), networkApi.health(), api.get('/schedules'),
        sshServersApi.list(), sftpServersApi.list(), authApi.me(),
      ]);
      if (b.status === 'fulfilled') setBackups(b.value.data);
      if (h.status === 'fulfilled') setHealth(h.value.data);
      if (n.status === 'fulfilled') setNet(n.value.data);
      if (s.status === 'fulfilled') setSchedules(s.value.data);
      setServers([ssh, sftp].reduce((acc, r) => acc + (r.status === 'fulfilled' ? r.value.data.length : 0), 0));
      if (me.status === 'fulfilled') setMfa(!!me.value.data.mfaEnabled);
    } finally { setLoading(false); if (!silent) setChartKey((k) => k + 1); }
  };

  useEffect(() => { load(); }, []);
  useAutoRefresh(() => load(true));

  const name = user?.email?.split('@')[0] || '';
  const counts = countByDay(backups);
  const today = counts.get(dayKey(new Date())) || 0;
  const totalSize = backups.reduce((s, b) => s + (b.fileSize || 0), 0);
  const newestFirst = [...backups].reverse();
  const filtered = newestFirst.filter((b) => b.fileName.toLowerCase().includes(search.toLowerCase()));
  const shown = filtered.slice(0, 8);
  const operational = health?.fabric === 'ok' && health?.ipfs === 'ok';
  const StatusIcon = loading || operational ? ShieldCheck : ShieldAlert;

  const steps = [
    { done: backups.length > 0,   title: 'Créer une première sauvegarde', desc: 'Déposez un fichier, il est chiffré avant stockage.', to: '/backups' },
    { done: servers > 0,          title: 'Ajouter un serveur distant',    desc: 'SSH ou SFTP, pour sauvegarder à distance.',        to: '/servers' },
    { done: schedules.length > 0, title: 'Programmer une sauvegarde',     desc: 'Elle s’exécutera sans intervention.',              to: '/schedules' },
    { done: mfa,                  title: 'Activer la double authentification', desc: 'Protège le compte avec un code temporaire.', to: '/security' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const orderedSteps = [...steps].sort((a, b) => Number(a.done) - Number(b.done));

  return (
    <div className="p-6 xl:px-10 space-y-5 max-w-[1700px] mx-auto">

      {/* Accueil, état du cluster et activité */}
        <section className="ds-card p-6 flex flex-col gap-8 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <span className="w-11 h-11 rounded-full bg-brand-600 text-white text-lg font-semibold flex items-center justify-center shrink-0">
                {name.slice(0, 1).toUpperCase()}
              </span>
              <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-tight text-ink-300">
                Prêt à sauvegarder, <span className="text-ink-50">{name}</span> ?
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/network" className="flex items-center gap-2 h-9 px-3 rounded-md border border-ink-500 bg-ink-800 text-sm hover:bg-ink-600 transition-colors">
                <StatusIcon size={16} className={clsx(loading ? 'text-ink-400' : operational ? 'text-emerald-400' : 'text-amber-400')} />
                <span className="font-semibold text-ink-50">{loading ? '…' : operational ? 'Opérationnel' : 'Dégradé'}</span>
                {net && <span className="text-ink-300">· {net.online}/{net.total} nœuds</span>}
              </Link>
              <Button variant="primary" onClick={() => uploadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
                Nouvelle sauvegarde <Upload size={14} />
              </Button>
              <span className="px-3 py-2 rounded-md border border-ink-500 bg-ink-800 text-[11px] font-semibold uppercase tracking-wider text-ink-100">
                {ROLE_LABEL[user?.role] || user?.role}
              </span>
            </div>
          </div>
          <div className="overflow-x-auto"><div className="min-w-[640px]"><ActivityGrid counts={counts} /></div></div>
        </section>

      {/* Trois cartes : mise en route, planifications, dépôt */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        <section className="ds-card p-5">
          <div className="flex items-baseline justify-between">
            <h3 className="text-xl font-bold text-ink-50">Mise en route</h3>
            <span className="text-sm text-ink-300 tabular-nums">{doneCount}/{steps.length}</span>
          </div>
          <ProgressBar value={doneCount} max={steps.length} className="mt-3 mb-2" />
          {orderedSteps.map((s) => <CheckItem key={s.title} {...s} />)}
        </section>

        <section className="ds-card p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-xl font-bold text-ink-50">Planifications</h3>
            <Link to="/schedules" className="text-sm font-medium px-3 py-1.5 rounded-md border border-ink-500 bg-ink-800 text-ink-100 hover:text-brand">
              Tout voir →
            </Link>
          </div>
          {schedules.length === 0 ? (
            <p className="flex-1 flex items-center justify-center text-center text-sm text-ink-400 py-8">Aucune sauvegarde programmée.</p>
          ) : (
            schedules.slice(0, 4).map((s) => (
              <div key={s.id} className="flex items-center gap-3 py-3 border-b border-ink-500/60 last:border-b-0">
                <span className={clsx('w-[3px] self-stretch rounded-full', s.status === 'paused' ? 'bg-amber-400' : s.lastStatus === 'failed' ? 'bg-red-400' : 'bg-brand-600')} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-ink-50 truncate">{s.name}</p>
                  <p className="text-xs text-ink-400">{s.nextRun ? `Prochaine : ${formatDate(s.nextRun)}` : s.cronExpression}</p>
                </div>
                <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-ink-600 text-ink-200">{s.status === 'paused' ? 'En pause' : 'Active'}</span>
              </div>
            ))
          )}
        </section>

        <section className="ds-card p-5 flex flex-col gap-4" ref={uploadRef}>
          <div>
            <p className="text-sm text-ink-200">Nouvelle</p>
            <h3 className="text-3xl font-bold text-brand leading-tight">Sauvegarde</h3>
          </div>
          <UploadZone onSuccess={() => load()} />
          <dl className="mt-auto grid grid-cols-3 divide-x divide-ink-500">
            {[['Chiffrement', 'AES-256'], ['Signature', 'ML-DSA-87'], ['Stockage', 'IPFS']].map(([k, v]) => (
              <div key={k} className="px-3 first:pl-0">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-400">{k}</dt>
                <dd className="text-sm font-semibold text-ink-50 mt-1 whitespace-nowrap">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {/* Chiffres clés */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-5">
        <StatTile value={loading ? '—' : backups.length} label="Sauvegardes" active to="/backups" />
        <StatTile value={loading ? '—' : formatSize(totalSize, '0 o')} label="sur IPFS" />
        <StatTile value={loading ? '—' : today} label="Aujourd’hui" />
        <StatTile value={hostNow?.fabricMs != null ? `${Math.round(hostNow.fabricMs)} ms` : '—'} label="Latence Fabric" to="/monitoring" />
      </div>

      {/* Tableau + santé */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <section className="ds-card overflow-hidden">
          <div className="flex flex-wrap items-center gap-4 px-4 py-4 border-b border-ink-500">
            <SearchField value={search} onChange={setSearch} placeholder="Rechercher" />
            <span className="text-sm text-ink-300">{shown.length} sur {backups.length} sauvegardes</span>
            <Button onClick={() => load()} disabled={loading} variant="ghost" size="sm" className="ml-auto" aria-label="Actualiser" title="Actualiser">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </Button>
          </div>
          {shown.length === 0 ? (
            <div className="ds-empty">
              <HardDrive size={24} className="ds-empty-icon" />
              <p className="ds-empty-title">{loading ? 'Chargement…' : 'Aucune sauvegarde'}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="ds-table">
                <thead>
                  <tr>
                    <th>Fichier</th>
                    <th>Statut</th>
                    <th className="text-right">Taille</th>
                    <th className="text-right">Date</th>
                    <th className="w-12"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>{shown.map((b) => <BackupRow key={b.backupId} backup={b} />)}</tbody>
              </table>
            </div>
          )}
        </section>
        <SystemHealth />
      </div>

      {/* Graphiques */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5" style={{ minHeight: 240 }}>
        <BackupSizesChart key={chartKey} />
        <ThroughputChart history={hostHistory} />
      </div>
    </div>
  );
}
