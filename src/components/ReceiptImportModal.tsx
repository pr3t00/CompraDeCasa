import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  completeReceiptReconciliation,
  createBaseProduct,
} from '../lib/firestoreService';
import {
  formatBRL,
  generateId,
  getTodayISO,
  normalizeForMatch,
  normalizeReceiptText,
  parseDecimalInput,
  round2,
  round3,
} from '../lib/format';
import { parseGeminiReceiptText } from '../lib/receiptParser';
import {
  GEMINI_RECEIPT_PROMPT,
  PURCHASE_TYPES,
  Purchase,
  PurchaseType,
  ReconciliationRow,
  UNITS,
  UnitType,
} from '../types';

interface Props {
  purchase: Purchase | null; // null = Fluxo C (Lançar Nota Direto)
  onClose: () => void;
  onCompleted: () => void;
}

export const ReceiptImportModal: React.FC<Props> = ({ purchase, onClose, onCompleted }) => {
  const {
    workspace,
    sectors,
    baseProducts,
    purchaseItems,
    sectorsById,
    productsById,
    aliasesByNormalizedText,
    knownStores,
  } = useWorkspace();

  // Header metadata (editable in Fluxo C and adjustable in Fluxo B)
  const [date, setDate] = useState(purchase?.date || getTodayISO());
  const [storeName, setStoreName] = useState(purchase?.store_name || '');
  const [purchaseType, setPurchaseType] = useState<PurchaseType>(
    purchase?.purchase_type || 'Compra Grande'
  );
  const [totalPaidRaw, setTotalPaidRaw] = useState(
    purchase ? String(purchase.total_paid).replace('.', ',') : ''
  );

  // Step 1: Gemini paste
  const [step, setStep] = useState<'paste' | 'reconcile'>('paste');
  const [rawText, setRawText] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [parseErrors, setParseErrors] = useState<
    { lineNumber: number; raw: string; reason: string }[]
  >([]);

  // Step 2: Reconciliation rows
  const [rows, setRows] = useState<ReconciliationRow[]>([]);
  const [rowSearchQuery, setRowSearchQuery] = useState<Record<string, string>>({});
  const [openRowDropdown, setOpenRowDropdown] = useState<string | null>(null);

  // Inline create base product modal for a specific row
  const [creatingForRowId, setCreatingForRowId] = useState<string | null>(null);
  const [newProdName, setNewProdName] = useState('');
  const [newProdSectorId, setNewProdSectorId] = useState(sectors[0]?.id || '');
  const [newProdUnit, setNewProdUnit] = useState<UnitType>('un');
  const [creatingProd, setCreatingProd] = useState(false);

  // Confirmation & submission
  const [confirmDiffWarning, setConfirmDiffWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const existingItems = useMemo(() => {
    if (!purchase) return [];
    return purchaseItems.filter((i) => i.purchase_id === purchase.id);
  }, [purchase, purchaseItems]);

  // Accent/case/whitespace-insensitive lookups so existing catalog products and aliases
  // are automatically matched even before an alias has been persisted.
  const aliasesByLooseText = useMemo(() => {
    const map: Record<string, string> = {};
    Object.values(aliasesByNormalizedText).forEach((al) => {
      if (productsById[al.base_product_id]) {
        map[normalizeForMatch(al.receipt_text)] = al.base_product_id;
      }
    });
    return map;
  }, [aliasesByNormalizedText, productsById]);

  const productsByMatchName = useMemo(() => {
    const map: Record<string, string> = {};
    baseProducts.forEach((p) => {
      const key = normalizeForMatch(p.name);
      if (key && !map[key]) {
        map[key] = p.id;
      }
    });
    return map;
  }, [baseProducts]);

  const totalPaid = useMemo(() => {
    const val = parseDecimalInput(totalPaidRaw);
    return Number.isFinite(val) && val >= 0 ? round2(val) : 0;
  }, [totalPaidRaw]);

  const activeRows = useMemo(() => rows.filter((r) => !r.isIgnored), [rows]);
  const itemsSum = useMemo(
    () => round2(activeRows.reduce((sum, r) => sum + (Number.isFinite(r.totalPrice) ? r.totalPrice : 0), 0)),
    [activeRows]
  );
  const totalDiscountSum = useMemo(
    () =>
      round2(
        activeRows.reduce(
          (sum, r) => sum + (Number.isFinite(r.discount) && r.discount > 0 ? r.discount : 0),
          0
        )
      ),
    [activeRows]
  );
  const diff = useMemo(() => round2(itemsSum - totalPaid), [itemsSum, totalPaid]);
  const unlinkedCount = useMemo(
    () => activeRows.filter((r) => !r.baseProductId).length,
    [activeRows]
  );

  if (!workspace) return null;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(GEMINI_RECEIPT_PROMPT);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      setErrorMsg('Não foi possível copiar automaticamente. Selecione o texto do prompt abaixo.');
    }
  };

  const handleProcessText = () => {
    setErrorMsg(null);
    const result = parseGeminiReceiptText(rawText);
    setParseErrors(result.errors);

    if (result.items.length === 0) {
      setErrorMsg(
        'Nenhuma linha válida encontrada. Verifique se os campos estão separados por "|" (ex.: ARROZ TIO JOAO 5KG | 1 | 29.90 | 29.90).'
      );
      return;
    }

    const mapped: ReconciliationRow[] = result.items.map((item) => {
      const norm = normalizeReceiptText(item.description);
      const loose = normalizeForMatch(item.description);
      const exactAlias = aliasesByNormalizedText[norm];
      const matchedId =
        (exactAlias && productsById[exactAlias.base_product_id]
          ? exactAlias.base_product_id
          : null) ||
        aliasesByLooseText[loose] ||
        productsByMatchName[loose] ||
        null;
      return {
        rowId: generateId('row'),
        receiptDescription: item.description,
        normalizedReceiptText: norm,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
        totalPrice: item.totalPrice,
        baseProductId: matchedId,
        matchedByAlias: !!matchedId,
        isIgnored: false,
      };
    });

    setRows(mapped);
    // If direct receipt and user hasn't typed total paid yet, leave blank or let them fill it
    setStep('reconcile');
  };

  const handleAddManualRow = () => {
    const newRow: ReconciliationRow = {
      rowId: generateId('row'),
      receiptDescription: 'ITEM MANUAL',
      normalizedReceiptText: 'ITEM MANUAL',
      quantity: 1,
      unitPrice: 0,
      discount: 0,
      totalPrice: 0,
      baseProductId: null,
      matchedByAlias: false,
      isIgnored: false,
    };
    setRows((prev) => [...prev, newRow]);
    if (step === 'paste') setStep('reconcile');
  };

  const handleDistributeDiffAsDiscount = () => {
    if (diff <= 0.009 || itemsSum <= 0 || totalPaid < 0) return;
    const eligible = activeRows.filter((r) => r.totalPrice > 0);
    if (eligible.length === 0) return;

    const shares = new Map<string, number>();
    let allocated = 0;
    let largestId = eligible[0].rowId;
    let largestTotal = eligible[0].totalPrice;

    for (const r of eligible) {
      if (r.totalPrice > largestTotal) {
        largestTotal = r.totalPrice;
        largestId = r.rowId;
      }
      const share = Math.min(r.totalPrice, round2((r.totalPrice / itemsSum) * diff));
      shares.set(r.rowId, share);
      allocated = round2(allocated + share);
    }

    const remainder = round2(diff - allocated);
    if (Math.abs(remainder) >= 0.005) {
      const prevShare = shares.get(largestId) || 0;
      const largestRow = eligible.find((r) => r.rowId === largestId)!;
      const adjusted = Math.max(0, Math.min(largestRow.totalPrice, round2(prevShare + remainder)));
      shares.set(largestId, adjusted);
    }

    setRows((prev) =>
      prev.map((r) => {
        const extra = shares.get(r.rowId);
        if (!extra || extra <= 0) return r;
        return {
          ...r,
          discount: round2(Math.max(0, (r.discount || 0) + extra)),
          totalPrice: round2(Math.max(0, r.totalPrice - extra)),
        };
      })
    );
    setConfirmDiffWarning(false);
  };

  const updateRow = (rowId: string, patch: Partial<ReconciliationRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const handleLinkProduct = (rowId: string, productId: string) => {
    const row = rows.find((r) => r.rowId === rowId);
    // Also auto-link other unlinked rows in the same receipt that share the exact same normalized description
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId === rowId) {
          return { ...r, baseProductId: productId };
        }
        if (row && !r.baseProductId && r.normalizedReceiptText === row.normalizedReceiptText) {
          return { ...r, baseProductId: productId };
        }
        return r;
      })
    );
    setOpenRowDropdown(null);
    setRowSearchQuery((prev) => ({ ...prev, [rowId]: '' }));
  };

  const openInlineCreateForRow = (row: ReconciliationRow) => {
    const typed = rowSearchQuery[row.rowId]?.trim();
    setCreatingForRowId(row.rowId);
    setNewProdName(typed || row.receiptDescription);
    setNewProdSectorId(sectors[0]?.id || '');
    setNewProdUnit(row.quantity % 1 !== 0 ? 'kg' : 'un');
    setOpenRowDropdown(null);
  };

  const handleCreateProductForRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingForRowId || !newProdSectorId) return;
    setCreatingProd(true);
    setErrorMsg(null);
    try {
      const created = await createBaseProduct(
        workspace.id,
        { name: newProdName, sector_id: newProdSectorId, default_unit: newProdUnit },
        baseProducts
      );
      handleLinkProduct(creatingForRowId, created.id);
      setCreatingForRowId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar produto base.');
    } finally {
      setCreatingProd(false);
    }
  };

  const handleConfirmReconciliation = async (bypassDiffWarning = false) => {
    setErrorMsg(null);
    if (!storeName.trim()) {
      setErrorMsg('Informe o nome do mercado.');
      return;
    }
    if (!totalPaidRaw.trim() || !Number.isFinite(parseDecimalInput(totalPaidRaw))) {
      setErrorMsg('Informe o total pago no cupom (R$).');
      return;
    }
    if (activeRows.length === 0) {
      setErrorMsg('Mantenha pelo menos um item ativo na nota.');
      return;
    }
    if (unlinkedCount > 0) {
      setErrorMsg(`Vincule ou ignore os ${unlinkedCount} item(ns) pendente(s) em âmbar antes de concluir.`);
      return;
    }

    if (!bypassDiffWarning && Math.abs(diff) >= 0.01) {
      setConfirmDiffWarning(true);
      return;
    }

    setSubmitting(true);
    try {
      await completeReceiptReconciliation({
        workspaceId: workspace.id,
        existingPurchase: purchase,
        existingItems,
        header: {
          date,
          store_name: storeName,
          purchase_type: purchaseType,
          total_paid: totalPaid,
        },
        rows,
        productsById,
        sectorsById,
        aliasesByNormalizedText,
      });
      setConfirmDiffWarning(false);
      onCompleted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar conciliação.');
    } finally {
      setSubmitting(false);
    }
  };

  const isBalanced = Math.abs(diff) < 0.01;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col">
      {/* Top Modal Header */}
      <header className="bg-[#1E293B] border-b border-[#2E3646] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {step === 'reconcile' && (
            <button
              type="button"
              onClick={() => setStep('paste')}
              className="min-w-[40px] min-h-[40px] rounded-xl border border-[#2E3646] flex items-center justify-center text-slate-300 hover:text-slate-100 hover:bg-[#0F172A] cursor-pointer"
              aria-label="Voltar para o texto da nota"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-50 truncate">
              {purchase ? 'Conciliar Nota Fiscal' : 'Lançar Nota Fiscal Direto'}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {step === 'paste'
                ? 'Passo 1 de 2 · Copie o prompt para o Gemini e cole o resultado'
                : `Passo 2 de 2 · De-Para (${activeRows.length} itens ativos)`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-5 pb-32">
          {/* Purchase Header Fields (Always visible so user can verify/edit total & store) */}
          <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-400">Data da compra</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-400">Mercado</label>
                <input
                  type="text"
                  maxLength={80}
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Ex.: Assaí, Açougue"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-400">Tipo de compra</label>
                <select
                  value={purchaseType}
                  onChange={(e) => setPurchaseType(e.target.value as PurchaseType)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  {PURCHASE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-400">Total pago (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={totalPaidRaw}
                  onChange={(e) => setTotalPaidRaw(e.target.value)}
                  placeholder="Ex.: 249,90"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] font-mono-num text-sm font-semibold text-emerald-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {knownStores.length > 0 && !storeName && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-slate-500 mr-1">Mercados usados:</span>
                {knownStores.slice(0, 6).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStoreName(st)}
                    className="px-2.5 py-1 rounded-lg bg-[#0F172A] border border-[#2E3646] hover:border-emerald-500/50 text-xs text-slate-300 cursor-pointer"
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-sm text-rose-200 flex items-start gap-2.5 overflow-hidden">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: PASTE FROM GEMINI */}
          {step === 'paste' && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h3 className="font-display text-sm font-bold text-slate-100">
                      1. Copie o prompt e envie junto com a foto da nota no Gemini
                    </h3>
                    <p className="text-xs text-slate-400">
                      O Gemini devolverá uma linha por item pronta para colar abaixo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="min-h-[46px] px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedPrompt ? 'Prompt copiado!' : 'Copiar Prompt para Gemini'}</span>
                  </button>
                </div>

                <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-3.5 font-mono-num text-xs text-slate-300 leading-relaxed select-all">
                  {GEMINI_RECEIPT_PROMPT}
                </div>
              </div>

              <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-100">
                    2. Cole o retorno do Gemini aqui
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddManualRow}
                    className="text-xs text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
                  >
                    Ou lançar manualmente
                  </button>
                </div>

                <textarea
                  rows={9}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={`Exemplo (5ª coluna de desconto opcional):\nARROZ TIO JOAO TP1 5KG | 1 | 28.90 | 28.90 | 0.00\nSALS.PERDIGAO H.DOG KG | 0.672 | 12.69 | 8.53 | 3.16\nSABAO EM PO OMO 1.6KG | 2 | 22.50 | 45.00`}
                  className="w-full p-4 rounded-xl bg-[#0F172A] border border-[#2E3646] font-mono-num text-xs sm:text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500 leading-relaxed"
                />

                {parseErrors.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-2">
                    <p className="text-xs font-semibold text-amber-300">
                      Linhas que não puderam ser lidas ({parseErrors.length}):
                    </p>
                    <ul className="space-y-1.5 text-xs text-amber-200/90 font-mono-num">
                      {parseErrors.map((e) => (
                        <li key={e.lineNumber}>
                          Linha {e.lineNumber}: "{e.raw}" — {e.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleProcessText}
                  disabled={!rawText.trim()}
                  className="w-full min-h-[50px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Processar Nota</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: RECONCILIATION (DE-PARA) */}
          {step === 'reconcile' && (
            <div className="space-y-4">
              {parseErrors.length > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-300">
                    Atenção: {parseErrors.length} linha(s) ignorada(s) na leitura:
                  </p>
                  <ul className="space-y-1 text-xs text-amber-200/90 font-mono-num">
                    {parseErrors.map((e) => (
                      <li key={e.lineNumber}>
                        L{e.lineNumber}: {e.raw} ({e.reason})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-400">
                  {unlinkedCount > 0 ? (
                    <span className="text-amber-400 font-medium">
                      {unlinkedCount} item(ns) novo(s) destacado(s) em âmbar — vincule ao produto base para salvar o De-Para automático.
                    </span>
                  ) : (
                    <span className="text-emerald-400 font-medium">
                      Todos os itens ativos estão vinculados ao catálogo!
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  onClick={handleAddManualRow}
                  className="min-h-[40px] px-3 rounded-xl border border-[#2E3646] bg-[#1E293B] hover:bg-[#263348] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar item</span>
                </button>
              </div>

              <div className="space-y-3">
                {rows.map((row) => {
                  const linkedProduct = row.baseProductId ? productsById[row.baseProductId] : null;
                  const linkedSector = linkedProduct ? sectorsById[linkedProduct.sector_id] : null;
                  const needsLink = !row.isIgnored && !linkedProduct;
                  const queryText = rowSearchQuery[row.rowId] || '';
                  const normalizedQuery = normalizeForMatch(queryText);
                  const matches = baseProducts
                    .filter(
                      (p) =>
                        !normalizedQuery || normalizeForMatch(p.name).includes(normalizedQuery)
                    )
                    .slice(0, 8);

                  return (
                    <div
                      key={row.rowId}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        row.isIgnored
                          ? 'bg-[#1E293B]/40 border-[#2E3646] opacity-55'
                          : needsLink
                          ? 'bg-amber-500/8 border-amber-500/50'
                          : 'bg-[#1E293B] border-[#2E3646]'
                      }`}
                    >
                      {/* Row Top: Receipt text + Status + Ignore toggle */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <input
                            type="text"
                            maxLength={180}
                            value={row.receiptDescription}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                receiptDescription: e.target.value,
                                normalizedReceiptText: normalizeReceiptText(e.target.value),
                              })
                            }
                            disabled={row.isIgnored}
                            className="w-full bg-transparent font-mono-num text-xs font-semibold text-slate-200 focus:outline-none focus:bg-[#0F172A] focus:px-2 focus:py-1 rounded"
                          />
                          {linkedProduct ? (
                            <div className="flex items-center gap-2 text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span className="text-emerald-300 font-medium">
                                {linkedProduct.name}
                              </span>
                              <span className="text-slate-500">·</span>
                              <span className="text-slate-400">
                                {linkedSector?.name || 'Setor'} ({linkedProduct.default_unit})
                              </span>
                              {row.matchedByAlias && (
                                <>
                                  <span className="text-slate-500">·</span>
                                  <span className="text-slate-400">Automático</span>
                                </>
                              )}
                              {!row.isIgnored && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateRow(row.rowId, { baseProductId: null, matchedByAlias: false });
                                    setOpenRowDropdown(row.rowId);
                                  }}
                                  className="text-slate-400 hover:text-slate-200 underline ml-1 cursor-pointer"
                                >
                                  Trocar
                                </button>
                              )}
                            </div>
                          ) : !row.isIgnored ? (
                            <p className="text-xs font-medium text-amber-300">
                              Descrição nova — vincule a um produto base ou crie agora
                            </p>
                          ) : (
                            <p className="text-xs text-slate-400">Linha ignorada nesta nota</p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => updateRow(row.rowId, { isIgnored: !row.isIgnored })}
                          className="min-h-[38px] px-3 rounded-lg border border-[#2E3646] bg-[#0F172A] hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          {row.isIgnored ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restaurar</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>Ignorar</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* De-Para Picker when unlinked */}
                      {needsLink && (
                        <div className="relative">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={queryText}
                                onFocus={() => setOpenRowDropdown(row.rowId)}
                                onChange={(e) => {
                                  setRowSearchQuery((prev) => ({
                                    ...prev,
                                    [row.rowId]: e.target.value,
                                  }));
                                  setOpenRowDropdown(row.rowId);
                                }}
                                placeholder="Buscar produto base existente..."
                                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0F172A] border border-amber-500/40 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => openInlineCreateForRow(row)}
                              className="min-h-[44px] px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Criar produto base</span>
                            </button>
                          </div>

                          {openRowDropdown === row.rowId && (
                            <div className="mt-1.5 rounded-xl bg-[#0F172A] border border-[#2E3646] shadow-xl max-h-52 overflow-y-auto divide-y divide-[#2E3646]">
                              {matches.map((p) => {
                                const sec = sectorsById[p.sector_id];
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => handleLinkProduct(row.rowId, p.id)}
                                    className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between text-left hover:bg-[#1E293B] cursor-pointer"
                                  >
                                    <span className="text-sm text-slate-100">{p.name}</span>
                                    <span className="text-xs text-slate-400">
                                      {sec?.name} · {p.default_unit}
                                    </span>
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                onClick={() => openInlineCreateForRow(row)}
                                className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2 text-left text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                                <span>
                                  Criar novo produto base{queryText.trim() ? `: "${queryText.trim()}"` : ''}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Numeric values: Qty, Unit Price, Discount, Final Total */}
                      {!row.isIgnored && (
                        <div className="space-y-1.5 pt-1">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div className="space-y-1">
                              <label className="block text-[11px] text-slate-400">Qtd</label>
                              <input
                                type="number"
                                step="any"
                                min="0.001"
                                value={row.quantity}
                                onChange={(e) => {
                                  const q = parseFloat(e.target.value);
                                  const safeQ = Number.isFinite(q) ? round3(Math.max(0, q)) : 0;
                                  const gross = round2(safeQ * row.unitPrice);
                                  const safeDisc = Math.min(gross, Math.max(0, row.discount || 0));
                                  updateRow(row.rowId, {
                                    quantity: safeQ,
                                    discount: safeDisc,
                                    totalPrice: round2(Math.max(0, gross - safeDisc)),
                                  });
                                }}
                                className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F172A] border border-[#2E3646] font-mono-num text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] text-slate-400">Unit. bruto (R$)</label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.unitPrice}
                                onChange={(e) => {
                                  const up = parseFloat(e.target.value);
                                  const safeUp = Number.isFinite(up) ? round2(Math.max(0, up)) : 0;
                                  const gross = round2(row.quantity * safeUp);
                                  const safeDisc = Math.min(gross, Math.max(0, row.discount || 0));
                                  updateRow(row.rowId, {
                                    unitPrice: safeUp,
                                    discount: safeDisc,
                                    totalPrice: round2(Math.max(0, gross - safeDisc)),
                                  });
                                }}
                                className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F172A] border border-[#2E3646] font-mono-num text-xs sm:text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] text-slate-400">Desconto (R$)</label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.discount}
                                onChange={(e) => {
                                  const d = parseFloat(e.target.value);
                                  const rawDisc = Number.isFinite(d) ? round2(Math.max(0, d)) : 0;
                                  const gross = round2(row.quantity * row.unitPrice);
                                  const safeDisc = gross > 0 ? Math.min(gross, rawDisc) : rawDisc;
                                  updateRow(row.rowId, {
                                    discount: safeDisc,
                                    totalPrice:
                                      gross > 0
                                        ? round2(Math.max(0, gross - safeDisc))
                                        : row.totalPrice,
                                  });
                                }}
                                className={`w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F172A] border font-mono-num text-xs sm:text-sm focus:outline-none focus:border-emerald-500 ${
                                  row.discount > 0
                                    ? 'border-emerald-500/50 text-emerald-400 font-semibold'
                                    : 'border-[#2E3646] text-slate-300'
                                }`}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] text-slate-400">
                                Total c/ desc. (R$)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.totalPrice}
                                onChange={(e) => {
                                  const tp = parseFloat(e.target.value);
                                  const safeTp = Number.isFinite(tp) ? round2(Math.max(0, tp)) : 0;
                                  const gross = round2(row.quantity * row.unitPrice);
                                  const inferredDiscount =
                                    gross > 0 && safeTp < gross ? round2(gross - safeTp) : 0;
                                  updateRow(row.rowId, {
                                    totalPrice: safeTp,
                                    discount: inferredDiscount,
                                  });
                                }}
                                className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F172A] border border-[#2E3646] font-mono-num text-xs sm:text-sm font-semibold text-emerald-400 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                          </div>

                          {row.discount > 0 && row.quantity > 0 && (
                            <p className="text-[11px] text-emerald-400 font-mono-num">
                              Unit. final com desconto:{' '}
                              {formatBRL(round2(row.totalPrice / row.quantity))}
                              {linkedProduct ? `/${linkedProduct.default_unit}` : ''} · economizou{' '}
                              {formatBRL(row.discount)}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FIXED REAL-TIME AUDIT BAR (Step 2) */}
      {step === 'reconcile' && (
        <div className="bg-[#1E293B] border-t border-[#2E3646] px-4 sm:px-6 py-3.5 pb-safe shrink-0">
          <div className="max-w-4xl mx-auto space-y-3">
            {confirmDiffWarning && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-amber-200">
                  A soma dos itens ({formatBRL(itemsSum)}) difere do total pago ({formatBRL(totalPaid)}) em{' '}
                  <strong className="font-mono-num">{formatBRL(Math.abs(diff))}</strong>. Deseja concluir mesmo assim?
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleConfirmReconciliation(true)}
                    className="min-h-[40px] px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    Sim, concluir mesmo assim
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDiffWarning(false)}
                    className="min-h-[40px] px-3 rounded-lg border border-[#2E3646] text-slate-300 text-xs cursor-pointer"
                  >
                    Revisar
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm">
                <div>
                  <span className="text-slate-400">Soma itens: </span>
                  <span className="font-mono-num font-semibold text-slate-100">
                    {formatBRL(itemsSum)}
                  </span>
                </div>
                {totalDiscountSum > 0 && (
                  <div>
                    <span className="text-slate-400">Descontos: </span>
                    <span className="font-mono-num font-semibold text-emerald-400">
                      -{formatBRL(totalDiscountSum)}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400">Total pago: </span>
                  <span className="font-mono-num font-semibold text-slate-100">
                    {formatBRL(totalPaid)}
                  </span>
                </div>
                <div
                  className={`font-mono-num font-semibold ${
                    isBalanced
                      ? 'text-emerald-400'
                      : Math.abs(diff) <= 5
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {isBalanced
                    ? 'Diferença: R$ 0,00 · Nota Batida'
                    : diff < 0
                    ? `Faltam ${formatBRL(Math.abs(diff))}`
                    : `Sobram ${formatBRL(diff)}`}
                </div>
                {diff > 0.009 && itemsSum > 0 && totalPaidRaw.trim() !== '' && (
                  <button
                    type="button"
                    onClick={handleDistributeDiffAsDiscount}
                    className="min-h-[32px] px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>Ratear {formatBRL(diff)} como desconto</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={submitting || unlinkedCount > 0 || activeRows.length === 0}
                onClick={() => handleConfirmReconciliation(false)}
                className="min-h-[48px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Salvando...'
                    : unlinkedCount > 0
                    ? `Vincule ${unlinkedCount} item(ns)`
                    : 'Confirmar e concluir compra'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INLINE CREATE BASE PRODUCT MODAL DURING RECONCILIATION */}
      {creatingForRowId && (
        <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-md rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-50">
                Criar produto base
              </h3>
              <button
                type="button"
                onClick={() => setCreatingForRowId(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateProductForRow} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Nome genérico (sem marca)
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="Ex.: Arroz 5kg, Peito de Frango"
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
                disabled={creatingProd}
                className="w-full min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {creatingProd ? 'Criando...' : 'Criar e vincular item'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
