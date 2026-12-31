import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Layers, PackagePlus, Pencil, RefreshCw, X } from 'lucide-react';
import type { BusinessType, CurrencyCode, Medicine } from '../../types/pos';
import {
  applyRestockToMedicine,
  calculateWeightedAverageCost,
  formatMoney,
  round2,
  roundQty,
  type RestockCostMode,
  type RestockOutcome,
  type RestockStrategy,
} from '../../utils/posLogic';
import {
  convertBulkToBaseUnits,
  formatStockWithBulkUnits,
  getBusinessProfile,
} from '../../utils/businessProfiles';

interface RestockModalProps {
  open: boolean;
  businessType?: BusinessType;
  medicine: Medicine | null;
  currency: CurrencyCode;
  hideProfit: boolean;
  injectedCalcCost?: number | null;
  injectedCalcRetail?: number | null;
  onOpenCalculator?: () => void;
  onSwitchToEdit?: (med: Medicine) => void;
  onClose: () => void;
  onConfirmRestock: (outcome: RestockOutcome, existing: Medicine) => void;
}

export const RestockModal: React.FC<RestockModalProps> = ({
  open,
  businessType = 'pharmacy',
  medicine,
  currency,
  hideProfit,
  injectedCalcCost,
  injectedCalcRetail,
  onOpenCalculator,
  onSwitchToEdit,
  onClose,
  onConfirmRestock,
}) => {
  const profile = getBusinessProfile(businessType);
  const [addedQty, setAddedQty] = useState('');
  const [entryMode, setEntryMode] = useState<'unit' | 'bulk'>('unit');
  const [newCost, setNewCost] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newBatch, setNewBatch] = useState('');
  const [newExpiry, setNewExpiry] = useState('');
  const [strategy, setStrategy] = useState<RestockStrategy>('new_batch');
  const [costMode, setCostMode] = useState<RestockCostMode>('weighted_avg');
  const [error, setError] = useState('');
  const qtyInputRef = useRef<HTMLInputElement | null>(null);

  const hasBulkPack = Boolean(
    profile.showBulkUnits && medicine?.bulkUnitName && Number(medicine?.unitsPerBulk) > 1
  );

  useEffect(() => {
    if (!open || !medicine) return;
    setError('');
    setAddedQty('');
    setEntryMode(
      medicine.bulkUnitName && Number(medicine.unitsPerBulk) > 1 && businessType === 'distributor'
        ? 'bulk'
        : 'unit'
    );
    setNewCost(String(medicine.cost));
    setNewPrice(String(medicine.price));
    setNewBatch('');
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setNewExpiry(
      profile.showExpiry
        ? medicine.expiry || (profile.requireExpiryDefault ? nextYear.toISOString().slice(0, 10) : '')
        : ''
    );
    setStrategy((Number(medicine.stock) || 0) > 0 ? 'new_batch' : 'update_rate');
    setCostMode((Number(medicine.stock) || 0) > 0 ? 'weighted_avg' : 'new_cost');
    const timer = window.setTimeout(() => qtyInputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open, medicine, businessType, profile.showExpiry, profile.requireExpiryDefault]);

  useEffect(() => {
    if (open && injectedCalcCost !== null && injectedCalcCost !== undefined) {
      setNewCost(String(injectedCalcCost));
    }
  }, [open, injectedCalcCost]);

  useEffect(() => {
    if (open && injectedCalcRetail !== null && injectedCalcRetail !== undefined) {
      setNewPrice(String(injectedCalcRetail));
    }
  }, [open, injectedCalcRetail]);

  const rawInputQty = Math.max(0, roundQty(parseFloat(addedQty) || 0));
  const parsedQty =
    hasBulkPack && entryMode === 'bulk' && medicine?.unitsPerBulk
      ? convertBulkToBaseUnits(rawInputQty, medicine.unitsPerBulk)
      : rawInputQty;
  const parsedCost = Math.max(0, round2(parseFloat(newCost) || 0));
  const parsedPrice = Math.max(0, round2(parseFloat(newPrice) || 0));

  const preview = useMemo(() => {
    if (!medicine) return null;
    const oldStock = Math.max(0, Number(medicine.stock) || 0);
    const totalAfter = roundQty(oldStock + parsedQty);
    const weightedAvg = calculateWeightedAverageCost(oldStock, medicine.cost, parsedQty, parsedCost);
    const effectiveCost =
      strategy === 'update_rate' && costMode === 'weighted_avg' ? weightedAvg : parsedCost;
    const unitBachat = round2(parsedPrice - effectiveCost);
    const rateChanged =
      round2(parsedCost) !== round2(medicine.cost) || round2(parsedPrice) !== round2(medicine.price);
    return {
      oldStock,
      totalAfter,
      weightedAvg,
      effectiveCost,
      unitBachat,
      rateChanged,
    };
  }, [medicine, parsedQty, parsedCost, parsedPrice, strategy, costMode]);

  if (!open || !medicine || !preview) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (parsedQty <= 0) {
      setError('Please enter the new stock quantity to add (must be greater than 0).');
      qtyInputRef.current?.focus();
      return;
    }
    if (parsedPrice <= 0) {
      setError('New retail price must be greater than zero.');
      return;
    }

    try {
      const outcome = applyRestockToMedicine({
        existing: medicine,
        addedQty: parsedQty,
        newCost: parsedCost,
        newPrice: parsedPrice,
        newBatch,
        newExpiry,
        strategy,
        costMode,
      });
      onConfirmRestock(outcome, medicine);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply restock.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="restock-modal-title"
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="restock-modal-title"
              className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate"
            >
              <PackagePlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Restock / Rate Change</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {medicine.name}
              {medicine.generic ? ` · ${medicine.generic}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onSwitchToEdit && (
              <button
                type="button"
                onClick={() => onSwitchToEdit(medicine)}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Edit Details</span>
              </button>
            )}
            {onOpenCalculator && (
              <button
                type="button"
                onClick={onOpenCalculator}
                className="min-h-[36px] px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Calculator</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close restock dialog"
              className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-200 font-semibold">
              {error}
            </div>
          )}

          {/* Current Batch Reference Summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Current Batch &amp; Rate
              </div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {profile.labels.batchField} {medicine.batch || 'N/A'}
                {profile.showExpiry ? ` · Exp ${medicine.expiry || 'N/A'}` : ''}
                {medicine.barcode ? ` · #${medicine.barcode}` : ''}
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="font-extrabold text-emerald-700 dark:text-emerald-400">
                Retail: {formatMoney(medicine.price, currency)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {!hideProfit && `Cost: ${formatMoney(medicine.cost, currency)} · `}
                Stock:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {profile.showBulkUnits
                    ? formatStockWithBulkUnits(medicine.stock, medicine.bulkUnitName, medicine.unitsPerBulk)
                    : medicine.stock}
                </strong>
              </div>
            </div>
          </div>

          {/* Quantity & New Rates */}
          <div className="space-y-3">
            {hasBulkPack && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2">
                <span className="font-bold text-emerald-900 dark:text-emerald-200">
                  Restock Unit Mode
                </span>
                <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setEntryMode('unit')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer ${
                      entryMode === 'unit'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Single Units
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode('bulk')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer ${
                      entryMode === 'bulk'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {medicine.bulkUnitName} (×{medicine.unitsPerBulk})
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex-1 min-w-[140px]">
                <label htmlFor="restock-qty-input" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {hasBulkPack && entryMode === 'bulk'
                    ? `New ${medicine.bulkUnitName}s to Add * (${parsedQty} base units)`
                    : 'New Stock Quantity to Add *'}
                </label>
                <input
                  id="restock-qty-input"
                  ref={qtyInputRef}
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={addedQty}
                  onChange={(e) => setAddedQty(e.target.value)}
                  placeholder={hasBulkPack && entryMode === 'bulk' ? 'e.g. 5' : 'e.g. 50'}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 tabular-nums"
                />
              </div>
              <div className="flex items-center gap-1.5 pb-0.5">
                {(hasBulkPack && entryMode === 'bulk' ? [1, 5, 10, 20] : [10, 20, 50, 100]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAddedQty((prev) => String(roundQty((parseFloat(prev) || 0) + preset)))}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:border-emerald-300 dark:hover:border-emerald-700 text-slate-700 dark:text-slate-200 font-mono font-bold tabular-nums cursor-pointer"
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            </div>

            <div className={`grid gap-2.5 ${profile.showExpiry ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
              <div>
                <label htmlFor="restock-cost-input" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  New Purchase Cost
                </label>
                <input
                  id="restock-cost-input"
                  type="number"
                  step="any"
                  min="0"
                  value={newCost}
                  onChange={(e) => setNewCost(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="restock-price-input" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  New Retail Price *
                </label>
                <input
                  id="restock-price-input"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="restock-batch-input" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {profile.labels.batchField}
                </label>
                <input
                  id="restock-batch-input"
                  type="text"
                  maxLength={80}
                  value={newBatch}
                  onChange={(e) => setNewBatch(e.target.value)}
                  placeholder={medicine.batch ? `Keep ${medicine.batch}` : 'Optional'}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                />
              </div>
              {profile.showExpiry && (
                <div>
                  <label htmlFor="restock-expiry-input" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Expiry Date
                  </label>
                  <input
                    id="restock-expiry-input"
                    type="date"
                    value={newExpiry}
                    onChange={(e) => setNewExpiry(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Restock Procedure Selector */}
          <div className="space-y-2">
            <div className="font-bold text-slate-800 dark:text-slate-200">
              How should this stock &amp; rate change be recorded?
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                data-testid="restock-strategy-new-batch"
                onClick={() => setStrategy('new_batch')}
                aria-pressed={strategy === 'new_batch'}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  strategy === 'new_batch'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-600 dark:border-emerald-500'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Add as Separate New-Rate Batch</span>
                  </span>
                  {preview.oldStock > 0 && (
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      Recommended when old stock remains
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  Keeps remaining <strong>{preview.oldStock}</strong> units at{' '}
                  {formatMoney(medicine.price, currency)} untouched and creates a new batch at{' '}
                  {formatMoney(parsedPrice, currency)} with the same barcode.
                </p>
              </button>

              <button
                type="button"
                data-testid="restock-strategy-update-rate"
                onClick={() => setStrategy('update_rate')}
                aria-pressed={strategy === 'update_rate'}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  strategy === 'update_rate'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-600 dark:border-emerald-500'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <RefreshCw className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>Add to Existing Stock &amp; Update Rate</span>
                  </span>
                  {preview.oldStock <= 0 && (
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      Recommended (old stock is 0)
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  Combines quantity into this entry ({preview.oldStock} + {parsedQty} ={' '}
                  <strong>{preview.totalAfter}</strong>) and applies the revised retail price across all units.
                </p>
              </button>
            </div>

            {/* Cost Averaging sub-choice when combining stock with non-zero old stock */}
            {strategy === 'update_rate' && preview.oldStock > 0 && !hideProfit && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Purchase Cost Calculation for Combined Stock ({preview.totalAfter} units)
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCostMode('weighted_avg')}
                    aria-pressed={costMode === 'weighted_avg'}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      costMode === 'weighted_avg'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Weighted Avg Cost ({formatMoney(preview.weightedAvg, currency)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostMode('new_cost')}
                    aria-pressed={costMode === 'new_cost'}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      costMode === 'new_cost'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Use New Cost Directly ({formatMoney(parsedCost, currency)})
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Outcome Preview Strip */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-[11px] text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              {strategy === 'new_batch' ? (
                <>
                  New batch: <strong>+{parsedQty}</strong> qty @ Retail{' '}
                  <strong>{formatMoney(parsedPrice, currency)}</strong> (Store total after:{' '}
                  <strong>{preview.totalAfter}</strong>)
                </>
              ) : (
                <>
                  Updated stock: <strong>{preview.totalAfter}</strong> qty @ Retail{' '}
                  <strong>{formatMoney(parsedPrice, currency)}</strong>
                </>
              )}
            </span>
            {!hideProfit && (
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                Unit Bachat: {formatMoney(preview.unitBachat, currency)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer"
            >
              {strategy === 'new_batch' ? 'Save New-Rate Batch' : 'Update Stock & Rate'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
