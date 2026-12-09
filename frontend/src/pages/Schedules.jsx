import { useState, useEffect } from 'react';
import api from '../services/api';
import {
  CalendarClock,
  Plus,
  Zap,
  Clock,
  CheckCircle,
  ChevronRight,
  ChevronDown,
  Square,
  RotateCcw,
  Trash2,
  Server,
  HardDriveDownload,
  Loader2,
} from 'lucide-react';
import clsx from 'clsx';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toaster';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { useAuth } from '../context/AuthContext';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

const mockSchedules = [
  {
    id: '1',
    status: 'running',
    name: 'Base de données production',
    protocol: 'sftp',
    server: 'deploy@srv-prod-01',
    frequency: 'Tous les jours à 02:00',
    progress: 68,
    transfer: '1,4 Go / 2,1 Go',
  },
  {
    id: '2',
    status: 'running',
    name: 'Archives mensuelles',
    protocol: 'ssh',
    server: 'backup@srv-arch-01',
    frequency: '1er du mois à 01:00',
    progress: 34,
    transfer: '0,6 Go / 1,8 Go',
  },
  {
    id: '3',
    status: 'active',
    name: 'Fichiers applicatifs',
    protocol: 'ssh',
    server: 'backup@srv-app-02',
    frequency: 'Chaque lundi à 03:30',
    nextRun: 'Lun. 09 nov., 03:30',
  },
  {
    id: '4',
    status: 'paused',
    name: 'Configuration réseau',
    protocol: 'ssh',
    server: 'admin@router-core',
    frequency: 'Tous les jours à 23:00',
    nextRun: 'Suspendue',
  },
  {
    id: '5',
    status: 'failed',
    name: 'Journaux système',
    protocol: 'sftp',
    server: 'logs@srv-log-01',
    frequency: 'Toutes les 6 heures',
    nextRun: "Auth. SSH refusée à 06:00",
  },
];

const CRON_PRESETS = [
  { label: 'Toutes les heures',      value: '0 * * * *' },
  { label: 'Tous les jours à 2h',    value: '0 2 * * *' },
  { label: 'Tous les lundis à 3h',   value: '0 3 * * 1' },
  { label: 'Le 1er du mois à 4h',    value: '0 4 1 * *' },
  { label: 'Toutes les 5 min (test)',value: '*/5 * * * *' },
  { label: 'Personnalisé',           value: '__custom__' },
];

function getCronDescription(cronExpr) {
  const presets = {
    '0 * * * *': 'Toutes les heures',
    '0 2 * * *': 'Tous les jours à 02:00',
    '0 3 * * 1': 'Tous les lundis à 03:00',
    '0 4 1 * *': 'Le 1er du mois à 04:00',
    '*/5 * * * *': 'Toutes les 5 minutes',
  };
  return presets[cronExpr] || cronExpr;
}

function ScheduleForm({ sshServers, sftpServers, initialData = null, onSave, onCancel, mode = 'create' }) {
  const isSftpInit = initialData ? (initialData.serverType === 'sftp' || !!initialData.sftpServerId) : false;
  const [form, setForm] = useState({
    name: initialData?.name || '',
    serverType: isSftpInit ? 'sftp' : 'ssh',
    sshServerId: initialData?.sshServerId || '',
    sftpServerId: initialData?.sftpServerId || '',
    remotePath: initialData?.remotePath || '',
    cronExpression: initialData?.cronExpression || CRON_PRESETS[1].value,
    cronPreset: initialData?.cronExpression && CRON_PRESETS.some(p => p.value === initialData.cronExpression) ? initialData.cronExpression : (initialData?.cronExpression ? '__custom__' : CRON_PRESETS[1].value),
    retentionDays: initialData?.retentionDays ?? 30,
    retentionCount: initialData?.retentionCount ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');

  const set = (f, v) => setForm((x) => ({ ...x, [f]: v }));

  function handlePreset(v) {
    set('cronPreset', v);
    if (v !== '__custom__') set('cronExpression', v);
  }

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name.trim(),
        remotePath: form.remotePath.trim(),
        cronExpression: form.cronExpression.trim(),
        retentionDays: Number(form.retentionDays) || 30,
        retentionCount: form.retentionCount === '' || form.retentionCount === null || form.retentionCount === undefined ? null : Number(form.retentionCount),
      };
      if (form.serverType === 'sftp') {
        payload.sftpServerId = form.sftpServerId;
        payload.sshServerId = null;
      } else {
        payload.sshServerId = form.sshServerId;
        payload.sftpServerId = null;
      }
      await onSave(payload);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5 space-y-4">
      <h3 className="text-sm font-semibold text-ink-50">{mode === 'edit' ? 'Modifier la planification' : 'Nouvelle planification'}</h3>
      {error && <p className="text-red-400 text-sm">{error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="label">Nom</label>
          <Input required value={form.name} onChange={(e) => set('name', e.target.value)} className="" placeholder="Sauvegarde prod quotidienne" />
        </div>

        <div className="col-span-2">
          <label className="label">Type de connexion</label>
          <div className="flex gap-2">
            {[['ssh','SSH', Server], ['sftp','SFTP', HardDriveDownload]].map(([val, label, Icon]) => (
              <Button
                key={val}
                type="button"
                onClick={() => set('serverType', val)}
                variant="outline"
                size="sm"
                startContent={<Icon size={12} />}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="col-span-2">
          <label className="label">Serveur {form.serverType.toUpperCase()}</label>
          {form.serverType === 'ssh' ? (
            <Select required value={form.sshServerId} onChange={(e) => set('sshServerId', e.target.value)} className="">
              <option value="">— Sélectionner un serveur SSH —</option>
              {sshServers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.username}@{s.host})</option>)}
            </Select>
          ) : (
            <Select required value={form.sftpServerId} onChange={(e) => set('sftpServerId', e.target.value)} className="">
              <option value="">— Sélectionner un serveur SFTP —</option>
              {sftpServers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.username}@{s.host})</option>)}
            </Select>
          )}
        </div>

        <div className="col-span-2">
          <label className="label">Chemin distant</label>
          <Input required value={form.remotePath} onChange={(e) => set('remotePath', e.target.value)} className="font-mono" placeholder="/home/ubuntu/data" />
        </div>

        <div className="col-span-2">
          <label className="label">Fréquence</label>
          <Select value={form.cronPreset} onChange={(e) => handlePreset(e.target.value)} className="mb-2">
            {CRON_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
          {form.cronPreset === '__custom__' ? (
            <Input required value={form.cronExpression} onChange={(e) => set('cronExpression', e.target.value)} className="font-mono" placeholder="0 2 * * *" />
          ) : (
            <p className="text-ink-400 text-xs font-mono">{form.cronExpression}</p>
          )}
        </div>

        <div>
          <label className="label">Rétention (jours)</label>
          <Input type="number" min="1" value={form.retentionDays} onChange={(e) => set('retentionDays', e.target.value)} className="" />
        </div>
        <div>
          <label className="label">Nb max (optionnel)</label>
          <Input type="number" min="1" value={form.retentionCount} onChange={(e) => set('retentionCount', e.target.value)} className="" placeholder="ex: 7" />
        </div>
      </div>

      <div className="flex gap-2 justify-end">
        <Button variant="ghost" size="sm" onPress={onCancel} isDisabled={saving}>
          Annuler
        </Button>
        <Button variant="primary" size="sm" type="submit" isDisabled={saving}>
          {saving && <Loader2 size={13} className="animate-spin" />} {mode === 'edit' ? 'Enregistrer' : 'Créer'}
        </Button>
      </div>
    </Card>
  );

}

const STATUS_VARIANT = {
  running: 'primary',
  active:  'success',
  paused:  'warning',
  failed:  'danger',
};

function StatusBadge({ status }) {
  const variant = STATUS_VARIANT[status];
  if (!variant) return null;
  return (
    <Badge variant={variant} size="md">
      {status === 'running' ? 'En cours' : status === 'active' ? 'Actif' : status === 'paused' ? 'En pause' : 'Échec'}
    </Badge>
  );
}

function ProgressCircle({ progress }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center w-10 h-10">
      <svg className="w-10 h-10 -rotate-90">
        <circle
          cx="20"
          cy="20"
          r={radius}
          stroke="currentColor"
          strokeWidth="3"
          fill="transparent"
          className="text-ink-500/40"
        />
        <circle
          cx="20"
          cy="20"
          r={radius}
          stroke="currentColor"
          strokeWidth="3"
          fill="transparent"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="text-brand"
        />
      </svg>
      <span className="absolute text-xs font-medium text-ink-50">{progress}%</span>
    </div>
  );
}

function ActionButton({ status, onAction, loading }) {
  if (status === 'running') {
    return (
      <Button variant="primary" size="sm" onPress={() => onAction('pause')} isDisabled={loading} startContent={<Square size={12} />}>
        Arrêter
      </Button>
    );
  }
  if (status === 'active') {
    return (
      <Button variant="primary" size="sm" onPress={() => onAction('pause')} isDisabled={loading} startContent={<Square size={12} />}>
        Mettre en pause
      </Button>
    );
  }
  if (status === 'paused') {
    return (
      <Button variant="primary" size="sm" onPress={() => onAction('resume')} isDisabled={loading} startContent={<RotateCcw size={12} />}>
        Reprendre
      </Button>
    );
  }
  if (status === 'failed' || status === 'error') {
    return (
      <Button variant="primary" size="sm" onPress={() => onAction('run-now')} isDisabled={loading} startContent={<RotateCcw size={12} />}>
        Relancer
      </Button>
    );
  }
  return null;
}

export default function Schedules() {
  const { user } = useAuth();
  const [schedules, setSchedules] = useState([]);
  const [sshServers, setSsh] = useState([]);
  const [sftpServers, setSftp] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [acting, setActing] = useState({});
  const [expanded, setExpanded] = useState({});
  const [useMock, setUseMock] = useState(false);
  const [loadError, setLoadError] = useState('');

  const canEdit = user?.role === 'admin' || user?.role === 'responsable';

  async function load() {
    setLoading(true);
    setLoadError('');
    try {
      const [{ data: sch }, { data: ssh }, { data: sftp }, { data: activeRuns }] = await Promise.all([
        api.get('/schedules'),
        api.get('/ssh-servers'),
        api.get('/sftp-servers'),
        api.get('/schedules/active-runs').catch(() => ({ data: [] })),
      ]);
      // Merge active runs into schedules
      const runsBySchedule = {};
      (activeRuns || []).forEach((run) => {
        // Le backend renvoie l'exécution en cours avant un succès récent : garder la première
        if (run.scheduleId && !runsBySchedule[run.scheduleId]) {
          runsBySchedule[run.scheduleId] = run;
        }
      });
      const merged = (sch || []).map((s) => {
        const run = runsBySchedule[s.id];
        if (run && (run.status === 'running')) {
          return {
            ...s,
            status: 'running',
            progress: run.progress !== undefined ? run.progress : 0,
            transfer: run.totalBytes ? `${((run.copiedBytes || 0) / 1024 / 1024).toFixed(1)} Mo / ${(run.totalBytes / 1024 / 1024).toFixed(1)} Mo` : undefined,
          };
        }
        if (run && run.status === 'paused') {
          return {
            ...s,
            status: 'paused',
            progress: run.progress,
            transfer: run.totalBytes ? `${((run.copiedBytes || 0) / 1024 / 1024).toFixed(1)} Mo / ${(run.totalBytes / 1024 / 1024).toFixed(1)} Mo` : undefined,
          };
        }
        // If we have a recent completed run, show info
        if (run && run.status === 'success' && run.completedAt) {
          const completedTime = new Date(run.completedAt).getTime();
          const now = Date.now();
          if (now - completedTime < 120000) { // within 2 minutes
            return {
              ...s,
              lastStatus: 'success',
              progress: 100,
            };
          }
        }
        return s;
      });
      setSchedules(merged);
      setSsh(ssh || []);
      setSftp(sftp || []);
      // Plus de données fictives : sans planification réelle, on affiche l'état vide.
      setUseMock(false);
    } catch (e) {
      setUseMock(false);
      setLoadError(e.response?.data?.error || 'Impossible de charger les planifications');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleCreate(payload) {
    await api.post('/schedules', payload);
    setShowForm(false);
    await load();
    setUseMock(false);
  }

  async function handleUpdate(id, payload) {
    await api.put(`/schedules/${id}`, payload);
    setEditingId(null);
    await load();
  }

  async function handleAction(id, action) {
    setActing((a) => ({ ...a, [id]: action }));
    try {
      if (action === 'pause') await api.post(`/schedules/${id}/pause`);
      if (action === 'resume') await api.post(`/schedules/${id}/resume`);
      if (action === 'run-now') {
        await api.post(`/schedules/${id}/run-now`);
        // Refresh after a short delay to show progress
        setTimeout(() => load(), 1000);
        setTimeout(() => load(), 3000);
        setTimeout(() => load(), 5000);
        return;
      }
      await load();
    } catch (err) {
      // ex. 409 : une exécution est déjà en cours
      toast.error(err.response?.data?.error || 'Action impossible');
      await load();
    } finally {
      setActing((a) => ({ ...a, [id]: null }));
    }
  }

  async function handleDelete(id) {
    if (!confirm('Supprimer cette planification ?')) return;
    await api.delete(`/schedules/${id}`);
    await load();
  }

  const toggleExpand = (id) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-[0.18em] text-ink-300">AUTOMATISATION</p>
            <h1 className="text-2xl font-semibold text-ink-50 flex items-center gap-2">Planifications</h1>
            <p className="text-sm text-ink-300">Sauvegardes récurrentes automatisées via SSH ou SFTP</p>
          </div>
          {canEdit && !showForm && editingId === null && (
            <Button variant="primary" size="sm" onPress={() => setShowForm(true)} className="flex items-center gap-1.5">
              <Plus size={14} /> Nouvelle planification
            </Button>
          )}
        </div>
        <Card className="text-center py-12 text-ink-300">Chargement…</Card>
      </div>
    );
  }

  if (!useMock && schedules.length === 0 && !showForm) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-[0.18em] text-ink-300">AUTOMATISATION</p>
            <h1 className="text-2xl font-semibold text-ink-50 flex items-center gap-2">Planifications</h1>
            <p className="text-sm text-ink-300">Sauvegardes récurrentes automatisées via SSH ou SFTP</p>
          </div>
          {canEdit && (
            <Button variant="primary" size="sm" onPress={() => setShowForm(true)} className="flex items-center gap-1.5">
              <Plus size={14} /> Nouvelle planification
            </Button>
          )}
        </div>

        {loadError && (
          <Card className="p-4 text-sm text-red-400 border border-red-500/25">{loadError}</Card>
        )}

        {showForm && (
          <ScheduleForm sshServers={sshServers} sftpServers={sftpServers} onSave={handleCreate} onCancel={() => setShowForm(false)} mode="create" />
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
              <Zap size={16} className="text-brand" />
            </div>
            <div>
              <p className="text-xs text-ink-300">Planifications actives</p>
              <p className="text-lg font-semibold text-ink-50 mt-0.5">0</p>
            </div>
          </Card>
          <Card className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
              <Clock size={16} className="text-brand" />
            </div>
            <div>
              <p className="text-xs text-ink-300">Prochaine exécution</p>
              <p className="text-lg font-semibold text-ink-50 mt-0.5">—</p>
            </div>
          </Card>
          <Card className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
              <CheckCircle size={16} className="text-brand" />
            </div>
            <div>
              <p className="text-xs text-ink-300">Dernière sauvegarde</p>
              <p className="text-lg font-semibold text-ink-50 mt-0.5">—</p>
            </div>
          </Card>
        </div>

        <Card className="py-10 px-8">
          <div className="ds-empty">
            <div className="p-3 rounded-full bg-brand/10 border border-brand/25 mb-4 shrink-0">
              <CalendarClock size={24} className="text-brand" />
            </div>
            <h2 className="ds-empty-title">Aucune planification configurée</h2>
            <p className="ds-empty-desc">Programmez vos sauvegardes pour qu'elles s'exécutent automatiquement, sans intervention manuelle.</p>
            {canEdit && (
              <Button variant="primary" size="sm" onPress={() => setShowForm(true)} className="mt-5 flex items-center gap-1.5">
                <Plus size={14} /> Créer ma première planification
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  // Show table view (mock or real)
  const displaySchedules = useMock ? mockSchedules : schedules;
  const activeCount = useMock ? 4 : schedules.filter(s => s.status === 'active' || s.status === 'running').length;

  return (
    <div className="p-6 space-y-6">
      <div className="ds-section">
        <div>
          <p className="text-[10px] font-semibold text-ink-400 uppercase tracking-widest">Automatisation</p>
          <h1 className="ds-section-title">Planifications</h1>
          <p className="ds-section-sub">Sauvegardes récurrentes automatisées via SSH ou SFTP</p>
        </div>
        <div className="ds-section-actions">
          {canEdit && !showForm && editingId === null && (
            <Button variant="primary" size="sm" onPress={() => setShowForm(true)} className="flex items-center gap-1.5">
              <Plus size={14} /> Nouvelle planification
            </Button>
          )}
        </div>
      </div>

      {showForm && editingId === null && (
        <ScheduleForm sshServers={sshServers} sftpServers={sftpServers} onSave={handleCreate} onCancel={() => setShowForm(false)} mode="create" />
      )}

      {editingId && (
        <ScheduleForm 
          sshServers={sshServers} 
          sftpServers={sftpServers} 
          initialData={schedules.find(s => s.id === editingId) || displaySchedules.find(s => s.id === editingId)} 
          onSave={(payload) => handleUpdate(editingId, payload)} 
          onCancel={() => setEditingId(null)} 
          mode="edit" 
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 flex items-center gap-3">
          <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
            <Zap size={16} className="text-brand" />
          </div>
          <div>
            <p className="text-xs text-ink-300">Planifications actives</p>
            <p className="text-lg font-semibold text-ink-50 mt-0.5">{activeCount}</p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
            <Clock size={16} className="text-brand" />
          </div>
          <div>
            <p className="text-xs text-ink-300">Prochaine exécution</p>
            <p className="text-lg font-semibold text-ink-50 mt-0.5">{useMock ? 'Lun. 03:30' : '—'}</p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="p-2 rounded-lg bg-brand/10 border border-brand/25">
            <CheckCircle size={16} className="text-brand" />
          </div>
          <div>
            <p className="text-xs text-ink-300">Dernière sauvegarde</p>
            <p className="text-lg font-semibold text-ink-50 mt-0.5">{useMock ? 'Hier, 23:02' : '—'}</p>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ds-table">
            <thead>
              <tr>
                <th className="w-8"></th>
                <th>Statut</th>
                <th>Progression</th>
                <th>Nom</th>
                <th>Protocole</th>
                <th>Serveur</th>
                <th>Fréquence</th>
                <th>Prochaine exéc. / transfert</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {displaySchedules.map((schedule) => (
                <tr
                  key={schedule.id}
                  className="hover:bg-ink-600/30 transition-colors duration-150"
                >
                  <td className="w-8">
                    <Button
                      onClick={() => toggleExpand(schedule.id)}
                      variant="ghost"
                      size="sm"
                      startContent={
                        expanded[schedule.id] ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )
                      }
                    />
                  </td>
                  <td>
                    <StatusBadge status={schedule.status === 'running' ? 'running' : schedule.status === 'active' ? 'active' : schedule.status === 'paused' ? 'paused' : schedule.status === 'error' || schedule.status === 'failed' ? 'failed' : schedule.status} />
                  </td>
                  <td>
                    {(schedule.status === 'running' && schedule.progress !== undefined) ? (
                      <ProgressCircle progress={schedule.progress} />
                    ) : schedule.progress === 100 && schedule.lastStatus === 'success' ? (
                      <div className="flex items-center justify-center w-10 h-10">
                        <CheckCircle size={20} className="text-emerald-400" />
                      </div>
                    ) : (
                      <span className="text-ink-400">—</span>
                    )}
                  </td>
                  <td>
                    <span className="text-sm text-ink-50">{schedule.name}</span>
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      {(schedule.protocol === 'sftp' || schedule.serverType === 'sftp') ? (
                        <HardDriveDownload size={14} className="text-brand" />
                      ) : (
                        <Server size={14} className="text-ink-300" />
                      )}
                      <span className="text-sm text-ink-200 uppercase">
                        {schedule.protocol || schedule.serverType || 'SSH'}
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="text-sm text-ink-200 font-mono">
                      {schedule.server || (schedule.sftpServer ? `${schedule.sftpServer.username}@${schedule.sftpServer.host}` : schedule.sshServer ? `${schedule.sshServer.username}@${schedule.sshServer.host}` : '')}
                    </span>
                  </td>
                  <td>
                    <span className="text-sm text-ink-200">{schedule.frequency || getCronDescription(schedule.cronExpression)}</span>
                  </td>
                  <td>
                    {(schedule.status === 'running') && schedule.transfer ? (
                      <span className="text-sm text-ink-200">{schedule.transfer}</span>
                    ) : schedule.nextRun ? (
                      <span
                        className={clsx(
                          'text-sm',
                          schedule.status === 'failed' || schedule.status === 'error' ? 'text-red-400' : 'text-ink-200'
                        )}
                      >
                        {schedule.nextRun}
                      </span>
                    ) : (
                      <span className="text-ink-400">—</span>
                    )}
                  </td>
                  <td className="">
                    <div className="flex items-center justify-end gap-2">
                      <ActionButton status={schedule.status} onAction={(action) => handleAction(schedule.id, action)} loading={acting[schedule.id]} />
                      {canEdit && (
                        <>
                          <Button variant="ghost" size="sm" onPress={() => { setEditingId(schedule.id); setShowForm(false); }} startContent={
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
                          } aria-label="Modifier" />
                          <Button variant="danger" size="sm" onPress={() => handleDelete(schedule.id)} startContent={<Trash2 size={14} />} aria-label="Supprimer" />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="text-sm text-ink-300">
        {displaySchedules.length} planifications
      </div>
    </div>
  );
}
