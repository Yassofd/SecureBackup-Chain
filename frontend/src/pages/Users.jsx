import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Plus, Loader2, AlertTriangle, User, Mail, Shield, ShieldCheck, Eye, Trash2, Ban, CheckCircle2 } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Card } from '../components/ui/Card';
import { PageHead, ProgressBar } from '../components/ui/Hax';

const fadeUp = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };

const ROLE_CFG = {
  admin:       { label: 'Admin',       variant: 'danger',  icon: Shield,      tone: { text: 'text-red-400',     bar: 'red' } },
  responsable: { label: 'Responsable', variant: 'primary', icon: ShieldCheck, tone: { text: 'text-brand',       bar: 'brand' } },
  auditeur:    { label: 'Auditeur',    variant: 'success', icon: Eye,         tone: { text: 'text-emerald-400', bar: 'green' } },
};
const ROLE_DESC = {
  admin:       'Tous les droits, y compris les comptes',
  responsable: 'Gère ses sauvegardes et serveurs',
  auditeur:    'Lecture et vérification uniquement',
};

function AddUserForm({ onDone }) {
  const [form, setForm]   = useState({ email: '', password: '', role: 'responsable' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault(); setLoading(true); setError('');
    try {
      await api.post('/auth/register', form);
      onDone();
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  }

  return (
    <Card className="p-5 space-y-4" as="form" onSubmit={submit}>
      <h3 className="text-sm font-semibold text-ink-50 flex items-center gap-2"><Plus size={14} className="text-brand" /> Ajouter un utilisateur</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Email</label>
          <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            required  placeholder="user@exemple.com" />
        </div>
        <div>
          <label className="label">Mot de passe temporaire</label>
          <Input type="password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            required minLength={8}  placeholder="Min. 8 caractères" />
        </div>
        <div>
          <label className="label">Rôle</label>
          <Select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} >
            <option value="admin">Admin</option>
            <option value="responsable">Responsable</option>
            <option value="auditeur">Auditeur</option>
          </Select>
        </div>
      </div>
      {error && <p className="text-red-400 text-xs flex items-center gap-1.5"><AlertTriangle size={12} />{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={loading} variant="primary">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Créer l'utilisateur
        </Button>
        <Button type="button" onClick={() => onDone()} variant="ghost">Annuler</Button>
      </div>
    </Card>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError]   = useState('');
  const [acting, setActing] = useState(null);

  async function load() {
    setLoading(true); setError('');
    try {
      const { data } = await api.get('/auth/users');
      setUsers(data);
    } catch (err) {
      setError(err.response?.data?.error || 'Impossible de charger les utilisateurs.');
    } finally { setLoading(false); }
  }

  async function handleToggle(u) {
    setActing(u.id);
    try {
      await api.patch('/auth/users/' + u.id, { disabled: !u.disabled });
      await load();
    } catch (err) { setError(err.response?.data?.error || 'Action impossible.'); }
    finally { setActing(null); }
  }

  async function handleDelete(u) {
    if (!confirm('Supprimer le compte ' + u.email + ' ?')) return;
    setActing(u.id);
    try {
      await api.delete('/auth/users/' + u.id);
      await load();
    } catch (err) { setError(err.response?.data?.error || 'Suppression impossible.'); }
    finally { setActing(null); }
  }

  useEffect(() => { load(); }, []);

  const isAdmin = me?.role === 'admin';

  return (
    <div className="p-6 xl:px-10 space-y-6 max-w-[1700px] mx-auto">
      <PageHead title="Utilisateurs" sub="Comptes et rôles ayant accès au système" actions={isAdmin && !adding && (
        <Button onClick={() => setAdding(true)} variant="primary">
          <Plus size={14} /> Ajouter
        </Button>
      )} />

      {adding && (
        <motion.div initial="hidden" animate="visible" variants={fadeUp}>
          <AddUserForm onDone={() => { setAdding(false); load(); }} />
        </motion.div>
      )}

      {/* Répartition par rôle */}
      <div className="grid grid-cols-1 sm:grid-cols-3 sm:divide-x divide-ink-500 border-y border-ink-500">
        {Object.entries(ROLE_CFG).map(([role, { label, icon: Icon, tone }]) => {
          const n = users.filter((u) => u.role === role).length;
          return (
            <div key={role} className="px-4 sm:px-8 py-6 first:pl-0 last:pr-0">
              <div className="flex items-center justify-between">
                <span className={clsx('text-[32px] leading-none font-bold tabular-nums', tone.text)}>{n}</span>
                <Icon size={20} className={tone.text} />
              </div>
              <p className="text-[15px] font-semibold text-ink-50 mt-4">{label}</p>
              <p className="text-sm text-ink-400">{ROLE_DESC[role]}</p>
              <ProgressBar value={n} max={users.length || 1} tone={tone.bar} className="mt-4 !h-0.5" />
            </div>
          );
        })}
      </div>

      {loading ? (
        <div className="ds-empty"><p className="ds-empty-title">Chargement…</p></div>
      ) : error ? (
        <div className="ds-empty">
          <AlertTriangle size={24} className="text-amber-400 mb-2" />
          <p className="ds-empty-title">{error}</p>
        </div>
      ) : users.length === 0 ? (
        <div className="ds-empty">
          <User size={24} className="ds-empty-icon" />
          <p className="ds-empty-title">Aucun utilisateur trouvé.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Rôle</th>
                <th>MFA</th>
                <th>Statut</th>
                <th className="text-right">Créé le</th>
                {isAdmin && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const cfg = ROLE_CFG[u.role] ?? ROLE_CFG.responsable;
                const isMe = u.email === me?.email;
                return (
                  <tr key={u.id ?? u.email}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-ink-600 text-ink-100 text-xs font-bold flex items-center justify-center shrink-0">
                          {u.email?.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-ink-50 truncate">
                            {u.email?.split('@')[0]}
                            {isMe && <span className="ml-2 text-[10px] text-brand font-medium uppercase">vous</span>}
                          </p>
                          <p className="text-xs text-ink-400 truncate">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td><Badge variant={cfg.variant} size="sm">{cfg.label}</Badge></td>
                    <td className="text-ink-300">{u.mfaEnabled ? <span className="text-emerald-400">Activé</span> : '—'}</td>
                    <td>{u.disabled ? <span className="text-red-400">Suspendu</span> : <span className="text-ink-200">Actif</span>}</td>
                    <td className="text-right text-ink-300 tabular-nums whitespace-nowrap">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString('fr-FR') : 'Compte système'}
                    </td>
                    {isAdmin && (
                      <td className="text-right whitespace-nowrap">
                        {!isMe && (
                          <div className="inline-flex gap-1">
                            <Button onClick={() => handleToggle(u)} disabled={acting === u.id} title={u.disabled ? 'Réactiver' : 'Suspendre'} aria-label={u.disabled ? 'Réactiver' : 'Suspendre'} variant="ghost" size="sm" className="p-2 text-ink-300 hover:text-amber-400">
                              {acting === u.id ? <Loader2 size={14} className="animate-spin" /> : (u.disabled ? <CheckCircle2 size={14} /> : <Ban size={14} />)}
                            </Button>
                            <Button onClick={() => handleDelete(u)} disabled={acting === u.id} title="Supprimer" aria-label="Supprimer" variant="ghost" size="sm" className="p-2 text-ink-300 hover:text-red-400">
                              <Trash2 size={14} />
                            </Button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
