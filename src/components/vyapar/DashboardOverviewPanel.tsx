import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  FileSpreadsheet,
  Landmark,
  Package,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { CurrencyCode, PosStateData } from '../../types/pos';
import { formatMoney } from '../../utils/posLogic';
import {
  computeBusinessDashboardMetrics,
  type DashboardRangePreset,
  type DashboardTrendPoint,
} from '../../utils/vyaparLogic';

interface DashboardOverviewPanelProps {
  state: PosStateData;
  currency: CurrencyCode;
  hideProfit: boolean;
  onNavigateSubTab?: (subTab: string) => void;
}

export const DashboardOverviewPanel: React.FC<DashboardOverviewPanelProps> = ({
  state,
  currency,
  hideProfit,
  onNavigateSubTab,
}) => {
  const [preset, setPreset] = useState<DashboardRangePreset>('30d');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [hoveredTrend, setHoveredTrend] = useState<DashboardTrendPoint | null>(null);

  const metrics = useMemo(
    () => computeBusinessDashboardMetrics(state, preset, customStart, customEnd),
    [state, preset, customStart, customEnd]
  );

  const maxSalesBar = useMemo(() => {
    const vals = metrics.trends.flatMap((t) => [t.sales, t.purchases, Math.abs(t.profit), 100]);
    return Math.max(...vals, 100);
  }, [metrics.trends]);

  const maxCashBar = useMemo(() => {
    const vals = metrics.trends.flatMap((t) => [t.cashIn, t.cashOut, 100]);
    return Math.max(...vals, 100);
  }, [metrics.trends]);

  const bankAccountsList = state.bankAccounts || [];
  const recentCustomerBankReceipts = useMemo(
    () =>
      [...(state.bankTransactions || [])]
        .filter((t) => t.txType === 'sale_receipt' || t.txType === 'khata_receipt')
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
        .slice(0, 6),
    [state.bankTransactions]
  );

  return (
    <div className="space-y-4">
      {/* Range Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            Business Dashboard Overview
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live cash flow, inventory valuation, receivables, payables, and net profit
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
                ['custom', 'Custom'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  preset === key
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="flex-1 sm:flex-initial min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="flex-1 sm:flex-initial min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100"
              />
            </div>
          )}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Net Sales</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(metrics.totalSales, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {metrics.salesCount} invoices
            {metrics.totalReturns > 0 ? ` · ${formatMoney(metrics.totalReturns, currency)} returns` : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Net Purchases</span>
            <ShoppingBag className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(metrics.totalPurchases, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {metrics.purchasesCount} bills · Exp: {formatMoney(metrics.totalExpenses, currency)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Cash & Bank</span>
            <Landmark className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(metrics.cashInHand + metrics.totalBankBalance, currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Cash: {formatMoney(metrics.cashInHand, currency)} · Bank: {formatMoney(metrics.totalBankBalance, currency)}
          </div>
        </div>

        <div className="bg-emerald-50/70 dark:bg-emerald-950/35 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <span>Net Business Profit</span>
            <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-lg sm:text-xl font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums whitespace-nowrap truncate">
            {hideProfit ? '••••••' : formatMoney(metrics.netBusinessProfit, currency)}
          </div>
          <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
            {hideProfit
              ? 'Profit visibility hidden'
              : `Gross: ${formatMoney(metrics.grossSalesProfit, currency)} · Other: ${formatMoney(metrics.otherIncome, currency)}`}
          </div>
        </div>
      </div>

      {/* Secondary Receivables / Payables / Stock / Pending Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>To Receive (Parties)</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(metrics.toReceive, currency)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Customer receivables & bills due
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>To Pay (Suppliers)</span>
            <ArrowUpRight className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(metrics.toPay, currency)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Supplier bills & ledger payables
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Stock Valuation</span>
            <Package className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {hideProfit ? '••••••' : formatMoney(metrics.stockValueCost, currency)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Retail worth: {formatMoney(metrics.stockValueRetail, currency)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Open Orders & Obligations</span>
            <Receipt className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {metrics.openOrdersCount + metrics.pendingOnlineOrdersCount} Active
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Cheques: {formatMoney(metrics.openChequesTotal, currency)} · Loans: {formatMoney(metrics.activeLoanBalance, currency)}
          </div>
        </div>
      </div>

      {/* Interactive Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Sales vs Purchases vs Net Profit */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Sales, Purchases & Profit Trend
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hoveredTrend
                  ? `${hoveredTrend.label} · Sale ${formatMoney(hoveredTrend.sales, currency)} · Purchase ${formatMoney(hoveredTrend.purchases, currency)} · Profit ${hideProfit ? '••••' : formatMoney(hoveredTrend.profit, currency)}`
                  : 'Hover a day column to inspect values'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> Sales
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" /> Purchases
              </span>
              {!hideProfit && (
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-amber-500 inline-block" /> Profit
                </span>
              )}
            </div>
          </div>

          {metrics.trends.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No sales or purchase activity in this period yet.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 560 190" className="w-full h-44 min-w-[380px]">
                {[0, 0.25, 0.5, 0.75, 1].map((r) => {
                  const y = 150 - r * 125;
                  return (
                    <line
                      key={r}
                      x1="20"
                      y1={y}
                      x2="545"
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeWidth="1"
                    />
                  );
                })}
                {metrics.trends.map((pt, i) => {
                  const step = 510 / Math.max(1, metrics.trends.length);
                  const xCenter = 32 + i * step + step / 2;
                  const barW = Math.min(18, Math.max(6, step * 0.28));
                  const sH = Math.max(2, (pt.sales / maxSalesBar) * 120);
                  const pH = Math.max(2, (pt.purchases / maxSalesBar) * 120);
                  return (
                    <g
                      key={pt.dateKey}
                      onMouseEnter={() => setHoveredTrend(pt)}
                      onMouseLeave={() => setHoveredTrend(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={xCenter - barW - 1}
                        y={150 - sH}
                        width={barW}
                        height={sH}
                        rx="3"
                        className="fill-emerald-600 dark:fill-emerald-500 opacity-90 hover:opacity-100"
                      />
                      <rect
                        x={xCenter + 1}
                        y={150 - pH}
                        width={barW}
                        height={pH}
                        rx="3"
                        className="fill-indigo-500 dark:fill-indigo-400 opacity-85 hover:opacity-100"
                      />
                      <text
                        x={xCenter}
                        y="170"
                        textAnchor="middle"
                        className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
                      >
                        {pt.label}
                      </text>
                    </g>
                  );
                })}
                {!hideProfit && metrics.trends.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={metrics.trends
                      .map((pt, i) => {
                        const step = 510 / Math.max(1, metrics.trends.length);
                        const x = 32 + i * step + step / 2;
                        const y = 150 - Math.max(0, (pt.profit / maxSalesBar) * 120);
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}
              </svg>
            </div>
          )}
        </div>

        {/* Chart 2: Cash Inflow vs Cash Outflow */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Cash Inflow vs Outflow
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily receipts from sales & income compared to expenses & purchases
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-500 inline-block" /> Cash In
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> Cash Out
              </span>
            </div>
          </div>

          {metrics.trends.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No cash movements recorded in this date range.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 560 190" className="w-full h-44 min-w-[380px]">
                {[0, 0.25, 0.5, 0.75, 1].map((r) => {
                  const y = 150 - r * 125;
                  return (
                    <line
                      key={r}
                      x1="20"
                      y1={y}
                      x2="545"
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeWidth="1"
                    />
                  );
                })}
                {metrics.trends.map((pt, i) => {
                  const step = 510 / Math.max(1, metrics.trends.length);
                  const xCenter = 32 + i * step + step / 2;
                  const barW = Math.min(18, Math.max(6, step * 0.28));
                  const inH = Math.max(2, (pt.cashIn / maxCashBar) * 120);
                  const outH = Math.max(2, (pt.cashOut / maxCashBar) * 120);
                  return (
                    <g
                      key={pt.dateKey}
                      onMouseEnter={() => setHoveredTrend(pt)}
                      onMouseLeave={() => setHoveredTrend(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={xCenter - barW - 1}
                        y={150 - inH}
                        width={barW}
                        height={inH}
                        rx="3"
                        className="fill-sky-500 dark:fill-sky-400 opacity-90 hover:opacity-100"
                      />
                      <rect
                        x={xCenter + 1}
                        y={150 - outH}
                        width={barW}
                        height={outH}
                        rx="3"
                        className="fill-rose-500 dark:fill-rose-400 opacity-85 hover:opacity-100"
                      />
                      <text
                        x={xCenter}
                        y="170"
                        textAnchor="middle"
                        className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
                      >
                        {pt.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* Bank, EasyPaisa & JazzCash Receipts */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Bank, EasyPaisa & JazzCash Receipts
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customer payments received into your configured Business Bank & Mobile Wallet accounts
            </p>
          </div>
          {onNavigateSubTab && (
            <button
              type="button"
              onClick={() => onNavigateSubTab('accounting_banks')}
              className="min-h-[36px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 text-xs font-bold cursor-pointer"
            >
              Open Bank & Wallet Ledger →
            </button>
          )}
        </div>

        {bankAccountsList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              No Bank or Mobile Wallet accounts added yet. Add <strong>EasyPaisa</strong>,{' '}
              <strong>JazzCash</strong>, or your <strong>Bank</strong> account to track customer digital receipts automatically.
            </div>
            {onNavigateSubTab && (
              <button
                type="button"
                onClick={() => onNavigateSubTab('accounting_banks')}
                className="min-h-[36px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                + Add EasyPaisa / JazzCash / Bank
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 content-start">
              {bankAccountsList.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {b.bankName}
                    </span>
                    {b.isDefault && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {b.accountTitle}
                  </div>
                  <div className="mt-1.5 font-mono text-base font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(b.currentBalance, currency)}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Customer Digital Receipts
              </div>
              {recentCustomerBankReceipts.length === 0 ? (
                <div className="p-4 text-xs text-slate-400 dark:text-slate-500 text-center">
                  No customer Wallet / Bank receipts recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentCustomerBankReceipts.map((tx) => (
                    <div
                      key={tx.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {tx.counterparty}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {tx.bankName}
                          {tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}
                          {tx.referenceNo ? ` · ${tx.referenceNo}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          +{formatMoney(tx.amount, currency)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {new Date(tx.date).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quick Launch Strip */}
      {onNavigateSubTab && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
            Quick Business Shortcuts
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            {[
              ['billing', 'Estimates & Orders'],
              ['purchases', 'Purchase Bills & Pay-Out'],
              ['accounting', 'Expenses, Bank & Loans'],
              ['reports', 'GST, P&L & Balance Sheet'],
              ['online_store', 'Online Store & Orders'],
              ['invoices', 'Sales Invoices & Profits'],
            ].map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => onNavigateSubTab(tab)}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 text-left leading-snug cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
