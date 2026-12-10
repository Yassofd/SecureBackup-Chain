import { useState, useEffect } from 'react';
import { useAutoRefreshSetting } from '../lib/auto-refresh';
import { motion } from 'framer-motion';
import { Settings as SettingsIcon, Save, Loader2, Download, Upload, AlertTriangle, CheckCircle, HardDrive, Database, RefreshCw, Monitor } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { PageHead, SubNav, IconPanel } from '../components/ui/Hax';

const fadeUp = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };

function Row({ label, description, soon = false, children }) {
  return (
    <div className="flex items-center justify-between gap-6 py-4 border-b border-ink-line last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold text-ink-50 flex items-center gap-2">
          {label}
          {soon && <Badge variant="secondary" size="sm">Bientôt disponible</Badge>}
        </p>
        {description && <p className="text-sm text-ink-400 mt-1">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange, disabled = false }) {
  return (
    <Button
      onClick={() => !disabled && onChange(!value)}
      disabled={disabled}
      aria-disabled={disabled}
      title={disabled ? 'Bientôt disponible' : undefined}
      role="switch"
      aria-checked={value}
      variant="unstyled"
      className={clsx(
        'relative w-10 h-5 shrink-0 rounded-full border transition-colors duration-200',
        value ? 'bg-brand border-brand' : 'bg-ink-550 border-ink-450',
        disabled && 'opacity-60 cursor-not-allowed',
      )}
    >
      <span className={clsx(
        'absolute top-0.5 left-0 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200',
        value ? 'translate-x-5' : 'translate-x-0.5',
      )} />
      </Button>
    );
  }

const SECTIONS = [
  { id: 'interface',     label: 'Interface',     icon: Monitor },
  { id: 'sauvegarde',    label: 'Sauvegarde',    icon: HardDrive },
  { id: 'configuration', label: 'Configuration', icon: Download },
  { id: 'snapshots',     label: 'Snapshots',     icon: Database },
];

export default function Settings() {
  const [section, setSection] = useState('interface');
  const goTo = (id) => { setSection(id); document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  // Réglages pas encore branchés (bientôt disponibles) : les valeurs reflètent le comportement actuel
  const [settings, setSettings] = useState({
    notifications: true,   // la cloche de notifications est toujours active
    compactMode: false,
    auditLog: true,        // l'audit est toujours enregistré sur le ledger
    backupCompress: false, // zstd arrive en phase 18
  });
  const [autoRefresh, setAutoRefreshPref] = useAutoRefreshSetting();
  const [exporting, setExp] = useState(false);
  const [importing, setImp] = useState(false);
  const [importErr, setImpErr] = useState('');
  const [snapshotting, setSnap] = useState(false);
  const [snapshots, setSnaps] = useState([]);
  const [loadingSnaps, setLoadingSnaps] = useState(false);

  useEffect(() => { loadSnapshots(); }, []);

  async function loadSnapshots() {
    setLoadingSnaps(true);
    try {
      const { data } = await api.get('/admin/snapshots');
      setSnaps(data || []);
    } catch (_) { setSnaps([]); }
    finally { setLoadingSnaps(false); }
  }

  async function triggerSnapshot() {
    setSnap(true);
    try {
      const { data } = await api.post('/admin/snapshot');
      alert('Snapshot créé avec succès');
      await loadSnapshots();
    } catch (err) { alert(err.response?.data?.error || err.message); }
    finally { setSnap(false); }
  }

  const set = (key) => (val) => { setSettings((s) => ({ ...s, [key]: val })); setSaved(false); };


  async function exportConfig() {
    setExp(true);
    try {
      const { data } = await api.post('/admin/export-config', null, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const a = document.createElement('a'); a.href = url; a.download = 'datablocknet-config.tar.gz.enc'; a.click();
      URL.revokeObjectURL(url);
    } catch (err) { alert(err.response?.data?.error || err.message); }
    finally { setExp(false); }
  }

  async function importConfig(e) {
    const file = e.target.files?.[0]; if (!file) return;
    setImp(true); setImpErr('');
    try {
      // Le backend lit l'archive chiffrée brute (pas de multipart)
      await api.post('/admin/import-config', file, { headers: { 'Content-Type': 'application/octet-stream' } });
      alert('Configuration importée avec succès. Redémarrez le serveur pour appliquer.');
    } catch (err) { setImpErr(err.response?.data?.error || err.message); }
    finally { setImp(false); e.target.value = ''; }
  }

  return (
    <div className="p-6 xl:px-10 max-w-6xl mx-auto">
      <PageHead title="Paramètres" sub="Configuration de l’interface et du système" />

      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
      <div className="hidden lg:block sticky top-2">
        <SubNav value={section} onChange={goTo} groups={[{ label: 'Paramètres', items: SECTIONS }]} />
      </div>
      <div className="space-y-5 min-w-0">

      <motion.div id="set-interface" initial="hidden" animate="visible" variants={fadeUp}>
        <IconPanel icon={Monitor} title="Interface" bodyClass="px-6 py-3">
          <Row soon label="Notifications" description="Afficher les notifications push dans l'interface">
            <Toggle value={settings.notifications} onChange={set('notifications')} disabled />
          </Row>
          <Row label="Actualisation automatique" description="Recharger les données toutes les 30 secondes (tableau de bord, sauvegardes, planifications, réseau, monitoring)">
            <Toggle value={autoRefresh} onChange={setAutoRefreshPref} />
          </Row>
          <Row soon label="Mode compact" description="Réduire les espacements dans les tableaux">
            <Toggle value={settings.compactMode} onChange={set('compactMode')} disabled />
          </Row>
        </IconPanel>
      </motion.div>

      <motion.div id="set-sauvegarde" initial="hidden" animate="visible" variants={fadeUp}>
        <IconPanel icon={HardDrive} title="Sauvegarde" bodyClass="px-6 py-3">
          <Row soon label="Compression zstd" description="Compresser les données avant chiffrement (niveau 3)">
            <Toggle value={settings.backupCompress} onChange={set('backupCompress')} disabled />
          </Row>
          <Row soon label="Audit log" description="Enregistrer toutes les opérations dans le journal d'audit">
            <Toggle value={settings.auditLog} onChange={set('auditLog')} disabled />
          </Row>
        </IconPanel>
      </motion.div>

      <motion.div id="set-configuration" initial="hidden" animate="visible" variants={fadeUp}>
        <IconPanel icon={Download} title="Sauvegarde de la configuration" bodyClass="p-6 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Button onClick={exportConfig} disabled={exporting} variant="outline" className="flex items-center gap-2">
              {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              Exporter la configuration
            </Button>
            <label className={clsx('btn-ghost flex items-center gap-2 cursor-pointer', importing && 'opacity-50 cursor-not-allowed')}>
              {importing ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              Importer une configuration
              <input type="file" accept=".enc,.gz" className="hidden" onChange={importConfig} disabled={importing} />
            </label>
          </div>
          {importErr && <p className="text-red-400 text-xs flex items-center gap-1.5"><AlertTriangle size={12} />{importErr}</p>}
          <p className="text-xs text-ink-400">Les fichiers de configuration sont chiffrés avec AES-256-GCM.</p>
        </IconPanel>
      </motion.div>

      <motion.div id="set-snapshots" initial="hidden" animate="visible" variants={fadeUp}>
        <IconPanel icon={Database} title="Snapshots de configuration" bodyClass="p-6 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={triggerSnapshot}
              disabled={snapshotting}
              variant="outline"
              className="flex items-center gap-2"
            >
              {snapshotting ? <Loader2 size={13} className="animate-spin" /> : <HardDrive size={13} />}
              Nouveau snapshot
            </Button>
            {loadingSnaps && <Loader2 size={14} className="animate-spin" />}
          </div>
          {snapshots.length === 0 && !loadingSnaps ? (
            <p className="text-xs text-ink-400 mt-3">Aucun snapshot disponible.</p>
          ) : (
            <div className="mt-3 space-y-1">
              {snapshots.map((s) => (
                <div key={s.name} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-ink/20 border border-ink/20">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-ink-100 font-mono truncate">{s.name}</p>
                    <p className="text-[10px] text-ink-400 mt-0.5">
                      {(s.size / 1024 / 1024).toFixed(2)} Mo · {new Date(s.createdAt).toLocaleString('fr-FR')}
                    </p>
                  </div>
                  <span className="text-[10px] text-ink-300 font-mono">{Math.round(s.size / 1024)} Ko</span>
                </div>
              ))}
            </div>
          )}
        </IconPanel>
      </motion.div>

      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="ds-section-actions flex items-start gap-4">
    <Button disabled variant="primary" className="opacity-50 cursor-not-allowed" title="Bientôt disponible">
      <Save size={14} /> Enregistrer les paramètres
    </Button>
    <Badge variant="secondary" size="sm" className="self-center">Bientôt disponible</Badge>
  </motion.div>
      </div>
      </div>
    </div>
  );
}
