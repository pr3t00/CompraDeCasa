import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AlertCircle, ArrowRight, ExternalLink, Eye, EyeOff, ShoppingBasket } from 'lucide-react';
import { auth, firebaseProjectId } from '../lib/firebase';
import { createWorkspaceWithSeeds, ensureUserProfile } from '../lib/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';

const DEFAULT_COUPLE_EMAIL = 'casal@casal.com';

export const AuthScreen: React.FC = () => {
  const [email, setEmail] = useState(DEFAULT_COUPLE_EMAIL);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showEnableEmailHint, setShowEnableEmailHint] = useState(false);

  const firebaseProvidersUrl = `https://console.firebase.google.com/project/${firebaseProjectId}/authentication/providers`;

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      setShowEnableEmailHint(true);
      return 'O provedor "E-mail/senha" ainda precisa ser ativado no Firebase Console (1 clique abaixo). Você também pode entrar com Google agora mesmo.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Senha incorreta para este e-mail. Confira e tente novamente.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'Senha incorreta para este e-mail. Confira e tente novamente.';
    }
    if (code === 'auth/weak-password') {
      return 'A senha precisa ter pelo menos 6 caracteres.';
    }
    if (code === 'auth/invalid-email') {
      return 'Informe um endereço de e-mail válido.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'A janela de login do Google foi fechada antes da conclusão.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
    }
    return 'Não foi possível concluir o acesso. Verifique sua conexão e tente novamente.';
  };

  const ensureWorkspaceReady = async (uid: string, displayName: string, userEmail: string) => {
    const profile = await ensureUserProfile(uid, displayName, userEmail);
    if (!profile.workspace_id) {
      await createWorkspaceWithSeeds(uid, profile.displayName, userEmail, 'Nossa Casa');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setShowEnableEmailHint(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Preencha o e-mail e a senha.');
      return;
    }
    if (password.length < 6) {
      setError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    const defaultDisplayName =
      trimmedEmail === DEFAULT_COUPLE_EMAIL
        ? 'Casal'
        : trimmedEmail.split('@')[0] || 'Usuário';

    setLoading(true);
    try {
      try {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await ensureWorkspaceReady(
          cred.user.uid,
          cred.user.displayName || defaultDisplayName,
          trimmedEmail
        );
      } catch (signInErr) {
        const code = (signInErr as { code?: string })?.code || '';
        // First-time seamless registration without email verification
        if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
          const created = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
          await updateProfile(created.user, { displayName: defaultDisplayName });
          await ensureWorkspaceReady(created.user.uid, defaultDisplayName, trimmedEmail);
        } else {
          throw signInErr;
        }
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setShowEnableEmailHint(false);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      await ensureUserProfile(
        cred.user.uid,
        cred.user.displayName || cred.user.email?.split('@')[0] || 'Usuário',
        cred.user.email || ''
      );
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto space-y-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#1E293B] border border-[#2E3646] flex items-center justify-center text-emerald-400">
              <ShoppingBasket className="w-6 h-6" />
            </div>
            <span className="font-display text-2xl font-bold tracking-tight text-slate-50">
              Despensa a Dois
            </span>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed">
            Lista compartilhada em tempo real no mercado, conciliação de notas fiscais e comparação de preços mês a mês.
          </p>
        </div>

        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-6">
          <div className="space-y-1">
            <h1 className="font-display text-lg font-bold text-slate-50">Entrar na despensa</h1>
            <p className="text-xs text-slate-400">
              No primeiro acesso com o e-mail do casal, a conta e o espaço da casa são criados automaticamente sem confirmação de e-mail.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                E-mail
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={DEFAULT_COUPLE_EMAIL}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                Senha
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Digite sua senha"
                  className="w-full min-h-[48px] pl-4 pr-12 rounded-xl bg-[#0F172A] border border-[#2E3646] text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-200 cursor-pointer"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{error}</p>
                </div>
                {showEnableEmailHint && (
                  <a
                    href={firebaseProvidersUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 ml-6 text-emerald-400 hover:text-emerald-300 font-semibold underline"
                  >
                    <span>Abrir Firebase Console e ativar E-mail/senha</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>{loading ? 'Entrando...' : 'Entrar'}</span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-[#2E3646]" />
            <span className="px-3 text-xs text-slate-500">ou</span>
            <div className="flex-grow border-t border-[#2E3646]" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full min-h-[48px] rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-[#2E3646] text-slate-100 font-medium text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-60"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
            </svg>
            <span>Continuar com Google</span>
          </button>
        </div>

        <PWAInstallButton />
      </div>
    </div>
  );
};
