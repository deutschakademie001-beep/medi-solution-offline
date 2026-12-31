import React from 'react';
import { Layers, Plus, X } from 'lucide-react';
import type { CurrencyCode, Medicine } from '../../types/pos';
import { formatMoney, getExpiryStatus } from '../../utils/posLogic';

interface BatchSelectModalProps {
  open: boolean;
  barcode: string;
  batches: Medicine[];
  currency: CurrencyCode;
  onSelectBatch: (med: Medicine) => void;
  onClose: () => void;
}

export const BatchSelectModal: React.FC<BatchSelectModalProps> = ({
  open,
  barcode,
  batches,
  currency,
  onSelectBatch,
  onClose,
}) => {
  if (!open || batches.length === 0) return null;

  const medicineName = batches[0].name;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-select-title"
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="batch-select-title"
              className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate"
            >
              <Layers className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Select Batch &amp; Rate</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 font-mono">
              {medicineName} · Barcode #{barcode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close batch selection"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-2.5 text-xs">
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Multiple active batches with different rates or expiries match this barcode. Choose which batch to add to the bill:
          </p>

          <div className="space-y-2">
            {batches.map((batchMed, idx) => {
              const exp = getExpiryStatus(batchMed.expiry);
              return (
                <button
                  key={batchMed.id}
                  type="button"
                  onClick={() => onSelectBatch(batchMed)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    idx === 0
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-500 dark:border-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/70'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100 truncate">
                      Batch: {batchMed.batch || 'Standard'}
                      {idx === 0 && (
                        <span className="ml-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          · Oldest / Sell First
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Exp: {batchMed.expiry || 'N/A'}
                      {exp.status === 'near' ? ` (${exp.days}d)` : ''} · Stock: {batchMed.stock}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono font-extrabold text-sm text-emerald-800 dark:text-emerald-400 tabular-nums">
                      {formatMoney(batchMed.price, currency)}
                    </span>
                    <span className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center">
                      <Plus className="w-4 h-4" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
