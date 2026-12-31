import React, { useMemo } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, FileText, Pencil, Wallet } from 'lucide-react';
import type { BusinessType, CurrencyCode, GroupedKhataAccount, Medicine } from '../types/pos';
import { formatMoney, getExpiryStatus } from '../utils/posLogic';
import { getBusinessProfile } from '../utils/businessProfiles';

interface AlertsViewProps {
  medicines: Medicine[];
  businessType?: BusinessType;
  groupedAccounts?: GroupedKhataAccount[];
  currency?: CurrencyCode;
  onManageMedicine: (med: Medicine) => void;
  onOpenAlertPdf: (filterType: 'all' | 'expired' | 'expiring' | 'low') => void;
  onOpenKhataAccount?: (acc: GroupedKhataAccount) => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  medicines,
  businessType,
  groupedAccounts = [],
  currency = 'PKR',
  onManageMedicine,
  onOpenAlertPdf,
  onOpenKhataAccount,
}) => {
  const profile = getBusinessProfile(businessType);
  const showExpiry = profile.showExpiry;

  const { expiredCount, nearCount, lowCount, outCount, alertItems } = useMemo(() => {
    let expired = 0;
    let near = 0;
    let low = 0;
    let out = 0;
    const list: Array<{ med: Medicine; expStatus: 'ok' | 'near' | 'expired'; days: number; isLow: boolean }> = [];

    medicines.forEach((m) => {
      if (m.itemType === 'service') return;
      const exp = showExpiry ? getExpiryStatus(m.expiry) : { status: 'ok' as const, days: 9999 };
      const isOut = m.stock <= 0;
      const isLow = m.stock <= (m.lowThreshold || 10);
      if (showExpiry && exp.status === 'expired') expired += 1;
      else if (showExpiry && exp.status === 'near') near += 1;
      if (isOut) out += 1;
      if (isLow) low += 1;

      if ((showExpiry && (exp.status === 'expired' || exp.status === 'near')) || isLow) {
        list.push({ med: m, expStatus: exp.status, days: exp.days, isLow });
      }
    });

    list.sort((a, b) => {
      const score = (item: typeof a) =>
        item.expStatus === 'expired' ? 0 : item.expStatus === 'near' ? 1 : item.med.stock <= 0 ? 2 : 3;
      const diff = score(a) - score(b);
      if (diff !== 0) return diff;
      return a.med.stock - b.med.stock;
    });

    return { expiredCount: expired, nearCount: near, lowCount: low, outCount: out, alertItems: list };
  }, [medicines, showExpiry]);

  const showCreditLimits = profile.showCreditLimits;

  const overCreditAccounts = useMemo(
    () =>
      showCreditLimits
        ? groupedAccounts
            .filter((acc) => {
              const limit = Number(acc.creditLimit) || 0;
              return limit > 0 && acc.pendingBalance > limit + 0.009;
            })
            .sort((a, b) => b.pendingBalance - (b.creditLimit || 0) - (a.pendingBalance - (a.creditLimit || 0)))
        : [],
    [groupedAccounts, showCreditLimits]
  );

  const pdfFilters = showExpiry
    ? ([
        ['all', 'All Alerts PDF'],
        ['expired', 'Expired PDF'],
        ['expiring', 'Expiring Soon PDF'],
        ['low', 'Low Stock PDF'],
      ] as const)
    : ([
        ['all', 'All Stock Alerts PDF'],
        ['low', 'Low Stock PDF'],
      ] as const);

  return (
    <div className="space-y-4">
      <div
        className={`grid grid-cols-1 ${
          showExpiry || showCreditLimits ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
        } gap-3`}
      >
        {showExpiry ? (
          <>
            <div className="bg-rose-50/70 dark:bg-rose-950/40 rounded-2xl border border-rose-200 dark:border-rose-800/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Expired (Blocked)
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-rose-800 dark:text-rose-300 tabular-nums">
                {expiredCount}
              </div>
              <div className="mt-0.5 text-xs text-rose-700 dark:text-rose-400">Blocked from POS sale</div>
            </div>

            <div className="bg-amber-50/70 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-800/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Expiring Soon (&le; 60d)
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
                {nearCount}
              </div>
              <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">Prioritize clearance or return</div>
            </div>
          </>
        ) : (
          <>
            <div className="bg-rose-50/70 dark:bg-rose-950/40 rounded-2xl border border-rose-200 dark:border-rose-800/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Out of Stock
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-rose-800 dark:text-rose-300 tabular-nums">
                {outCount}
              </div>
              <div className="mt-0.5 text-xs text-rose-700 dark:text-rose-400">Needs immediate restock</div>
            </div>

            {showCreditLimits && (
              <div className="bg-amber-50/70 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-800/80 p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Credit Limit Exceeded
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
                  {overCreditAccounts.length}
                </div>
                <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">Accounts over credit cap</div>
              </div>
            )}
          </>
        )}

        <div className="bg-indigo-50/70 dark:bg-indigo-950/40 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
            Low / Out of Stock
          </div>
          <div className="mt-1 font-mono text-2xl font-extrabold text-indigo-900 dark:text-indigo-200 tabular-nums">
            {lowCount}
          </div>
          <div className="mt-0.5 text-xs text-indigo-700 dark:text-indigo-400">At or below alert threshold</div>
        </div>
      </div>

      {/* Credit Limit Exceeded Alerts (Distributor Mode Only) */}
      {showCreditLimits && overCreditAccounts.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Credit Limit Exceeded ({overCreditAccounts.length})
              </h3>
            </div>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
            {overCreditAccounts.map((acc) => {
              const limit = Number(acc.creditLimit) || 0;
              const overBy = Math.max(0, acc.pendingBalance - limit);
              return (
                <div
                  key={acc.key}
                  className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {acc.displayName}
                    </div>
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                      Pending: <strong className="text-rose-700 dark:text-rose-300">{formatMoney(acc.pendingBalance, currency)}</strong> · Limit: {formatMoney(limit, currency)} · Over by {formatMoney(overBy, currency)}
                    </div>
                    {(acc.routeArea || acc.salesmanName) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {[acc.routeArea ? `Route: ${acc.routeArea}` : '', acc.salesmanName ? `Salesman: ${acc.salesmanName}` : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  {onOpenKhataAccount && (
                    <button
                      type="button"
                      onClick={() => onOpenKhataAccount(acc)}
                      className="min-h-[36px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Open Ledger</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PDF Report Actions */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 sm:mr-1">
          80mm Alert PDFs:
        </span>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          {pdfFilters.map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => onOpenAlertPdf(type)}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {alertItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
            {showExpiry
              ? `All ${profile.labels.itemPlural.toLowerCase()} are within safe expiry and stock levels.`
              : `All ${profile.labels.itemPlural.toLowerCase()} are above minimum stock levels.`}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
          {alertItems.map(({ med, expStatus, days, isLow }) => (
            <div
              key={med.id}
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                showExpiry && expStatus === 'expired'
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/30'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 ${
                      (showExpiry && expStatus === 'expired') || med.stock <= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <span className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">{med.name}</span>
                  {med.generic && (
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">({med.generic})</span>
                  )}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 font-mono mt-0.5 pl-6">
                  {showExpiry ? `Exp: ${med.expiry || 'N/A'} · ` : ''}Stock: {med.stock} (Min Alert: {med.lowThreshold || 10})
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 sm:pl-0">
                {showExpiry && expStatus === 'expired' && (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold">
                    EXPIRED
                  </span>
                )}
                {showExpiry && expStatus === 'near' && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-[11px] font-extrabold font-mono">
                    Expires in {days}d
                  </span>
                )}
                {isLow && (
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-[11px] font-extrabold font-mono">
                    {med.stock <= 0 ? 'OUT (0)' : `Low (${med.stock})`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onManageMedicine(med)}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Manage</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
