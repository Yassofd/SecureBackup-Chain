import { useState, useEffect } from 'react';
import api from '../services/api';
import { Server, HardDriveDownload, FolderOpen, CheckCircle, XCircle, Loader2, ArrowRight } from 'lucide-react';
import clsx from 'clsx';
import Button from '../components/ui/Button';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';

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
    <div className="max-w-xl">
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="label">Serveur {label}</label>
          {servers.length === 0 ? (
            <p className="text-ink-300 text-sm">Aucun serveur configuré. <a href="/servers" className="text-brand hover:underline">Ajouter →</a></p>
          ) : (
            <Select required value={form.serverId} onChange={(e) => set('serverId', e.target.value)} className="">
              <option value="">— Sélectionner un serveur —</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.username}@{s.host}:{s.port})</option>
              ))}
            </Select>
          )}
        </div>

        {form.serverId && (
          <div className="flex items-center gap-3">
            <Button type="button" onClick={handleTest} disabled={testing} className="flex items-center gap-1.5" variant="outline">
              {testing ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
              Tester la connexion
            </Button>
            {testResult && (
              <Badge variant={testResult.ok ? 'success' : 'danger'} size="sm" className="flex items-center gap-1.5">
                {testResult.ok ? <><CheckCircle size={13} /> Connexion OK</> : <><XCircle size={13} /> {testResult.message}</>}
              </Badge>
            )}
          </div>
        )}

        <div>
          <label className="label">Chemin distant</label>
          <div className="relative">
            <FolderOpen size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300" />
            <Input required value={form.remotePath} onChange={(e) => set('remotePath', e.target.value)}
              className="pl-8 font-mono" placeholder={kind === 'ssh' ? '/home/ubuntu/data' : '/home/testuser/upload/fichier.txt'} />
          </div>
          <p className="text-xs text-ink-300 mt-1">Fichier ou dossier — les dossiers seront compressés en tar.gz</p>
        </div>

        {selectedServer && form.remotePath && (
          <div className="flex items-center gap-2 text-xs text-ink-200 bg-ink-600 border border-ink-500 rounded-lg p-3">
            <Icon size={13} className="text-brand shrink-0" />
            <span className="font-mono truncate">{selectedServer.username}@{selectedServer.host}:{form.remotePath}</span>
            <ArrowRight size={12} className="text-ink-400 shrink-0" />
            <span className="text-brand whitespace-nowrap">IPFS Cluster</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
            <XCircle size={14} className="text-red-400 shrink-0" />
            <p className="text-red-400 text-sm">{error}</p>
          </div>
        )}

        <Button type="submit" disabled={submitting || !form.serverId || !form.remotePath} className="w-full flex items-center justify-center gap-2" variant="primary">
          {submitting && <Loader2 size={14} className="animate-spin" />}
          {submitting ? 'Sauvegarde en cours…' : 'Lancer la sauvegarde'}
        </Button>
      </form>
     </Card>

      {result && (
        <Card className="mt-4 p-5 space-y-3">
          <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
            <CheckCircle size={16} /> Sauvegarde {label} réussie
          </div>
          <div className="space-y-2">
            {kind === 'ssh' ? (
              [
                ['Backup ID', result.backupId],
                ['CID IPFS',  result.cid],
                ['Hash local',   result.localHash],
                ['Hash distant', result.remoteHash],
              ].map(([lbl, val]) => (
                <div key={lbl} className="flex items-start gap-2">
                  <span className="text-xs text-ink-300 w-24 shrink-0 pt-0.5">{lbl}</span>
                  <code className="text-xs font-mono text-ink-100 break-all">{val}</code>
                </div>
              ))
            ) : (
              [
                ['Backup ID', result.backupId],
                ['CID IPFS',  result.cid],
                ['Source',    result.source],
              ].map(([lbl, val]) => val && (
                <div key={lbl} className="flex items-start gap-2">
                  <span className="text-xs text-ink-300 w-24 shrink-0 pt-0.5">{lbl}</span>
                  <code className="text-xs font-mono text-ink-100 break-all">{val}</code>
                </div>
              ))
            )}
            {kind === 'ssh' && (
              <Badge variant={result.localHash === result.remoteHash ? 'success' : 'warning'} size="sm" className="mt-1 pt-2 border-t border-ink-500 flex items-center gap-1.5">
                {result.localHash === result.remoteHash
                  ? <><CheckCircle size={12} /> Intégrité vérifiée — hash identique</>
                  : <><XCircle size={12} /> Hash local ≠ hash distant (compression tar.gz normale)</>}
              </Badge>
            )}
            {kind === 'sftp' && (
              <Badge variant="success" size="sm" className="mt-1 pt-2 border-t border-ink-500 flex items-center gap-1.5">
                <CheckCircle size={12} /> Fichier chiffré AES-256 et épinglé sur IPFS Cluster
              </Badge>
            )}
           </div>
        </Card>
       )}
    </div>
  );
}

export default function RemoteBackup() {
  const [tab, setTab] = useState('ssh');
  return (
    <div className="p-6">
      <div className="ds-section mb-4">
        <div>
          <div className="ds-section-title">Sauvegarde distante</div>
          <div className="ds-section-sub">Récupérez un fichier ou dossier depuis un serveur SSH ou SFTP</div>
        </div>
      </div>

      <div className="flex gap-2 mb-6 border-b border-ink-line pb-2">
        <Button onClick={() => setTab('ssh')} variant="unstyled" className={clsx('px-4 py-2 text-sm font-medium rounded-t-lg transition-colors',
            tab === 'ssh' ? 'text-brand bg-brand/10 border border-brand/20' : 'text-ink-300 hover:text-ink-50')}>
          <span className="flex items-center gap-2"><Server size={14} /> SSH</span>
        </Button>
        <Button onClick={() => setTab('sftp')} variant="unstyled" className={clsx('px-4 py-2 text-sm font-medium rounded-t-lg transition-colors',
            tab === 'sftp' ? 'text-brand bg-brand/10 border border-brand/20' : 'text-ink-300 hover:text-ink-50')}>
          <span className="flex items-center gap-2"><HardDriveDownload size={14} /> SFTP</span>
        </Button>
      </div>

      {tab === 'ssh' ? <RemotePanel kind="ssh" /> : <RemotePanel kind="sftp" />}
    </div>
  );
}
