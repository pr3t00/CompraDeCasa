import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  CopyPlus,
  FileText,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { clonePurchaseToNewList, deletePurchaseAndItems } from '../lib/firestoreService';
import { formatBRL, formatDateBR, formatMonthShort, formatQty, round2 } from '../lib/format';
import { PURCHASE_TYPES, Purchase, PurchaseType } from '../types';

interface Props {
  onOpenReceiptImport: (purchase: Purchase | null) => void;
  onClonedToNewList: (newPurchaseId: string) => void;
}

export const HistoryView: React.FC<Props> = ({ onOpenReceiptImport, onClonedToNewList }) => {
  const {
    workspace,
    purchases,
    purchaseItems,
    productsById,
    sectorsById,
    knownStores,
  } = useWorkspace();

  const [typeFilter, setTypeFilter] = useState<'all' | PurchaseType>('all');
  const [storeFilter, setStoreFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const historyPurchases = useMemo(
    () => purchases.filter((p) => p.status !== 'open'),
    [purchases]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    historyPurchases.forEach((p) => set.add(p.month));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [historyPurchases]);

  const filteredPurchases = useMemo(() => {
    return historyPurchases.filter((p) => {
      if (typeFilter !== 'all' && p.purchase_type !== typeFilter) return false;
      if (storeFilter !== 'all' && p.store_name !== storeFilter) return false;
      if (monthFilter !== 'all' && p.month !== monthFilter) return false;
      return true;
    });
  }, [historyPurchases, typeFilter, storeFilter, monthFilter]);

  const selectedPurchase = useMemo(
    () => historyPurchases.find((p) => p.id === selectedPurchaseId) || null,
    [historyPurchases, selectedPurchaseId]
  );

  const selectedItems = useMemo(() => {
    if (!selectedPurchase) return [];
    return purchaseItems
      .filter((i) => i.purchase_id === selectedPurchase.id)
      .sort((a, b) => a.sector_name.localeCompare(b.sector_name, 'pt-BR') || a.product_name.localeCompare(b.product_name, 'pt-BR'));
  }, [purchaseItems, selectedPurchase]);

  if (!workspace) return null;

  const handleGenerateNextList = async (purchase: Purchase) => {
    setCloning(true);
    setErrorMsg(null);
    try {
      const items = purchaseItems.filter((i) => i.purchase_id === purchase.id);
      const newId = await clonePurchaseToNewList(
        workspace.id,
        purchase,
        items,
        productsById,
        sectorsById
      );
      setSelectedPurchaseId(null);
      onClonedToNewList(newId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar próxima lista.');
    } finally {
      setCloning(false);
    }
  };

  const handleDeletePurchase = async (purchase: Purchase) => {
    try {
      const items = purchaseItems.filter((i) => i.purchase_id === purchase.id);
      await deletePurchaseAndItems(workspace.id, purchase.id, items);
      setConfirmDeleteId(null);
      if (selectedPurchaseId === purchase.id) setSelectedPurchaseId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir compra.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-50">Histórico de Compras</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {historyPurchases.filter((p) => p.status === 'closed_pending_prices').length} pendente(s) ·{' '}
            {historyPurchases.filter((p) => p.status === 'completed').length} concluída(s)
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenReceiptImport(null)}
          className="min-h-[48px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileText className="w-4 h-4" />
          <span>Lançar nota direto</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | PurchaseType)}
          aria-label="Filtrar por tipo de compra"
          className="min-h-[46px] px-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
        >
          <option value="all">Todos os tipos</option>
          {PURCHASE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={storeFilter}
          onChange={(e) => setStoreFilter(e.target.value)}
          aria-label="Filtrar por mercado"
          className="min-h-[46px] px-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
        >
          <option value="all">Todos os mercados</option>
          {knownStores.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          aria-label="Filtrar por mês"
          className="min-h-[46px] px-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
        >
          <option value="all">Todos os meses</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {formatMonthShort(m)}
            </option>
          ))}
        </select>
      </div>

      {/* Purchase List */}
      {filteredPurchases.length === 0 ? (
        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-10 text-center space-y-3">
          <Receipt className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-slate-300 font-medium">
            {historyPurchases.length === 0
              ? 'Nenhuma compra registrada ainda.'
              : 'Nenhuma compra encontrada com os filtros selecionados.'}
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Finalize uma lista de compras ou use "Lançar nota direto" para começar seu histórico de preços.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] divide-y divide-[#2E3646] overflow-hidden">
          {filteredPurchases.map((p) => {
            const isPending = p.status === 'closed_pending_prices';
            const diff = round2((p.items_total || 0) - (p.total_paid || 0));
            const discountAmount = round2(p.total_discount || 0);
            return (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 hover:bg-[#263348]/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setSelectedPurchaseId(p.id)}
                  className="flex-1 min-h-[72px] px-4 py-3.5 flex items-center justify-between gap-4 text-left cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      {isPending ? (
                        <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      <span className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                        {p.store_name || 'Mercado não informado'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {formatDateBR(p.date)} · {p.purchase_type} · {p.items_count}{' '}
                      {p.items_count === 1 ? 'item' : 'itens'}
                      {isPending && (
                        <span className="text-amber-400 font-medium"> · Aguardando nota</span>
                      )}
                      {!isPending && discountAmount > 0 && (
                        <span className="text-emerald-400 font-mono-num">
                          {' '}
                          · Desc. -{formatBRL(discountAmount)}
                        </span>
                      )}
                      {!isPending && Math.abs(diff) >= 0.01 && (
                        <span className="text-amber-400 font-mono-num">
                          {' '}
                          · Dif. {formatBRL(Math.abs(diff))}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-num text-sm sm:text-base font-semibold text-slate-100">
                      {formatBRL(p.total_paid)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </div>
                </button>

                {isPending && (
                  <div className="pr-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenReceiptImport(p)}
                      className="min-h-[42px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Conciliar
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* DETAIL MODAL / DRAWER */}
      {selectedPurchase && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-2xl rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[#2E3646] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-slate-50 truncate">
                  {selectedPurchase.store_name}
                </h2>
                <p className="text-xs text-slate-400">
                  {formatDateBR(selectedPurchase.date)} · {selectedPurchase.purchase_type} ·{' '}
                  {selectedPurchase.status === 'completed'
                    ? 'Concluída'
                    : 'Pendente de conciliação'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedPurchaseId(null);
                  setConfirmDeleteId(null);
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Summary Metrics Strip */}
            <div className="px-6 py-3.5 bg-[#162032] border-b border-[#2E3646] grid grid-cols-2 sm:grid-cols-4 gap-4 shrink-0">
              <div>
                <p className="text-[11px] text-slate-400">Total pago</p>
                <p className="font-mono-num text-base font-bold text-slate-50">
                  {formatBRL(selectedPurchase.total_paid)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Soma dos itens</p>
                <p className="font-mono-num text-base font-semibold text-slate-200">
                  {selectedPurchase.status === 'completed'
                    ? formatBRL(selectedPurchase.items_total)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Descontos</p>
                {selectedPurchase.status === 'completed' ? (
                  (() => {
                    const savedDiscount = round2(selectedPurchase.total_discount || 0);
                    const inferredDiscount =
                      savedDiscount > 0
                        ? savedDiscount
                        : selectedPurchase.items_total > selectedPurchase.total_paid
                        ? round2(selectedPurchase.items_total - selectedPurchase.total_paid)
                        : 0;
                    return (
                      <p
                        className={`font-mono-num text-base font-semibold ${
                          inferredDiscount > 0 ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {inferredDiscount > 0 ? `-${formatBRL(inferredDiscount)}` : 'R$ 0,00'}
                      </p>
                    );
                  })()
                ) : (
                  <p className="text-sm text-slate-500">—</p>
                )}
              </div>
              <div>
                <p className="text-[11px] text-slate-400">Diferença</p>
                {selectedPurchase.status === 'completed' ? (
                  (() => {
                    const d = round2(selectedPurchase.items_total - selectedPurchase.total_paid);
                    const ok = Math.abs(d) < 0.01;
                    return (
                      <p
                        className={`font-mono-num text-base font-semibold ${
                          ok ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {ok ? 'R$ 0,00' : formatBRL(d)}
                      </p>
                    );
                  })()
                ) : (
                  <p className="text-sm text-amber-400 font-medium">Pendente</p>
                )}
              </div>
            </div>

            {/* Items List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#2E3646]">
              {selectedItems.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Nenhum item registrado nesta compra.
                </div>
              ) : (
                selectedItems.map((item) => (
                  <div
                    key={item.id}
                    className="px-6 py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 truncate">
                        {item.product_name}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {item.sector_name} · {formatQty(item.quantity, item.default_unit)}
                        {selectedPurchase.status === 'completed' && item.unit_price > 0
                          ? ` × ${formatBRL(item.unit_price)}`
                          : ''}
                        {selectedPurchase.status === 'completed' && (item.discount || 0) > 0 && (
                          <span className="text-emerald-400 font-mono-num">
                            {' '}
                            · Desc. -{formatBRL(item.discount || 0)}
                          </span>
                        )}
                      </p>
                      {item.receipt_description && (
                        <p className="font-mono-num text-[11px] text-slate-500 truncate mt-0.5">
                          {item.receipt_description}
                        </p>
                      )}
                    </div>
                    <div className="font-mono-num text-sm font-semibold text-slate-100 shrink-0">
                      {selectedPurchase.status === 'completed'
                        ? formatBRL(item.total_price)
                        : '—'}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="px-6 py-4 border-t border-[#2E3646] bg-[#1E293B] space-y-3 shrink-0">
              {confirmDeleteId === selectedPurchase.id ? (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-center justify-between gap-3">
                  <span className="text-xs text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    Excluir esta compra e todos os seus itens?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDeletePurchase(selectedPurchase)}
                      className="min-h-[38px] px-3 rounded-lg bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Excluir
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[38px] px-3 rounded-lg border border-[#2E3646] text-slate-300 text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                    {selectedPurchase.status === 'closed_pending_prices' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedPurchase;
                          setSelectedPurchaseId(null);
                          onOpenReceiptImport(target);
                        }}
                        className="flex-1 min-h-[46px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        <span>Reabrir conciliação</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={cloning || selectedItems.length === 0}
                        onClick={() => handleGenerateNextList(selectedPurchase)}
                        className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CopyPlus className="w-4 h-4" />
                        <span>{cloning ? 'Gerando lista...' : 'Gerar Próxima Lista'}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedPurchase.id)}
                    className="min-h-[46px] px-4 rounded-xl border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Excluir</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
