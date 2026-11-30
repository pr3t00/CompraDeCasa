import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  History,
  Settings,
  ShoppingBasket,
  ShoppingCart,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { CatalogView } from './components/CatalogView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HistoryView } from './components/HistoryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReceiptImportModal } from './components/ReceiptImportModal';
import { ReportsView } from './components/ReportsView';
import { SettingsModal } from './components/SettingsModal';
import { ShoppingListView } from './components/ShoppingListView';
import { WorkspaceSetupScreen } from './components/WorkspaceSetupScreen';
import { useWorkspace, WorkspaceProvider } from './context/WorkspaceContext';
import { NavTab, Purchase } from './types';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'lista', label: 'Lista', icon: ShoppingCart },
  { id: 'historico', label: 'Histórico', icon: History },
  { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { id: 'catalogo', label: 'Catálogo', icon: BookOpen },
];

const LoadingSkeleton: React.FC = () => (
  <div className="min-h-screen bg-[#0F172A] text-slate-100 flex items-center justify-center p-6">
    <div className="w-full max-w-md space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#1E293B] border border-[#2E3646] animate-pulse" />
        <div className="h-6 w-40 rounded-lg bg-[#1E293B] animate-pulse" />
      </div>
      <div className="space-y-3">
        <div className="h-14 rounded-2xl bg-[#1E293B] border border-[#2E3646] animate-pulse" />
        <div className="h-28 rounded-2xl bg-[#1E293B] border border-[#2E3646] animate-pulse" />
        <div className="h-28 rounded-2xl bg-[#1E293B] border border-[#2E3646] animate-pulse" />
      </div>
    </div>
  </div>
);

const AppShell: React.FC = () => {
  const {
    firebaseUser,
    authReady,
    userProfile,
    profileLoading,
    workspace,
    dataLoading,
    purchases,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<NavTab>('lista');
  const [selectedOpenPurchaseId, setSelectedOpenPurchaseId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Receipt import modal state: undefined = closed, null = Fluxo C direct receipt, Purchase = Fluxo B reconcile
  const [receiptTarget, setReceiptTarget] = useState<Purchase | null | undefined>(undefined);

  if (!authReady || profileLoading) {
    return <LoadingSkeleton />;
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (!userProfile?.workspace_id) {
    return <WorkspaceSetupScreen />;
  }

  if (dataLoading && !workspace) {
    return <LoadingSkeleton />;
  }

  const pendingReceiptsCount = purchases.filter(
    (p) => p.status === 'closed_pending_prices'
  ).length;

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col md:flex-row">
      {/* DESKTOP FIXED SIDEBAR */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:fixed md:inset-y-0 bg-[#162032] border-r border-[#2E3646] z-30">
        <div className="px-6 py-5 border-b border-[#2E3646]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-emerald-400 shrink-0">
              <ShoppingBasket className="w-5 h-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
              Despensa a Dois
            </span>
          </div>
          {workspace && (
            <p className="text-xs text-slate-400 mt-2 truncate">
              {workspace.name} · {workspace.member_uids.length}/2 membros
            </p>
          )}
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[48px] px-4 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'text-slate-300 hover:bg-[#1E293B] hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'historico' && pendingReceiptsCount > 0 && (
                  <span className="font-mono-num text-xs font-bold text-amber-400">
                    {pendingReceiptsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#2E3646] space-y-2.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-full min-h-[46px] px-4 rounded-xl border border-[#2E3646] bg-[#1E293B] hover:bg-[#263348] text-slate-200 text-sm font-medium flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 truncate">
              <Settings className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="truncate">Espaço & Convite</span>
            </span>
          </button>
        </div>
      </aside>

      {/* MOBILE COMPACT TOP BAR (52px) */}
      <header className="md:hidden sticky top-0 z-30 h-13 px-4 bg-[#0F172A]/95 backdrop-blur-md border-b border-[#2E3646] flex items-center justify-between gap-3 pt-safe">
        <span className="font-display text-base font-bold text-slate-50 truncate">
          Despensa a Dois
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-slate-50 hover:bg-[#1E293B] cursor-pointer"
            aria-label="Configurações e código de convite"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* MAIN CONTENT VIEWPORT */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {activeTab === 'lista' && (
            <ShoppingListView
              selectedOpenPurchaseId={selectedOpenPurchaseId}
              onSelectOpenPurchaseId={setSelectedOpenPurchaseId}
              onOpenReceiptImport={(target) => setReceiptTarget(target)}
            />
          )}

          {activeTab === 'historico' && (
            <HistoryView
              onOpenReceiptImport={(target) => setReceiptTarget(target)}
              onClonedToNewList={(newPurchaseId) => {
                setSelectedOpenPurchaseId(newPurchaseId);
                setActiveTab('lista');
              }}
            />
          )}

          {activeTab === 'relatorios' && <ReportsView />}

          {activeTab === 'catalogo' && <CatalogView />}
        </div>
      </main>

      {/* MOBILE FIXED BOTTOM TAB BAR (4 tabs, generous touch area) */}
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#162032]/95 backdrop-blur-md border-t border-[#2E3646] pb-safe"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
                  isActive ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium leading-none">{item.label}</span>
                {item.id === 'historico' && pendingReceiptsCount > 0 && (
                  <span className="absolute top-1.5 right-4 font-mono-num text-[10px] font-bold text-amber-400">
                    {pendingReceiptsCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* GLOBAL MODALS & OFFLINE BANNER */}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}

      {receiptTarget !== undefined && (
        <ReceiptImportModal
          purchase={receiptTarget}
          onClose={() => setReceiptTarget(undefined)}
          onCompleted={() => {
            setReceiptTarget(undefined);
            setActiveTab('historico');
          }}
        />
      )}

      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <AppShell />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
