import clsx from 'clsx';
import { useState, useEffect } from 'react';
import { ClipboardList, Download, Search, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { auditApi } from '../services/api';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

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
    <div className="p-6 space-y-5">

      {/* Page header */}
      <div className="ds-section">
        <div>
          <h2 className="ds-section-title">Audit Trail</h2>
          <p className="ds-section-sub">Opérations enregistrées sur le ledger Hyperledger Fabric</p>
        </div>
        <div className="ds-section-actions">
          <Button onClick={() => doExport('csv')} disabled={!!exporting} variant="outline" className="flex items-center gap-1.5">
            {exporting === 'csv' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} CSV
          </Button>
          <Button onClick={() => doExport('pdf')} disabled={!!exporting} variant="primary" className="flex items-center gap-1.5">
            {exporting === 'pdf' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
          </Button>
        </div>
      </div>

      {/* Filters */}
      <form onSubmit={applyFilters} className="mb-4">
        <Card>
          <CardHeader>
            <CardTitle>Filtres</CardTitle>
          </CardHeader>
          <CardBody className="p-0">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4">
              <div>
                <label className="label">Action</label>
                <Select value={filters.action} onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))} >
                  <option value="">Toutes</option>
                  <option value="BACKUP_REGISTERED">Sauvegarde créée</option>
                  <option value="BACKUP_READ">Lecture</option>
                  <option value="INTEGRITY_VERIFIED">Intégrité vérifiée</option>
                  <option value="restore_remote">Restauration distante (SSH)</option>
                  <option value="restore_sftp">Restauration distante (SFTP)</option>
                </Select>
              </div>
              <div>
                <label className="label">Acteur</label>
                <Input value={filters.actor} onChange={(e) => setFilters((f) => ({ ...f, actor: e.target.value }))}  placeholder="email ou Admin@org1…" />
              </div>
              <div>
                <label className="label">Date début</label>
                <Input type="datetime-local" value={filters.dateFrom} onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}  />
              </div>
              <div>
                <label className="label">Date fin</label>
                <Input type="datetime-local" value={filters.dateTo} onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}  />
              </div>
            </div>
            <div className="px-4 py-3 flex justify-end border-t border-ink-line">
              <Button type="submit" variant="primary">
                <Search size={13} /> Filtrer
              </Button>
            </div>
          </CardBody>
        </Card>
      </form>

      {/* Table */}
      <Card className="overflow-hidden">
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
                  <th className="text-right">Action</th>
                  <th className="text-right">Cible</th>
                  <th className="text-right">Acteur</th>
                  <th className="text-right">TxID</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => (
                  <tr key={i} className="hover:bg-brand/[0.02] transition-colors duration-150">
                    <td className="text-ink-200 whitespace-nowrap font-mono text-xs">
                      {e.timestamp ? new Date(e.timestamp).toLocaleString('fr-FR') : '—'}
                    </td>
                    <td className="text-right">
                      <Badge variant={ACTION_VARIANT[e.action] || 'info'} size="sm">
                        {ACTION_LABELS[e.action] || e.action}
                      </Badge>
                    </td>
                    <td className="text-right font-mono text-xs text-ink-200 max-w-[160px] truncate" title={e.target}>
                      {e.target}
                    </td>
                    <td className="text-right text-xs text-ink-300 max-w-[180px] truncate" title={e.actor}>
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
          <div className="px-5 py-3 border-t border-ink-line">
            <span className="text-[11px] text-ink-300 font-mono">{total} entrée(s)</span>
            <div className="ml-auto flex items-center gap-2">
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
      </Card>
    </div>
  );
}
