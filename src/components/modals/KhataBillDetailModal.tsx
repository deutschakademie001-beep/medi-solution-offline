import React from 'react';
import {
  ArrowLeft,
  Edit3,
  FileText,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  GroupedKhataAccount,
  Sale,
  StoreSettings,
} from '../../types/pos';
import {
  formatMoney,
  getSaleEffectiveBalanceStatus,
  round2,
} from '../../utils/posLogic';
import { getBusinessProfile } from '../../utils/businessProfiles';

interface KhataBillDetailModalProps {
  sale: Sale | null;
  account: GroupedKhataAccount | null;
  store: StoreSettings;
  currency: CurrencyCode;
  onClose: () => void;
  onEditBill: (sale: Sale) => void;
  onDeleteBill: (sale: Sale) => void;
  onReturnBill?: (sale: Sale) => void;
  onPreviewPrint: (sale: Sale) => void;
}

export const KhataBillDetailModal: React.FC<KhataBillDetailModalProps> = ({
  sale,
  account,
  store,
  currency,
  onClose,
  onEditBill,
  onDeleteBill,
  onReturnBill,
  onPreviewPrint,
}) => {
  if (!sale) return null;

  const bal = getSaleEffectiveBalanceStatus(sale);
  const grandTotal = round2(Number(sale.grandTotal) || 0);
  const received = round2(Math.max(0, (Number(sale.amountPaid) || 0) - (Number(sale.changeDue) || 0)));
  const netBalance = bal.remainingToGet > 0.009 ? bal.remainingToGet : 0;
  const subtotal = round2(Number(sale.subtotal) || 0);
  const discount = round2(Number(sale.totalDiscount) || 0);
  const gstAmount = round2(Number(sale.gstAmount) || 0);
  const extraCharges = round2(
    Math.max(0, Number(sale.serviceFee) || 0) + Math.max(0, Number(sale.deliveryFee) || 0)
  );
  const roundOff = round2(Number(sale.roundOff) || 0);
  const showSubtotal =
    subtotal > 0.009 &&
    (discount > 0.009 || gstAmount > 0.009 || extraCharges > 0.009 || Math.abs(roundOff) > 0.009);
  const storeInitials = (store.name || 'MS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'MS';

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] bg-slate-900/70 dark:bg-slate-950/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-4 py-3 bg-emerald-700 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to customer ledger"
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                Bill # {sale.id}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bill detail"
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Invoice Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Store Header Card */}
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                {store.name || getBusinessProfile(store).defaultStoreName}
              </div>
              {store.phone && (
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  {store.phone}
                </div>
              )}
              {store.address && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {store.address}
                </div>
              )}
            </div>
            {store.logoImageUrl ? (
              <img
                src={store.logoImageUrl}
                alt={store.name || 'Store logo'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center font-extrabold text-sm text-emerald-800 dark:text-emerald-300 shrink-0">
                {storeInitials}
              </div>
            )}
          </div>

          {/* Bill Meta & Customer Block */}
          <div className="text-center space-y-0.5">
            <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Bill # {sale.id}
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {new Date(sale.date).toLocaleString([], {
                weekday: 'short',
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">Customer</span>
              <span className="font-extrabold text-slate-900 dark:text-slate-100 text-right">
                {sale.customerName}
              </span>
            </div>
            {(sale.customerPhone || account?.phone) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Phone</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {sale.customerPhone || account?.phone}
                </span>
              </div>
            )}
            {account?.address && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Address</span>
                <span className="text-slate-700 dark:text-slate-300 text-right truncate max-w-[230px]">
                  {account.address}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">Payment Mode</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                {sale.paymentMethod === 'Bank'
                  ? `Online (${sale.bankAccountName || 'Bank / Wallet'})`
                  : sale.paymentMethod === 'Cash'
                  ? 'Cash (Paid)'
                  : netBalance > 0.009
                  ? received > 0.009
                    ? 'Partial Udhaar'
                    : 'Unpaid (Udhaar)'
                  : 'Udhaar (Settled)'}
              </span>
            </div>
          </div>

          {/* Itemized Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2 px-3">ITEM</th>
                  <th className="py-2 px-2 text-center">Qty</th>
                  <th className="py-2 px-2 text-right">RATE</th>
                  <th className="py-2 px-3 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(sale.items || []).map((item, idx) => {
                  const lineNet = round2(
                    item.price * item.qty * (1 - Math.min(100, Math.max(0, Number(item.discPct) || 0)) / 100)
                  );
                  return (
                    <tr key={`${item.medId}-${idx}`} className="bg-white dark:bg-slate-900">
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        <div>{item.name}</div>
                        {item.discPct > 0 && (
                          <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                            Disc {item.discPct}%
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                        {item.qty}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {formatMoney(item.price, currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatMoney(lineNet, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Totals Breakdown */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-1.5 font-mono tabular-nums">
            {showSubtotal && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal</span>
                <span>{formatMoney(subtotal, currency)}</span>
              </div>
            )}
            {discount > 0.009 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Discount</span>
                <span>-{formatMoney(discount, currency)}</span>
              </div>
            )}
            {gstAmount > 0.009 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Tax ({sale.gstRate || 0}%)</span>
                <span>+{formatMoney(gstAmount, currency)}</span>
              </div>
            )}
            {extraCharges > 0.009 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Charges / Delivery</span>
                <span>+{formatMoney(extraCharges, currency)}</span>
              </div>
            )}
            {Math.abs(roundOff) > 0.009 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Round Off</span>
                <span>
                  {roundOff >= 0 ? '+' : ''}
                  {formatMoney(roundOff, currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-sm font-extrabold text-slate-900 dark:text-slate-100">
              <span>Total</span>
              <span>{formatMoney(grandTotal, currency)}</span>
            </div>
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
              <span>Received</span>
              <span>{formatMoney(received, currency)}</span>
            </div>
            {(Number(sale.returnedAmount) || 0) > 0.009 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400 font-bold">
                <span>Returned</span>
                <span>-{formatMoney(Number(sale.returnedAmount) || 0, currency)}</span>
              </div>
            )}
            {bal.leftToGive > 0.009 ? (
              <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-sm font-extrabold">
                <span className="text-slate-700 dark:text-slate-200">Left to Give (Payable)</span>
                <span className="text-indigo-700 dark:text-indigo-300">
                  {formatMoney(bal.leftToGive, currency)}
                </span>
              </div>
            ) : (
              <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-sm font-extrabold">
                <span className="text-slate-700 dark:text-slate-200">Net Amount (Balance Due)</span>
                <span className={netBalance > 0.009 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                  {formatMoney(netBalance, currency)}
                </span>
              </div>
            )}
          </div>

          {sale.notes && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>{sale.notes}</span>
            </div>
          )}

          {/* Edit Entry, Return Items & Delete Entry Quick Actions */}
          {(() => {
            const saleReturnedAmt = Math.max(0, Number(sale.returnedAmount) || 0);
            const saleGt = Math.max(0, Number(sale.grandTotal) || 0);
            const isFullyReturned = saleGt > 0.009 && saleReturnedAmt >= saleGt - 0.01;
            const hasActiveReturn = saleReturnedAmt > 0.009;
            if (isFullyReturned) {
              return (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-center text-xs font-extrabold text-rose-700 dark:text-rose-300">
                  Fully Returned ({formatMoney(saleReturnedAmt, currency)}) — Stock &amp; Balance Settled
                </div>
              );
            }
            const showReturnBtn = Boolean(onReturnBill && sale.status !== 'Voided' && account?.partyType !== 'supplier');
            if (hasActiveReturn) {
              return showReturnBtn ? (
                <button
                  type="button"
                  onClick={() => onReturnBill!(sale)}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Return Remaining Items</span>
                </button>
              ) : null;
            }
            return (
              <div className={`grid gap-2 ${showReturnBtn ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <button
                  type="button"
                  onClick={() => onEditBill(sale)}
                  className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Edit Entry</span>
                </button>
                {showReturnBtn && (
                  <button
                    type="button"
                    onClick={() => onReturnBill!(sale)}
                    className="min-h-[40px] px-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Return</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteBill(sale)}
                  className="min-h-[40px] px-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Delete</span>
                </button>
              </div>
            );
          })()}
        </div>

        {/* Bottom Primary Preview Action */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => onPreviewPrint(sale)}
            className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Preview &amp; Share Receipt</span>
          </button>
        </div>
      </div>
    </div>
  );
};
