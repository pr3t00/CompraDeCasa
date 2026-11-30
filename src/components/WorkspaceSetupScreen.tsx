import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Home, KeyRound, LogOut } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { createWorkspaceWithSeeds, joinWorkspaceByCode } from '../lib/firestoreService';

export const WorkspaceSetupScreen: React.FC = () => {
  const { firebaseUser, userProfile, logout } = useWorkspace();
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [workspaceName, setWorkspaceName] = useState('Nossa Casa');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!firebaseUser) return null;

  const displayName =
    userProfile?.displayName ||
    firebaseUser.displayName ||
    firebaseUser.email?.split('@')[0] ||
    'Usuário';
  const email = userProfile?.email || firebaseUser.email || '';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!workspaceName.trim()) {
      setError('Dê um nome para o espaço da casa.');
      return;
    }
    setLoading(true);
    try {
      await createWorkspaceWithSeeds(firebaseUser.uid, displayName, email, workspaceName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar o espaço da casa.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 8) {
      setError('Digite o código de convite completo de 8 caracteres.');
      return;
    }
    setLoading(true);
    try {
      await joinWorkspaceByCode(firebaseUser.uid, displayName, email, cleaned);
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Não foi possível entrar com este código.';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error?.includes('permission')) {
          msg = 'Este espaço já está completo (limite de 2 membros) ou o código é inválido.';
        }
      } catch {
        // plain error
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-lg mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold text-slate-50">
              Olá, {displayName}
            </h1>
            <p className="text-sm text-slate-400">
              Configure o espaço compartilhado do casal para sincronizar listas e preços.
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="min-h-[44px] px-3 rounded-xl border border-[#2E3646] text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        </div>

        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-6">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0F172A] border border-[#2E3646]">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError(null);
              }}
              className={`min-h-[48px] px-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                tab === 'create'
                  ? 'bg-[#1E293B] text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>Criar espaço</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('join');
                setError(null);
              }}
              className={`min-h-[48px] px-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                tab === 'join'
                  ? 'bg-[#1E293B] text-emerald-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Tenho código</span>
            </button>
          </div>

          {tab === 'create' ? (
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="ws-name" className="block text-xs font-medium text-slate-300">
                  Nome do espaço da casa
                </label>
                <input
                  id="ws-name"
                  type="text"
                  maxLength={80}
                  required
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="Ex.: Nossa Casa, Apê 402"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-slate-100 placeholder:text-slate-500 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Criaremos automaticamente os setores iniciais (Cozinha, Geladeira, Banheiro e Lavanderia) e um código de convite de 8 caracteres para a segunda pessoa entrar.
              </p>

              {error && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{loading ? 'Criando espaço...' : 'Criar espaço da casa'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="invite-code" className="block text-xs font-medium text-slate-300">
                  Código de convite (8 caracteres)
                </label>
                <input
                  id="invite-code"
                  type="text"
                  maxLength={8}
                  required
                  value={inviteCode}
                  onChange={(e) =>
                    setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="EX.: A7K9M2P4"
                  className="w-full min-h-[52px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-slate-100 placeholder:text-slate-500 font-mono-num text-lg tracking-[0.2em] text-center uppercase focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Peça o código nas Configurações do aplicativo da outra pessoa. Cada espaço aceita até 2 membros.
              </p>

              {error && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || inviteCode.length < 8}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{loading ? 'Conectando...' : 'Entrar com código de convite'}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
