import React, { useState } from 'react';
import { Check, Copy, KeyRound, LogOut, Save, Users, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  joinWorkspaceByCode,
  renameWorkspace,
  updateUserDisplayName,
} from '../lib/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  onClose: () => void;
}

export const SettingsModal: React.FC<Props> = ({ onClose }) => {
  const { firebaseUser, userProfile, workspace, members, logout } = useWorkspace();
  const [wsName, setWsName] = useState(workspace?.name || '');
  const [myName, setMyName] = useState(userProfile?.displayName || '');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  if (!workspace || !firebaseUser) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(workspace.invite_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setFeedback('Copie manualmente o código exibido acima.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      if (wsName.trim() && wsName.trim() !== workspace.name) {
        await renameWorkspace(workspace.id, workspace.invite_code, wsName);
      }
      if (myName.trim() && myName.trim() !== userProfile?.displayName) {
        await updateUserDisplayName(firebaseUser.uid, workspace.id, myName);
      }
      setFeedback('Alterações salvas com sucesso.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao salvar alterações.');
    } finally {
      setSaving(false);
    }
  };

  const handleJoinOther = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    setJoining(true);
    try {
      await joinWorkspaceByCode(
        firebaseUser.uid,
        userProfile?.displayName || firebaseUser.displayName || 'Usuário',
        userProfile?.email || firebaseUser.email || '',
        joinCode
      );
      setJoinCode('');
      setJoinOpen(false);
      onClose();
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Não foi possível entrar com este código.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
      <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E3646] sticky top-0 bg-[#1E293B]">
          <h2 className="font-display text-lg font-bold text-slate-50">Espaço da Casa</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
            aria-label="Fechar configurações"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Invite Code Block */}
          <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Código de convite do casal</span>
              <span className="font-mono-num text-slate-300">
                {workspace.member_uids.length}/2 membros
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono-num text-2xl font-semibold tracking-[0.18em] text-emerald-400">
                {workspace.invite_code}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Vocês podem usar o mesmo login nos dois celulares ou conectar uma segunda conta usando este código (até 2 contas).
            </p>
          </div>

          {/* Members List */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
              <Users className="w-4 h-4" />
              <span>Membros conectados</span>
            </div>
            <div className="divide-y divide-[#2E3646] border-y border-[#2E3646]">
              {members.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-100">
                    {m.displayName}
                    {m.uid === firebaseUser.uid ? ' (você)' : ''}
                  </span>
                  <span className="text-xs text-slate-400">
                    {m.role === 'owner' ? 'Criador' : 'Parceiro(a)'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Edit Form */}
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="set-ws-name" className="block text-xs font-medium text-slate-300">
                Nome do espaço
              </label>
              <input
                id="set-ws-name"
                type="text"
                maxLength={80}
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="set-user-name" className="block text-xs font-medium text-slate-300">
                Seu nome exibido
              </label>
              <input
                id="set-user-name"
                type="text"
                maxLength={80}
                value={myName}
                onChange={(e) => setMyName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {feedback && <p className="text-xs text-emerald-400">{feedback}</p>}

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar alterações'}</span>
            </button>
          </form>

          {/* Optional: Join partner's workspace with invite code */}
          <div className="pt-2 border-t border-[#2E3646] space-y-3">
            {!joinOpen ? (
              <button
                type="button"
                onClick={() => setJoinOpen(true)}
                className="w-full min-h-[44px] px-4 rounded-xl border border-[#2E3646] bg-[#0F172A] hover:bg-slate-800 text-slate-300 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>Entrar em outro espaço com código</span>
              </button>
            ) : (
              <form onSubmit={handleJoinOther} className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-4 space-y-3">
                <p className="text-xs font-medium text-slate-300">Código de convite (8 caracteres)</p>
                <input
                  type="text"
                  maxLength={8}
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="EX.: A7K9M2P4"
                  className="w-full min-h-[44px] px-3 rounded-lg bg-[#1E293B] border border-[#2E3646] font-mono-num text-center tracking-[0.2em] text-sm text-slate-100 uppercase focus:outline-none focus:border-emerald-500"
                />
                {joinError && <p className="text-xs text-rose-400">{joinError}</p>}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={joining || joinCode.length < 8}
                    className="flex-1 min-h-[40px] rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    {joining ? 'Conectando...' : 'Conectar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setJoinOpen(false);
                      setJoinError(null);
                    }}
                    className="min-h-[40px] px-3 rounded-lg border border-[#2E3646] text-slate-300 text-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            <PWAInstallButton />
            <button
              type="button"
              onClick={logout}
              className="w-full min-h-[46px] rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sair da conta</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
