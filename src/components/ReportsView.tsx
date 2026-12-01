import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  formatBRL,
  formatDateBR,
  formatMonthFull,
  formatMonthShort,
  formatPercent,
  formatQty,
  formatSignedBRL,
  getCurrentMonthISO,
  getLastNMonths,
  getYearMonths,
  round2,
  round3,
  shiftMonth,
} from '../lib/format';
import { PURCHASE_TYPES, PurchaseItem, PurchaseType, UnitType } from '../types';

type PeriodMode = 'current_vs_prev' | 'month_a_vs_b' | 'current_vs_avg' | 'evolution';
type SortKey = 'name' | 'currPrice' | 'pricePct' | 'currQty' | 'currTotal';

interface ProductXRayRow {
  productId: string;
  productName: string;
  sectorName: string;
  unit: UnitType;
  prevUnitPrice: number | null;
  currUnitPrice: number | null;
  priceDiffAbs: number | null;
  priceDiffPct: number | null;
  prevQty: number;
  currQty: number;
  currTotal: number;
  prevTotal: number;
}

const CHART_COLORS = ['#10B981', '#38BDF8', '#F59E0B', '#A78BFA', '#F43F5E', '#2DD4BF', '#FB923C', '#94A3B8'];

export const ReportsView: React.FC = () => {
  const { sectors, purchases, purchaseItems, knownStores } = useWorkspace();

  // Combinable top filters
  const [typeFilter, setTypeFilter] = useState<'all' | PurchaseType>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [storeFilter, setStoreFilter] = useState<string>('all');

  // Period controls
  const currentMonth = getCurrentMonthISO();
  const [periodMode, setPeriodMode] = useState<PeriodMode>('current_vs_prev');
  const [monthA, setMonthA] = useState<string>(currentMonth);
  const [monthB, setMonthB] = useState<string>(shiftMonth(currentMonth, -1));
  const [avgMonthsN, setAvgMonthsN] = useState<number>(3);
  const [evolutionSpan, setEvolutionSpan] = useState<'4' | '5' | '6' | '12' | 'year'>('6');
  const [evolutionYear, setEvolutionYear] = useState<number>(new Date().getFullYear());
  const [evolutionChartType, setEvolutionChartType] = useState<'bar' | 'line'>('bar');

  // X-Ray table search & sort
  const [xraySearch, setXraySearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('currTotal');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Product history modal
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  // Only completed purchases & items
  const completedPurchases = useMemo(
    () => purchases.filter((p) => p.status === 'completed'),
    [purchases]
  );

  // Derive effective discounted item values so ALL reports use final paid values after discount.
  // - New purchases with per-item discounts already store net total_price & effective unit_price.
  // - Older/unallocated purchases where total_paid < items_total proportionally apply the
  //   checkout discount across that purchase's items (exact to the cent).
  const completedItems = useMemo(() => {
    const rawCompleted = purchaseItems.filter((i) => i.purchase_status === 'completed');
    const purchasesById = new Map(completedPurchases.map((p) => [p.id, p]));
    const itemsByPurchase = new Map<string, PurchaseItem[]>();

    for (const it of rawCompleted) {
      const list = itemsByPurchase.get(it.purchase_id) || [];
      list.push(it);
      itemsByPurchase.set(it.purchase_id, list);
    }

    const effective: PurchaseItem[] = [];

    itemsByPurchase.forEach((items, purchaseId) => {
      const p = purchasesById.get(purchaseId);
      const rawItemsSum = round2(items.reduce((s, it) => s + Math.max(0, it.total_price), 0));
      const hasUnallocatedDiscount =
        !!p &&
        rawItemsSum > 0 &&
        p.total_paid >= 0 &&
        p.total_paid < rawItemsSum - 0.005;

      if (!hasUnallocatedDiscount || !p) {
        for (const it of items) {
          const safeUnit =
            it.unit_price > 0
              ? it.unit_price
              : it.quantity > 0
              ? round2(it.total_price / it.quantity)
              : 0;
          effective.push({
            ...it,
            unit_price: safeUnit,
            discount: round2(Math.max(0, it.discount || 0)),
          });
        }
        return;
      }

      const unallocated = round2(rawItemsSum - p.total_paid);
      const shares = new Map<string, number>();
      let allocated = 0;
      let largestId = items[0].id;
      let largestTotal = items[0].total_price;

      for (const it of items) {
        if (it.total_price > largestTotal) {
          largestTotal = it.total_price;
          largestId = it.id;
        }
        const share = Math.min(
          Math.max(0, it.total_price),
          round2((Math.max(0, it.total_price) / rawItemsSum) * unallocated)
        );
        shares.set(it.id, share);
        allocated = round2(allocated + share);
      }

      const remainder = round2(unallocated - allocated);
      if (Math.abs(remainder) >= 0.005) {
        const largestItem = items.find((it) => it.id === largestId)!;
        const prevShare = shares.get(largestId) || 0;
        const adjusted = Math.max(
          0,
          Math.min(Math.max(0, largestItem.total_price), round2(prevShare + remainder))
        );
        shares.set(largestId, adjusted);
      }

      for (const it of items) {
        const extraDisc = shares.get(it.id) || 0;
        const netTotal = round2(Math.max(0, it.total_price - extraDisc));
        const netUnit =
          it.quantity > 0
            ? round2(netTotal / it.quantity)
            : round2(Math.max(0, it.unit_price));
        effective.push({
          ...it,
          total_price: netTotal,
          unit_price: netUnit,
          discount: round2(Math.max(0, (it.discount || 0) + extraDisc)),
        });
      }
    });

    return effective;
  }, [purchaseItems, completedPurchases]);

  // Available months for dropdown selectors (at least last 12 months + any older data months)
  const monthOptions = useMemo(() => {
    const set = new Set<string>(getLastNMonths(12, currentMonth));
    completedPurchases.forEach((p) => set.add(p.month));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [completedPurchases, currentMonth]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([new Date().getFullYear()]);
    completedPurchases.forEach((p) => {
      const y = parseInt(p.month.slice(0, 4), 10);
      if (Number.isFinite(y)) set.add(y);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [completedPurchases]);

  // Apply top combinable filters to items
  const filteredItems = useMemo(() => {
    return completedItems.filter((it) => {
      if (typeFilter !== 'all' && it.purchase_type !== typeFilter) return false;
      if (sectorFilter !== 'all' && it.sector_id !== sectorFilter) return false;
      if (storeFilter !== 'all' && it.store_name !== storeFilter) return false;
      return true;
    });
  }, [completedItems, typeFilter, sectorFilter, storeFilter]);

  // Determine target & comparison month sets
  const periodSpec = useMemo(() => {
    if (periodMode === 'current_vs_prev') {
      const prev = shiftMonth(currentMonth, -1);
      return {
        primaryMonths: [currentMonth],
        compareMonths: [prev],
        primaryLabel: formatMonthShort(currentMonth),
        compareLabel: formatMonthShort(prev),
        isAverageCompare: false,
      };
    }
    if (periodMode === 'month_a_vs_b') {
      return {
        primaryMonths: [monthA],
        compareMonths: [monthB],
        primaryLabel: formatMonthShort(monthA),
        compareLabel: formatMonthShort(monthB),
        isAverageCompare: false,
      };
    }
    if (periodMode === 'current_vs_avg') {
      const prevMonths = Array.from({ length: avgMonthsN }, (_, i) =>
        shiftMonth(currentMonth, -(i + 1))
      );
      return {
        primaryMonths: [currentMonth],
        compareMonths: prevMonths,
        primaryLabel: formatMonthShort(currentMonth),
        compareLabel: `Média ${avgMonthsN} meses ant.`,
        isAverageCompare: true,
      };
    }
    // evolution mode
    const months =
      evolutionSpan === 'year'
        ? getYearMonths(evolutionYear)
        : getLastNMonths(parseInt(evolutionSpan, 10), currentMonth);
    return {
      primaryMonths: months,
      compareMonths: [] as string[],
      primaryLabel:
        evolutionSpan === 'year'
          ? `Ano ${evolutionYear}`
          : `Últimos ${evolutionSpan} meses`,
      compareLabel: '',
      isAverageCompare: false,
    };
  }, [periodMode, currentMonth, monthA, monthB, avgMonthsN, evolutionSpan, evolutionYear]);

  // Slice items for Primary & Compare periods
  const primarySet = useMemo(() => new Set(periodSpec.primaryMonths), [periodSpec.primaryMonths]);
  const compareSet = useMemo(() => new Set(periodSpec.compareMonths), [periodSpec.compareMonths]);

  const primaryItems = useMemo(
    () => filteredItems.filter((it) => primarySet.has(it.month)),
    [filteredItems, primarySet]
  );

  const compareItems = useMemo(
    () => filteredItems.filter((it) => compareSet.has(it.month)),
    [filteredItems, compareSet]
  );

  // KPI Metrics (sum of effective net discounted item totals so sector/product sums match 100%)
  const kpis = useMemo(() => {
    const primaryTotal = round2(primaryItems.reduce((s, it) => s + it.total_price, 0));
    const totalDiscounts = round2(
      primaryItems.reduce((s, it) => s + Math.max(0, it.discount || 0), 0)
    );
    const primaryPurchaseIds = new Set(primaryItems.map((it) => it.purchase_id));

    let compareTotal = round2(compareItems.reduce((s, it) => s + it.total_price, 0));
    if (periodSpec.isAverageCompare && periodSpec.compareMonths.length > 0) {
      // Average across months in compare window that actually have data (or total N months if none)
      const activeCompareMonths = new Set(compareItems.map((it) => it.month)).size;
      const divisor = activeCompareMonths > 0 ? activeCompareMonths : periodSpec.compareMonths.length;
      compareTotal = round2(compareTotal / divisor);
    }

    const hasComparison = periodMode !== 'evolution' && compareItems.length > 0;
    const diffAbs = hasComparison ? round2(primaryTotal - compareTotal) : null;
    const diffPct =
      hasComparison && compareTotal > 0
        ? ((primaryTotal - compareTotal) / compareTotal) * 100
        : null;

    return {
      primaryTotal,
      totalDiscounts,
      purchaseCount: primaryPurchaseIds.size,
      compareTotal,
      hasComparison,
      diffAbs,
      diffPct,
    };
  }, [primaryItems, compareItems, periodSpec, periodMode]);

  // Evolution chart data
  const evolutionSeries = useMemo(() => {
    const months =
      periodMode === 'evolution'
        ? periodSpec.primaryMonths
        : getLastNMonths(6, currentMonth);
    const byMonth = new Map<string, { total: number; purchases: Set<string> }>();
    months.forEach((m) => byMonth.set(m, { total: 0, purchases: new Set() }));

    filteredItems.forEach((it) => {
      const bucket = byMonth.get(it.month);
      if (bucket) {
        bucket.total = round2(bucket.total + it.total_price);
        bucket.purchases.add(it.purchase_id);
      }
    });

    return months.map((m) => {
      const b = byMonth.get(m)!;
      return {
        month: m,
        label: formatMonthShort(m),
        total: b.total,
        count: b.purchases.size,
      };
    });
  }, [filteredItems, periodMode, periodSpec.primaryMonths, currentMonth]);

  // Breakdown by Sector
  const sectorBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; total: number }>();
    primaryItems.forEach((it) => {
      const cur = map.get(it.sector_id) || { name: it.sector_name, total: 0 };
      cur.total = round2(cur.total + it.total_price);
      map.set(it.sector_id, cur);
    });
    const grand = kpis.primaryTotal;
    return Array.from(map.entries())
      .map(([id, v]) => ({
        id,
        name: v.name,
        total: v.total,
        pct: grand > 0 ? (v.total / grand) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [primaryItems, kpis.primaryTotal]);

  // Breakdown by Purchase Type
  const typeBreakdown = useMemo(() => {
    const map = new Map<PurchaseType, number>();
    primaryItems.forEach((it) => {
      map.set(it.purchase_type, round2((map.get(it.purchase_type) || 0) + it.total_price));
    });
    const grand = kpis.primaryTotal;
    return PURCHASE_TYPES.map((t) => {
      const total = map.get(t) || 0;
      return {
        name: t,
        total,
        pct: grand > 0 ? (total / grand) * 100 : 0,
      };
    })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [primaryItems, kpis.primaryTotal]);

  // Product Base X-Ray Table
  const xrayRows = useMemo(() => {
    interface Agg {
      productName: string;
      sectorName: string;
      unit: UnitType;
      qtySum: number;
      totalSum: number;
      months: Set<string>;
    }

    const currMap = new Map<string, Agg>();
    const prevMap = new Map<string, Agg>();

    const accumulate = (map: Map<string, Agg>, items: PurchaseItem[]) => {
      items.forEach((it) => {
        const cur = map.get(it.base_product_id) || {
          productName: it.product_name,
          sectorName: it.sector_name,
          unit: it.default_unit,
          qtySum: 0,
          totalSum: 0,
          months: new Set<string>(),
        };
        cur.qtySum = round3(cur.qtySum + it.quantity);
        cur.totalSum = round2(cur.totalSum + it.total_price);
        cur.months.add(it.month);
        map.set(it.base_product_id, cur);
      });
    };

    accumulate(currMap, primaryItems);
    accumulate(prevMap, compareItems);

    const allIds = new Set<string>([...currMap.keys(), ...prevMap.keys()]);
    const rows: ProductXRayRow[] = [];

    allIds.forEach((pid) => {
      const c = currMap.get(pid);
      const p = prevMap.get(pid);
      const meta = c || p!;

      // Weighted average unit price = totalSum / qtySum (safe against division by zero)
      const currUnitPrice = c && c.qtySum > 0 ? round2(c.totalSum / c.qtySum) : null;
      const prevUnitPrice = p && p.qtySum > 0 ? round2(p.totalSum / p.qtySum) : null;

      let prevQty = p ? p.qtySum : 0;
      let prevTotal = p ? p.totalSum : 0;
      if (periodSpec.isAverageCompare && p && p.months.size > 0) {
        const activeCompareMonths = new Set(compareItems.map((it) => it.month)).size || 1;
        prevQty = round3(prevQty / activeCompareMonths);
        prevTotal = round2(prevTotal / activeCompareMonths);
      }

      const priceDiffAbs =
        currUnitPrice !== null && prevUnitPrice !== null
          ? round2(currUnitPrice - prevUnitPrice)
          : null;
      const priceDiffPct =
        currUnitPrice !== null && prevUnitPrice !== null && prevUnitPrice > 0
          ? ((currUnitPrice - prevUnitPrice) / prevUnitPrice) * 100
          : null;

      rows.push({
        productId: pid,
        productName: meta.productName,
        sectorName: meta.sectorName,
        unit: meta.unit,
        prevUnitPrice,
        currUnitPrice,
        priceDiffAbs,
        priceDiffPct,
        prevQty,
        currQty: c ? c.qtySum : 0,
        currTotal: c ? c.totalSum : 0,
        prevTotal,
      });
    });

    return rows;
  }, [primaryItems, compareItems, periodSpec.isAverageCompare]);

  const topPriceIncreases = useMemo(() => {
    return xrayRows
      .filter((r) => r.priceDiffPct !== null && r.priceDiffPct > 0.05)
      .sort((a, b) => (b.priceDiffPct ?? 0) - (a.priceDiffPct ?? 0))
      .slice(0, 5);
  }, [xrayRows]);

  const topBudgetWeights = useMemo(() => {
    return xrayRows
      .filter((r) => r.currTotal > 0)
      .sort((a, b) => b.currTotal - a.currTotal)
      .slice(0, 5);
  }, [xrayRows]);

  const sortedFilteredXray = useMemo(() => {
    const q = xraySearch.trim().toLowerCase();
    const list = xrayRows.filter(
      (r) =>
        !q ||
        r.productName.toLowerCase().includes(q) ||
        r.sectorName.toLowerCase().includes(q)
    );
    const mult = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.productName.localeCompare(b.productName, 'pt-BR') * mult;
        case 'currPrice':
          return ((a.currUnitPrice ?? -1) - (b.currUnitPrice ?? -1)) * mult;
        case 'pricePct':
          return ((a.priceDiffPct ?? -9999) - (b.priceDiffPct ?? -9999)) * mult;
        case 'currQty':
          return (a.currQty - b.currQty) * mult;
        case 'currTotal':
        default:
          return (a.currTotal - b.currTotal) * mult;
      }
    });
  }, [xrayRows, xraySearch, sortKey, sortDir]);

  // Complete product history for modal
  const selectedProductHistory = useMemo(() => {
    if (!selectedProductId) return null;
    const items = completedItems
      .filter((it) => it.base_product_id === selectedProductId)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (items.length === 0) return null;
    const latest = items[items.length - 1];
    const chartData = items.map((it) => ({
      dateLabel: formatDateBR(it.date),
      unitPrice: it.unit_price > 0 ? it.unit_price : it.quantity > 0 ? round2(it.total_price / it.quantity) : 0,
      store: it.store_name,
      brand: it.receipt_description || it.product_name,
    }));
    const prices = chartData.map((d) => d.unitPrice).filter((p) => p > 0);
    return {
      productName: latest.product_name,
      sectorName: latest.sector_name,
      unit: latest.default_unit,
      items: [...items].reverse(),
      chartData,
      minPrice: prices.length > 0 ? Math.min(...prices) : 0,
      maxPrice: prices.length > 0 ? Math.max(...prices) : 0,
      avgPrice: prices.length > 0 ? round2(prices.reduce((a, b) => a + b, 0) / prices.length) : 0,
    };
  }, [selectedProductId, completedItems]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-50">Relatórios e Comparativos</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Análise baseada em compras concluídas · valores finais com desconto em R$
        </p>
      </div>

      {/* Combinable Filters + Period Controls */}
      <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-4 sm:p-5 space-y-4">
        {/* Top 3 combinable filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-400">Tipo de compra</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | PurchaseType)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Todos (Mês Completo)</option>
              {PURCHASE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-400">Setor</label>
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Todos os setores</option>
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-400">Mercado</label>
            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Todos os mercados</option>
              {knownStores.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Flexible Period Mode Selector */}
        <div className="pt-3 border-t border-[#2E3646] space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {(
              [
                { id: 'current_vs_prev', label: 'Mês atual vs. anterior' },
                { id: 'month_a_vs_b', label: 'Mês A vs. Mês B' },
                { id: 'current_vs_avg', label: 'Atual vs. Média N meses' },
                { id: 'evolution', label: 'Visão Anual / Evolução' },
              ] as { id: PeriodMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodMode(opt.id)}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  periodMode === opt.id
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                    : 'bg-[#0F172A] border-[#2E3646] text-slate-300 hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Contextual secondary period controls */}
          {periodMode === 'month_a_vs_b' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <label className="block text-xs text-slate-400">Mês principal (A)</label>
                <select
                  value={monthA}
                  onChange={(e) => setMonthA(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100"
                >
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthFull(m)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-slate-400">Comparar com (B)</label>
                <select
                  value={monthB}
                  onChange={(e) => setMonthB(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-sm text-slate-100"
                >
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthFull(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {periodMode === 'current_vs_avg' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-400">Comparar {formatMonthShort(currentMonth)} com a média dos últimos:</span>
              {[3, 4, 5, 6, 12].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setAvgMonthsN(n)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                    avgMonthsN === n
                      ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                      : 'bg-[#0F172A] border-[#2E3646] text-slate-300'
                  }`}
                >
                  {n} meses
                </button>
              ))}
            </div>
          )}

          {periodMode === 'evolution' && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {(['4', '5', '6', '12', 'year'] as const).map((span) => (
                  <button
                    key={span}
                    type="button"
                    onClick={() => setEvolutionSpan(span)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                      evolutionSpan === span
                        ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                        : 'bg-[#0F172A] border-[#2E3646] text-slate-300'
                    }`}
                  >
                    {span === 'year' ? 'Ano completo' : `${span} meses`}
                  </button>
                ))}
                {evolutionSpan === 'year' && (
                  <select
                    value={evolutionYear}
                    onChange={(e) => setEvolutionYear(parseInt(e.target.value, 10))}
                    className="min-h-[38px] px-3 rounded-lg bg-[#0F172A] border border-[#2E3646] text-xs text-slate-100"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F172A] border border-[#2E3646]">
                <button
                  type="button"
                  onClick={() => setEvolutionChartType('bar')}
                  className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    evolutionChartType === 'bar'
                      ? 'bg-[#1E293B] text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  Barras
                </button>
                <button
                  type="button"
                  onClick={() => setEvolutionChartType('line')}
                  className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    evolutionChartType === 'line'
                      ? 'bg-[#1E293B] text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  Linha
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* EMPTY STATE when no completed data exists at all */}
      {completedPurchases.length === 0 ? (
        <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-12 text-center space-y-3">
          <BarChart3 className="w-9 h-9 text-slate-500 mx-auto" />
          <h2 className="font-display text-lg font-bold text-slate-100">
            Sem compras concluídas ainda
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Assim que você conciliar sua primeira nota fiscal (ou lançar uma nota direto), os gráficos, comparações mensais e o raio-x de preços aparecerão aqui.
          </p>
        </div>
      ) : (
        <>
          {/* SUMMARY KPI CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Total gasto · {periodSpec.primaryLabel}</p>
              <p className="font-mono-num text-2xl font-bold text-slate-50">
                {formatBRL(kpis.primaryTotal)}
              </p>
              {periodMode !== 'evolution' && (
                <p className="text-xs text-slate-400 font-mono-num">
                  Ref. ({periodSpec.compareLabel}): {formatBRL(kpis.compareTotal)}
                </p>
              )}
              {kpis.totalDiscounts > 0 && (
                <p className="text-xs text-emerald-400 font-mono-num">
                  Descontos aplicados: -{formatBRL(kpis.totalDiscounts)}
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Quantidade de compras</p>
              <p className="font-mono-num text-2xl font-bold text-slate-50">
                {kpis.purchaseCount}
              </p>
              <p className="text-xs text-slate-400">
                {primaryItems.length} {primaryItems.length === 1 ? 'item registrado' : 'itens registrados'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Variação em reais</p>
              {kpis.diffAbs !== null ? (
                <>
                  <div className="flex items-center gap-1.5">
                    {kpis.diffAbs <= 0 ? (
                      <ArrowDownRight className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <ArrowUpRight className="w-5 h-5 text-rose-400 shrink-0" />
                    )}
                    <p
                      className={`font-mono-num text-2xl font-bold ${
                        kpis.diffAbs <= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatSignedBRL(kpis.diffAbs)}
                    </p>
                  </div>
                  <p className="text-xs text-slate-400">
                    {kpis.diffAbs <= 0 ? 'Economia frente à base' : 'Acima da base comparada'}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-mono-num text-2xl font-bold text-slate-500">—</p>
                  <p className="text-xs text-slate-500">Sem base para comparação</p>
                </>
              )}
            </div>

            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Variação percentual</p>
              {kpis.diffPct !== null ? (
                <>
                  <div className="flex items-center gap-1.5">
                    {kpis.diffPct <= 0 ? (
                      <TrendingDown className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <TrendingUp className="w-5 h-5 text-rose-400 shrink-0" />
                    )}
                    <p
                      className={`font-mono-num text-2xl font-bold ${
                        kpis.diffPct <= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatPercent(kpis.diffPct)}
                    </p>
                  </div>
                  <p className="text-xs text-slate-400">vs. {periodSpec.compareLabel}</p>
                </>
              ) : (
                <>
                  <p className="font-mono-num text-2xl font-bold text-slate-500">—</p>
                  <p className="text-xs text-slate-500">Sem base para cálculo</p>
                </>
              )}
            </div>
          </div>

          {/* MONTHLY EVOLUTION CHART (Prominent in Evolution mode, also helpful context in all modes) */}
          <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-100">
                  Evolução Mensal de Gastos
                </h2>
                <p className="text-xs text-slate-400">
                  {periodMode === 'evolution' ? periodSpec.primaryLabel : 'Últimos 6 meses'}
                </p>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {evolutionChartType === 'bar' ? (
                  <BarChart data={evolutionSeries} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2E3646" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="#94A3B8"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={86}
                      tickFormatter={(v: number) => formatBRL(v)}
                    />
                    <Tooltip
                      cursor={{ fill: '#263348', opacity: 0.45 }}
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        borderColor: '#2E3646',
                        borderRadius: '12px',
                        color: '#F8FAFC',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [formatBRL(Number(val) || 0), 'Total gasto']}
                    />
                    <Bar dataKey="total" fill="#10B981" radius={[8, 8, 0, 0]} maxBarSize={48} />
                  </BarChart>
                ) : (
                  <LineChart data={evolutionSeries} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2E3646" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="#94A3B8"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={86}
                      tickFormatter={(v: number) => formatBRL(v)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        borderColor: '#2E3646',
                        borderRadius: '12px',
                        color: '#F8FAFC',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [formatBRL(Number(val) || 0), 'Total gasto']}
                    />
                    <Line
                      type="monotone"
                      dataKey="total"
                      stroke="#10B981"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#10B981', strokeWidth: 0 }}
                      activeDot={{ r: 6, fill: '#34D399' }}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </section>

          {/* NO ITEMS IN SELECTED PERIOD NOTICE */}
          {primaryItems.length === 0 ? (
            <div className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-8 text-center text-sm text-slate-400">
              Nenhuma compra concluída encontrada para {periodSpec.primaryLabel} com os filtros aplicados.
            </div>
          ) : (
            <>
              {/* BREAKDOWN BY SECTOR & PURCHASE TYPE (Side-by-side on desktop) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Gastos por Setor */}
                <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-4">
                  <h2 className="font-display text-base font-bold text-slate-100">
                    Gastos por Setor
                  </h2>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={sectorBreakdown.slice(0, 6)}
                        layout="vertical"
                        margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#2E3646" horizontal={false} />
                        <XAxis
                          type="number"
                          stroke="#94A3B8"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v: number) => formatBRL(v)}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          stroke="#CBD5E1"
                          fontSize={12}
                          width={96}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: '#263348', opacity: 0.45 }}
                          contentStyle={{
                            backgroundColor: '#0F172A',
                            borderColor: '#2E3646',
                            borderRadius: '12px',
                            color: '#F8FAFC',
                            fontSize: '12px',
                          }}
                          formatter={(val: unknown) => [formatBRL(Number(val) || 0), 'Gasto']}
                        />
                        <Bar dataKey="total" radius={[0, 6, 6, 0]} maxBarSize={22}>
                          {sectorBreakdown.slice(0, 6).map((entry, idx) => (
                            <Cell key={entry.id} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="divide-y divide-[#2E3646] border-t border-[#2E3646]">
                    {sectorBreakdown.map((row) => (
                      <div key={row.id} className="py-2.5 flex items-center justify-between text-sm">
                        <span className="text-slate-200 truncate">{row.name}</span>
                        <div className="font-mono-num flex items-center gap-3 shrink-0">
                          <span className="text-xs text-slate-400">
                            {row.pct.toFixed(1).replace('.', ',')}%
                          </span>
                          <span className="font-semibold text-slate-100">
                            {formatBRL(row.total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Gastos por Tipo de Compra */}
                <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-4">
                  <h2 className="font-display text-base font-bold text-slate-100">
                    Gastos por Tipo de Compra
                  </h2>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={typeBreakdown}
                        margin={{ top: 8, right: 12, left: 8, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#2E3646" vertical={false} />
                        <XAxis
                          dataKey="name"
                          stroke="#CBD5E1"
                          fontSize={12}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#94A3B8"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          width={86}
                          tickFormatter={(v: number) => formatBRL(v)}
                        />
                        <Tooltip
                          cursor={{ fill: '#263348', opacity: 0.45 }}
                          contentStyle={{
                            backgroundColor: '#0F172A',
                            borderColor: '#2E3646',
                            borderRadius: '12px',
                            color: '#F8FAFC',
                            fontSize: '12px',
                          }}
                          formatter={(val: unknown) => [formatBRL(Number(val) || 0), 'Total']}
                        />
                        <Bar dataKey="total" radius={[8, 8, 0, 0]} maxBarSize={48}>
                          {typeBreakdown.map((entry, idx) => (
                            <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="divide-y divide-[#2E3646] border-t border-[#2E3646]">
                    {typeBreakdown.map((row) => (
                      <div key={row.name} className="py-2.5 flex items-center justify-between text-sm">
                        <span className="text-slate-200">{row.name}</span>
                        <div className="font-mono-num flex items-center gap-3 shrink-0">
                          <span className="text-xs text-slate-400">
                            {row.pct.toFixed(1).replace('.', ',')}%
                          </span>
                          <span className="font-semibold text-slate-100">
                            {formatBRL(row.total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* DESTAQUES: TOP 5 PRICE HIKES & TOP 5 BUDGET WEIGHTS */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-slate-100">
                      Top 5 maiores altas de preço (%)
                    </h2>
                    <TrendingUp className="w-4 h-4 text-rose-400" />
                  </div>
                  {topPriceIncreases.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4">
                      {periodMode === 'evolution'
                        ? 'Selecione um modo comparativo (ex.: Mês atual vs. anterior) para ver as maiores altas de preço.'
                        : 'Nenhum item registrou alta de preço frente ao período comparado.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#2E3646]">
                      {topPriceIncreases.map((item) => (
                        <button
                          key={item.productId}
                          type="button"
                          onClick={() => setSelectedProductId(item.productId)}
                          className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#263348]/40 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-100 truncate">
                              {item.productName}
                            </p>
                            <p className="font-mono-num text-xs text-slate-400">
                              {formatBRL(item.prevUnitPrice ?? 0)} → {formatBRL(item.currUnitPrice ?? 0)} / {item.unit}
                            </p>
                          </div>
                          <span className="font-mono-num text-sm font-semibold text-rose-400 shrink-0">
                            {formatPercent(item.priceDiffPct)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-slate-100">
                      Top 5 que mais pesaram no orçamento
                    </h2>
                    <BarChart3 className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="divide-y divide-[#2E3646]">
                    {topBudgetWeights.map((item) => (
                      <button
                        key={item.productId}
                        type="button"
                        onClick={() => setSelectedProductId(item.productId)}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#263348]/40 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-100 truncate">
                            {item.productName}
                          </p>
                          <p className="text-xs text-slate-400">
                            {item.sectorName} · {formatQty(item.currQty, item.unit)}
                          </p>
                        </div>
                        <span className="font-mono-num text-sm font-semibold text-slate-100 shrink-0">
                          {formatBRL(item.currTotal)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>

              {/* RAIO-X POR PRODUTO BASE */}
              <section className="rounded-2xl bg-[#1E293B] border border-[#2E3646] overflow-hidden">
                <div className="p-5 border-b border-[#2E3646] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-100">
                      Raio-X por Produto Base
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Toque em qualquer produto para abrir o histórico completo de marcas, mercados e evolução do preço
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={xraySearch}
                      onChange={(e) => setXraySearch(e.target.value)}
                      placeholder="Filtrar produto..."
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#0F172A] border border-[#2E3646] text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#2E3646] bg-[#162032] text-xs text-slate-400">
                        <th className="py-3 px-4 font-medium">
                          <button
                            type="button"
                            onClick={() => toggleSort('name')}
                            className="inline-flex items-center gap-1 hover:text-slate-100 cursor-pointer"
                          >
                            <span>Produto Base</span>
                            <ArrowUpDown className="w-3.5 h-3.5" />
                          </button>
                        </th>
                        <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleSort('currPrice')}
                            className="inline-flex items-center gap-1 hover:text-slate-100 cursor-pointer"
                          >
                            <span>Preço unit./kg (Ant. → Atual)</span>
                            <ArrowUpDown className="w-3.5 h-3.5" />
                          </button>
                        </th>
                        <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleSort('pricePct')}
                            className="inline-flex items-center gap-1 hover:text-slate-100 cursor-pointer"
                          >
                            <span>Variação</span>
                            <ArrowUpDown className="w-3.5 h-3.5" />
                          </button>
                        </th>
                        <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleSort('currQty')}
                            className="inline-flex items-center gap-1 hover:text-slate-100 cursor-pointer"
                          >
                            <span>Qtd (Ant. → Atual)</span>
                            <ArrowUpDown className="w-3.5 h-3.5" />
                          </button>
                        </th>
                        <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleSort('currTotal')}
                            className="inline-flex items-center gap-1 hover:text-slate-100 cursor-pointer"
                          >
                            <span>Total Gasto</span>
                            <ArrowUpDown className="w-3.5 h-3.5" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2E3646] text-sm">
                      {sortedFilteredXray.map((row) => (
                        <tr
                          key={row.productId}
                          onClick={() => setSelectedProductId(row.productId)}
                          className="hover:bg-[#263348]/60 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-slate-100">{row.productName}</p>
                            <p className="text-xs text-slate-400">
                              {row.sectorName} · {row.unit}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                            <span className="text-xs text-slate-400">
                              {row.prevUnitPrice !== null ? formatBRL(row.prevUnitPrice) : '—'}
                            </span>
                            <span className="text-slate-600 mx-1.5">→</span>
                            <span className="font-semibold text-slate-100">
                              {row.currUnitPrice !== null ? formatBRL(row.currUnitPrice) : '—'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                            {row.priceDiffAbs !== null && row.priceDiffPct !== null ? (
                              <div>
                                <span
                                  className={`font-semibold ${
                                    row.priceDiffPct < -0.05
                                      ? 'text-emerald-400'
                                      : row.priceDiffPct > 0.05
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {formatPercent(row.priceDiffPct)}
                                </span>
                                <p className="text-xs text-slate-400">
                                  {formatSignedBRL(row.priceDiffAbs)}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                            <span className="text-xs text-slate-400">
                              {row.prevQty > 0 ? formatQty(row.prevQty) : '—'}
                            </span>
                            <span className="text-slate-600 mx-1.5">→</span>
                            <span className="text-slate-100">
                              {row.currQty > 0 ? formatQty(row.currQty, row.unit) : '—'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-100 whitespace-nowrap">
                            {formatBRL(row.currTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* PRODUCT FULL HISTORY MODAL */}
      {selectedProductHistory && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 md:p-4">
          <div className="w-full max-w-2xl rounded-t-3xl md:rounded-2xl bg-[#1E293B] border border-[#2E3646] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#2E3646] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-slate-50 truncate">
                  {selectedProductHistory.productName}
                </h2>
                <p className="text-xs text-slate-400">
                  {selectedProductHistory.sectorName} · unidade {selectedProductHistory.unit} ·{' '}
                  {selectedProductHistory.items.length} compra(s) registrada(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProductId(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Min / Avg / Max strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-3.5">
                  <p className="text-[11px] text-slate-400">Menor preço</p>
                  <p className="font-mono-num text-base font-bold text-emerald-400">
                    {formatBRL(selectedProductHistory.minPrice)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-3.5">
                  <p className="text-[11px] text-slate-400">Preço médio</p>
                  <p className="font-mono-num text-base font-bold text-slate-100">
                    {formatBRL(selectedProductHistory.avgPrice)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] p-3.5">
                  <p className="text-[11px] text-slate-400">Maior preço</p>
                  <p className="font-mono-num text-base font-bold text-rose-400">
                    {formatBRL(selectedProductHistory.maxPrice)}
                  </p>
                </div>
              </div>

              {/* Price Evolution Line Chart */}
              <div className="space-y-2">
                <h3 className="font-display text-sm font-bold text-slate-200">
                  Evolução do preço por {selectedProductHistory.unit}
                </h3>
                <div className="h-52 w-full rounded-xl bg-[#0F172A] border border-[#2E3646] p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={selectedProductHistory.chartData}
                      margin={{ top: 8, right: 12, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#2E3646" vertical={false} />
                      <XAxis
                        dataKey="dateLabel"
                        stroke="#94A3B8"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        stroke="#94A3B8"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        width={76}
                        tickFormatter={(v: number) => formatBRL(v)}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#1E293B',
                          borderColor: '#2E3646',
                          borderRadius: '12px',
                          color: '#F8FAFC',
                          fontSize: '12px',
                        }}
                        formatter={(val: unknown) => [
                          `${formatBRL(Number(val) || 0)} / ${selectedProductHistory.unit}`,
                          'Preço unitário',
                        ]}
                      />
                      <Line
                        type="monotone"
                        dataKey="unitPrice"
                        stroke="#10B981"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#10B981', strokeWidth: 0 }}
                        activeDot={{ r: 6, fill: '#34D399' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Chronological Purchase Table */}
              <div className="space-y-2">
                <h3 className="font-display text-sm font-bold text-slate-200">
                  Histórico completo de compras
                </h3>
                <div className="rounded-xl bg-[#0F172A] border border-[#2E3646] divide-y divide-[#2E3646]">
                  {selectedProductHistory.items.map((it) => (
                    <div
                      key={it.id}
                      className="p-3.5 flex items-center justify-between gap-4 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-slate-100 font-medium truncate">
                          {formatDateBR(it.date)} · {it.store_name}
                        </p>
                        {it.receipt_description && (
                          <p className="font-mono-num text-xs text-slate-400 truncate">
                            {it.receipt_description}
                          </p>
                        )}
                        <p className="text-xs text-slate-500">
                          {it.purchase_type} · {formatQty(it.quantity, it.default_unit)}
                          {(it.discount || 0) > 0 && (
                            <span className="text-emerald-400 font-mono-num">
                              {' '}
                              · Desc. -{formatBRL(it.discount || 0)}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <p className="font-semibold text-emerald-400">
                          {formatBRL(it.unit_price)}/{it.default_unit}
                        </p>
                        <p className="text-xs text-slate-400">
                          Total {formatBRL(it.total_price)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
