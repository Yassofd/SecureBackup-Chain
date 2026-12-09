import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Users as UsersIcon, Plus, Loader2, AlertTriangle, User, Mail, Shield, ShieldCheck, Eye, Trash2, Ban, CheckCircle2 } from 'lucide-react';
import clsx from 'clsx';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

const fadeUp = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };

const ROLE_CFG = {
  admin:       { label: 'Admin',       variant: 'danger', icon: Shield },
  responsable: { label: 'Responsable', variant: 'primary', icon: ShieldCheck },
  auditeur:    { label: 'Auditeur',    variant: 'success', icon: Eye },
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
    <div className="p-6 space-y-5">
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="ds-section">
        <div>
          <h2 className="ds-section-title">Utilisateurs</h2>
          <p className="ds-section-sub">Gestion des comptes et des rôles</p>
        </div>
        {isAdmin && !adding && (
          <Button onClick={() => setAdding(true)} variant="primary">
            <Plus size={14} /> Ajouter
          </Button>
        )}
      </motion.div>

      {adding && (
        <motion.div initial="hidden" animate="visible" variants={fadeUp}>
          <AddUserForm onDone={() => { setAdding(false); load(); }} />
        </motion.div>
      )}

        {/* Roles legend */}
        <motion.div initial="hidden" animate="visible" variants={fadeUp} className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-ink-400 mr-1">Rôles disponibles</span>
          {Object.entries(ROLE_CFG).map(([role, { label, variant, icon: Icon }]) => (
            <Badge key={role} variant={variant} size="sm" className="inline-flex items-center gap-1">
              <Icon size={11} /> {label}
            </Badge>
          ))}
        </motion.div>

      <motion.div initial="hidden" animate="visible" variants={fadeUp}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><UsersIcon size={13} className="text-brand" /> Comptes</CardTitle>
            <span className="text-xs text-ink-300 font-mono">{users.length} utilisateur(s)</span>
          </CardHeader>

          {loading ? (
            <div className="ds-empty">
              <div className="ds-skeleton w-10 h-10 rounded-full mx-auto mb-3" />
              <p className="ds-empty-title">Chargement…</p>
            </div>
          ) : error ? (
            <div className="ds-empty">
              <AlertTriangle size={24} className="text-amber-400 mb-2" />
              <p className="ds-empty-title">{error}</p>
            </div>
          ) : (
            <div className="divide-y divide-ink-line">
              {users.map((u) => {
                const cfg = ROLE_CFG[u.role] ?? ROLE_CFG.responsable;
                const RIcon = cfg.icon;
                const isMe = u.email === me?.email;
                return (
                  <div key={u.id ?? u.email} className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors">
                    <div className="w-9 h-9 rounded-xl bg-brand/10 border border-brand/20 flex items-center justify-center shrink-0">
                      <span className="text-sm font-bold text-brand">{u.email?.[0]?.toUpperCase()}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-ink-100 truncate">{u.email}</p>
                        {isMe && <span className="text-[10px] text-ink-400 font-mono bg-ink-700 px-1.5 py-0.5 rounded">vous</span>}
                      </div>
                      <p className="text-[11px] text-ink-400 font-mono mt-0.5">
                        {u.createdAt ? `Créé le ${new Date(u.createdAt).toLocaleDateString('fr-FR')}` : 'Compte système'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {u.mfaEnabled && (
                        <Badge variant="success" size="sm" className="inline-flex items-center gap-1"><ShieldCheck size={9} /> MFA</Badge>
                      )}
                      <Badge variant={cfg.variant} size="sm" className="inline-flex items-center gap-1">
                        <RIcon size={10} /> {cfg.label}
                      </Badge>
                      {u.disabled && (
                        <Badge variant="danger" size="sm" className="inline-flex items-center gap-1"><Ban size={9} /> Suspendu</Badge>
                      )}
                      {isAdmin && !isMe && (
                        <>
                          <Button onClick={() => handleToggle(u)} disabled={acting === u.id} title={u.disabled ? "Réactiver" : "Suspendre"} variant="ghost" size="sm" className="p-2 text-ink-300 hover:text-amber-400 disabled:opacity-40 transition-colors rounded-lg hover:bg-amber-500/10">
                            {acting === u.id ? <Loader2 size={14} className="animate-spin" /> : (u.disabled ? <CheckCircle2 size={14} /> : <Ban size={14} />)}
                          </Button>
                          <Button onClick={() => handleDelete(u)} disabled={acting === u.id} title="Supprimer" variant="ghost" size="sm" className="p-2 text-ink-300 hover:text-red-400 disabled:opacity-40 transition-colors rounded-lg hover:bg-red-500/10">
                            <Trash2 size={14} />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              {users.length === 0 && (
                <div className="ds-empty">
                  <User size={24} className="ds-empty-icon" />
                  <p className="ds-empty-title">Aucun utilisateur trouvé.</p>
                </div>
              )}
            </div>
          )}
        </Card>
      </motion.div>
    </div>
  );
}
