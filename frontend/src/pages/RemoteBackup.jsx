import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import {
  Server, HardDriveDownload, FolderOpen, CheckCircle, XCircle, Loader2, ArrowRight,
  Lock, Database, FileSignature, Plug, ExternalLink,
} from 'lucide-react';
import Button from '../components/ui/Button';
import { Input, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Alert } from '../components/ui/Alert';
import { Step, Segmented } from '../components/ui/Step';

const PIPELINE = (label) => [
  { icon: Plug,          title: `Lecture via ${label}`,    text: 'Fichier ou dossier (compressé en tar.gz).' },
  { icon: Lock,          title: 'Chiffrement AES-256-GCM', text: 'Format SBC2, clé dérivée par fichier.' },
  { icon: Database,      title: 'Stockage IPFS Cluster',   text: 'Contenu chiffré, répliqué et épinglé.' },
  { icon: FileSignature, title: 'Ledger + signature',      text: 'Métadonnées Fabric et signature ML-DSA-87.' },
];

function Field({ label, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start gap-0.5 sm:gap-3">
      <dt className="text-[11px] uppercase tracking-wide text-ink-300 sm:w-28 shrink-0 sm:pt-0.5">{label}</dt>
      <dd className="text-xs font-mono text-ink-100 break-all min-w-0">{children}</dd>
    </div>
  );
}

function RemotePanel({ kind }) {
  const [servers, setServers] = useState([]);
  const [form, setForm]       = useState({ serverId: '', remotePath: '' });
  const [testResult, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const [submitting, setSub]  = useState(false);
  const [result, setResult]   = useState(null);
  const [error, setError]     = useState('');

  const base = kind === 'ssh' ? '/ssh-servers' : '/sftp-servers';
  const endpoint = kind === 'ssh' ? '/backups/remote' : '/backups/sftp-remote';
  const Icon = kind === 'ssh' ? Server : HardDriveDownload;
  const label = kind === 'ssh' ? 'SSH' : 'SFTP';

  useEffect(() => { api.get(base).then(({ data }) => setServers(data)); }, [base]);

  function set(field, value) { setForm((f) => ({ ...f, [field]: value })); setTest(null); setResult(null); setError(''); }

  async function handleTest() {
    if (!form.serverId) return;
    setTesting(true); setTest(null);
    try {
      const { data } = await api.post(`${base}/${form.serverId}/test`);
      setTest(data);
    } catch (err) { setTest({ ok: false, message: err.response?.data?.error || err.message }); }
    finally { setTesting(false); }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSub(true); setError(''); setResult(null);
    try {
      const { data } = await api.post(endpoint, { serverId: form.serverId, remotePath: form.remotePath });
      setResult(data);
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setSub(false); }
  }

  const selectedServer = servers.find((s) => s.id === form.serverId);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
      {/* ── Formulaire en 3 étapes ─────────────────────────────────────────── */}
      <div className="xl:col-span-2 space-y-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Icon size={13} className="text-brand" /> Sauvegarde {label}</CardTitle>
            <Badge variant="secondary" size="sm">{servers.length} serveur{servers.length > 1 ? 's' : ''}</Badge>
          </CardHeader>
          <CardBody className="p-6">
            <form onSubmit={handleSubmit}>
              <Step n={1} title="Serveur source" hint={`Serveur ${label} depuis lequel récupérer les données`} done={!!selectedServer}>
                {servers.length === 0 ? (
                  <div className="ds-empty !py-8">
                    <Icon size={22} className="text-ink-400" />
                    <p className="text-sm text-ink-100 font-medium">Aucun serveur {label} configuré</p>
                    <Link to="/servers" className="text-sm text-brand hover:underline inline-flex items-center gap-1">
                      Ajouter un serveur <ArrowRight size={13} />
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className="label" htmlFor={`srv-${kind}`}>Serveur {label}</label>
                      <Select id={`srv-${kind}`} required value={form.serverId} onChange={(e) => set('serverId', e.target.value)}>
                        <option value="">— Sélectionner un serveur —</option>
                        {servers.map((s) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.username}@{s.host}:{s.port})</option>
                        ))}
                      </Select>
                    </div>
                    {selectedServer && (
                      <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-ink-600/50 border border-ink-500/50">
                        <span className="w-9 h-9 rounded-lg bg-brand/10 flex items-center justify-center shrink-0">
                          <Icon size={16} className="text-brand" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink-50 truncate">{selectedServer.name}</p>
                          <p className="text-[11px] text-ink-300 font-mono truncate">{selectedServer.username}@{selectedServer.host}:{selectedServer.port}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {testResult && (
                            <Badge variant={testResult.ok ? 'success' : 'danger'} size="sm" className="flex items-center gap-1.5 max-w-[16rem]">
                              {testResult.ok ? <><CheckCircle size={12} /> Connexion OK</> : <><XCircle size={12} className="shrink-0" /> <span className="truncate">{testResult.message}</span></>}
                            </Badge>
                          )}
                          <Button type="button" onClick={handleTest} disabled={testing} className="flex items-center gap-1.5" variant="outline" size="sm">
                            {testing ? <Loader2 size={13} className="animate-spin" /> : <Plug size={13} />}
                            Tester la connexion
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Step>

              <Step n={2} title="Chemin à sauvegarder" hint="Fichier ou dossier sur le serveur distant" done={!!form.remotePath}>
                <label className="label" htmlFor={`path-${kind}`}>Chemin distant</label>
                <div className="relative">
                  <FolderOpen size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300" />
                  <Input id={`path-${kind}`} required value={form.remotePath} onChange={(e) => set('remotePath', e.target.value)}
                    className="pl-8 font-mono" placeholder={kind === 'ssh' ? '/home/ubuntu/data' : '/home/testuser/upload/fichier.txt'} />
                </div>
                <p className="text-xs text-ink-300 mt-1.5">Les dossiers sont compressés en tar.gz avant le chiffrement.</p>
              </Step>

              <Step n={3} title="Lancer la sauvegarde" last done={!!result}>
                {error && <Alert variant="danger" className="mb-3">{error}</Alert>}
                <Button type="submit" disabled={submitting || !form.serverId || !form.remotePath} className="flex items-center justify-center gap-2 w-full sm:w-auto" variant="primary">
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {submitting ? 'Sauvegarde en cours…' : 'Lancer la sauvegarde'}
                </Button>
              </Step>
            </form>
          </CardBody>
        </Card>

        {result && (
          <Card role="status">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-emerald-400"><CheckCircle size={14} /> Sauvegarde {label} réussie</CardTitle>
              {result.backupId && (
                <Link to={`/backups/${result.backupId}`} className="text-xs text-brand hover:underline inline-flex items-center gap-1">
                  Voir la sauvegarde <ExternalLink size={12} />
                </Link>
              )}
            </CardHeader>
            <CardBody className="p-5 space-y-4">
              <dl className="space-y-2.5">
                <Field label="Backup ID">{result.backupId}</Field>
                <Field label="CID IPFS">{result.cid}</Field>
                {kind === 'ssh' ? (
                  <>
                    <Field label="Hash local">{result.localHash}</Field>
                    <Field label="Hash distant">{result.remoteHash}</Field>
                  </>
                ) : (
                  result.source && <Field label="Source">{result.source}</Field>
                )}
              </dl>
              {kind === 'ssh' ? (
                <Badge variant={result.localHash === result.remoteHash ? 'success' : 'warning'} size="sm" className="flex items-center gap-1.5 w-fit">
                  {result.localHash === result.remoteHash
                    ? <><CheckCircle size={12} /> Intégrité vérifiée — hash identique</>
                    : <><XCircle size={12} /> Hash local ≠ hash distant (compression tar.gz normale)</>}
                </Badge>
              ) : (
                <Badge variant="success" size="sm" className="flex items-center gap-1.5 w-fit">
                  <CheckCircle size={12} /> Fichier chiffré AES-256 et épinglé sur IPFS Cluster
                </Badge>
              )}
            </CardBody>
          </Card>
        )}
      </div>

      {/* ── Récapitulatif ──────────────────────────────────────────────────── */}
      <div className="xl:sticky xl:top-6 space-y-5">
        <Card>
          <CardHeader><CardTitle>Récapitulatif</CardTitle></CardHeader>
          <CardBody className="space-y-5">
            <div className="flex items-center gap-2 text-xs">
              <span className="flex-1 min-w-0 rounded-lg bg-ink-600/50 border border-ink-500/50 px-3 py-2">
                <span className="block text-[11px] uppercase tracking-wide text-ink-300">Source</span>
                <span className="block font-mono text-ink-100 truncate">
                  {selectedServer ? selectedServer.host : '—'}{form.remotePath && <span className="text-ink-300">:{form.remotePath}</span>}
                </span>
              </span>
              <ArrowRight size={14} className="text-ink-400 shrink-0" />
              <span className="rounded-lg bg-brand/10 border border-brand/20 px-3 py-2 shrink-0">
                <span className="block text-[11px] uppercase tracking-wide text-ink-300">Cible</span>
                <span className="block text-brand font-medium">IPFS Cluster</span>
              </span>
            </div>
            <ol className="space-y-3.5">
              {PIPELINE(label).map(({ icon: I, title, text }) => (
                <li key={title} className="flex gap-3">
                  <span className="w-8 h-8 rounded-lg bg-brand/10 flex items-center justify-center shrink-0">
                    <I size={15} className="text-brand" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-ink-50">{title}</p>
                    <p className="text-xs text-ink-300 mt-0.5">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export default function RemoteBackup() {
  const [tab, setTab] = useState('ssh');
  return (
    <div className="p-6 space-y-6">
      <div className="ds-section">
        <div>
          <div className="ds-section-title">Sauvegarde distante</div>
          <div className="ds-section-sub">Récupérez un fichier ou dossier depuis un serveur SSH ou SFTP</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Segmented
          label="Protocole"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'ssh',  label: 'SSH',  icon: Server },
            { value: 'sftp', label: 'SFTP', icon: HardDriveDownload },
          ]}
        />
        <p className="text-xs text-ink-300">
          {tab === 'ssh'
            ? 'Exécution de commandes distantes, empreinte calculée sur le serveur.'
            : 'Transfert de fichiers sans exécution de commandes shell.'}
        </p>
      </div>

      <RemotePanel key={tab} kind={tab} />
    </div>
  );
}
