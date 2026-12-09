import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { authApi } from '../services/api';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import { Input, Textarea, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle, CardBody } from '../components/ui/Card';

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
    <div className="min-h-screen bg-ink-950 flex items-center justify-center p-4 relative overflow-hidden">
      {/* Ambient glow — rappel du dégradé du logo (violet → magenta) */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[400px] bg-brand/[0.08] rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/4 right-1/4 w-[400px] h-[300px] bg-accent/[0.05] rounded-full blur-3xl pointer-events-none" />

      {/* Bascule thème clair / sombre */}
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle variant="solid" />
      </div>

      <div className="w-full max-w-sm relative z-10">
        {/* Logo + title */}
        <div className="text-center mb-7">
          <img
            src="/logo.png" alt="DATABLOCKNET"
            className="block w-16 h-16 mx-auto mb-4 object-contain"
          />
          <h1 className="text-2xl font-bold text-ink-50 tracking-tight">DATABLOCKNET</h1>
          <p className="text-ink-300 text-sm mt-1">Connexion sécurisée</p>
        </div>

        {/* Form panel */}
        <Card>
          <CardHeader>
            <CardTitle>{mfaReq ? 'Authentification MFA' : 'Connexion'}</CardTitle>
          </CardHeader>
          <CardBody>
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

              <Button type="submit" disabled={loading} variant="primary" className="w-full">
                {loading
                  ? <><Loader2 size={14} className="animate-spin" /> Connexion…</>
                  : mfaReq ? 'Vérifier' : 'Se connecter'}
              </Button>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
