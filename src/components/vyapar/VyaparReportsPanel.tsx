import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { CurrencyCode, PosStateData } from '../../types/pos';
import { getGroupedKhataAccounts } from '../../utils/posLogic';
import {
  buildCsvContent,
  type DashboardRangePreset,
  generateVyaparReport,
  type VyaparReportCategory,
  type VyaparReportKey,
  type VyaparReportTable,
} from '../../utils/vyaparLogic';

interface VyaparReportsPanelProps {
  state: PosStateData;
  currency: CurrencyCode;
  onPrintReport: (report: VyaparReportTable) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const REPORT_MENU: Array<{
  category: VyaparReportCategory;
  label: string;
  items: Array<{ key: VyaparReportKey; title: string }>;
}> = [
  {
    category: 'financial',
    label: 'Financial & Transaction',
    items: [
      { key: 'profit_loss', title: 'Profit & Loss Statement' },
      { key: 'bill_wise_profit', title: 'Bill-wise Profit & Loss' },
      { key: 'balance_sheet', title: 'Balance Sheet' },
      { key: 'cash_flow', title: 'Cash Flow Statement' },
      { key: 'all_transactions', title: 'All Transactions Log' },
    ],
  },
  {
    category: 'party',
    label: 'Party Reports',
    items: [
      { key: 'all_parties_dues', title: 'All Parties Dues & Payables' },
      { key: 'party_statement', title: 'Party Statement' },
      { key: 'party_wise_pl', title: 'Party-wise Profit & Loss' },
      { key: 'party_by_items', title: 'Party Report by Items' },
      { key: 'sale_purchase_by_group', title: 'Sale/Purchase by Party Group' },
    ],
  },
  {
    category: 'item_stock',
    label: 'Item & Stock Reports',
    items: [
      { key: 'stock_summary', title: 'Stock Summary & Valuation' },
      { key: 'low_stock_summary', title: 'Low Stock Summary' },
      { key: 'item_wise_pl', title: 'Item-wise Profit & Loss' },
      { key: 'item_detail_movement', title: 'Item Detail Movement' },
      { key: 'item_by_party', title: 'Item Report by Party' },
    ],
  },
  {
    category: 'tax',
    label: 'Tax & GST Reports',
    items: [
      { key: 'gstr_1', title: 'GSTR-1 (Outward Sales Tax)' },
      { key: 'gstr_2', title: 'GSTR-2 (Inward Purchase Credit)' },
      { key: 'gstr_3b', title: 'GSTR-3B (Monthly Tax Return)' },
      { key: 'gstr_9_annual', title: 'GSTR-9 (Annual Tax Summary)' },
      { key: 'hsn_summary', title: 'HSN / SAC Summary' },
    ],
  },
  {
    category: 'order_expense',
    label: 'Orders & Expenses',
    items: [
      { key: 'open_closed_orders', title: 'Open / Closed Orders' },
      { key: 'expense_by_category', title: 'Expense by Category' },
    ],
  },
];

export const VyaparReportsPanel: React.FC<VyaparReportsPanelProps> = ({
  state,
  currency,
  onPrintReport,
  onNotify,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<VyaparReportCategory>('financial');
  const [reportKey, setReportKey] = useState<VyaparReportKey>('profit_loss');
  const [preset, setPreset] = useState<DashboardRangePreset>('30d');
  const [selectedPartyKey, setSelectedPartyKey] = useState('');

  const parties = useMemo(
    () =>
      getGroupedKhataAccounts(
        state.sales || [],
        state.khataPayments || [],
        undefined,
        state.khataParties || [],
        state.khataEntries || []
      ),
    [state.sales, state.khataPayments, state.khataParties, state.khataEntries]
  );

  const report = useMemo(
    () =>
      generateVyaparReport({
        key: reportKey,
        state,
        currency,
        preset,
        selectedPartyKey: selectedPartyKey || parties[0]?.key,
      }),
    [reportKey, state, currency, preset, selectedPartyKey, parties]
  );

  const currentCatObj = REPORT_MENU.find((c) => c.category === selectedCategory) || REPORT_MENU[0];

  const handleDownloadCsv = () => {
    const csv = buildCsvContent(report.headers, report.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.title.replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify(`Downloaded ${report.title} CSV`, 'success');
  };

  return (
    <div className="space-y-4">
      {/* Category Selector & Date Range */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
            {REPORT_MENU.map((cat, idx) => (
              <button
                key={cat.category}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.category);
                  setReportKey(cat.items[0].key);
                }}
                className={`min-h-[38px] px-3 rounded-xl text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  REPORT_MENU.length % 2 === 1 && idx === REPORT_MENU.length - 1
                    ? 'col-span-2 sm:col-span-1'
                    : ''
                } ${
                  selectedCategory === cat.category
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 sm:flex items-center gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer ${
                  preset === k
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Report Items inside Category */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          {currentCatObj.items.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setReportKey(item.key)}
              className={`min-h-[36px] px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-xs font-bold text-center cursor-pointer transition-colors ${
                currentCatObj.items.length % 2 === 1 && idx === currentCatObj.items.length - 1
                  ? 'col-span-2 sm:col-span-1'
                  : ''
              } ${
                reportKey === item.key
                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {item.title}
            </button>
          ))}
        </div>
      </div>

      {/* Report Header & Exports */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {report.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{report.subtitle}</p>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            {reportKey === 'party_statement' && parties.length > 0 && (
              <select
                value={selectedPartyKey || parties[0]?.key || ''}
                onChange={(e) => setSelectedPartyKey(e.target.value)}
                className="col-span-2 sm:col-span-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {parties.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => onPrintReport(report)}
              className="min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          {report.summaryCards.map((card) => (
            <div
              key={card.label}
              className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3"
            >
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {card.label}
              </div>
              <div className="mt-1 font-mono text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
                {card.value}
              </div>
            </div>
          ))}
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
              <tr>
                {report.headers.map((h) => (
                  <th key={h} className="p-3 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, report.headers.length)}
                    className="p-8 text-center text-slate-400"
                  >
                    No data matching this report filter.
                  </td>
                </tr>
              ) : (
                report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`p-3 ${
                          typeof cell === 'number' || /^\s*-?\d+\.\d{2}\s*$/.test(String(cell))
                            ? 'font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
