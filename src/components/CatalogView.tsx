import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Edit2,
  Link2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  createBaseProduct,
  createSector,
  deleteBaseProduct,
  deleteProductAlias,
  deleteSector,
  reorderSectors,
  updateBaseProductWithPropagation,
  updateProductAlias,
  updateSectorWithPropagation,
} from '../lib/firestoreService';
import { BaseProduct, Sector, UNITS, UnitType } from '../types';
import { SECTOR_ICON_OPTIONS, SectorIcon } from './SectorIcon';

type CatalogTab = 'produtos' | 'setores' | 'apelidos';

export const CatalogView: React.FC = () => {
  const {
    workspace,
    sectors,
    baseProducts,
    productAliases,
    purchaseItems,
    sectorsById,
    productsById,
  } = useWorkspace();

  const [tab, setTab] = useState<CatalogTab>('produtos');
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<BaseProduct | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodSectorId, setProdSectorId] = useState('');
  const [prodUnit, setProdUnit] = useState<UnitType>('un');
  const [savingProd, setSavingProd] = useState(false);

  // Sector modal state
  const [sectorModalOpen, setSectorModalOpen] = useState(false);
  const [editingSector, setEditingSector] = useState<Sector | null>(null);
  const [secName, setSecName] = useState('');
  const [secIcon, setSecIcon] = useState('package');
  const [savingSec, setSavingSec] = useState(false);

  // Alias inline edit state
  const [editingAliasId, setEditingAliasId] = useState<string | null>(null);
  const [aliasProductId, setAliasProductId] = useState<string>('');

  const productCountBySector = useMemo(() => {
    const map: Record<string, number> = {};
    baseProducts.forEach((p) => {
      map[p.sector_id] = (map[p.sector_id] || 0) + 1;
    });
    return map;
  }, [baseProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseProducts.filter((p) => {
      if (sectorFilter !== 'all' && p.sector_id !== sectorFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [baseProducts, sectorFilter, search]);

  const filteredAliases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return productAliases.filter((a) => {
      if (!q) return true;
      const prodNameStr = productsById[a.base_product_id]?.name.toLowerCase() || '';
      return a.receipt_text.toLowerCase().includes(q) || prodNameStr.includes(q);
    });
  }, [productAliases, productsById, search]);

  if (!workspace) return null;

  const flash = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setSuccessMsg(null);
    } else {
      setSuccessMsg(msg);
      setErrorMsg(null);
      setTimeout(() => setSuccessMsg(null), 3000);
    }
  };

  // --- Product Handlers ---
  const openNewProduct = () => {
    setEditingProduct(null);
    setProdName('');
    setProdSectorId(sectors[0]?.id || '');
    setProdUnit('un');
    setErrorMsg(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (prod: BaseProduct) => {
    setEditingProduct(prod);
    setProdName(prod.name);
    setProdSectorId(prod.sector_id);
    setProdUnit(prod.default_unit);
    setErrorMsg(null);
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodSectorId) {
      flash('Crie ou selecione um setor antes de salvar.', true);
      return;
    }
    setSavingProd(true);
    setErrorMsg(null);
    try {
      if (editingProduct) {
        await updateBaseProductWithPropagation(
          workspace.id,
          editingProduct.id,
          { name: prodName, sector_id: prodSectorId, default_unit: prodUnit },
          baseProducts,
          sectorsById,
          purchaseItems
        );
        flash('Produto atualizado e sincronizado no histórico.');
      } else {
        await createBaseProduct(
          workspace.id,
          { name: prodName, sector_id: prodSectorId, default_unit: prodUnit },
          baseProducts
        );
        flash('Produto adicionado ao catálogo.');
      }
      setProductModalOpen(false);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao salvar produto.', true);
    } finally {
      setSavingProd(false);
    }
  };

  const handleDeleteProduct = async (prod: BaseProduct) => {
    setErrorMsg(null);
    const linkedItemsCount = purchaseItems.filter((i) => i.base_product_id === prod.id).length;
    const linkedAliases = productAliases.filter((a) => a.base_product_id === prod.id);
    try {
      await deleteBaseProduct(workspace.id, prod.id, linkedAliases, linkedItemsCount);
      flash(`Produto "${prod.name}" removido.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao excluir produto.', true);
    }
  };

  // --- Sector Handlers ---
  const openNewSector = () => {
    setEditingSector(null);
    setSecName('');
    setSecIcon('apple');
    setErrorMsg(null);
    setSectorModalOpen(true);
  };

  const openEditSector = (sec: Sector) => {
    setEditingSector(sec);
    setSecName(sec.name);
    setSecIcon(sec.icon);
    setErrorMsg(null);
    setSectorModalOpen(true);
  };

  const handleSaveSector = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSec(true);
    setErrorMsg(null);
    try {
      if (editingSector) {
        await updateSectorWithPropagation(
          workspace.id,
          editingSector.id,
          { name: secName, icon: secIcon, order_index: editingSector.order_index },
          purchaseItems
        );
        flash('Setor atualizado e sincronizado nos relatórios.');
      } else {
        await createSector(workspace.id, secName, secIcon, sectors.length);
        flash('Novo setor criado.');
      }
      setSectorModalOpen(false);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao salvar setor.', true);
    } finally {
      setSavingSec(false);
    }
  };

  const handleMoveSector = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sectors.length) return;
    const copy = [...sectors];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    try {
      await reorderSectors(workspace.id, copy);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao reordenar setores.', true);
    }
  };

  const handleDeleteSector = async (sec: Sector) => {
    setErrorMsg(null);
    const linkedCount = productCountBySector[sec.id] || 0;
    try {
      await deleteSector(workspace.id, sec.id, linkedCount);
      flash(`Setor "${sec.name}" excluído.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao excluir setor.', true);
    }
  };

  // --- Alias Handlers ---
  const handleSaveAlias = async (aliasId: string) => {
    if (!aliasProductId) return;
    try {
      await updateProductAlias(workspace.id, aliasId, aliasProductId);
      setEditingAliasId(null);
      flash('Vínculo De-Para atualizado.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao atualizar apelido.', true);
    }
  };

  const handleDeleteAlias = async (aliasId: string) => {
    try {
      await deleteProductAlias(workspace.id, aliasId);
      flash('Apelido removido.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Erro ao excluir apelido.', true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-50">Catálogo & Setores</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {baseProducts.length} produtos base · {sectors.length} setores · {productAliases.length} apelidos de nota
          </p>
        </div>
        {tab === 'produtos' && (
          <button
            type="button"
            onClick={openNewProduct}
            className="min-h-[48px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo produto</span>
          </button>
        )}
        {tab === 'setores' && (
          <button
            type="button"
            onClick={openNewSector}
            className="min-h-[48px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo setor</span>
          </button>
        )}
      </div>

      {/* Sub-navigation segmented tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#1E293B] border border-[#2E3646] max-w-lg">
        {(
          [
            { id: 'produtos', label: 'Produtos Base' },
            { id: 'setores', label: 'Setores' },
            { id: 'apelidos', label: 'De-Para' },
          ] as { id: CatalogTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setErrorMsg(null);
            }}
            className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === t.id
                ? 'bg-[#0F172A] text-emerald-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-sm text-rose-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-sm text-emerald-300">
          {successMsg}
        </div>
      )}

      {/* TAB 1: BASE PRODUCTS */}
      {tab === 'produtos' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produto base..."
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="Filtrar por setor"
              className="min-h-[46px] px-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Todos os setores</option>
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-10 text-center space-y-3">
              <p className="text-slate-300 font-medium">
                {baseProducts.length === 0
                  ? 'Nenhum produto base cadastrado ainda.'
                  : 'Nenhum produto encontrado com esses filtros.'}
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Os relatórios comparam sempre pelo produto base (ex.: "Arroz 5kg", "Peito de Frango"), independente da marca comprada na nota.
              </p>
              {baseProducts.length === 0 && (
                <button
                  type="button"
                  onClick={openNewProduct}
                  className="mt-2 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Cadastrar primeiro produto
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] divide-y divide-[#2E3646] overflow-hidden">
              {filteredProducts.map((prod) => {
                const sec = sectorsById[prod.sector_id];
                const aliasCount = productAliases.filter((a) => a.base_product_id === prod.id).length;
                return (
                  <div
                    key={prod.id}
                    className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#263348]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-slate-300 shrink-0">
                        <SectorIcon icon={sec?.icon || 'package'} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-100 truncate">{prod.name}</p>
                        <p className="text-xs text-slate-400 truncate">
                          {sec?.name || 'Sem setor'} · {prod.default_unit}
                          {aliasCount > 0 ? ` · ${aliasCount} apelido${aliasCount > 1 ? 's' : ''}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditProduct(prod)}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-[#0F172A] cursor-pointer"
                        aria-label={`Editar ${prod.name}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(prod)}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        aria-label={`Excluir ${prod.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SECTORS */}
      {tab === 'setores' && (
        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] divide-y divide-[#2E3646] overflow-hidden">
          {sectors.map((sec, idx) => {
            const linkedCount = productCountBySector[sec.id] || 0;
            return (
              <div
                key={sec.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#263348]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0F172A] border border-[#2E3646] flex items-center justify-center text-emerald-400 shrink-0">
                    <SectorIcon icon={sec.icon} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">{sec.name}</p>
                    <p className="text-xs text-slate-400">
                      {linkedCount} {linkedCount === 1 ? 'produto vinculado' : 'produtos vinculados'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveSector(idx, -1)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#0F172A] disabled:opacity-30 cursor-pointer"
                    aria-label="Mover setor para cima"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sectors.length - 1}
                    onClick={() => handleMoveSector(idx, 1)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#0F172A] disabled:opacity-30 cursor-pointer"
                    aria-label="Mover setor para baixo"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditSector(sec)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#0F172A] cursor-pointer"
                    aria-label={`Editar setor ${sec.name}`}
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSector(sec)}
                    className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg cursor-pointer ${
                      linkedCount > 0
                        ? 'text-slate-600 hover:text-amber-400 hover:bg-amber-500/10'
                        : 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/10'
                    }`}
                    aria-label={`Excluir setor ${sec.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: PRODUCT ALIASES (DE-PARA) */}
      {tab === 'apelidos' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar texto da nota ou produto base..."
              className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#1E293B] border border-[#2E3646] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {filteredAliases.length === 0 ? (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-10 text-center space-y-2">
              <Link2 className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-slate-300 font-medium">Nenhum apelido salvo ainda.</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Sempre que você conciliar uma nota fiscal do Gemini, o app aprende automaticamente o De-Para entre o texto do cupom e o produto base.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] divide-y divide-[#2E3646] overflow-hidden">
              {filteredAliases.map((alias) => {
                const prod = productsById[alias.base_product_id];
                const sec = prod ? sectorsById[prod.sector_id] : undefined;
                const isEditing = editingAliasId === alias.id;
                return (
                  <div
                    key={alias.id}
                    className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-mono-num text-xs text-slate-300 break-all">
                        {alias.receipt_text}
                      </p>
                      {!isEditing ? (
                        <p className="text-sm font-medium text-emerald-400">
                          → {prod?.name || 'Produto removido'}
                          {sec ? <span className="text-slate-400 font-normal"> · {sec.name}</span> : null}
                        </p>
                      ) : (
                        <div className="flex items-center gap-2 pt-1.5">
                          <select
                            value={aliasProductId}
                            onChange={(e) => setAliasProductId(e.target.value)}
                            className="min-h-[40px] px-3 rounded-lg bg-[#0F172A] border border-[#2E3646] text-xs text-slate-100"
                          >
                            {baseProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleSaveAlias(alias.id)}
                            className="min-h-[40px] px-3 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold cursor-pointer"
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAliasId(null)}
                            className="min-h-[40px] px-3 rounded-lg border border-[#2E3646] text-slate-300 text-xs cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAliasId(alias.id);
                            setAliasProductId(alias.base_product_id);
                          }}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#0F172A] cursor-pointer"
                          aria-label="Editar vínculo"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAlias(alias.id)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          aria-label="Excluir apelido"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT BASE PRODUCT */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-50">
                {editingProduct ? 'Editar produto base' : 'Novo produto base'}
              </h2>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Nome do produto</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="Ex.: Arroz 5kg, Peito de Frango, Sabão em Pó"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Setor</label>
                  <select
                    value={prodSectorId}
                    onChange={(e) => setProdSectorId(e.target.value)}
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
                  <label className="block text-xs font-medium text-slate-300">Unidade padrão</label>
                  <select
                    value={prodUnit}
                    onChange={(e) => setProdUnit(e.target.value as UnitType)}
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
                disabled={savingProd}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {savingProd ? 'Salvando...' : editingProduct ? 'Salvar alterações' : 'Criar produto'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT SECTOR */}
      {sectorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-50">
                {editingSector ? 'Editar setor' : 'Novo setor da casa'}
              </h2>
              <button
                type="button"
                onClick={() => setSectorModalOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSector} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Nome do setor</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={secName}
                  onChange={(e) => setSecName(e.target.value)}
                  placeholder="Ex.: Hortifruti, Açougue, Bebidas, Pet"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">Ícone</label>
                <div className="grid grid-cols-5 gap-2">
                  {SECTOR_ICON_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setSecIcon(opt.key)}
                      title={opt.label}
                      className={`min-h-[46px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                        secIcon === opt.key
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400'
                          : 'bg-[#0F172A] border-[#2E3646] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <SectorIcon icon={opt.key} className="w-5 h-5" />
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingSec}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {savingSec ? 'Salvando...' : editingSector ? 'Salvar setor' : 'Criar setor'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
