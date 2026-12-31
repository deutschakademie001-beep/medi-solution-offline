import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PackagePlus, Plus, ScanBarcode, Search, X } from 'lucide-react';
import type { BusinessType, CurrencyCode, Medicine } from '../../types/pos';
import { formatMoney, sortMedicines } from '../../utils/posLogic';
import { formatStockWithBulkUnits, getBusinessProfile } from '../../utils/businessProfiles';
import { primeAudioContext } from '../../utils/soundEffects';

interface QuickAddStockModalProps {
  open: boolean;
  businessType?: BusinessType;
  medicines: Medicine[];
  currency: CurrencyCode;
  hideProfit: boolean;
  onSelectRestock: (med: Medicine) => void;
  onAddNewMedicine: () => void;
  onScanBarcode?: () => void;
  onClose: () => void;
}

export const QuickAddStockModal: React.FC<QuickAddStockModalProps> = ({
  open,
  businessType = 'pharmacy',
  medicines,
  currency,
  hideProfit,
  onSelectRestock,
  onAddNewMedicine,
  onScanBarcode,
  onClose,
}) => {
  const profile = getBusinessProfile(businessType);
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  const stockItems = useMemo(() => {
    const physical = sortMedicines(
      medicines.filter((m) => m.itemType !== 'service'),
      'newest'
    );
    const q = search.trim().toLowerCase();
    if (!q) return physical;
    return physical.filter(
      (m) =>
        (m.name || '').toLowerCase().includes(q) ||
        (m.generic || '').toLowerCase().includes(q) ||
        (m.batch || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        (m.barcode || '').toLowerCase().includes(q)
    );
  }, [medicines, search]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-add-stock-title"
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="quick-add-stock-title"
              className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate"
            >
              <PackagePlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Add Stock to Inventory</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              Select an existing {profile.labels.itemSingular.toLowerCase()} to add quantity, or add a new item
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onAddNewMedicine}
              className="min-h-[36px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>New {profile.labels.itemSingular}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Add Stock dialog"
              className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={profile.labels.searchPlaceholder}
              className="w-full min-h-[40px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear stock search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onScanBarcode && (
            <button
              type="button"
              onClick={() => {
                primeAudioContext();
                onScanBarcode();
              }}
              aria-label="Scan barcode to add stock"
              className="min-h-[40px] px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden sm:inline">Scan</span>
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 min-h-0 space-y-2">
          {stockItems.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {search.trim()
                  ? `No ${profile.labels.itemPlural.toLowerCase()} matched "${search.trim()}".`
                  : profile.labels.emptyCatalogText}
              </p>
              <button
                type="button"
                onClick={onAddNewMedicine}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add New {profile.labels.itemSingular}</span>
              </button>
            </div>
          ) : (
            stockItems.map((med) => {
              const isLow = med.stock <= (med.lowThreshold || 10);
              return (
                <button
                  key={med.id}
                  type="button"
                  onClick={() => onSelectRestock(med)}
                  className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-400 dark:hover:border-emerald-600 hover:bg-emerald-50/35 dark:hover:bg-emerald-950/25 p-3 flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 truncate">
                      {med.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {[
                        med.generic,
                        med.category,
                        med.batch ? `${profile.labels.batchField} ${med.batch}` : '',
                        med.barcode ? `#${med.barcode}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>

                  <div className="flex items-center justify-between min-[420px]:justify-end gap-2.5 shrink-0">
                    <div className="text-left min-[420px]:text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(med.price, currency)}
                      </div>
                      {!hideProfit && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Cost: {formatMoney(med.cost, currency)}
                        </div>
                      )}
                    </div>

                    <span
                      className={`px-2 py-1 rounded-lg font-mono text-[11px] font-extrabold tabular-nums ${
                        isLow
                          ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {profile.showBulkUnits
                        ? formatStockWithBulkUnits(med.stock, med.bulkUnitName, med.unitsPerBulk)
                        : `Qty: ${med.stock}`}
                    </span>

                    <span className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap">
                      <PackagePlus className="w-3.5 h-3.5" />
                      <span>+ Stock</span>
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
