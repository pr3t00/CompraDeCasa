import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface Props {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<Props> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 min-h-[40px] text-xs' : 'w-full px-4 min-h-[44px] text-sm'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center justify-center gap-2 rounded-xl border border-[#2E3646] bg-[#1E293B] text-slate-200 hover:bg-[#263348] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'px-3 min-h-[40px] text-xs' : 'w-full px-4 min-h-[44px] text-sm'
          }`}
        >
          <Share className="w-4 h-4 shrink-0" />
          <span>Instalar no iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-100">Instalar no iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-slate-300 list-decimal list-inside">
                <li>
                  Toque no botão <strong className="text-slate-100">Compartilhar</strong> na barra inferior do Safari.
                </li>
                <li>
                  Role as opções e toque em <strong className="text-slate-100">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Toque em <strong className="text-slate-100">Adicionar</strong> para abrir em tela cheia.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
