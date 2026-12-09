import { Link, useLocation } from 'react-router-dom';
import { CheckCircle, XCircle, Loader2, X } from 'lucide-react';
import clsx from 'clsx';
import { useDeployJob } from '../context/DeployJobContext';

/** Pastille de progression flottante, visible sur toutes les pages sauf /deployment. */
export default function DeployProgressWidget() {
  const { job, dismiss } = useDeployJob();
  const { pathname } = useLocation();
  if (!job || pathname === '/deployment') return null;

  const running = job.status === 'running';
  return (
    <div role="status" className="fixed bottom-5 right-5 z-40 w-72 ds-card p-4 shadow-2xl">
      <div className="flex items-start gap-2.5">
        {running ? <Loader2 size={15} className="text-brand animate-spin mt-0.5 shrink-0" />
          : job.status === 'done' ? <CheckCircle size={15} className="text-emerald-400 mt-0.5 shrink-0" />
          : <XCircle size={15} className="text-red-400 mt-0.5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink-50">
            {running ? 'Déploiement en cours' : job.status === 'done' ? 'Nœud déployé' : 'Échec du déploiement'}
            {job.orgNum && <span className="text-brand font-normal"> · Org{job.orgNum}</span>}
          </p>
          <p className="text-xs text-ink-300 truncate">{job.label}</p>
        </div>
        {!running && (
          <button type="button" onClick={dismiss} aria-label="Fermer" className="text-ink-300 hover:text-ink-50">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 mt-3">
        <div className="h-1.5 flex-1 bg-ink-600 rounded-full overflow-hidden">
          <div
            className={clsx('h-full rounded-full transition-all duration-500',
              job.status === 'error' ? 'bg-red-500' : job.status === 'done' ? 'bg-emerald-500' : 'bg-brand')}
            style={{ width: `${job.progress}%` }}
          />
        </div>
        <span className="text-[11px] font-mono text-ink-300">{job.progress}%</span>
      </div>
      <Link to="/deployment" className="block text-xs text-brand hover:underline mt-2">Voir les détails →</Link>
    </div>
  );
}
