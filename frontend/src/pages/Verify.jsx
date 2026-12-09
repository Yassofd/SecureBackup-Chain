import { useState, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  Shield, ShieldCheck, ShieldAlert, UploadCloud, FileText, Loader2,
  Fingerprint, ClipboardCheck,
} from 'lucide-react';
import clsx from 'clsx';
import { backupsApi } from '../services/api';
import Button from '../components/ui/Button';
import { Input, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Alert } from '../components/ui/Alert';
import { Step } from '../components/ui/Step';
import { formatSize, formatDate } from '../lib/format';

const HOW_IT_WORKS = [
  { icon: UploadCloud,    title: 'Envoi temporaire',   text: "Le fichier n'est utilisé que le temps du calcul, puis supprimé du serveur." },
  { icon: Fingerprint,    title: 'Empreinte SHA-256',  text: "Elle est comparée à celle inscrite sur le ledger Hyperledger Fabric." },
  { icon: ClipboardCheck, title: 'Vérification tracée', text: "Chaque vérification est enregistrée dans le journal d'audit." },
];

function Detail({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wide text-ink-300">{label}</dt>
      <dd className="text-xs text-ink-100 font-mono break-all mt-0.5">{children}</dd>
    </div>
  );
}

export default function Verify() {
  const [backups, setBackups]   = useState([]);
  const [backupId, setBackupId] = useState('');
  const [file, setFile]         = useState(null);
  const [result, setResult]     = useState(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');

  // Liste des sauvegardes récentes : sert de raccourci pour renseigner l'identifiant
  useEffect(() => {
    backupsApi.list()
      .then(({ data }) => setBackups([...data].reverse().slice(0, 30)))
      .catch(() => {});
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    multiple: false,
    onDrop: (accepted) => { if (accepted[0]) { setFile(accepted[0]); setResult(null); setError(''); } },
  });

  const id = backupId.trim();
  const selected = backups.find((b) => b.backupId === id);
  const sizeMismatch = selected && file && Number(selected.fileSize) !== file.size;

  function changeId(value) { setBackupId(value); setResult(null); setError(''); }

  const handleVerify = async () => {
    if (!id || !file) { setError('Entrez un ID de sauvegarde et sélectionnez un fichier.'); return; }
    setError(''); setResult(null); setLoading(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const { data } = await backupsApi.verify(id, fd);
      setResult({
        valid: data.valid, at: new Date().toISOString(),
        backupId: id, backupName: selected?.fileName, fileName: file.name, fileSize: file.size,
      });
    } catch (err) { setError(err.response?.data?.error || 'Erreur lors de la vérification.'); }
    setLoading(false);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="ds-section">
        <div>
          <div className="ds-section-title">Vérifier l'intégrité</div>
          <div className="ds-section-sub">Comparez un fichier local avec son empreinte sur la blockchain</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* ── Formulaire en 3 étapes ───────────────────────────────────────── */}
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Shield size={13} className="text-brand" /> Vérification d'intégrité</CardTitle>
            <span className="text-[11px] text-ink-300 font-mono">SHA-256</span>
          </CardHeader>
          <CardBody className="p-6">
            <Step n={1} title="Sauvegarde à vérifier" hint="Identifiant de la sauvegarde enregistrée sur le ledger" done={!!id}>
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="verify-id">ID de sauvegarde</label>
                  <Input id="verify-id" type="text" value={backupId} onChange={(e) => changeId(e.target.value)}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" className="font-mono" autoComplete="off" />
                </div>
                {backups.length > 0 && (
                  <div>
                    <label className="label" htmlFor="verify-pick">Ou choisir une sauvegarde récente</label>
                    <Select id="verify-pick" value={selected?.backupId ?? ''} onChange={(e) => changeId(e.target.value)}>
                      <option value="">— Sélectionner —</option>
                      {backups.map((b) => (
                        <option key={b.backupId} value={b.backupId}>{b.fileName} — {formatDate(b.timestamp)}</option>
                      ))}
                    </Select>
                  </div>
                )}
                {selected && (
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-ink-600/50 border border-ink-500/50">
                    <span className="w-9 h-9 rounded-lg bg-brand/10 flex items-center justify-center shrink-0">
                      <FileText size={16} className="text-brand" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink-50 truncate">{selected.fileName}</p>
                      <p className="text-[11px] text-ink-300 font-mono">{formatSize(selected.fileSize)} · {formatDate(selected.timestamp)}</p>
                    </div>
                    <Badge variant="secondary" size="sm" className="font-mono" title={selected.fileHash}>
                      {String(selected.fileHash).slice(0, 12)}…
                    </Badge>
                  </div>
                )}
              </div>
            </Step>

            <Step n={2} title="Fichier local à comparer" hint="Le fichier d'origine, ou une version restaurée" done={!!file}>
              <div
                {...getRootProps()}
                className={clsx(
                  'rounded-xl border-2 border-dashed px-6 py-7 text-center cursor-pointer transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50',
                  isDragActive ? 'border-brand bg-brand/5'
                    : file ? 'border-emerald-500/40 bg-emerald-500/5'
                    : 'border-ink-500 hover:border-brand/50 hover:bg-ink-650',
                )}
              >
                <input {...getInputProps()} />
                {file ? (
                  <div className="flex items-center justify-center gap-3 text-left">
                    <span className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                      <FileText size={18} className="text-emerald-400" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-50 truncate">{file.name}</p>
                      <p className="text-[11px] text-ink-300 font-mono">{formatSize(file.size)} · cliquez ou glissez pour remplacer</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <span className={clsx('w-11 h-11 rounded-full mx-auto mb-3 flex items-center justify-center', isDragActive ? 'bg-brand/15' : 'bg-ink-600')}>
                      <UploadCloud size={20} className={isDragActive ? 'text-brand' : 'text-ink-300'} />
                    </span>
                    <p className="text-sm font-medium text-ink-100">{isDragActive ? 'Déposez le fichier ici' : 'Glissez un fichier ici'}</p>
                    <p className="text-xs text-ink-300 mt-0.5">ou cliquez pour parcourir</p>
                  </>
                )}
              </div>
              {file && (
                <Button variant="ghost" size="sm" className="mt-2 text-ink-300 hover:text-ink-50" onClick={() => { setFile(null); setResult(null); }}>
                  Retirer le fichier
                </Button>
              )}
              {sizeMismatch && (
                <Alert variant="warning" className="mt-3" title="Taille différente">
                  Ce fichier fait {formatSize(file.size)}, la sauvegarde enregistrée {formatSize(selected.fileSize)} : il ne correspond probablement pas.
                </Alert>
              )}
            </Step>

            <Step n={3} title="Lancer la vérification" last done={result?.valid === true}>
              <Button variant="primary" onClick={handleVerify} disabled={loading || !id || !file} className="flex items-center justify-center gap-2 w-full sm:w-auto">
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Shield size={14} />}
                {loading ? 'Vérification en cours…' : "Vérifier l'intégrité"}
              </Button>

              {error && <Alert variant="danger" className="mt-4">{error}</Alert>}

              {result && (
                <div
                  role="status"
                  className={clsx(
                    'mt-4 rounded-xl border p-4',
                    result.valid ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-red-500/10 border-red-500/30',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span className={clsx('w-10 h-10 rounded-full flex items-center justify-center shrink-0', result.valid ? 'bg-emerald-500/15' : 'bg-red-500/15')}>
                      {result.valid ? <ShieldCheck size={20} className="text-emerald-400" /> : <ShieldAlert size={20} className="text-red-400" />}
                    </span>
                    <div>
                      <p className={clsx('text-sm font-semibold', result.valid ? 'text-emerald-400' : 'text-red-400')}>
                        {result.valid ? 'Fichier intègre' : 'Fichier altéré'}
                      </p>
                      <p className="text-sm text-ink-200 mt-0.5">
                        {result.valid
                          ? "L'empreinte SHA-256 du fichier correspond à celle enregistrée sur la blockchain."
                          : "L'empreinte SHA-256 du fichier ne correspond pas à celle enregistrée sur la blockchain."}
                      </p>
                    </div>
                  </div>
                  <dl className="mt-4 pt-4 border-t border-ink-500/40 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    <Detail label="Sauvegarde">{result.backupName ? `${result.backupName} · ` : ''}{result.backupId}</Detail>
                    <Detail label="Fichier vérifié">{result.fileName} · {formatSize(result.fileSize)}</Detail>
                    <Detail label="Vérifié le">{formatDate(result.at)}</Detail>
                    <Detail label="Méthode">SHA-256 · ledger Hyperledger Fabric</Detail>
                  </dl>
                </div>
              )}
            </Step>
          </CardBody>
        </Card>

        {/* ── Panneau d'explication ───────────────────────────────────────── */}
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Comment ça marche</CardTitle></CardHeader>
            <CardBody>
              <ol className="space-y-4">
                {HOW_IT_WORKS.map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex gap-3">
                    <span className="w-8 h-8 rounded-lg bg-brand/10 flex items-center justify-center shrink-0">
                      <Icon size={15} className="text-brand" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-ink-50">{title}</p>
                      <p className="text-xs text-ink-300 mt-0.5 leading-relaxed">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
          <Alert variant="info" title="Astuce">
            Utilisez le fichier d'origine ou sa restauration, pas sa version chiffrée : l'empreinte enregistrée est celle du contenu en clair.
          </Alert>
        </div>
      </div>
    </div>
  );
}
