import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileText,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  addItemToOpenList,
  closeShoppingList,
  createBaseProduct,
  createOpenPurchaseList,
  deletePurchaseAndItems,
  removeItemFromOpenList,
  togglePurchaseItemChecked,
  updateOpenListItemQuantity,
} from '../lib/firestoreService';
import {
  formatBRL,
  formatDateBR,
  formatQty,
  getTodayISO,
  normalizeProductName,
  parseDecimalInput,
  round3,
} from '../lib/format';
import {
  BaseProduct,
  PURCHASE_TYPES,
  Purchase,
  PurchaseItem,
  PurchaseType,
  UNITS,
  UnitType,
} from '../types';
import { SectorIcon } from './SectorIcon';

interface Props {
  selectedOpenPurchaseId: string | null;
  onSelectOpenPurchaseId: (id: string | null) => void;
  onOpenReceiptImport: (purchase: Purchase | null) => void;
}

export const ShoppingListView: React.FC<Props> = ({
  selectedOpenPurchaseId,
  onSelectOpenPurchaseId,
  onOpenReceiptImport,
}) => {
  const {
    workspace,
    sectors,
    baseProducts,
    purchases,
    purchaseItems,
    sectorsById,
    knownStores,
  } = useWorkspace();

  const openLists = useMemo(
    () => purchases.filter((p) => p.status === 'open'),
    [purchases]
  );

  const activeList = useMemo(() => {
    if (openLists.length === 0) return null;
    if (selectedOpenPurchaseId) {
      const found = openLists.find((p) => p.id === selectedOpenPurchaseId);
      if (found) return found;
    }
    return openLists[0];
  }, [openLists, selectedOpenPurchaseId]);

  const activeItems = useMemo(() => {
    if (!activeList) return [];
    return purchaseItems
      .filter((i) => i.purchase_id === activeList.id)
      .sort((a, b) => a.product_name.localeCompare(b.product_name, 'pt-BR'));
  }, [purchaseItems, activeList]);

  // Optimistic checkbox map for instant zero-latency tap feedback
  const [optimisticChecked, setOptimisticChecked] = useState<Record<string, boolean>>({});
  const [cartExpanded, setCartExpanded] = useState(true);

  // Add item search & inline create
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [inlineCreateOpen, setInlineCreateOpen] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdSectorId, setNewProdSectorId] = useState('');
  const [newProdUnit, setNewProdUnit] = useState<UnitType>('un');
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quantity editor modal
  const [editingQtyItem, setEditingQtyItem] = useState<PurchaseItem | null>(null);
  const [qtyDraft, setQtyDraft] = useState('1');

  // New List Modal
  const [newListModalOpen, setNewListModalOpen] = useState(false);
  const [newListType, setNewListType] = useState<PurchaseType>('Compra Grande');
  const [newListStore, setNewListStore] = useState('');

  // Close Purchase Modal
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeDate, setCloseDate] = useState(getTodayISO());
  const [closeStore, setCloseStore] = useState('');
  const [closeType, setCloseType] = useState<PurchaseType>('Compra Grande');
  const [closeTotalRaw, setCloseTotalRaw] = useState('');
  const [closing, setClosing] = useState(false);

  // Post-close prompt to import receipt immediately
  const [justClosedPurchase, setJustClosedPurchase] = useState<Purchase | null>(null);

  const isItemChecked = (item: PurchaseItem): boolean => {
    if (item.id in optimisticChecked) return optimisticChecked[item.id];
    return item.is_checked;
  };

  const { pendingBySector, checkedItems } = useMemo(() => {
    const unchecked: PurchaseItem[] = [];
    const checked: PurchaseItem[] = [];
    activeItems.forEach((it) => {
      if (isItemChecked(it)) checked.push(it);
      else unchecked.push(it);
    });

    const grouped = new Map<string, PurchaseItem[]>();
    unchecked.forEach((it) => {
      const arr = grouped.get(it.sector_id) ?? [];
      arr.push(it);
      grouped.set(it.sector_id, arr);
    });

    const orderedGroups: { sectorId: string; sectorName: string; icon: string; items: PurchaseItem[] }[] = [];
    sectors.forEach((sec) => {
      const items = grouped.get(sec.id);
      if (items && items.length > 0) {
        orderedGroups.push({
          sectorId: sec.id,
          sectorName: sec.name,
          icon: sec.icon,
          items,
        });
        grouped.delete(sec.id);
      }
    });
    // Fallback for any orphaned sector
    grouped.forEach((items, secId) => {
      orderedGroups.push({
        sectorId: secId,
        sectorName: items[0]?.sector_name || 'Outros',
        icon: 'package',
        items,
      });
    });

    return { pendingBySector: orderedGroups, checkedItems: checked };
  }, [activeItems, sectors, optimisticChecked]);

  const activeProductIds = useMemo(
    () => new Set(activeItems.map((i) => i.base_product_id)),
    [activeItems]
  );

  const autocompleteMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseProducts.slice(0, 8);
    return baseProducts
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 10);
  }, [baseProducts, searchQuery]);

  const exactMatchExists = useMemo(() => {
    const norm = normalizeProductName(searchQuery);
    if (!norm) return true;
    return baseProducts.some((p) => p.normalized_name === norm);
  }, [baseProducts, searchQuery]);

  if (!workspace) return null;

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const id = await createOpenPurchaseList(workspace.id, newListType, newListStore);
      onSelectOpenPurchaseId(id);
      setNewListModalOpen(false);
      setNewListStore('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar lista.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddExistingProduct = async (product: BaseProduct) => {
    if (!activeList) return;
    setErrorMsg(null);
    const sector = sectorsById[product.sector_id] || sectors[0];
    if (!sector) {
      setErrorMsg('Crie um setor primeiro na aba Catálogo.');
      return;
    }

    // If product is already on the list, increment its quantity instead of duplicating
    const existingItem = activeItems.find((i) => i.base_product_id === product.id);
    setSearchQuery('');
    setDropdownOpen(false);

    try {
      if (existingItem) {
        const nextQty = round3(existingItem.quantity + 1);
        await updateOpenListItemQuantity(workspace.id, existingItem.id, nextQty);
        if (existingItem.is_checked) {
          await togglePurchaseItemChecked(workspace.id, existingItem.id, false);
        }
      } else {
        await addItemToOpenList(workspace.id, activeList, product, sector, 1, activeItems.length);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao adicionar item.');
    }
  };

  const openInlineCreate = () => {
    setNewProdName(searchQuery.trim());
    setNewProdSectorId(sectors[0]?.id || '');
    setNewProdUnit('un');
    setInlineCreateOpen(true);
    setDropdownOpen(false);
  };

  const handleCreateAndAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !newProdSectorId) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const created = await createBaseProduct(
        workspace.id,
        { name: newProdName, sector_id: newProdSectorId, default_unit: newProdUnit },
        baseProducts
      );
      const sector = sectorsById[newProdSectorId] || sectors[0];
      await addItemToOpenList(workspace.id, activeList, created, sector, 1, activeItems.length);
      setInlineCreateOpen(false);
      setSearchQuery('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar produto.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleItem = async (item: PurchaseItem) => {
    const next = !isItemChecked(item);
    setOptimisticChecked((prev) => ({ ...prev, [item.id]: next }));
    try {
      await togglePurchaseItemChecked(workspace.id, item.id, next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar item.');
    } finally {
      setOptimisticChecked((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
    }
  };

  const handleSaveQty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQtyItem) return;
    const parsed = parseDecimalInput(qtyDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setErrorMsg('Informe uma quantidade maior que zero.');
      return;
    }
    try {
      await updateOpenListItemQuantity(workspace.id, editingQtyItem.id, parsed);
      setEditingQtyItem(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao alterar quantidade.');
    }
  };

  const handleRemoveItem = async (item: PurchaseItem) => {
    if (!activeList) return;
    try {
      await removeItemFromOpenList(workspace.id, activeList.id, item.id, activeItems.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover item.');
    }
  };

  const openClosePurchaseModal = () => {
    if (!activeList) return;
    setCloseDate(activeList.date || getTodayISO());
    setCloseStore(activeList.store_name || '');
    setCloseType(activeList.purchase_type);
    setCloseTotalRaw('');
    setErrorMsg(null);
    setCloseModalOpen(true);
  };

  const handleFinalizePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList) return;
    const parsedTotal = parseDecimalInput(closeTotalRaw);
    if (!closeStore.trim()) {
      setErrorMsg('Informe o nome do mercado.');
      return;
    }
    if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
      setErrorMsg('Informe o valor total pago no cupom (ex.: 245,90).');
      return;
    }

    setClosing(true);
    setErrorMsg(null);
    try {
      await closeShoppingList(workspace.id, activeList.id, activeItems, {
        date: closeDate,
        store_name: closeStore,
        purchase_type: closeType,
        total_paid: parsedTotal,
      });
      const updatedSnapshot: Purchase = {
        ...activeList,
        date: closeDate,
        month: closeDate.slice(0, 7),
        store_name: closeStore.trim(),
        purchase_type: closeType,
        status: 'closed_pending_prices',
        total_paid: parsedTotal,
        items_count: activeItems.length,
      };
      setCloseModalOpen(false);
      setJustClosedPurchase(updatedSnapshot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao finalizar compra.');
    } finally {
      setClosing(false);
    }
  };

  const handleDeleteOpenList = async () => {
    if (!activeList) return;
    try {
      await deletePurchaseAndItems(workspace.id, activeList.id, activeItems);
      onSelectOpenPurchaseId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir lista.');
    }
  };

  const totalCount = activeItems.length;
  const checkedCount = checkedItems.length;
  const remainingCount = totalCount - checkedCount;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-50">Lista de Compras</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {activeList
              ? `${activeList.purchase_type}${activeList.store_name ? ` · ${activeList.store_name}` : ''} · ${remainingCount} restante${remainingCount === 1 ? '' : 's'}`
              : 'Crie uma lista para o mercado ou lance uma nota direto'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onOpenReceiptImport(null)}
            className="min-h-[46px] px-4 rounded-xl border border-[#2E3646] bg-[#1E293B] hover:bg-[#263348] text-slate-100 text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-emerald-400" />
            <span>Lançar nota direto</span>
          </button>
          <button
            type="button"
            onClick={() => setNewListModalOpen(true)}
            className="min-h-[46px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova lista</span>
          </button>
        </div>
      </div>

      {/* Post-close CTA Banner */}
      {justClosedPurchase && (
        <div className="rounded-2xl bg-[#1E293B] border border-amber-500/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-300">
              Compra fechada — aguardando nota fiscal
            </p>
            <p className="text-xs text-slate-300">
              {justClosedPurchase.store_name} · {formatDateBR(justClosedPurchase.date)} · Total pago{' '}
              <span className="font-mono-num font-semibold text-slate-100">
                {formatBRL(justClosedPurchase.total_paid)}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const target = justClosedPurchase;
                setJustClosedPurchase(null);
                onOpenReceiptImport(target);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs sm:text-sm whitespace-nowrap cursor-pointer"
            >
              Importar nota agora
            </button>
            <button
              type="button"
              onClick={() => setJustClosedPurchase(null)}
              className="min-h-[44px] px-3 rounded-xl border border-[#2E3646] text-slate-300 hover:text-slate-100 text-xs sm:text-sm cursor-pointer"
            >
              Depois
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-sm text-rose-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-300 hover:text-rose-100 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Multiple open lists selector */}
      {openLists.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {openLists.map((list) => {
            const isActive = activeList?.id === list.id;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => onSelectOpenPurchaseId(list.id)}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                    : 'bg-[#1E293B] border-[#2E3646] text-slate-300 hover:bg-[#263348]'
                }`}
              >
                {list.purchase_type}
                {list.store_name ? ` · ${list.store_name}` : ''}
              </button>
            );
          })}
        </div>
      )}

      {/* EMPTY STATE: No Open Lists */}
      {!activeList ? (
        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-8 sm:p-12 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-emerald-400 mx-auto">
            <ShoppingCart className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-display text-lg font-bold text-slate-100">
              Nenhuma lista aberta no momento
            </h2>
            <p className="text-sm text-slate-400">
              Inicie uma lista para ir marcando juntos no supermercado, ou lance uma nota fiscal direto para alimentar seu histórico de preços.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setNewListModalOpen(true)}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Criar lista de compras</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenReceiptImport(null)}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl border border-[#2E3646] bg-[#0F172A] hover:bg-slate-800 text-slate-100 font-medium text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4 text-emerald-400" />
              <span>Lançar nota fiscal direto</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Quick Autocomplete Add Bar */}
          <div className="relative">
            <div className="relative">
              <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                placeholder="Adicionar produto à lista (busque ou digite um novo)..."
                className="w-full min-h-[52px] pl-12 pr-12 rounded-2xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDropdownOpen(false);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-100 cursor-pointer"
                  aria-label="Limpar busca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setDropdownOpen(false)}
                />
                <div className="absolute left-0 right-0 mt-2 z-30 rounded-2xl bg-[#1E293B] border border-[#2E3646] shadow-2xl overflow-hidden max-h-80 overflow-y-auto divide-y divide-[#2E3646]">
                  {autocompleteMatches.map((prod) => {
                    const sec = sectorsById[prod.sector_id];
                    const alreadyIn = activeProductIds.has(prod.id);
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => handleAddExistingProduct(prod)}
                        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#263348] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-100 truncate">{prod.name}</p>
                          <p className="text-xs text-slate-400">
                            {sec?.name || 'Setor'} · {prod.default_unit}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-emerald-400 whitespace-nowrap shrink-0">
                          {alreadyIn ? '+1 na lista' : 'Adicionar'}
                        </span>
                      </button>
                    );
                  })}

                  {searchQuery.trim() && !exactMatchExists && (
                    <button
                      type="button"
                      onClick={openInlineCreate}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 transition-colors cursor-pointer"
                    >
                      <Plus className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">
                          Criar "{searchQuery.trim()}" e adicionar
                        </p>
                        <p className="text-xs text-emerald-400/80">
                          Escolher setor e unidade agora
                        </p>
                      </div>
                    </button>
                  )}

                  {autocompleteMatches.length === 0 && !searchQuery.trim() && (
                    <div className="p-4 text-xs text-slate-400 text-center">
                      Digite o nome de um produto para cadastrar o primeiro item da casa.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Progress bar + Action Bar */}
          {totalCount > 0 && (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Progresso no mercado</span>
                  <span className="font-mono-num text-emerald-400 font-semibold">
                    {checkedCount}/{totalCount} no carrinho
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#0F172A] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-transform duration-200 origin-left"
                    style={{
                      transform: `scaleX(${totalCount > 0 ? checkedCount / totalCount : 0})`,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={openClosePurchaseModal}
                  className="flex-1 sm:flex-initial min-h-[48px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>Finalizar compra</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteOpenList}
                  title="Excluir esta lista"
                  aria-label="Excluir lista aberta"
                  className="min-w-[48px] min-h-[48px] rounded-xl border border-[#2E3646] text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Empty items inside active list */}
          {totalCount === 0 && (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-200">Sua lista está vazia.</p>
              <p className="text-xs text-slate-400">
                Use a barra de busca acima para adicionar itens do catálogo ou criar novos produtos na hora.
              </p>
              <button
                type="button"
                onClick={handleDeleteOpenList}
                className="text-xs text-rose-400 hover:text-rose-300 underline pt-2 cursor-pointer"
              >
                Excluir esta lista vazia
              </button>
            </div>
          )}

          {/* PENDING ITEMS GROUPED BY SECTOR */}
          {pendingBySector.length > 0 && (
            <div className="space-y-4">
              {pendingBySector.map((group) => (
                <section
                  key={group.sectorId}
                  className="rounded-2xl bg-[#1E293B] border border-[#2E3646] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[#2E3646] flex items-center justify-between bg-[#162032]">
                    <div className="flex items-center gap-2.5 text-slate-200">
                      <SectorIcon icon={group.icon} className="w-4 h-4 text-emerald-400" />
                      <h2 className="font-display text-sm font-bold">{group.sectorName}</h2>
                    </div>
                    <span className="font-mono-num text-xs text-slate-400">
                      {group.items.length} {group.items.length === 1 ? 'item' : 'itens'}
                    </span>
                  </div>

                  <div className="divide-y divide-[#2E3646]">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex items-stretch">
                        {/* FULL ROW LARGE TOUCH TARGET */}
                        <button
                          type="button"
                          onClick={() => handleToggleItem(item)}
                          className="flex-1 min-h-[60px] px-4 py-3 flex items-center gap-3.5 text-left hover:bg-[#263348]/70 active:bg-emerald-500/10 transition-colors cursor-pointer"
                        >
                          <span className="w-6 h-6 rounded-lg border-2 border-slate-500 flex items-center justify-center shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-base font-medium text-slate-100 leading-snug">
                              {item.product_name}
                            </p>
                          </div>
                        </button>

                        {/* Qty button + Delete */}
                        <div className="flex items-center pr-2 gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingQtyItem(item);
                              setQtyDraft(String(item.quantity).replace('.', ','));
                            }}
                            className="min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] hover:border-emerald-500/50 font-mono-num text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
                          >
                            {formatQty(item.quantity, item.default_unit)}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item)}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            aria-label={`Remover ${item.product_name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* ALL CHECKED MESSAGE */}
          {totalCount > 0 && remainingCount === 0 && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-emerald-300">
                  Tudo no carrinho!
                </p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Toque em Finalizar compra no caixa para registrar o mercado e o valor pago.
                </p>
              </div>
              <button
                type="button"
                onClick={openClosePurchaseModal}
                className="min-h-[46px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm whitespace-nowrap shrink-0 cursor-pointer"
              >
                Finalizar compra
              </button>
            </div>
          )}

          {/* COLLAPSIBLE "NO CARRINHO" SECTION */}
          {checkedItems.length > 0 && (
            <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] overflow-hidden">
              <button
                type="button"
                onClick={() => setCartExpanded((v) => !v)}
                className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between text-left hover:bg-[#263348]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span className="font-display text-sm font-bold text-emerald-400">
                    No Carrinho ({checkedItems.length})
                  </span>
                </div>
                {cartExpanded ? (
                  <ChevronUp className="w-5 h-5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-slate-400" />
                )}
              </button>

              {cartExpanded && (
                <div className="divide-y divide-[#2E3646] border-t border-[#2E3646]">
                  {checkedItems.map((item) => (
                    <div key={item.id} className="flex items-stretch">
                      <button
                        type="button"
                        onClick={() => handleToggleItem(item)}
                        className="flex-1 min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-left hover:bg-[#263348]/40 transition-colors cursor-pointer"
                      >
                        <span className="w-6 h-6 rounded-lg bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0">
                          <Check className="w-4 h-4 stroke-[3]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-400 line-through">
                            {item.product_name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.sector_name} · {formatQty(item.quantity, item.default_unit)}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center pr-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item)}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label={`Remover ${item.product_name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* MODAL: NEW SHOPPING LIST */}
      {newListModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-50">Nova lista de compras</h2>
              <button
                type="button"
                onClick={() => setNewListModalOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateList} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">Tipo de compra</label>
                <div className="grid grid-cols-2 gap-2">
                  {PURCHASE_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewListType(t)}
                      className={`min-h-[46px] px-3 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                        newListType === t
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                          : 'bg-[#0F172A] border-[#2E3646] text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Mercado (opcional — pode definir ao fechar)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={newListStore}
                  onChange={(e) => setNewListStore(e.target.value)}
                  placeholder="Ex.: Assaí, Sacolão, Açougue"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
                {knownStores.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {knownStores.slice(0, 5).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setNewListStore(st)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] border border-[#2E3646] hover:border-emerald-500/50 text-xs text-slate-300 cursor-pointer"
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {busyAction ? 'Criando...' : 'Abrir lista'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: INLINE CREATE BASE PRODUCT */}
      {inlineCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-50">
                Novo produto no catálogo
              </h2>
              <button
                type="button"
                onClick={() => setInlineCreateOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAndAddProduct} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Nome do produto base</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Setor</label>
                  <select
                    value={newProdSectorId}
                    onChange={(e) => setNewProdSectorId(e.target.value)}
                    required
                    className="w-full min-h-[48px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {sectors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Unidade</label>
                  <select
                    value={newProdUnit}
                    onChange={(e) => setNewProdUnit(e.target.value as UnitType)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {busyAction ? 'Adicionando...' : 'Criar e adicionar à lista'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT QUANTITY */}
      {editingQtyItem && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-sm rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-50 truncate">
                  {editingQtyItem.product_name}
                </h2>
                <p className="text-xs text-slate-400">Quantidade ({editingQtyItem.default_unit})</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingQtyItem(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQty} className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const cur = parseDecimalInput(qtyDraft) || 1;
                    const step = editingQtyItem.default_unit === 'kg' ? 0.5 : 1;
                    const next = Math.max(step, round3(cur - step));
                    setQtyDraft(String(next).replace('.', ','));
                  }}
                  className="min-w-[52px] min-h-[52px] rounded-xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="w-5 h-5" />
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  value={qtyDraft}
                  onChange={(e) => setQtyDraft(e.target.value)}
                  className="flex-1 min-h-[52px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] font-mono-num text-center text-lg font-semibold text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cur = parseDecimalInput(qtyDraft) || 0;
                    const step = editingQtyItem.default_unit === 'kg' ? 0.5 : 1;
                    const next = round3(cur + step);
                    setQtyDraft(String(next).replace('.', ','));
                  }}
                  className="min-w-[52px] min-h-[52px] rounded-xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                Atualizar quantidade
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FINALIZAR COMPRA */}
      {closeModalOpen && activeList && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-50">Finalizar compra</h2>
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFinalizePurchase} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Data</label>
                  <input
                    type="date"
                    required
                    value={closeDate}
                    onChange={(e) => setCloseDate(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Tipo</label>
                  <select
                    value={closeType}
                    onChange={(e) => setCloseType(e.target.value as PurchaseType)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {PURCHASE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Nome do mercado</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={closeStore}
                  onChange={(e) => setCloseStore(e.target.value)}
                  placeholder="Ex.: Assaí, Atacadão, Açougue Central"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                {knownStores.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {knownStores.slice(0, 6).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setCloseStore(st)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] border border-[#2E3646] hover:border-emerald-500/50 text-xs text-slate-300 cursor-pointer"
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Total pago no cupom (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={closeTotalRaw}
                  onChange={(e) => setCloseTotalRaw(e.target.value)}
                  placeholder="Ex.: 384,50"
                  className="w-full min-h-[52px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] font-mono-num text-lg font-semibold text-emerald-400 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-xs text-slate-400">
                A lista será fechada como pendente de preços. Em seguida você poderá colar o texto da nota fiscal extraído pelo Gemini.
              </p>

              <button
                type="submit"
                disabled={closing}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {closing ? 'Fechando compra...' : 'Confirmar fechamento'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
