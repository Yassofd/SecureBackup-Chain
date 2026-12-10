import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { authApi } from '../services/api';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Input } from '../components/ui/Input';

export default function Login() {
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [mfaReq,   setMfaReq]  = useState(false);
  const [showPwd,  setShowPwd]  = useState(false);
  const [error,    setError]    = useState('');
  const [loading,  setLoading]  = useState(false);

  const { login } = useAuth();
  const navigate  = useNavigate();
  const location  = useLocation();
  const from      = location.state?.from?.pathname || '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const body = { email, password };
      if (mfaReq) body.mfaToken = mfaToken;
      const { data } = await authApi.login(body);
      if (data.mfaRequired) { setMfaReq(true); setLoading(false); return; }
      login(data.user, data.accessToken, data.refreshToken);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Identifiants incorrects');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-ink-950 grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* ── Formulaire ─────────────────────────────────────────────────── */}
      <div className="flex flex-col min-h-screen px-6 py-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="" className="w-8 h-8 object-contain" />
            <span className="text-xl font-bold tracking-wide text-ink-50">DATABLOCKNET</span>
          </div>
          <ThemeToggle variant="solid" />
        </div>

        <div className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-[420px] py-10">
            <h1 className="text-[34px] font-semibold tracking-[-0.022em] text-ink-50 leading-tight">
              {mfaReq ? 'Vérification' : 'Bon retour'}
            </h1>
            <p className="text-sm text-ink-300 mt-2 mb-7">
              {mfaReq ? 'Authentification à deux facteurs' : 'Connectez-vous à votre espace de sauvegarde sécurisé'}
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              {!mfaReq && (
                <>
                  <div>
                    <label className="label">Email</label>
                    <Input
                      type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      required className="" placeholder="admin@example.com"
                    />
                  </div>
                  <div>
                    <label className="label">Mot de passe</label>
                    <div className="relative">
                      <Input
                        type={showPwd ? 'text' : 'password'} value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required className="pr-10" placeholder="••••••••"
                      />
                      <Button
                        type="button" onClick={() => setShowPwd(!showPwd)}
                        variant="ghost" size="sm"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-300 hover:text-ink-100 transition-colors"
                      >
                        {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                      </Button>
                    </div>
                  </div>
                </>
              )}

              {mfaReq && (
                <div>
                  <label className="label">Code MFA</label>
                    <Input
                      type="text" value={mfaToken}
                      onChange={(e) => setMfaToken(e.target.value)}
                      placeholder="123456" maxLength={6} autoFocus
                      className="font-mono text-center text-lg tracking-[0.5em]"
                    />
                  <p className="text-xs text-ink-300 mt-1.5">Entrez le code de votre application d'authentification.</p>
                </div>
              )}

              {error && (
                <div className="ds-alert ds-alert-danger">
                  <p className="text-sm">{error}</p>
                </div>
              )}

              <Button type="submit" disabled={loading} variant="primary" className="w-full !py-2.5 !text-[15px]">
                {loading
                  ? <><Loader2 size={14} className="animate-spin" /> Connexion…</>
                  : mfaReq ? 'Vérifier' : 'Se connecter'}
              </Button>
            </form>
          </div>
        </div>
      </div>

      {/* ── Panneau visuel ─────────────────────────────────────────────── */}
      <div aria-hidden="true" className="hidden lg:flex relative overflow-hidden items-center justify-center login-visual">
        <img src="/logo.png" alt="" className="relative w-[46%] max-w-[420px] object-contain" />
      </div>
    </div>
  );
}
