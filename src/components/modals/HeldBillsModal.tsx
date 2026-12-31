import React from 'react';
import { Play, Trash2, X } from 'lucide-react';
import type { CurrencyCode, HeldBill } from '../../types/pos';
import { computeCartTotals, formatMoney } from '../../utils/posLogic';

interface HeldBillsModalProps {
  open: boolean;
  heldBills: HeldBill[];
  currency: CurrencyCode;
  onClose: () => void;
  onResumeBill: (id: string) => void;
  onDeleteHeldBill: (id: string) => void;
}

export const HeldBillsModal: React.FC<HeldBillsModalProps> = ({
  open,
  heldBills,
  currency,
  onClose,
  onResumeBill,
  onDeleteHeldBill,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Held / Parked Bills"
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            Held / Parked Bills ({heldBills.length})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close held bills modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-2.5 text-xs">
          {heldBills.length === 0 ? (
            <div className="py-10 text-center text-slate-400 dark:text-slate-500 font-semibold">
              No parked bills right now.
            </div>
          ) : (
            heldBills.map((hb) => {
              const estTotal = computeCartTotals({
                cart: hb.items,
                overallDiscValue: hb.overallDiscValue,
                overallDiscType: hb.overallDiscType,
                serviceFee: hb.serviceFee || 0,
                deliveryFee: hb.deliveryFee || 0,
                gstRate: hb.gstRate || 0,
                roundOffMode: hb.roundOffMode || 'exact',
              }).grandTotal;
              return (
                <div
                  key={hb.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {hb.customerName || 'Walk-in'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {hb.items.length} items · {formatMoney(estTotal, currency)} ·{' '}
                      {new Date(hb.heldAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onResumeBill(hb.id)}
                      className="min-h-[36px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHeldBill(hb.id)}
                      aria-label="Delete held bill"
                      className="min-h-[36px] w-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
