import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { User, Key, Lock, BadgeCheck, LogOut, ShieldCheck, ShieldAlert, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { authApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../lib/format';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { PageHead, IconPanel } from '../components/ui/Hax';
import { MfaSection, ChangePasswordSection } from './Security';

const ROLES = {
  admin: {
    label: 'Administrateur',
    badge: 'bg-red-500/15 text-red-400 border border-red-500/25',
    rights: [
      'Gérer les utilisateurs et leurs rôles',
      'Déployer et superviser le réseau (nœuds, organisations)',
      'Créer, télécharger, restaurer et supprimer des sauvegardes',
      'Consulter l\'audit et exporter la configuration',
    ],
  },
  responsable: {
    label: 'Responsable',
    badge: 'bg-brand/15 text-brand border border-brand/25',
    rights: [
      'Créer, télécharger, restaurer et supprimer des sauvegardes',
      'Gérer ses serveurs SSH/SFTP et ses planifications',
      'Vérifier l\'intégrité des sauvegardes',
    ],
  },
  auditeur: {
    label: 'Auditeur',
    badge: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25',
    rights: [
      'Consulter les sauvegardes et le journal d\'audit',
      'Vérifier l\'intégrité des sauvegardes',
      'Accès en lecture seule : aucune création ni restauration',
    ],
  },
};

function Row({ label, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4 border-b border-ink-500/60 last:border-b-0">
      <p className="text-sm text-ink-300">{label}</p>
      <div className="text-[15px] font-medium text-ink-50 min-w-0 break-all text-right">{children}</div>
    </div>
  );
}

export default function Profile() {
  const { user, logout } = useAuth();
  const [me, setMe] = useState(null);
  const [failed, setFailed] = useState(false);
  const [mfaLive, setMfaLive] = useState(null); // mis à jour par la section MFA

  useEffect(() => {
    authApi.me().then(({ data }) => setMe(data)).catch(() => setFailed(true));
  }, []);

  const email = me?.email || user?.email || '';
  const role = ROLES[me?.role || user?.role] || ROLES.auditeur;
  const mfaOn = mfaLive ?? (me ? !!me.mfaEnabled : null);
  const initials = (email || '?').slice(0, 2).toUpperCase();

  return (
    <div className="p-6 xl:px-10 max-w-[1500px] mx-auto">
      <PageHead title="Mon profil" sub="Informations de votre compte, double authentification et mot de passe" />

      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
        <section className="ds-card p-6 text-center lg:sticky lg:top-2">
          <span className="mx-auto w-24 h-24 rounded-full bg-ink-800 border-2 border-brand/50 text-brand text-3xl font-bold flex items-center justify-center">
            {initials}
          </span>
          <h2 className="mt-4 text-lg font-semibold text-ink-50 break-all">{email}</h2>
          <span className={clsx('inline-block mt-2 text-[11px] px-2.5 py-1 rounded font-semibold uppercase', role.badge)}>{role.label}</span>

          <div className="mt-5 pt-5 border-t border-ink-500 text-left text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-300">Double authentification</span>
              {mfaOn !== null ? (
                <Badge variant={mfaOn ? 'success' : 'warning'} size="sm" className="inline-flex items-center gap-1">
                  {mfaOn ? <ShieldCheck size={11} /> : <ShieldAlert size={11} />}{mfaOn ? 'Activée' : 'Désactivée'}
                </Badge>
              ) : failed ? <span className="text-ink-400">—</span> : <Loader2 size={14} className="animate-spin text-ink-400" />}
            </div>
          </div>

          <Button onClick={logout} variant="ghost" className="mt-6 w-full justify-center gap-2 text-ink-200 hover:text-red-400">
            <LogOut size={14} /> Se déconnecter
          </Button>
        </section>

        <div className="space-y-5 min-w-0">
          <IconPanel icon={User} title="Informations du compte" bodyClass="px-6 py-2">
            {failed && <p className="py-4 text-sm text-red-400">Impossible de charger les informations du compte.</p>}
            <Row label="Adresse e-mail">{email}</Row>
            <Row label="Rôle">{role.label}</Row>
            <Row label="Compte créé le">{formatDate(me?.createdAt)}</Row>
            <Row label="Dernière connexion">{formatDate(me?.lastLogin)}</Row>
            <Row label="Identifiant"><span className="font-mono text-xs text-ink-200">{me?.id || user?.id || '—'}</span></Row>
          </IconPanel>

          <IconPanel icon={BadgeCheck} title="Vos droits">
            <ul className="space-y-2.5">
              {role.rights.map((r) => (
                <li key={r} className="flex items-start gap-2.5 text-sm text-ink-100">
                  <BadgeCheck size={15} className="text-brand shrink-0 mt-0.5" /> {r}
                </li>
              ))}
            </ul>
          </IconPanel>

          <IconPanel icon={Key} title="Double authentification (TOTP)">
            <MfaSection onState={setMfaLive} />
          </IconPanel>

          <IconPanel icon={Lock} title="Changer le mot de passe">
            <ChangePasswordSection />
            <p className="mt-4 text-xs text-ink-400">
              Après un changement, vos autres sessions sont fermées. Le reste de la sécurité du système est détaillé dans <Link to="/security" className="text-brand hover:underline">Sécurité</Link>.
            </p>
          </IconPanel>
        </div>
      </div>
    </div>
  );
}
