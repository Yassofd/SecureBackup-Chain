import { useState, useEffect } from 'react';
import { useAutoRefresh } from '../lib/auto-refresh';
import { Search, Upload, HardDrive, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import BackupRow from '../components/BackupRow';
import { backupsApi } from '../services/api';
import Button from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

export default function Backups() {
  const [backups, setBackups] = useState([]);
  const [search,  setSearch]  = useState('');
  const [loading, setLoading] = useState(true);

  const reload = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await backupsApi.list();
      setBackups(data);
    } catch (_) {}
    finally { setLoading(false); }
  };

  useEffect(() => {
    reload();
  }, []);
  useAutoRefresh(() => reload(true));

  const filtered = [...backups]
    .reverse()
    .filter((b) => b.fileName.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="p-6 space-y-5">

      {/* Page header */}
      <div className="ds-section">
        <div>
          <h2 className="ds-section-title">Sauvegardes</h2>
          <p className="ds-section-sub">Fichiers sauvegardés sur IPFS Cluster</p>
        </div>
        <div className="ds-section-actions">
          <div className="relative flex items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-300 pointer-events-none shrink-0" />
              <Input
                type="text"
                placeholder="Rechercher…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 w-56 ds-input"
              />
            </div>
            <Link to="/" className="btn-primary">
              <Upload size={13} /> Uploader
            </Link>
          </div>
          <Button onClick={() => reload()} disabled={loading} variant="ghost" size="sm" className="flex items-center gap-1.5">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Mise à jour…' : 'Actualiser'}
          </Button>
        </div>
      </div>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle>Fichiers</CardTitle>
          <span className="text-[11px] text-ink-300 font-mono">{filtered.length} résultat(s)</span>
        </CardHeader>

        {loading ? (
          <div className="p-8 text-center">
            <div className="ds-skeleton w-10 h-10 rounded-full mx-auto mb-3" />
            <p className="text-ink-300 text-xs mt-3">Chargement…</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="ds-empty">
            <HardDrive size={28} className="ds-empty-icon" />
            <p className="ds-empty-title">
              {search ? `Aucun fichier pour "${search}"` : 'Aucune sauvegarde'}
            </p>
            <p className="ds-empty-desc">
              {search ? 'Modifiez votre recherche.' : 'Déposez un fichier pour créer votre première sauvegarde.'}
            </p>
          </div>
        ) : (
          <CardBody className="p-0">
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
                <tbody>
                  {filtered.map((b) => <BackupRow key={b.backupId} backup={b} />)}
                </tbody>
              </table>
            </div>
          </CardBody>
        )}

        {!loading && filtered.length > 0 && (
          <div className="px-5 py-3 border-t border-ink-line bg-ink-800/30">
            <span className="text-[11px] text-ink-300 font-mono">{filtered.length} fichier(s)</span>
          </div>
        )}
      </Card>
    </div>
  );
}
