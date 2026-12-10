import clsx from 'clsx';
import { useState, useEffect } from 'react';
import { ClipboardList, Download, Search, ChevronLeft, ChevronRight, Loader2, HardDrive, ShieldCheck, Server, HardDriveDownload } from 'lucide-react';
import { auditApi } from '../services/api';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { PageHead, SubNav } from '../components/ui/Hax';

const ACTION_LABELS = {
  BACKUP_REGISTERED: 'Sauvegarde créée',
  BACKUP_READ:       'Téléchargement / lecture',
  INTEGRITY_VERIFIED:'Intégrité vérifiée',
  restore_remote:    'Restauration distante (SSH)',
  restore_sftp:      'Restauration distante (SFTP)',
};
const ACTION_VARIANT = {
  BACKUP_REGISTERED: 'success',
  BACKUP_READ:       'primary',
  INTEGRITY_VERIFIED:'primary',
  restore_remote:    'warning',
  restore_sftp:      'warning',
};

const AUDIT_GROUPS = [
  { label: 'Journal', items: [{ id: '', label: 'Toutes les opérations', icon: ClipboardList }] },
  { label: 'Sauvegardes', items: [
    { id: 'BACKUP_REGISTERED', label: 'Sauvegarde créée', icon: HardDrive },
    { id: 'BACKUP_READ', label: 'Lecture', icon: Download },
    { id: 'INTEGRITY_VERIFIED', label: 'Intégrité vérifiée', icon: ShieldCheck },
  ] },
  { label: 'Restaurations', items: [
    { id: 'restore_remote', label: 'Distante (SSH)', icon: Server },
    { id: 'restore_sftp', label: 'Distante (SFTP)', icon: HardDriveDownload },
  ] },
];

// datetime-local est en heure locale du navigateur : l'API attend de l'ISO UTC
function toIso(v) {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export default function Audit() {
  const [entries, setEntries]   = useState([]);
  const [total, setTotal]       = useState(0);
  const [loading, setLoading]   = useState(false);
  const [exporting, setExp]     = useState('');
  const [page, setPage]         = useState(1);
  const LIMIT = 25;

  const [filters, setFilters] = useState({ action: '', actor: '', dateFrom: '', dateTo: '' });
  const [applied, setApplied] = useState({});

  async function load(p = page, f = applied) {
    setLoading(true);
    try {
      const params = { page: p, limit: LIMIT };
      if (f.action)   params.action   = f.action;
      if (f.actor)    params.actor    = f.actor;
      if (f.dateFrom) params.dateFrom = toIso(f.dateFrom);
      if (f.dateTo)   params.dateTo   = toIso(f.dateTo);
      const { data } = await auditApi.list(params);
      setEntries(data.entries);
      setTotal(data.total);
    } catch (_) {}
    finally { setLoading(false); }
  }

  useEffect(() => { load(1, {}); }, []);

  function selectAction(action) {
    const next = { ...filters, action };
    setFilters(next); setApplied(next); setPage(1); load(1, next);
  }

  function applyFilters(e) {
    e.preventDefault();
    setApplied({ ...filters }); setPage(1); load(1, { ...filters });
  }

  function goPage(p) { setPage(p); load(p, applied); }

  async function doExport(format) {
    setExp(format);
    try {
      const params = {};
      if (applied.action)   params.action   = applied.action;
      if (applied.actor)    params.actor    = applied.actor;
      if (applied.dateFrom) params.dateFrom = toIso(applied.dateFrom);
      if (applied.dateTo)   params.dateTo   = toIso(applied.dateTo);
      const { data } = format === 'pdf' ? await auditApi.exportPdf(params) : await auditApi.exportCsv(params);
      saveBlob(data, `audit_${Date.now()}.${format}`);
    } catch (err) { alert('Export échoué : ' + err.message); }
    finally { setExp(''); }
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="p-6 xl:px-10 space-y-5 max-w-[1700px] mx-auto">

      <PageHead title="Journal d’audit" sub="Opérations enregistrées sur le ledger Hyperledger Fabric" actions={(
        <>
          <Button onClick={() => doExport('csv')} disabled={!!exporting} variant="outline" className="flex items-center gap-1.5">
            {exporting === 'csv' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} CSV
          </Button>
          <Button onClick={() => doExport('pdf')} disabled={!!exporting} variant="primary" className="flex items-center gap-1.5">
            {exporting === 'pdf' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
          </Button>
        </>
      )} />

      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
        <div className="ds-card p-3">
          <SubNav value={applied.action || ''} onChange={selectAction} groups={AUDIT_GROUPS} />
        </div>

        <section className="ds-card overflow-hidden min-w-0">
          <div className="p-5 border-b border-ink-500">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400">Journal</p>
            <h2 className="text-xl font-bold text-ink-50 mt-1">{ACTION_LABELS[applied.action] || 'Toutes les opérations'}</h2>
            <form onSubmit={applyFilters} className="flex flex-wrap items-end gap-3 mt-4">
              <div className="w-full sm:w-64">
                <label className="label" htmlFor="audit-actor">Acteur</label>
                <Input id="audit-actor" value={filters.actor} onChange={(e) => setFilters((f) => ({ ...f, actor: e.target.value }))} placeholder="email ou Admin@org1…" />
              </div>
              <div>
                <label className="label" htmlFor="audit-from">Date début</label>
                <Input id="audit-from" type="datetime-local" value={filters.dateFrom} onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))} />
              </div>
              <div>
                <label className="label" htmlFor="audit-to">Date fin</label>
                <Input id="audit-to" type="datetime-local" value={filters.dateTo} onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))} />
              </div>
              <Button type="submit" variant="primary">
                <Search size={13} /> Filtrer
              </Button>
              <span className="ml-auto text-sm text-ink-300 tabular-nums">{total} entrée(s)</span>
            </form>
          </div>

        {loading ? (
          <div className="p-8 text-center">
            <div className="ds-skeleton w-10 h-10 rounded-full mx-auto mb-3" />
            <p className="text-ink-300 text-xs mt-3">Chargement…</p>
          </div>
        ) : entries.length === 0 ? (
          <div className="ds-empty">
            <ClipboardList size={28} className="ds-empty-icon" />
            <p className="ds-empty-title">Aucune entrée d'audit</p>
            <p className="ds-empty-desc">Aucune opération n'a encore été enregistrée.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Horodatage</th>
                  <th>Action</th>
                  <th>Cible</th>
                  <th>Acteur</th>
                  <th className="text-right">TxID</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => (
                  <tr key={i} className="hover:bg-brand/[0.02] transition-colors duration-150">
                    <td className="text-ink-200 whitespace-nowrap font-mono text-xs">
                      {e.timestamp ? new Date(e.timestamp).toLocaleString('fr-FR') : '—'}
                    </td>
                    <td>
                      <Badge variant={ACTION_VARIANT[e.action] || 'info'} size="sm">
                        {ACTION_LABELS[e.action] || e.action}
                      </Badge>
                    </td>
                    <td className="font-mono text-xs text-ink-200 max-w-[160px] truncate" title={e.target}>
                      {e.target}
                    </td>
                    <td className="text-xs text-ink-300 max-w-[180px] truncate" title={e.actor}>
                      {e.user || e.fabricIdentity || '—'}
                    </td>
                    <td className="text-right font-mono text-xs text-ink-400" title={e.txId}>
                      {e.txId ? e.txId.slice(0, 12) + '…' : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-ink-500">
            <div className="flex items-center justify-end gap-2">
              <Button onClick={() => goPage(page - 1)} disabled={page <= 1} variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-ink-50 disabled:opacity-30 transition-colors">
                <ChevronLeft size={15} />
              </Button>
              <span className="text-sm text-ink-100 font-mono">{page} / {totalPages}</span>
              <Button onClick={() => goPage(page + 1)} disabled={page >= totalPages} variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-ink-50 disabled:opacity-30 transition-colors">
                <ChevronRight size={15} />
              </Button>
            </div>
          </div>
        )}
        </section>
      </div>
    </div>
  );
}
