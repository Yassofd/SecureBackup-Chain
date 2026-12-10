import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Server, Play, CheckCircle, XCircle,
  Terminal, Plus, X, Trash2, Loader2, Package, Square, Network,
} from 'lucide-react';
import clsx from 'clsx';
import { useTheme } from '../context/ThemeContext';
import { deploymentApi } from '../services/api';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardBody } from '../components/ui/Card';
import { useDeployJob } from '../context/DeployJobContext';

const STATUS_LABEL = { running: 'Actif', deploying: 'Déploiement', error: 'Erreur', stopped: 'Arrêté' };
const STATUS_DOT = { running: 'bg-emerald-400', deploying: 'bg-amber-400', error: 'bg-red-400', stopped: 'bg-ink-400' };

/** Confirmation de lancement : se ferme dès que le déploiement démarre (suivi en arrière-plan). */
function DeployModal({ onClose }) {
  const { start } = useDeployJob();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setSubmitting(true); setError('');
    try { await start(); onClose(); }
    catch (e) { setError(e.message); setSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <Card className="w-full max-w-lg flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink-500">
          <h2 className="text-sm font-semibold text-ink-50">Ajouter un nœud</h2>
          <Button onClick={onClose} className="p-1.5 text-ink-300 hover:text-ink-50 hover:bg-ink-600 rounded-lg transition-colors" variant="ghost" size="sm" aria-label="Fermer">
            <X size={15} />
          </Button>
        </div>
        <div className="p-6 space-y-4">
          <CardBody className="bg-brand/10 border border-brand/20 rounded-lg p-4 text-xs text-brand/90 space-y-1.5">
            <p className="font-semibold text-brand">Déploiement mono-hôte Docker</p>
            <p>Un nouveau nœud Fabric (orderer + peer + CA) et IPFS sera créé sous forme de conteneurs Docker sur cette machine.</p>
            <p>Le numéro d'organisation est assigné automatiquement. Le déploiement continue en arrière-plan : vous pouvez naviguer librement pendant ce temps.</p>
          </CardBody>
          <CardBody className="bg-ink-800 border border-ink-600 rounded-lg p-3 text-xs font-mono text-ink-300 space-y-1">
            <p className="text-ink-400 text-[10px] uppercase tracking-wider mb-2">Ce qui sera créé</p>
            <p>• orderer.orgN.example.com</p>
            <p>• peer0.orgN.example.com</p>
            <p>• ca.orgN.example.com</p>
            <p>• ipfsN / clusterN</p>
            <p className="text-ink-400 mt-1">Réseau : securebackup-net (partagé)</p>
          </CardBody>
          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-ink-500 flex justify-between">
          <Button onClick={onClose} className="text-sm" variant="ghost">Annuler</Button>
          <Button onClick={submit} disabled={submitting} className="flex items-center gap-2" variant="primary">
            {submitting ? <><Loader2 size={13} className="animate-spin" /> Lancement…</> : <><Play size={13} /> Déployer</>}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** Progression et logs du déploiement en cours (état global, non bloquant). */
function DeployProgress() {
  const { job, dismiss } = useDeployJob();
  const logsRef = useRef(null);
  useEffect(() => {
    if (logsRef.current) logsRef.current.scrollTop = logsRef.current.scrollHeight;
  }, [job?.events.length]);
  if (!job) return null;
  const { status, progress, label, events, orgNum } = job;

  return (
    <Card>
      <div className="flex items-center justify-between px-5 py-3 border-b border-ink-500">
        <h3 className="text-sm font-semibold text-ink-50 flex items-center gap-2">
          {status === 'running' ? <Loader2 size={14} className="text-brand animate-spin" />
            : status === 'done' ? <CheckCircle size={14} className="text-emerald-400" />
            : <XCircle size={14} className="text-red-400" />}
          {status === 'running' ? 'Déploiement en cours' : status === 'done' ? 'Nœud déployé avec succès' : 'Échec du déploiement'}
          {orgNum && <span className="text-xs font-normal text-brand">Org{orgNum}</span>}
        </h3>
        {status !== 'running' && (
          <Button onClick={dismiss} variant="ghost" size="sm" aria-label="Masquer"><X size={14} /></Button>
        )}
      </div>
      <CardBody className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-ink-300">
            <span>{label}</span>
            <span className="font-mono">{progress}%</span>
          </div>
          <div className="h-1.5 bg-ink-600 rounded-full overflow-hidden">
            <div
              className={clsx('h-full rounded-full transition-all duration-500',
                status === 'error' ? 'bg-red-500' : status === 'done' ? 'bg-emerald-500' : 'bg-brand')}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
        {events.length > 0 && (
          <div className="bg-ink-900 border border-ink-600 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-3">
              <Terminal size={11} className="text-ink-400" />
              <span className="text-xs text-ink-400 font-semibold uppercase tracking-wider">Logs</span>
            </div>
            <div ref={logsRef} className="max-h-56 overflow-y-auto space-y-0.5 font-mono text-xs">
              {events.map((e, i) => (
                <div key={i} className={clsx(
                  e.type === 'SUCCESS' ? 'text-emerald-400' : e.type === 'ERROR' ? 'text-red-400'
                  : e.type === 'WARN' ? 'text-amber-400' : 'text-ink-200',
                )}>{e.text}</div>
              ))}
              {status === 'running' && <span className="text-ink-ghost animate-pulse">▋</span>}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function NodeRow({ node, accent, onDelete, onStatusChange }) {
  const [deleting,  setDeleting]  = useState(false);
  const [stopping,  setStopping]  = useState(false);
  const [starting,  setStarting]  = useState(false);
  const [actionErr, setActionErr] = useState(null);

  const handleDelete = async () => {
    if (!confirm(`Supprimer Org${node.orgNum} ?\n\nSon orderer sera retiré du cluster Raft, puis ses conteneurs et leurs données seront effacés.`)) return;
    setActionErr(null);
    setDeleting(true);
    try {
      await deploymentApi.deleteNode(node.id);
      onDelete();
    } catch (e) {
      setActionErr(e?.response?.data?.error || e.message || 'Erreur');
      setDeleting(false);
    }
  };

  const handleStop = async () => {
    setActionErr(null);
    setStopping(true);
    try {
      await deploymentApi.stopNode(node.orgNum);
      onStatusChange(node.orgNum, 'stopped');
    } catch (e) {
      setActionErr(e?.response?.data?.error || e.message || 'Erreur');
    }
    setStopping(false);
  };

  const handleStart = async () => {
    setActionErr(null);
    setStarting(true);
    try {
      await deploymentApi.startNode(node.orgNum);
      onStatusChange(node.orgNum, 'running');
    } catch (e) {
      setActionErr(e?.response?.data?.error || e.message || 'Erreur');
    }
    setStarting(false);
  };

  const isLocal = node.orgNum === 1;
  const canStop  = node.status === 'running';
  const canStart = node.status === 'stopped' || node.status === 'error';
  const dot = STATUS_DOT[node.status] || 'bg-ink-400';
  const statusLabel = STATUS_LABEL[node.status] || node.status;
  const iconBtn = 'p-1.5 text-ink-300 rounded-lg transition-colors disabled:opacity-40';

  return (
    <tr className="group">
      <td style={{ boxShadow: `inset 3px 0 0 ${accent}` }}>
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: `${accent}18`, border: `1px solid ${accent}30` }}>
            <Server size={15} style={{ color: accent }} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink-50 flex items-center gap-2">
              Nœud {node.orgNum}
              {isLocal && <Badge variant="secondary" size="sm">principal</Badge>}
            </p>
            <p className="text-[11px] text-ink-300 font-mono">localhost</p>
            {actionErr && <p className="text-[11px] text-red-400 mt-1 max-w-xs">{actionErr}</p>}
          </div>
        </div>
      </td>
      <td>
        <Badge variant="primary" size="sm" style={{ background: `${accent}18`, borderColor: `${accent}30`, color: accent }}>
          {node.orgName}
        </Badge>
      </td>
      <td>
        <span className="inline-flex items-center gap-2 text-sm text-ink-100">
          <span className={clsx('w-2 h-2 rounded-full', dot, node.status === 'deploying' && 'animate-pulse')} />
          {statusLabel}
        </span>
      </td>
      {[node.peerPort, node.ordererPort, node.caPort, node.ipfsPort].map((port, i) => (
        <td key={i} className="text-right">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-100 bg-ink-800 border border-ink-line rounded-full pl-2 pr-2.5 py-1">
            <span className={clsx('w-1.5 h-1.5 rounded-full', port == null ? 'bg-ink-500' : dot)} />
            {port ?? '—'}
          </span>
        </td>
      ))}
      <td>
        <div className="flex items-center justify-end gap-1">
          {canStart && (
            <Button onClick={handleStart} disabled={starting} className={clsx(iconBtn, 'hover:text-emerald-400 hover:bg-emerald-500/10')}
              title="Démarrer ce nœud" aria-label={`Démarrer le nœud ${node.orgNum}`} variant="ghost" size="sm">
              {starting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            </Button>
          )}
          {canStop && (
            <Button onClick={handleStop} disabled={stopping} className={clsx(iconBtn, 'hover:text-amber-400 hover:bg-amber-500/10')}
              title="Arrêter ce nœud (conteneurs, données conservées)" aria-label={`Arrêter le nœud ${node.orgNum}`} variant="ghost" size="sm">
              {stopping ? <Loader2 size={14} className="animate-spin" /> : <Square size={14} />}
            </Button>
          )}
          {!isLocal && (
            <Button onClick={handleDelete} disabled={deleting} className={clsx(iconBtn, 'hover:text-red-400 hover:bg-red-500/10')}
              title="Supprimer ce nœud (arrêt + données effacées)" aria-label={`Supprimer le nœud ${node.orgNum}`} variant="ghost" size="sm">
              {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function Kpi({ icon: Icon, label, value, sub, tone = 'text-brand', ratio }) {
  return (
    <Card className="relative overflow-hidden p-4 flex items-center gap-3">
      <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-brand via-accent to-transparent opacity-70" />
      <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-brand/20 to-accent/10 border border-brand/20 flex items-center justify-center shrink-0">
        <Icon size={18} className={tone} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] uppercase tracking-wider text-ink-300">{label}</p>
        <p className="text-2xl font-bold text-ink-50 leading-tight tracking-tight">{value}</p>
        {ratio != null ? (
          <div className="h-1 mt-1.5 rounded-full bg-ink-600 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${ratio * 100}%` }} />
          </div>
        ) : sub && <p className="text-[11px] text-ink-300 truncate">{sub}</p>}
      </div>
    </Card>
  );
}

/** Frise des organisations reliées entre elles (topologie Raft), avec un raccourci d'ajout. */
function TopologyStrip({ nodes, series, onAdd, adding }) {
  return (
    <div className="px-5 py-5 border-b border-ink-500 overflow-x-auto">
      <div className="flex items-center min-w-max">
        {nodes.map((n, i) => {
          const c = series[i % series.length];
          const ok = n.status === 'running';
          return (
            <div key={n.id || n.orgNum} className="flex items-center">
              <div className="flex flex-col items-center gap-1.5 w-24">
                <span className="relative w-12 h-12 rounded-full flex items-center justify-center font-bold text-sm"
                  style={{ background: `${c}1f`, border: `2px solid ${ok ? c : 'transparent'}`, color: c, boxShadow: ok ? `0 0 18px ${c}33` : 'none' }}>
                  {n.orgNum}
                  <span className={clsx('absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-ink-700',
                    STATUS_DOT[n.status] || 'bg-ink-400', n.status === 'deploying' && 'animate-pulse')} />
                </span>
                <span className="text-[11px] font-medium text-ink-100">{n.orgName}</span>
              </div>
              <span className="w-8 h-px bg-gradient-to-r from-ink-400 to-ink-500" />
            </div>
          );
        })}
        <button type="button" onClick={onAdd} disabled={adding} aria-label="Ajouter un nœud"
          className="flex flex-col items-center gap-1.5 w-24 group disabled:opacity-40">
          <span className="w-12 h-12 rounded-full border-2 border-dashed border-ink-400 text-ink-300 group-hover:border-brand group-hover:text-brand transition-colors flex items-center justify-center">
            <Plus size={18} />
          </span>
          <span className="text-[11px] text-ink-300 group-hover:text-brand">Ajouter</span>
        </button>
      </div>
    </div>
  );
}

export default function Deployment() {
  const { series }   = useTheme();
  const [nodes,     setNodes]     = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [showModal, setShowModal] = useState(false);
  const { job, version } = useDeployJob();

  const loadNodes = useCallback(async () => {
    try {
      const { data } = await deploymentApi.listNodes();
      // Le backend retourne toujours org1 en tête avec son vrai statut Docker
      setNodes(data);
    } catch (_) {}
    setLoading(false);
  }, []);

  // Recharge la liste au chargement et à chaque fin de déploiement
  useEffect(() => { loadNodes(); }, [loadNodes, version]);

  // Mise à jour immédiate du statut d'un nœud dans le state local
  const updateNodeStatus = useCallback((orgNum, status) => {
    setNodes((prev) => prev.map((n) => n.orgNum === orgNum ? { ...n, status } : n));
  }, []);

  return (
    <div className="p-6 space-y-6">
      <div className="ds-section">
        <div>
          <h2 className="ds-section-title">Nœuds du réseau</h2>
          <p className="ds-section-sub">
            {nodes.length} nœud{nodes.length > 1 ? 's' : ''} — tous sur cet hôte Docker
          </p>
        </div>
        <div className="ds-section-actions">
          <Button onClick={() => setShowModal(true)} disabled={job?.status === 'running'} variant="primary" className="flex items-center gap-1.5">
            <Plus size={14} /> Ajouter un nœud
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Kpi icon={Server} label="Nœuds" value={nodes.length} sub="organisations Fabric" />
        <Kpi icon={CheckCircle} label="Actifs" value={`${nodes.filter((n) => n.status === 'running').length}/${nodes.length}`} ratio={nodes.length ? nodes.filter((n) => n.status === 'running').length / nodes.length : 0} tone="text-emerald-400" />
        <Kpi icon={Network} label="Quorum Raft" value={`${nodes.filter((n) => n.status === 'running').length >= Math.floor(nodes.length / 2) + 1 ? 'Atteint' : 'Perdu'}`} sub={`majorité : ${Math.floor(nodes.length / 2) + 1} orderers`} tone="text-accent" />
        <Kpi icon={Package} label="Hôte" value="Docker" sub="mono-hôte, réseau partagé" tone="text-ink-100" />
      </div>

      <DeployProgress />

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="ds-skeleton w-10 h-10 rounded-full mx-auto mb-3" />
          <p className="text-ink-400">Chargement des nœuds...</p>
        </div>
      ) : (
        <Card>
          <div className="px-5 py-3 border-b border-ink-500 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink-50 flex items-center gap-2"><Network size={13} className="text-brand" /> Topologie du réseau</h3>
            <span className="text-[11px] text-ink-300 font-mono">securebackup-net</span>
          </div>
          <TopologyStrip nodes={nodes} series={series} onAdd={() => setShowModal(true)} adding={job?.status === 'running'} />
          <div className="overflow-x-auto">
            <table className="ds-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Nœud</th><th>Organisation</th><th>Statut</th>
                  <th className="text-right">Peer</th><th className="text-right">Orderer</th>
                  <th className="text-right">CA</th><th className="text-right">IPFS</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {nodes.map((node, i) => (
                  <NodeRow
                    key={node.id || node.orgNum}
                    node={node}
                    accent={series[i % series.length]}
                    onDelete={loadNodes}
                    onStatusChange={updateNodeStatus}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex items-start gap-2.5">
          <Package size={14} className="text-ink-400 mt-0.5 shrink-0" />
          <div className="text-xs text-ink-400 space-y-1">
            <p className="font-semibold text-ink-300">Architecture mono-hôte</p>
            <p>Chaque nœud tourne dans ses propres conteneurs Docker sur cette machine et partage le réseau <span className="font-mono text-ink-200">securebackup-net</span>. Les ports sont alloués automatiquement (Org2 : Peer 8051, Orderer 8050…).</p>
          </div>
        </div>
      </Card>

      {showModal && (
        <DeployModal onClose={() => setShowModal(false)} />
      )}
    </div>
  );
}