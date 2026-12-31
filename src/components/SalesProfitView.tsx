import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, Ban, Banknote, CalendarDays, FileText, Landmark, Pencil, Percent, Receipt, RotateCcw, Search, X } from 'lucide-react';
import type { BillingDoc, CurrencyCode, KhataPayment, Sale, SalesPeriod } from '../types/pos';
import {
  buildKhataRecoveryAllocationMap,
  computeSalesSummary,
  formatMoney,
  getSaleReturnInventorySummary,
  isBankOrDigitalMethod,
  isDateInPeriod,
  round2,
} from '../utils/posLogic';

interface SalesProfitViewProps {
  sales: Sale[];
  billingDocs?: BillingDoc[];
  khataPayments: KhataPayment[];
  currency: CurrencyCode;
  hideProfit: boolean;
  onViewReceipt: (sale: Sale) => void;
  onEditBill: (sale: Sale) => void;
  onEditDiscount: (sale: Sale) => void;
  onReturnSale?: (sale: Sale) => void;
  onOpenSaleReturn?: (sale?: Sale | null) => void;
  onVoidSale: (sale: Sale) => void;
  onUnvoidSale?: (sale: Sale) => void;
  onOpenReportPdf: (period: SalesPeriod) => void;
}

type DayTimelineEntry =
  | { kind: 'sale'; sortMs: number; sale: Sale }
  | { kind: 'recovery'; sortMs: number; payment: KhataPayment };

interface DayGroup {
  dayKey: string;
  sortTime: number;
  badge: string;
  dateTitle: string;
  entries: DayTimelineEntry[];
  activeCount: number;
  recoveryCount: number;
  daySales: number;
  dayCash: number;
  dayBank: number;
  dayProfit: number;
  dayUdhaarPending: number;
}

function getLocalDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const SalesProfitView: React.FC<SalesProfitViewProps> = ({
  sales,
  billingDocs = [],
  khataPayments,
  currency,
  hideProfit,
  onViewReceipt,
  onEditBill,
  onEditDiscount,
  onReturnSale,
  onOpenSaleReturn,
  onVoidSale,
  onUnvoidSale,
  onOpenReportPdf,
}) => {
  const [period, setPeriod] = useState<SalesPeriod>('daily');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'voided'>('all');
  const [search, setSearch] = useState('');

  const alloc = useMemo(
    () => buildKhataRecoveryAllocationMap(sales, khataPayments),
    [sales, khataPayments]
  );

  const summary = useMemo(
    () => computeSalesSummary(sales, khataPayments, period, new Date(), billingDocs),
    [sales, khataPayments, period, billingDocs]
  );

  const uniqueCustomersCount = useMemo(() => {
    const set = new Set<string>();
    for (const s of summary.activeSales) {
      set.add((s.customerName || 'Walk-in Customer').trim().toLowerCase());
    }
    for (const kp of summary.periodKhataPayments || []) {
      set.add((kp.customerName || kp.customerKey || 'Customer').trim().toLowerCase());
    }
    return set.size;
  }, [summary.activeSales, summary.periodKhataPayments]);

  const visibleInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sales
      .filter((s) => isDateInPeriod(s.date, period))
      .filter((s) =>
        statusFilter === 'voided'
          ? s.status === 'Voided'
          : statusFilter === 'active'
          ? s.status !== 'Voided'
          : true
      )
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    if (!q) return list;
    return list.filter(
      (s) =>
        s.id.toLowerCase().includes(q) ||
        (s.customerName || '').toLowerCase().includes(q) ||
        (s.pharmacist || '').toLowerCase().includes(q)
    );
  }, [sales, period, statusFilter, search]);

  const visibleRecoveries = useMemo(() => {
    if (statusFilter === 'voided') return [];
    const q = search.trim().toLowerCase();
    const list = khataPayments
      .filter((kp) => isDateInPeriod(kp.date, period))
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    if (!q) return list;
    return list.filter(
      (kp) =>
        kp.id.toLowerCase().includes(q) ||
        (kp.customerName || '').toLowerCase().includes(q) ||
        (kp.note || '').toLowerCase().includes(q) ||
        'udhaar'.includes(q) ||
        'khata'.includes(q)
    );
  }, [khataPayments, period, statusFilter, search]);

  const groupedByDay = useMemo<DayGroup[]>(() => {
    const now = new Date();
    const todayKey = getLocalDayKey(now);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = getLocalDayKey(yesterday);

    const groups = new Map<string, DayGroup>();

    const ensureGroup = (dateStr: string): DayGroup => {
      const d = new Date(dateStr);
      const valid = !Number.isNaN(d.getTime());
      const dayKey = valid ? getLocalDayKey(d) : 'unknown';
      let g = groups.get(dayKey);
      if (!g) {
        const badge =
          dayKey === todayKey ? 'TODAY' : dayKey === yesterdayKey ? 'YESTERDAY' : '24H DAY';
        const dateTitle = valid
          ? d.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : 'Unknown Date';
        g = {
          dayKey,
          sortTime: valid ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() : 0,
          badge,
          dateTitle,
          entries: [],
          activeCount: 0,
          recoveryCount: 0,
          daySales: 0,
          dayCash: 0,
          dayBank: 0,
          dayProfit: 0,
          dayUdhaarPending: 0,
        };
        groups.set(dayKey, g);
      }
      return g;
    };

    for (const s of visibleInvoices) {
      const g = ensureGroup(s.date);
      g.entries.push({ kind: 'sale', sortMs: Date.parse(s.date) || 0, sale: s });
      if (s.status !== 'Voided') {
        const real = alloc.getSaleInitialRealization(s);
        g.activeCount += 1;
        g.daySales = round2(g.daySales + real.initialReceived);
        if (isBankOrDigitalMethod(s.paymentMethod, s.bankAccountId)) {
          g.dayBank = round2(g.dayBank + real.initialReceived);
        } else {
          g.dayCash = round2(g.dayCash + real.initialReceived);
        }
        g.dayProfit = round2(g.dayProfit + real.profit);
        if (s.paymentMethod === 'Udhaar') {
          g.dayUdhaarPending = round2(g.dayUdhaarPending + Math.max(0, Number(s.pendingBalance) || 0));
        }
      }
    }

    for (const kp of visibleRecoveries) {
      const rec = alloc.getRecoveryRealization(kp);
      if (rec.revenue <= 0.0001) continue;
      const g = ensureGroup(kp.date);
      g.entries.push({ kind: 'recovery', sortMs: Date.parse(kp.date) || 0, payment: kp });
      g.recoveryCount += 1;
      g.daySales = round2(g.daySales + rec.revenue);
      if (isBankOrDigitalMethod(kp.method, kp.bankAccountId)) {
        g.dayBank = round2(g.dayBank + rec.revenue);
      } else {
        g.dayCash = round2(g.dayCash + rec.revenue);
      }
      g.dayProfit = round2(g.dayProfit + rec.profit);
    }

    const sortedGroups = Array.from(groups.values()).sort((a, b) => b.sortTime - a.sortTime);
    for (const g of sortedGroups) {
      g.entries.sort((a, b) => b.sortMs - a.sortMs);
    }
    return sortedGroups;
  }, [visibleInvoices, visibleRecoveries, alloc]);

  return (
    <div className="space-y-4">
      {/* 4 Enhanced KPI Cards — 2x2 Grid (2 upper, 2 lower) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
            1. Total Sales (Bank + Cash)
          </div>
          <div className="mt-1 font-mono text-[15px] sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums truncate">
            {formatMoney(summary.totalSales, currency)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[11px] font-mono font-bold tabular-nums">
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <Banknote className="w-3 h-3 shrink-0" />
              <span>Cash: {formatMoney(summary.totalCashReceived, currency)}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400">
              <Landmark className="w-3 h-3 shrink-0" />
              <span>Bank: {formatMoney(summary.totalBankReceived, currency)}</span>
            </span>
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
            {summary.activeSales.length} {summary.activeSales.length === 1 ? 'bill' : 'bills'}
            {(summary.periodKhataPayments?.length || 0) > 0
              ? ` · +${summary.periodKhataPayments?.length} Udhaar recv`
              : ''}
            {summary.voidedCount > 0 ? ` · ${summary.voidedCount} voided` : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
            2. Purchase Cost
          </div>
          <div className="mt-1 font-mono text-[15px] sm:text-xl font-extrabold text-slate-800 dark:text-slate-200 tabular-nums truncate">
            {hideProfit ? '••••••' : formatMoney(summary.totalCost, currency)}
          </div>
          <div className="mt-1.5 text-[10.5px] sm:text-xs text-emerald-700 dark:text-emerald-400 font-semibold leading-snug tabular-nums">
            Udhaar Recv: {formatMoney(summary.khataRecoveries, currency)}
          </div>
        </div>

        <div className="bg-emerald-50/70 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-3 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 leading-tight">
            3. Net Profit
          </div>
          <div className="mt-1 font-mono text-[15px] sm:text-xl font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums truncate">
            {hideProfit ? '••••••' : formatMoney(summary.totalProfit, currency)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            {hideProfit ? 'Profit Hidden' : `Margin: ${summary.marginPct.toFixed(1)}%`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 min-w-0">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
            4. Pending Udhaar (Excl.)
          </div>
          <div className="mt-1 font-mono text-[15px] sm:text-xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums truncate">
            {formatMoney(summary.udhaarPending, currency)}
          </div>
          <div className="mt-1 text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug tabular-nums">
            {uniqueCustomersCount} {uniqueCustomersCount === 1 ? 'customer' : 'customers'}
            {!hideProfit ? ` · Avg: ${formatMoney(summary.avgProfitPerBill, currency)}` : ''}
          </div>
        </div>
      </div>

      {/* Filters & 80mm PDF Report Controls */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div className="grid grid-cols-2 min-[420px]:grid-cols-4 sm:flex sm:flex-wrap items-center gap-1.5">
            {(
              [
                ['daily', 'Today'],
                ['weekly', '7 Days'],
                ['monthly', 'This Month'],
                ['all', 'All Time'],
              ] as const
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`min-h-[38px] px-2 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  period === p
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All Bills'],
                ['active', 'Active'],
                ['voided', `Voided (${summary.voidedCount})`],
              ] as const
            ).map(([st, label]) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  statusFilter === st
                    ? st === 'voided'
                      ? 'bg-rose-700 text-white'
                      : 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 lg:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, customer, staff..."
              className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-xs focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                title="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
            80mm PDF Reports
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-wrap items-center gap-2">
            {(
              [
                ['daily', 'Daily PDF'],
                ['weekly', 'Weekly PDF'],
                ['monthly', 'Monthly PDF'],
                ['all', 'All-Time PDF'],
              ] as const
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                onClick={() => onOpenReportPdf(p)}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center lg:justify-start gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
            {onOpenSaleReturn && (
              <button
                type="button"
                onClick={() => onOpenSaleReturn(null)}
                className="min-h-[38px] px-3 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-xs font-extrabold text-rose-700 dark:text-rose-300 flex items-center justify-center lg:justify-start gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Return Item / Bill</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop Sales Table with 24-Hour Day Separators (lg+) */}
      <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="p-3.5">Invoice &amp; Time</th>
                <th className="p-3.5">Customer &amp; Items</th>
                <th className="p-3.5">Payment</th>
                <th className="p-3.5">Sale Counted</th>
                <th className="p-3.5">Net Profit</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {groupedByDay.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
                    No sales or Udhaar recoveries in this period.
                  </td>
                </tr>
              ) : (
                groupedByDay.map((group) => (
                  <React.Fragment key={group.dayKey}>
                    <tr className="bg-slate-800 dark:bg-slate-950 text-white">
                      <td colSpan={6} className="px-3.5 py-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 font-extrabold flex-wrap">
                            <CalendarDays className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-[10px] tracking-wider">
                              {group.badge}
                            </span>
                            <span>{group.dateTitle}</span>
                            <span className="text-slate-300 font-medium">
                              ({group.activeCount} {group.activeCount === 1 ? 'bill' : 'bills'}
                              {group.recoveryCount > 0
                                ? ` · ${group.recoveryCount} Udhaar recv`
                                : ''}
                              )
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-x-3.5 gap-y-1 font-mono font-bold tabular-nums">
                            <span className="text-emerald-200 text-[11px]">
                              Cash: {formatMoney(group.dayCash, currency)}
                            </span>
                            <span className="text-sky-300 text-[11px]">
                              Bank: {formatMoney(group.dayBank, currency)}
                            </span>
                            <span className="text-white">
                              Bank + Cash: {formatMoney(group.daySales, currency)}
                            </span>
                            {group.dayUdhaarPending > 0.009 && (
                              <span className="text-amber-300 text-[11px]">
                                Pending Udhaar: {formatMoney(group.dayUdhaarPending, currency)}
                              </span>
                            )}
                            {!hideProfit && (
                              <span className="text-emerald-300">
                                Bachat: {formatMoney(group.dayProfit, currency)}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                    {group.entries.map((entry) => {
                      if (entry.kind === 'recovery') {
                        const kp = entry.payment;
                        const rec = alloc.getRecoveryRealization(kp);
                        return (
                          <tr
                            key={`kp-${kp.id}`}
                            className="bg-emerald-50/45 dark:bg-emerald-950/20 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/35"
                          >
                            <td className="p-3.5">
                              <div className="font-mono font-bold text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                                <span>{kp.id}</span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {new Date(kp.date).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </td>
                            <td className="p-3.5">
                              <div className="font-bold text-xs text-slate-900 dark:text-slate-100">
                                {kp.customerName}
                              </div>
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                                Udhaar Received{kp.note ? ` · ${kp.note}` : ' · Saved in day sale'}
                              </div>
                            </td>
                            <td className="p-3.5 text-xs">
                              <span className="inline-block px-2 py-0.5 rounded font-bold text-[11px] bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                                Udhaar Recv · {kp.method}
                                {kp.bankAccountName ? ` (${kp.bankAccountName})` : ''}
                              </span>
                            </td>
                            <td className="p-3.5 font-mono font-extrabold text-xs text-emerald-800 dark:text-emerald-300 tabular-nums">
                              +{formatMoney(rec.revenue, currency)}
                            </td>
                            <td className="p-3.5 font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {hideProfit ? '••••' : formatMoney(rec.profit, currency)}
                            </td>
                            <td className="p-3.5 text-right">
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                Khata Recovery
                              </span>
                            </td>
                          </tr>
                        );
                      }

                      const s = entry.sale;
                      const isVoided = s.status === 'Voided';
                      const retSummary = getSaleReturnInventorySummary(s, billingDocs);
                      const isFullyReturned = !isVoided && retSummary.isFullyReturned;
                      const hasActiveReturn = !isVoided && retSummary.hasActiveReturn;
                      const real = alloc.getSaleInitialRealization(s);
                      const hasDeferredUdhaar = !isVoided && real.udhaarDeferred > 0.009;
                      return (
                        <tr
                          key={s.id}
                          className={
                            isVoided
                              ? 'bg-slate-50/70 dark:bg-slate-900/50 opacity-60'
                              : hasDeferredUdhaar && real.initialReceived <= 0.009
                              ? 'bg-amber-50/30 dark:bg-amber-950/10 hover:bg-amber-50/55 dark:hover:bg-amber-950/20'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="p-3.5">
                            <div className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">{s.id}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {new Date(s.date).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-xs text-slate-900 dark:text-slate-100">{s.customerName}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {s.items.length} items · By {s.pharmacist || 'Staff'}
                              {(Number(s.serviceFee) || 0) > 0 && (
                                <span className="ml-1.5 text-indigo-700 dark:text-indigo-300 font-semibold">
                                  · +{formatMoney(Number(s.serviceFee) || 0, currency)} fee
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-xs">
                            <span
                              className={`inline-block px-2 py-0.5 rounded font-bold text-[11px] ${
                                isVoided
                                  ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                                  : s.status === 'Paid'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {s.paymentMethod}
                              {s.bankAccountName ? ` (${s.bankAccountName})` : ''} · {s.status}
                            </span>
                            {s.pendingBalance > 0.009 && !isVoided && (
                              <div className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                                Pending: {formatMoney(s.pendingBalance, currency)} (Not in sale)
                              </div>
                            )}
                            {hasDeferredUdhaar && s.pendingBalance <= 0.009 && !isVoided && (
                              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-0.5">
                                Udhaar settled on recovery day
                              </div>
                            )}
                            {(Number(s.returnedAmount) || 0) > 0.009 && !isVoided && (
                              <div className="text-[11px] font-mono font-bold text-rose-700 dark:text-rose-400 mt-0.5">
                                {(Number(s.returnedAmount) || 0) >= (Number(s.grandTotal) || 0) - 0.01
                                  ? `Fully Returned (${formatMoney(Number(s.returnedAmount) || 0, currency)})`
                                  : `Returned: ${formatMoney(Number(s.returnedAmount) || 0, currency)}`}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 font-mono text-xs tabular-nums">
                            <div className="font-extrabold text-slate-900 dark:text-slate-100">
                              {isVoided
                                ? formatMoney(s.grandTotal, currency)
                                : formatMoney(real.initialReceived, currency)}
                            </div>
                            {hasDeferredUdhaar && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Bill: {formatMoney(s.grandTotal, currency)} · Udhaar:{' '}
                                {formatMoney(real.udhaarDeferred, currency)}
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {isVoided ? '—' : hideProfit ? '••••' : formatMoney(real.profit, currency)}
                          </td>
                          <td className="p-3.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onViewReceipt(s)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>Receipt</span>
                              </button>
                              {!isVoided ? (
                                <>
                                  {isFullyReturned ? (
                                    <span className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-bold">
                                      Returned
                                    </span>
                                  ) : (
                                    <>
                                      {onReturnSale && (
                                        <button
                                          type="button"
                                          onClick={() => onReturnSale(s)}
                                          title="Return items / Create Credit Note"
                                          aria-label={`Return items for invoice ${s.id}`}
                                          className="px-2 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                          <span>Return</span>
                                        </button>
                                      )}
                                      {!hasActiveReturn && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => onEditBill(s)}
                                            title="Edit items in POS"
                                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                            <span>Edit</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onEditDiscount(s)}
                                            title="Edit overall discount"
                                            aria-label={`Edit discount for invoice ${s.id}`}
                                            className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 cursor-pointer"
                                          >
                                            <Percent className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onVoidSale(s)}
                                            title="Void invoice & restore stock"
                                            aria-label={`Void invoice ${s.id}`}
                                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 cursor-pointer"
                                          >
                                            <Ban className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </>
                                  )}
                                </>
                              ) : (
                                onUnvoidSale && (
                                  <button
                                    type="button"
                                    onClick={() => onUnvoidSale(s)}
                                    title="Unvoid invoice & restore to active sales"
                                    aria-label={`Unvoid invoice ${s.id}`}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Unvoid</span>
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile & Tablet Cards with 24-Hour Day Separators (1-col phone, 2-col tablet) */}
      <div className="lg:hidden space-y-3">
        {groupedByDay.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
            No sales or Udhaar recoveries in this period.
          </div>
        ) : (
          groupedByDay.map((group) => (
            <div key={group.dayKey} className="space-y-2">
              <div className="rounded-xl bg-slate-800 dark:bg-slate-950 border border-transparent dark:border-slate-800 text-white px-3 py-2 text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-extrabold min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-[9px] shrink-0">
                      {group.badge}
                    </span>
                    <span className="truncate">{group.dateTitle}</span>
                  </div>
                  <div className="font-mono font-bold tabular-nums shrink-0 text-right">
                    <span>Bank+Cash: {formatMoney(group.daySales, currency)}</span>
                    {!hideProfit && (
                      <span className="text-emerald-300 ml-1.5">
                        +{formatMoney(group.dayProfit, currency)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="pt-1 border-t border-slate-700/70 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px] font-semibold tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="text-emerald-200">
                      Cash: {formatMoney(group.dayCash, currency)}
                    </span>
                    <span className="text-sky-300">
                      Bank: {formatMoney(group.dayBank, currency)}
                    </span>
                  </div>
                  {group.dayUdhaarPending > 0.009 && (
                    <span className="text-amber-300">
                      Pending: {formatMoney(group.dayUdhaarPending, currency)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {group.entries.map((entry) => {
                  if (entry.kind === 'recovery') {
                    const kp = entry.payment;
                    const rec = alloc.getRecoveryRealization(kp);
                    return (
                      <div
                        key={`kp-m-${kp.id}`}
                        className="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                              <span>UDHAAR RECEIVED · {kp.id}</span>
                            </div>
                            <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                              {kp.customerName}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">
                              {new Date(kp.date).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })} · {kp.method}
                              {kp.bankAccountName ? ` (${kp.bankAccountName})` : ''}
                              {kp.note ? ` · ${kp.note}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-extrabold text-sm text-emerald-800 dark:text-emerald-300 tabular-nums">
                              +{formatMoney(rec.revenue, currency)}
                            </div>
                            {!hideProfit && (
                              <div className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                +{formatMoney(rec.profit, currency)}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const s = entry.sale;
                  const isVoided = s.status === 'Voided';
                  const retSummary = getSaleReturnInventorySummary(s, billingDocs);
                  const isFullyReturned = !isVoided && retSummary.isFullyReturned;
                  const hasActiveReturn = !isVoided && retSummary.hasActiveReturn;
                  const real = alloc.getSaleInitialRealization(s);
                  const hasDeferredUdhaar = !isVoided && real.udhaarDeferred > 0.009;
                  return (
                    <div
                      key={s.id}
                      className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 ${
                        isVoided ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">{s.id}</div>
                          <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">{s.customerName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {new Date(s.date).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })} · {s.paymentMethod}
                            {s.bankAccountName ? ` (${s.bankAccountName})` : ''} ({s.status})
                          </div>
                          {hasDeferredUdhaar && (
                            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                              Bill: {formatMoney(s.grandTotal, currency)} · Udhaar Excl:{' '}
                              {formatMoney(real.udhaarDeferred, currency)}
                            </div>
                          )}
                          {(Number(s.returnedAmount) || 0) > 0.009 && !isVoided && (
                            <div className="text-[11px] font-mono font-bold text-rose-700 dark:text-rose-400 mt-0.5">
                              {isFullyReturned
                                ? `Fully Returned (${formatMoney(Number(s.returnedAmount) || 0, currency)})`
                                : `Returned: ${formatMoney(Number(s.returnedAmount) || 0, currency)}`}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                            {isVoided
                              ? formatMoney(s.grandTotal, currency)
                              : formatMoney(real.initialReceived, currency)}
                          </div>
                          {!isVoided && !hideProfit && (
                            <div className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              +{formatMoney(real.profit, currency)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => onViewReceipt(s)}
                          className="min-h-[38px] flex-1 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold"
                        >
                          Receipt
                        </button>
                        {!isVoided ? (
                          isFullyReturned ? (
                            <span className="min-h-[38px] px-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center">
                              Fully Returned
                            </span>
                          ) : (
                            <>
                              {onReturnSale && (
                                <button
                                  type="button"
                                  onClick={() => onReturnSale(s)}
                                  aria-label={`Return items for invoice ${s.id}`}
                                  className="min-h-[38px] px-3 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                                >
                                  Return
                                </button>
                              )}
                              {!hasActiveReturn && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onEditBill(s)}
                                    className="min-h-[38px] flex-1 px-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                                  >
                                    Edit Bill
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onEditDiscount(s)}
                                    className="min-h-[38px] px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold cursor-pointer"
                                  >
                                    Disc
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onVoidSale(s)}
                                    aria-label={`Void invoice ${s.id}`}
                                    className="min-h-[38px] px-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
                                  >
                                    Void
                                  </button>
                                </>
                              )}
                            </>
                          )
                        ) : (
                          onUnvoidSale && (
                            <button
                              type="button"
                              onClick={() => onUnvoidSale(s)}
                              aria-label={`Unvoid invoice ${s.id}`}
                              className="min-h-[38px] flex-1 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Unvoid / Restore</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
