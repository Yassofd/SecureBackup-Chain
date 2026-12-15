import { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, Lock, Key, Eye, EyeOff, CheckCircle, XCircle, Loader2, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import { authApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input, Textarea, Select } from '../components/ui/Input';
import { PageHead, SubNav, IconPanel, ProgressBar } from '../components/ui/Hax';

/* ── MFA Section ──────────────────────────────────────────────────────────── */
export function MfaSection({ onState }) {
  const [step, setStep]     = useState('idle'); // idle | enabling | confirming | disabling
  const [qr, setQr]         = useState('');
  const [secret, setSecret] = useState('');
  const [token, setToken]   = useState('');
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(null); // null = état inconnu (chargement ou erreur)

  const refresh = useCallback(() => {
    authApi.me().then(({ data }) => { setEnabled(!!data.mfaEnabled); onState?.(!!data.mfaEnabled); }).catch(() => setEnabled(null));
  }, [onState]);
  useEffect(() => { refresh(); }, [refresh]);

  async function enable() {
    setLoading(true); setError('');
    try {
      const { data } = await authApi.mfaEnable();
      setQr(data.qrCode); setSecret(data.secret); setStep('confirming');
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  }

  async function confirm() {
    setLoading(true); setError('');
    try {
      await authApi.mfaConfirm(token);
      setStep('idle'); setQr(''); setToken('');
      alert('MFA activé avec succès !');
      refresh();
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  }

  async function disable() {
    if (!window.confirm('Désactiver le MFA ? Votre compte sera moins sécurisé.')) return;
    const code = window.prompt('Code MFA actuel (application d\'authentification) :');
    if (!code) return;
    setLoading(true); setError('');
    try { await authApi.mfaDisable(code.trim()); setStep('idle'); alert('MFA désactivé.'); refresh(); }
    catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-300">
        L'authentification à deux facteurs (MFA/TOTP) ajoute une couche de sécurité supplémentaire à votre compte.
      </p>
      {step === 'idle' && (
        <div className="flex items-center gap-3">
          {enabled !== null && (
            <Badge variant={enabled ? 'success' : 'secondary'} size="md">
              {enabled ? 'MFA activé' : 'MFA désactivé'}
            </Badge>
          )}
          {/* état inconnu (échec de /auth/me) : on garde les deux actions */}
          {enabled !== true && (
            <Button onClick={enable} disabled={loading} variant="primary">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <Key size={14} />} Activer le MFA
            </Button>
          )}
          {enabled !== false && (
            <Button onClick={disable} disabled={loading} variant="danger">
              Désactiver
            </Button>
          )}
        </div>
      )}
      {step === 'confirming' && (
        <div className="space-y-3">
          {qr && <img src={qr} alt="QR Code MFA" className="w-36 h-36 rounded-xl border border-ink-600 bg-white p-1" />}
          <p className="text-xs text-ink-300">Scannez ce QR code avec votre application (Authy, Google Authenticator…)</p>
          {secret && <p className="text-[11px] text-ink-400 font-mono bg-ink-800 px-3 py-2 rounded-lg border border-ink-600">Clé : {secret}</p>}
            <div>
              <label className="label">Code de confirmation</label>
              <Input type="text" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456" maxLength={6}
                className="w-40 font-mono text-center text-lg tracking-widest" />
            </div>
          <div className="flex gap-2">
            <Button onClick={confirm} disabled={loading || token.length < 6} variant="primary">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />} Confirmer
            </Button>
            <Button onClick={() => setStep('idle')} variant="ghost">Annuler</Button>
          </div>
        </div>
      )}
      {error && <p className="text-red-400 text-xs flex items-center gap-1.5"><AlertTriangle size={12} />{error}</p>}
    </div>
  );
}

/* ── Change password ─────────────────────────────────────────────────────── */
export function ChangePasswordSection() {
  const [form, setForm]     = useState({ current: '', next: '', confirm: '' });
  const [show, setShow]     = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError]   = useState('');

  async function submit(e) {
    e.preventDefault();
    if (form.next !== form.confirm) { setError('Les mots de passe ne correspondent pas.'); return; }
    if (form.next.length < 8) { setError('Minimum 8 caractères.'); return; }
    setLoading(true); setError(''); setSuccess(false);
    try {
      await authApi.changePassword({ currentPassword: form.current, newPassword: form.next });
      setSuccess(true); setForm({ current: '', next: '', confirm: '' });
    } catch (err) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3 max-w-sm">
      <div>
        <label className="label">Mot de passe actuel</label>
        <div className="relative">
          <Input type={show ? 'text' : 'password'} value={form.current}
            onChange={(e) => setForm((f) => ({ ...f, current: e.target.value }))}
            required className="pr-10" placeholder="••••••••" />
          <Button
            type="button" onClick={() => setShow((s) => !s)}
            variant="ghost" size="sm"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-100 transition-colors"
          >
            {show ? <EyeOff size={14} /> : <Eye size={14} />}
          </Button>
        </div>
      </div>
      <div>
        <label className="label">Nouveau mot de passe</label>
        <Input type="password" value={form.next} onChange={(e) => setForm((f) => ({ ...f, next: e.target.value }))}
          required className="" placeholder="Min. 8 caractères" />
      </div>
      <div>
        <label className="label">Confirmer le nouveau mot de passe</label>
        <Input type="password" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))}
          required className="" placeholder="••••••••" />
      </div>
      {error   && <p className="text-red-400 text-xs flex items-center gap-1.5"><AlertTriangle size={12} />{error}</p>}
      {success && <p className="text-emerald-400 text-xs flex items-center gap-1.5"><CheckCircle size={12} /> Mot de passe mis à jour.</p>}
      <Button type="submit" disabled={loading} variant="primary">
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Changer le mot de passe
      </Button>
    </form>
  );
}

/* ── Posture de sécurité ─────────────────────────────────────────────────── */
function securityChecks() {
  const https = window.location.protocol === 'https:';
  return [
    { label: 'Chiffrement AES-256-GCM', ok: true, detail: 'Toutes les données chiffrées au repos' },
    // Reflète la réalité : l'interface/API n'est chiffrée que si elle est servie en HTTPS
    // (le réseau Fabric, lui, utilise toujours TLS entre ses nœuds).
    { label: 'HTTPS (TLS) en transit', ok: https, detail: https ? 'Interface + API chiffrées ; Fabric en TLS' : 'Interface et API servies en HTTP — seul Fabric utilise TLS' },
    { label: 'JWT avec refresh tokens', ok: true, detail: 'Expiration 15min + rotation' },
    { label: 'Rate limiting activé', ok: true, detail: '500 req/15min global, 20 auth' },
    { label: 'Headers de sécurité (Helmet)', ok: true, detail: 'CSP, HSTS, XFO, etc.' },
    { label: 'Audit log complet', ok: true, detail: 'Toutes les opérations tracées' },
    { label: 'Signatures post-quantiques', ok: true, detail: 'ML-DSA-87 (FIPS 204) sur chaque sauvegarde' },
    { label: 'Échange de clés post-quantique', ok: https, detail: https ? 'TLS 1.3 hybride X25519 + ML-KEM-768 (si le navigateur le gère)' : 'Nécessite HTTPS' },
    { label: 'Hyperledger Fabric', ok: true, detail: 'Blockchain immutable — preuve d\'intégrité' },
    { label: 'IPFS Cluster', ok: true, detail: 'Stockage distribué redondant' },
  ];
}

const SECTIONS = [
  { id: 'posture',  label: 'Posture',            icon: ShieldCheck },
  { id: 'mfa',      label: 'Double authentification', icon: Key },
  { id: 'password', label: 'Mot de passe',       icon: Lock },
];

export default function Security() {
  const [section, setSection] = useState('posture');
  const [mfa, setMfa] = useState(false);
  const goTo = (id) => { setSection(id); document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  const checks = securityChecks();
  const all = [...checks, { label: 'Double authentification (MFA)', ok: mfa }];
  const score = Math.round((all.filter((c) => c.ok).length / all.length) * 100);

  return (
    <div className="p-6 xl:px-10 max-w-[1500px] mx-auto">
      <PageHead title="Sécurité" sub="Authentification, chiffrement et posture de sécurité du système" />

      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] 2xl:grid-cols-[240px_minmax(0,1fr)_340px] gap-6 items-start">
        <div className="hidden lg:block sticky top-2">
          <SubNav value={section} onChange={goTo} groups={[{ label: 'Compte et système', items: SECTIONS }]} />
        </div>

        <div className="space-y-5 min-w-0">
          <IconPanel id="sec-posture" icon={ShieldCheck} title="Posture de sécurité" bodyClass="px-6 py-2">
            {checks.map(({ label, ok, detail }) => (
              <div key={label} className="flex flex-wrap items-center justify-between gap-3 py-4 border-b border-ink-500/60 last:border-b-0">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-ink-50">{label}</p>
                  <p className="text-sm text-ink-400 mt-1">{detail}</p>
                </div>
                <Badge variant={ok ? 'success' : 'danger'} size="sm" className="inline-flex items-center gap-1">
                  {ok ? <CheckCircle size={11} /> : <XCircle size={11} />} {ok ? 'Actif' : 'Inactif'}
                </Badge>
              </div>
            ))}
          </IconPanel>

          <IconPanel id="sec-mfa" icon={Key} title="Authentification MFA (TOTP)">
            <MfaSection onState={setMfa} />
          </IconPanel>

          <IconPanel id="sec-password" icon={Lock} title="Changer le mot de passe">
            <ChangePasswordSection />
          </IconPanel>
        </div>

        <aside className="hidden 2xl:block sticky top-2">
          <section className="ds-card p-5">
            <div className="flex items-baseline justify-between">
              <h3 className="text-[15px] font-semibold text-ink-50">Niveau de sécurité</h3>
              <span className="text-sm text-ink-300 tabular-nums">{score}%</span>
            </div>
            <ProgressBar value={score} className="mt-3 mb-4" />
            <ul className="space-y-2">
              {[...all].sort((a, b) => Number(a.ok) - Number(b.ok)).map((c) => (
                <li key={c.label} className={clsx('flex items-center gap-2.5 text-sm', c.ok ? 'text-ink-400 line-through' : 'text-ink-100')}>
                  {c.ok ? <CheckCircle size={14} className="text-emerald-400 shrink-0" /> : <XCircle size={14} className="text-amber-400 shrink-0" />}
                  {c.label}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
