import { useState, useEffect } from 'react';
import api from '../services/api';
import { Server, HardDriveDownload, Plus, Trash2, Pencil, CheckCircle, XCircle, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { PageHead } from '../components/ui/Hax';
import { Segmented } from '../components/ui/Step';
import { useAuth } from '../context/AuthContext';

const EMPTY_FORM = {
  name: '', host: '', port: '22', username: '',
  auth_type: 'password', credentials: { password: '' }, description: '',
};

function ServerForm({ kind, initial, onSave, onCancel }) {
  const [form, setForm]   = useState(initial || EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');

  const set     = (f, v) => setForm((x) => ({ ...x, [f]: v }));
  const setCred = (f, v) => setForm((x) => ({ ...x, credentials: { ...x.credentials, [f]: v } }));

  async function submit(e) {
    e.preventDefault(); setSaving(true); setError('');
    try {
      await onSave({
        name: form.name, host: form.host, port: Number(form.port),
        username: form.username, auth_type: form.auth_type,
        credentials: form.credentials, description: form.description,
      });
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setSaving(false); }
  }

  const label = kind === 'ssh' ? 'SSH' : 'SFTP';

  return (
    <form onSubmit={submit} className="card p-5 space-y-4">
      <h3 className="text-sm font-semibold text-ink-50">
        {initial ? 'Modifier le serveur' : `Ajouter un serveur ${label}`}
      </h3>
      {error && <p className="text-red-400 text-sm">{error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="label">Nom</label>
          <input required value={form.name} onChange={(e) => set('name', e.target.value)} className="input" placeholder={kind === 'ssh' ? 'Mon serveur de prod' : 'Mon serveur SFTP'} />
        </div>
        <div>
          <label className="label">Hôte / IP</label>
          <input required value={form.host} onChange={(e) => set('host', e.target.value)} className="input" placeholder="192.168.1.10" />
        </div>
        <div>
          <label className="label">Port</label>
          <input type="number" value={form.port} onChange={(e) => set('port', e.target.value)} className="input" />
        </div>
        <div>
          <label className="label">Utilisateur</label>
          <input required value={form.username} onChange={(e) => set('username', e.target.value)} className="input" placeholder={kind === 'ssh' ? 'ubuntu' : 'sftpuser'} />
        </div>
        <div>
          <label className="label">Authentification</label>
          <select value={form.auth_type} onChange={(e) => set('auth_type', e.target.value)} className="input">
            <option value="password">Mot de passe</option>
            <option value="key">Clé privée</option>
          </select>
        </div>

        {form.auth_type === 'password' ? (
          <div className="col-span-2">
            <label className="label">Mot de passe</label>
            <input type="password" value={form.credentials.password || ''} onChange={(e) => setCred('password', e.target.value)} className="input" />
          </div>
        ) : (
          <div className="col-span-2">
            <label className="label">Clé privée (PEM)</label>
            <textarea rows={5} value={form.credentials.privateKey || ''} onChange={(e) => setCred('privateKey', e.target.value)} className="input font-mono resize-none" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
          </div>
        )}

        <div className="col-span-2">
          <label className="label">Description (optionnel)</label>
          <input value={form.description} onChange={(e) => set('description', e.target.value)} className="input" placeholder={kind === 'ssh' ? 'Serveur de production EU' : 'Serveur SFTP de production'} />
        </div>
      </div>

      <div className="flex gap-2 justify-end pt-1">
        <button type="button" onClick={onCancel} className="btn-ghost">Annuler</button>
        <button type="submit" disabled={saving} className="btn-primary flex items-center gap-1.5">
          {saving && <Loader2 size={13} className="animate-spin" />}
          {initial ? 'Enregistrer' : 'Ajouter'}
        </button>
      </div>
    </form>
  );
}

function ServerPanel({ kind }) {
  const { user } = useAuth();
  const canEdit  = user?.role === 'admin' || user?.role === 'responsable';

  const [servers, setServers]         = useState([]);
  const [loading, setLoading]         = useState(true);
  const [showForm, setShowForm]       = useState(false);
  const [editing, setEditing]         = useState(null);
  const [testing, setTesting]         = useState(null);
  const [testResults, setTestResults] = useState({});
  const [error, setError]             = useState('');

  const base = kind === 'ssh' ? '/ssh-servers' : '/sftp-servers';
  const Icon = kind === 'ssh' ? Server : HardDriveDownload;
  const label = kind === 'ssh' ? 'SSH' : 'SFTP';

  async function load() {
    try {
      const { data } = await api.get(base);
      setServers(data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Impossible de contacter le serveur');
    } finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  async function handleAdd(payload) {
    setError('');
    try {
      await api.post(base, payload);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Erreur lors de l\'ajout');
    }
  }
  async function handleUpdate(id, payload) {
    setError('');
    try {
      await api.put(`${base}/${id}`, payload);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Erreur lors de la modification');
    }
  }
  async function handleDelete(id) {
    setError('');
    if (!confirm(`Supprimer ce serveur ${label} ?`)) return;
    try {
      await api.delete(`${base}/${id}`);
      await load();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Erreur lors de la suppression');
    }
  }

  async function handleTest(id) {
    setTesting(id); setTestResults((r) => ({ ...r, [id]: null }));
    try {
      const { data } = await api.post(`${base}/${id}/test`);
      setTestResults((r) => ({ ...r, [id]: data }));
    } catch (err) {
      setTestResults((r) => ({ ...r, [id]: { ok: false, message: err.response?.data?.error || err.message } }));
    } finally { setTesting(null); }
  }

  const emptyMsg = kind === 'ssh' ? 'Aucun serveur SSH configuré' : 'Aucun serveur SFTP configuré';
  const subMsg = kind === 'ssh'
    ? 'Connexions SSH avec exécution de commandes distantes (empreinte SHA-256 du fichier)'
    : 'Connexions SFTP pour sauvegardes et restaurations distantes (sans exécution de commandes shell)';

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-5 border-b border-ink-500">
        <div>
          <h2 className="text-xl font-bold text-ink-50">Serveurs {label}</h2>
          <p className="text-sm text-ink-400 mt-1">{subMsg}</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-ink-300">{servers.length} au total</span>
          {canEdit && !showForm && (
            <button onClick={() => setShowForm(true)} className="btn-primary flex items-center gap-1.5">
              <Plus size={14} /> Ajouter
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <p className="text-red-400 text-sm">{error}</p>
        </div>
      )}

      {!canEdit && (
        <div className="mb-4">
          <p className="text-amber-400 text-sm">Vous n\'avez pas les droits pour ajouter ou modifier des serveurs (réservé aux administrateurs et responsables).</p>
        </div>
      )}

      {showForm && (
        <div className="mb-5">
          <ServerForm kind={kind} onSave={handleAdd} onCancel={() => setShowForm(false)} />
        </div>
      )}

      {loading ? (
        <div className="text-center py-12">
          <div className="w-6 h-6 border-2 border-ink-500 border-t-brand rounded-full animate-spin mx-auto" />
        </div>
      ) : servers.length === 0 ? (
        <div className="text-center py-16 card">
          <Icon size={36} className="mx-auto mb-3 text-ink-400" />
          <p className="text-ink-300 text-sm">{emptyMsg}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {servers.map((s) => {
            const isEditing = editing === s.id;
            return (
              <div key={s.id} className={clsx('ds-card overflow-hidden', isEditing && 'xl:col-span-2')}>
                {isEditing ? (
                  <div className="p-5"><ServerForm
                    kind={kind}
                    initial={{ name: s.name, host: s.host, port: String(s.port), username: s.username, auth_type: s.authType, credentials: {}, description: s.description || '' }}
                    onSave={(p) => handleUpdate(s.id, p)}
                    onCancel={() => setEditing(null)}
                  /></div>
                ) : (
                  <div className="flex h-full">
                    <div className="w-28 sm:w-36 shrink-0 flex flex-col items-center justify-center gap-2 border-r border-ink-500 bg-brand-600/10">
                      <Icon size={30} strokeWidth={1.5} className="text-brand" />
                      <span className="text-xs font-semibold text-ink-100">{label}</span>
                    </div>
                    <div className="flex-1 min-w-0 p-5 flex flex-col gap-3">
                      <div>
                        <p className="text-lg font-semibold text-ink-50 truncate">{s.name}</p>
                        <p className="text-sm text-ink-300 font-mono truncate">{s.username}@{s.host}</p>
                        {s.description && <p className="text-sm text-ink-400 mt-1">{s.description}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-auto">
                        <span className="text-xs font-mono px-2.5 py-1 rounded-full border border-ink-500 text-ink-300">port {s.port}</span>
                        <span className="text-xs px-2.5 py-1 rounded-full border border-ink-500 text-ink-300">{s.authType === 'key' ? 'Clé privée' : 'Mot de passe'}</span>
                        {testResults[s.id] && (
                          <span className={clsx('flex items-center gap-1 text-xs', testResults[s.id].ok ? 'text-emerald-400' : 'text-red-400')}>
                            {testResults[s.id].ok ? <><CheckCircle size={13} /> OK</> : <><XCircle size={13} /> Échec</>}
                          </span>
                        )}
                        {canEdit && (
                          <div className="ml-auto flex gap-1">
                            <button onClick={() => handleTest(s.id)} disabled={testing === s.id} title="Tester" aria-label="Tester" className="p-2 text-ink-300 hover:text-brand disabled:opacity-40 rounded-md hover:bg-ink-600">
                              {testing === s.id ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />}
                            </button>
                            <button onClick={() => setEditing(s.id)} title="Modifier" aria-label="Modifier" className="p-2 text-ink-300 hover:text-ink-50 rounded-md hover:bg-ink-600">
                              <Pencil size={15} />
                            </button>
                            <button onClick={() => handleDelete(s.id)} title="Supprimer" aria-label="Supprimer" className="p-2 text-ink-300 hover:text-red-400 rounded-md hover:bg-red-500/10">
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Servers() {
  const [tab, setTab] = useState('ssh');

  return (
    <div className="p-6 xl:px-10 space-y-5 max-w-[1700px] mx-auto">
      <PageHead title="Serveurs distants" sub="Carnet d’adresses SSH et SFTP pour les sauvegardes et restaurations distantes" />
      <Segmented value={tab} onChange={setTab} label="Type de serveur"
        options={[{ value: 'ssh', label: 'SSH', icon: Server }, { value: 'sftp', label: 'SFTP', icon: HardDriveDownload }]} />
      <ServerPanel key={tab} kind={tab} />
    </div>
  );
}
