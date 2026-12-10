import { useState, useEffect } from 'react';
import { useAutoRefresh } from '../lib/auto-refresh';
import { Upload, HardDrive, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import BackupRow from '../components/BackupRow';
import { backupsApi } from '../services/api';
import Button from '../components/ui/Button';
import { PageHead, StatTile, SearchField } from '../components/ui/Hax';
import { formatSize } from '../lib/format';
import { Card, CardBody } from '../components/ui/Card';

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
    <div className="p-6 xl:px-10 space-y-5 max-w-[1700px] mx-auto">

      <PageHead title="Sauvegardes" sub="Fichiers chiffrés et répliqués sur IPFS Cluster" actions={(
        <>
          <Link to="/" className="btn-primary">
            <Upload size={13} /> Uploader
          </Link>
          <Button onClick={() => reload()} disabled={loading} variant="ghost" size="sm" className="flex items-center gap-1.5">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Mise à jour…' : 'Actualiser'}
          </Button>
        </>
      )} />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-5">
        <StatTile active value={loading ? '—' : backups.length} label="Sauvegardes" />
        <StatTile value={loading ? '—' : formatSize(backups.reduce((n, b) => n + (b.fileSize || 0), 0), '0 o')} label="Volume total" />
        <StatTile value={loading ? '—' : backups.filter((b) => new Date(b.timestamp).toDateString() === new Date().toDateString()).length} label="Aujourd’hui" />
        <StatTile value={loading ? '—' : formatSize(Math.max(0, ...backups.map((b) => b.fileSize || 0)), '0 o')} label="Plus gros fichier" />
      </div>

      {/* Table */}
      <Card>
        <div className="flex flex-wrap items-center gap-4 px-4 py-4 border-b border-ink-500">
          <SearchField value={search} onChange={setSearch} placeholder="Rechercher un fichier" />
          <span className="text-sm text-ink-300">{filtered.length} sur {backups.length} sauvegardes</span>
        </div>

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

      </Card>
    </div>
  );
}
