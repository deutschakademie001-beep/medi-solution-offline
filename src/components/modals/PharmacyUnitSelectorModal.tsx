import React, { useEffect, useState } from 'react';
import { Minus, Package, Plus, X } from 'lucide-react';
import type { CurrencyCode, Medicine } from '../../types/pos';
import { formatMoney, round2, roundQty } from '../../utils/posLogic';
import {
  formatPharmacyMultiUnitStock,
  resolvePharmacySellingUnitPricing,
  type PharmacySellingUnit,
} from '../../utils/businessProfiles';

interface PharmacyUnitSelectorModalProps {
  open: boolean;
  medicine: Medicine | null;
  currency: CurrencyCode;
  alreadyInCartBaseUnits?: number;
  onClose: () => void;
  onAddToCartWithUnit: (
    medicine: Medicine,
    sellingUnit: PharmacySellingUnit,
    qty: number,
    unitPrice: number,
    unitCost: number,
    unitMultiplier: number
  ) => void;
}

export const PharmacyUnitSelectorModal: React.FC<PharmacyUnitSelectorModalProps> = ({
  open,
  medicine,
  currency,
  alreadyInCartBaseUnits = 0,
  onClose,
  onAddToCartWithUnit,
}) => {
  const [sellingUnit, setSellingUnit] = useState<PharmacySellingUnit>('strip');
  const [qty, setQty] = useState('1');

  useEffect(() => {
    if (open && medicine) {
      const unitsPerStrip = Math.max(1, Number(medicine.unitsPerStrip) || 1);
      const remaining = Math.max(0, roundQty((Number(medicine.stock) || 0) - alreadyInCartBaseUnits));
      if (unitsPerStrip > 1 && remaining >= unitsPerStrip) {
        setSellingUnit('strip');
      } else if (remaining > 0 && remaining < unitsPerStrip) {
        setSellingUnit('loose');
      } else {
        setSellingUnit(unitsPerStrip > 1 ? 'strip' : 'box');
      }
      setQty('1');
    }
  }, [open, medicine, alreadyInCartBaseUnits]);

  if (!open || !medicine) return null;

  const boxPricing = resolvePharmacySellingUnitPricing(medicine, 'box');
  const stripPricing = resolvePharmacySellingUnitPricing(medicine, 'strip');
  const loosePricing = resolvePharmacySellingUnitPricing(medicine, 'loose');

  const activePricing =
    sellingUnit === 'box'
      ? boxPricing
      : sellingUnit === 'strip'
      ? stripPricing
      : loosePricing;

  const isService = medicine.itemType === 'service';
  const remainingBaseStock = isService
    ? 99999
    : Math.max(0, roundQty((Number(medicine.stock) || 0) - alreadyInCartBaseUnits));
  const maxUnitsInSelected = isService
    ? 99999
    : roundQty(remainingBaseStock / Math.max(0.001, activePricing.unitMultiplier));

  const cleaned = qty.replace(/[^\d.]/g, '');
  const parsedQty = parseFloat(cleaned);
  const hasValidQty = Number.isFinite(parsedQty) && parsedQty > 0;
  const effectiveQty = hasValidQty ? roundQty(parsedQty) : 0;
  const totalStockDeduct = roundQty(effectiveQty * activePricing.unitMultiplier);
  const exceedsStock = !isService && totalStockDeduct > remainingBaseStock + 0.001;
  const lineTotal = round2(activePricing.unitPrice * effectiveQty);

  const handleStepQty = (delta: number) => {
    const base = hasValidQty ? parsedQty : 1;
    const next = roundQty(Math.max(delta < 0 ? 0.5 : 0.01, base + delta));
    const capped = isService ? next : Math.min(Math.max(0.01, maxUnitsInSelected), next);
    setQty(String(capped));
  };

  const handleAdd = () => {
    if (!hasValidQty || exceedsStock) return;
    onAddToCartWithUnit(
      medicine,
      sellingUnit,
      effectiveQty,
      activePricing.unitPrice,
      activePricing.unitCost,
      activePricing.unitMultiplier
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Select Selling Unit & Quantity"
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                {medicine.name}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                Remaining:{' '}
                {formatPharmacyMultiUnitStock(
                  remainingBaseStock,
                  medicine.unitsPerStrip,
                  medicine.stripsPerBox
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-2">
              Select Selling Unit
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setSellingUnit('box')}
                className={`p-3 rounded-xl border text-center flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                  sellingUnit === 'box'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-500'
                }`}
              >
                <span className="font-extrabold text-sm">Box</span>
                <span className="text-[10px] opacity-90 font-mono">
                  {boxPricing.unitMultiplier} units
                </span>
                <span className="text-[11px] font-bold font-mono mt-0.5">
                  {formatMoney(boxPricing.unitPrice, currency)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSellingUnit('strip')}
                className={`p-3 rounded-xl border text-center flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                  sellingUnit === 'strip'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-500'
                }`}
              >
                <span className="font-extrabold text-sm">Strip</span>
                <span className="text-[10px] opacity-90 font-mono">
                  {stripPricing.unitMultiplier} units
                </span>
                <span className="text-[11px] font-bold font-mono mt-0.5">
                  {formatMoney(stripPricing.unitPrice, currency)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSellingUnit('loose')}
                className={`p-3 rounded-xl border text-center flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                  sellingUnit === 'loose'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-md'
                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-500'
                }`}
              >
                <span className="font-extrabold text-sm">Loose</span>
                <span className="text-[10px] opacity-90 font-mono">1 unit</span>
                <span className="text-[11px] font-bold font-mono mt-0.5">
                  {formatMoney(loosePricing.unitPrice, currency)}
                </span>
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="pharmacy-unit-qty-input" className="font-bold text-slate-700 dark:text-slate-300">
                Quantity ({sellingUnit === 'box' ? 'Boxes' : sellingUnit === 'strip' ? 'Strips' : 'Loose Units'})
              </label>
              {!isService && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Max {maxUnitsInSelected} {sellingUnit}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepQty(-1)}
                aria-label="Decrease quantity"
                className="w-10 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                id="pharmacy-unit-qty-input"
                type="text"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder="Enter qty (e.g. 1 or 0.5)"
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono font-bold text-sm text-center text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => handleStepQty(1)}
                aria-label="Increase quantity"
                className="w-10 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-[11px] font-mono mt-1.5 ${exceedsStock ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>
              {exceedsStock
                ? `Exceeds remaining stock (${totalStockDeduct} needed, ${remainingBaseStock} base units left).`
                : `Stock deduction: ${totalStockDeduct} base units (from ${remainingBaseStock} available)`}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 flex items-center justify-between font-mono font-extrabold text-sm">
            <span className="text-slate-700 dark:text-slate-300">Total Bill Amount:</span>
            <span className="text-emerald-700 dark:text-emerald-400 text-base">
              {formatMoney(lineTotal, currency)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasValidQty || exceedsStock}
              onClick={handleAdd}
              className="min-h-[40px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold cursor-pointer shadow-md"
            >
              Add to Bill
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
