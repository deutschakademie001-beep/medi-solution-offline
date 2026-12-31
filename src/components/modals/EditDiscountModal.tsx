import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BusinessType, CurrencyCode, Sale } from '../../types/pos';
import { computeRoundOff, formatMoney, round2 } from '../../utils/posLogic';
import { resolveServiceFeeNoteForBusiness } from '../../utils/businessProfiles';

interface EditDiscountModalProps {
  sale: Sale | null;
  businessType?: BusinessType;
  currency: CurrencyCode;
  onClose: () => void;
  onSaveDiscount: (saleId: string, newDiscount: number) => void;
}

export const EditDiscountModal: React.FC<EditDiscountModalProps> = ({
  sale,
  businessType,
  currency,
  onClose,
  onSaveDiscount,
}) => {
  const [discount, setDiscount] = useState('');

  useEffect(() => {
    if (!sale) return;
    setDiscount(String(sale.totalDiscount || 0));
  }, [sale]);

  if (!sale) return null;

  const subtotal = Number(sale.subtotal) || Number(sale.grandTotal) || 0;
  const serviceFee = Math.max(0, Number(sale.serviceFee) || 0);
  const deliveryFee = Math.max(0, Number(sale.deliveryFee) || 0);
  const parsed = Math.max(0, Math.min(subtotal, round2(parseFloat(discount) || 0)));
  const taxable = Math.max(0, round2(subtotal - parsed));
  const gst = round2(taxable * ((Number(sale.gstRate) || 0) / 100));
  const preRoundTotal = round2(taxable + gst + serviceFee + deliveryFee);
  const roundOff = computeRoundOff(preRoundTotal, sale.roundOffMode || 'exact');
  const previewTotal = round2(preRoundTotal + roundOff);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveDiscount(sale.id, parsed);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">Edit Bill Discount</h2>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {sale.id} · {sale.customerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit discount modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">Invoice Subtotal:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {formatMoney(subtotal, currency)}
              </span>
            </div>
            {serviceFee > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  {resolveServiceFeeNoteForBusiness(sale.serviceFeeNote, businessType)}:
                </span>
                <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                  +{formatMoney(serviceFee, currency)}
                </span>
              </div>
            )}
            {deliveryFee > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Delivery Charges:</span>
                <span className="font-mono font-bold text-sky-700 dark:text-sky-300">
                  +{formatMoney(deliveryFee, currency)}
                </span>
              </div>
            )}
            {gst > 0.009 && (
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">GST ({sale.gstRate || 0}%):</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  +{formatMoney(gst, currency)}
                </span>
              </div>
            )}
            {Math.abs(roundOff) > 0.009 && (
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Round Off:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {roundOff >= 0 ? '+' : ''}
                  {formatMoney(roundOff, currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">New Grand Total:</span>
              <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                {formatMoney(previewTotal, currency)}
              </span>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
              Total Discount Amount ({currency})
            </label>
            <input
              type="number"
              step="any"
              min="0"
              max={subtotal}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm font-bold"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer"
            >
              Update Discount
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
