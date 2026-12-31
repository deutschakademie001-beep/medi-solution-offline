import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Barcode,
  ClipboardEdit,
  FileSpreadsheet,
  FileText,
  PackagePlus,
  Pencil,
  Plus,
  ScanBarcode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BusinessType, CurrencyCode, Medicine, MedicineSortOrder } from '../types/pos';
import {
  findMedicineByBarcode,
  formatMoney,
  getExpiryStatus,
  readSavedMedicineSortOrder,
  round2,
  sortMedicines,
  writeSavedMedicineSortOrder,
} from '../utils/posLogic';
import {
  formatPharmacyMultiUnitStock,
  formatStockWithBulkUnits,
  getBusinessProfile,
  hasPharmacyMultiUnitConfig,
  resolvePharmacySellingUnitPricing,
} from '../utils/businessProfiles';
import { playMedicineBarcodeRing, primeAudioContext } from '../utils/soundEffects';
import { CategoryTypeDropdown } from './CategoryTypeDropdown';

interface InventoryViewProps {
  businessType?: BusinessType;
  medicines: Medicine[];
  categories?: string[];
  onAddCustomCategory?: (cat: string) => void;
  currency: CurrencyCode;
  hideProfit: boolean;
  highlightedMedId?: string | null;
  sortResetSeq?: number;
  onAddMedicine: () => void;
  onScanBarcode?: () => void;
  onScanBarcodeValue?: (barcode: string) => void;
  onEditMedicine: (med: Medicine) => void;
  onRestockMedicine: (med: Medicine) => void;
  onDeleteMedicine: (med: Medicine) => void;
  onAdjustStock: (medId: string, delta: number) => void;
  onOpenAllInventoryPdf: () => void;
  onOpenAlertsPdf: () => void;
  onOpenStockAdjustment?: () => void;
  onOpenBulkCsv?: () => void;
  onOpenBarcodeLabels?: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  businessType = 'pharmacy',
  medicines,
  categories = [],
  onAddCustomCategory,
  currency,
  hideProfit,
  highlightedMedId = null,
  sortResetSeq = 0,
  onAddMedicine,
  onScanBarcode,
  onScanBarcodeValue,
  onEditMedicine,
  onRestockMedicine,
  onDeleteMedicine,
  onAdjustStock,
  onOpenAllInventoryPdf,
  onOpenAlertsPdf,
  onOpenStockAdjustment,
  onOpenBulkCsv,
  onOpenBarcodeLabels,
}) => {
  const profile = getBusinessProfile(businessType);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<MedicineSortOrder>(() => readSavedMedicineSortOrder());
  const lastSeenResetSeqRef = useRef(sortResetSeq);

  useEffect(() => {
    if (sortResetSeq > lastSeenResetSeqRef.current) {
      lastSeenResetSeqRef.current = sortResetSeq;
      setSortOrder('newest');
      writeSavedMedicineSortOrder('newest');
      setSearch('');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [sortResetSeq]);

  const handleSelectSortOrder = (order: MedicineSortOrder) => {
    setSortOrder(order);
    writeSavedMedicineSortOrder(order);
  };

  const orderedMedicines = useMemo(
    () => sortMedicines(medicines, sortOrder),
    [medicines, sortOrder]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeCatLower = activeCategory.trim().toLowerCase();
    return orderedMedicines.filter((m) => {
      if (
        activeCategory !== 'ALL' &&
        (m.category || '').trim().toLowerCase() !== activeCatLower
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (m.name || '').toLowerCase().includes(q) ||
        (m.generic || '').toLowerCase().includes(q) ||
        (m.batch || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        (m.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [orderedMedicines, activeCategory, search]);

  return (
    <div className="space-y-4 [overflow-anchor:none]">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {profile.labels.inventoryTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {search
                ? `Showing ${filtered.length} of ${medicines.length} items`
                : `${medicines.length} ${profile.labels.itemPlural.toLowerCase()} in store`}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 lg:flex-1 lg:justify-end">
            <div className="relative flex-1 sm:max-w-xs lg:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    primeAudioContext();
                    const exactByCode = findMedicineByBarcode(medicines, search);
                    if (exactByCode) {
                      e.preventDefault();
                      playMedicineBarcodeRing();
                      onEditMedicine(exactByCode);
                      setSearch('');
                    } else if (onScanBarcodeValue && /^[A-Za-z0-9\-_.]{4,80}$/.test(search.trim()) && filtered.length === 0) {
                      e.preventDefault();
                      onScanBarcodeValue(search.trim());
                      setSearch('');
                    }
                  }
                }}
                placeholder={profile.labels.searchPlaceholder}
                className="w-full min-h-[40px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  title="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 sm:w-auto">
              <CategoryTypeDropdown
                categories={categories}
                medicines={medicines}
                activeCategory={activeCategory}
                onSelectCategory={setActiveCategory}
                onAddCustomCategory={onAddCustomCategory}
                labelPrefix="Type"
              />

              <div className="relative shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Inventory sort order"
                  value={sortOrder}
                  onChange={(e) => handleSelectSortOrder(e.target.value as MedicineSortOrder)}
                  className="min-h-[34px] pl-7 pr-6 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
                >
                  <option value="newest">Latest</option>
                  <option value="oldest">Oldest</option>
                  <option value="az">A to Z</option>
                  <option value="za">Z to A</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          {onOpenStockAdjustment && (
            <button
              type="button"
              onClick={onOpenStockAdjustment}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
            >
              <ClipboardEdit className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Adjust Stock</span>
            </button>
          )}

          {onOpenBulkCsv && (
            <button
              type="button"
              onClick={onOpenBulkCsv}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="truncate">Bulk CSV</span>
            </button>
          )}

          {onOpenBarcodeLabels && (
            <button
              type="button"
              onClick={onOpenBarcodeLabels}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
            >
              <Barcode className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
              <span className="truncate">Barcode Labels</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAllInventoryPdf}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="truncate">All Items PDF</span>
          </button>

          <button
            type="button"
            onClick={onOpenAlertsPdf}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">Stock Alerts PDF</span>
          </button>

          {onScanBarcode && (
            <button
              type="button"
              onClick={() => {
                primeAudioContext();
                onScanBarcode();
              }}
              aria-label={`Add or find ${profile.labels.itemSingular.toLowerCase()} via mobile camera or barcode scanner`}
              title={`Add or find ${profile.labels.itemSingular.toLowerCase()} via mobile camera or USB barcode scanner`}
              className="min-h-[38px] px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold flex items-center justify-center sm:justify-start gap-1.5 cursor-pointer"
            >
              <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Scan / Camera</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAddMedicine}
            className="col-span-2 sm:col-span-1 sm:ml-auto min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add {profile.labels.itemSingular}</span>
          </button>
        </div>
      </div>

      {/* Desktop Table (lg+ laptops, PCs & wide LCDs) */}
      <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden [overflow-anchor:none]">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="p-3.5">
                  {profile.labels.nameField} / {profile.labels.secondaryField}
                </th>
                <th className="p-3.5">{profile.labels.categoryField}</th>
                <th className="p-3.5">
                  {profile.showExpiry ? `${profile.labels.batchField} & Expiry` : `${profile.labels.batchField} / ${profile.labels.packField}`}
                </th>
                <th className="p-3.5">Pricing</th>
                <th className="p-3.5">Stock</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
                    {profile.labels.emptyCatalogText}
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const isService = m.itemType === 'service';
                  const exp = isService ? { status: 'ok' as const, days: 999 } : getExpiryStatus(m.expiry);
                  const unitBachat = round2((Number(m.price) || 0) - (Number(m.cost) || 0));
                  const isLow = !isService && m.stock <= (m.lowThreshold || 10);
                  const isHighlighted = highlightedMedId === m.id;

                  return (
                    <tr
                      key={m.id}
                      data-highlighted={isHighlighted ? 'true' : undefined}
                      className={
                        isHighlighted
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/50 ring-2 ring-inset ring-emerald-500 transition-colors'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                      }
                    >
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <span>{m.name}</span>
                          {m.rx && !isService && profile.showRx && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                              Rx
                            </span>
                          )}
                          {isService && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 text-[9px] font-extrabold">
                              SERVICE
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {[
                            m.generic,
                            !isService && m.pack ? `${profile.labels.packField} ${m.pack}` : '',
                            profile.showBulkUnits && m.bulkUnitName && Number(m.unitsPerBulk) > 1
                              ? `1 ${m.bulkUnitName} = ${m.unitsPerBulk}`
                              : '',
                            m.hsnCode ? `HSN/SAC ${m.hsnCode}` : '',
                            m.taxRate ? `GST ${m.taxRate}%` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        {m.barcode && (
                          <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold">
                            <ScanBarcode className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                            <span>{m.barcode}</span>
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-xs font-medium text-slate-700 dark:text-slate-300">{m.category}</td>
                      <td className="p-3.5 text-xs">
                        {isService ? (
                          <span className="text-slate-400 dark:text-slate-500 font-mono">Non-inventory Service</span>
                        ) : (
                          <>
                            <div className="font-mono text-slate-700 dark:text-slate-300">
                              {profile.labels.batchField}: {m.batch || 'N/A'}
                            </div>
                            {profile.showExpiry ? (
                              <div className="mt-0.5">
                                {exp.status === 'expired' ? (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 text-[11px] font-bold font-mono">
                                    Expired {m.expiry}
                                  </span>
                                ) : exp.status === 'near' ? (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 text-[11px] font-bold font-mono">
                                    Exp {m.expiry} ({exp.days}d)
                                  </span>
                                ) : (
                                  <span className="text-slate-500 dark:text-slate-400 font-mono">{m.expiry || '—'}</span>
                                )}
                              </div>
                            ) : (
                              <div className="mt-0.5 text-slate-500 dark:text-slate-400 font-mono">
                                {m.pack || 'Standard'}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="p-3.5 text-xs">
                        <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {isService ? 'Rate' : 'Retail'}: {formatMoney(m.price, currency)}
                          {profile.showWholesaleToggle && m.wholesalePrice
                            ? ` · Whl ${formatMoney(m.wholesalePrice, currency)}`
                            : ''}
                        </div>
                        {businessType === 'pharmacy' && hasPharmacyMultiUnitConfig(m) && (() => {
                          const stripRate = resolvePharmacySellingUnitPricing(m, 'strip');
                          const boxRate = resolvePharmacySellingUnitPricing(m, 'box');
                          return (
                            <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-mono font-semibold tabular-nums">
                              Box: {formatMoney(boxRate.unitPrice, currency)} · Strip: {formatMoney(stripRate.unitPrice, currency)}
                            </div>
                          );
                        })()}
                        {hideProfit ? (
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">Cost/Bachat Hidden</div>
                        ) : (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            Cost: {formatMoney(m.cost, currency)} · Bachat: {formatMoney(unitBachat, currency)}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5">
                        {isService ? (
                          <span className="inline-block px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-mono text-xs font-extrabold">
                            Always On
                          </span>
                        ) : (
                          <span
                            className={`inline-block px-2.5 py-1 rounded-lg font-mono text-xs font-extrabold tabular-nums ${
                              isLow
                                ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200'
                                : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200'
                            }`}
                          >
                            {businessType === 'pharmacy' && hasPharmacyMultiUnitConfig(m)
                              ? formatPharmacyMultiUnitStock(m.stock, m.unitsPerStrip, m.stripsPerBox)
                              : profile.showBulkUnits
                              ? formatStockWithBulkUnits(m.stock, m.bulkUnitName, m.unitsPerBulk)
                              : m.stock}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {!isService && (
                            <>
                              <button
                                type="button"
                                onClick={() => onAdjustStock(m.id, -1)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono font-bold text-xs cursor-pointer"
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                onClick={() => onAdjustStock(m.id, 1)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-mono font-bold text-xs cursor-pointer"
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                onClick={() => onRestockMedicine(m)}
                                title="Add new stock or update rate for new batch"
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <PackagePlus className="w-3.5 h-3.5" />
                                <span>+ Stock</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditMedicine(m)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMedicine(m)}
                            aria-label={`Delete ${m.name}`}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-200 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile & Tablet Cards (1-col phone, 2-col tablet) */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-2.5 [overflow-anchor:none]">
        {filtered.length === 0 ? (
          <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
            {profile.labels.emptyCatalogText}
          </div>
        ) : (
          filtered.map((m) => {
            const isService = m.itemType === 'service';
            const exp = isService ? { status: 'ok' as const, days: 999 } : getExpiryStatus(m.expiry);
            const unitBachat = round2((Number(m.price) || 0) - (Number(m.cost) || 0));
            const isLow = !isService && m.stock <= (m.lowThreshold || 10);
            const isHighlighted = highlightedMedId === m.id;

            return (
              <div
                key={m.id}
                data-highlighted={isHighlighted ? 'true' : undefined}
                className={`rounded-2xl border p-3.5 space-y-2.5 transition-all ${
                  isHighlighted
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/50 border-emerald-500 ring-2 ring-emerald-500'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {m.name} {m.rx && !isService && profile.showRx ? '[Rx]' : ''} {isService ? '[SERVICE]' : ''}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {[m.generic, m.category, !isService && m.batch ? `${profile.labels.batchField} ${m.batch}` : ''].filter(Boolean).join(' · ')}
                    </div>
                    {m.barcode && (
                      <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold">
                        <ScanBarcode className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                        <span>{m.barcode}</span>
                      </div>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg font-mono text-xs font-extrabold shrink-0 tabular-nums ${
                      isService
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300'
                        : isLow
                        ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200'
                        : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    {isService
                      ? 'Service'
                      : `Qty: ${
                          businessType === 'pharmacy' && hasPharmacyMultiUnitConfig(m)
                            ? formatPharmacyMultiUnitStock(m.stock, m.unitsPerStrip, m.stripsPerBox)
                            : profile.showBulkUnits
                            ? formatStockWithBulkUnits(m.stock, m.bulkUnitName, m.unitsPerBulk)
                            : m.stock
                        }`}
                  </span>
                </div>

                <div className="flex flex-col min-[460px]:flex-row min-[460px]:items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800 gap-2.5">
                  <div>
                    <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {isService ? 'Rate' : 'Retail'}: {formatMoney(m.price, currency)}
                      {profile.showWholesaleToggle && m.wholesalePrice
                        ? ` · Whl ${formatMoney(m.wholesalePrice, currency)}`
                        : ''}
                    </div>
                    {businessType === 'pharmacy' && hasPharmacyMultiUnitConfig(m) && (() => {
                      const stripRate = resolvePharmacySellingUnitPricing(m, 'strip');
                      const boxRate = resolvePharmacySellingUnitPricing(m, 'box');
                      return (
                        <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-mono font-semibold tabular-nums">
                          Box: {formatMoney(boxRate.unitPrice, currency)} · Strip: {formatMoney(stripRate.unitPrice, currency)}
                        </div>
                      );
                    })()}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {isService
                        ? [m.hsnCode ? `SAC ${m.hsnCode}` : 'Non-stock service', !hideProfit ? `Bachat ${formatMoney(unitBachat, currency)}` : '']
                            .filter(Boolean)
                            .join(' · ')
                        : [
                            profile.showExpiry && m.expiry
                              ? `Exp ${m.expiry}${
                                  exp.status === 'expired' ? ' (EXPIRED)' : exp.status === 'near' ? ` (${exp.days}d)` : ''
                                }`
                              : '',
                            !hideProfit ? `Bachat ${formatMoney(unitBachat, currency)}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'In stock'}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    {!isService && (
                      <>
                        <button
                          type="button"
                          onClick={() => onAdjustStock(m.id, -1)}
                          className="min-h-[38px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono font-bold text-xs"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdjustStock(m.id, 1)}
                          className="min-h-[38px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 font-mono font-bold text-xs"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => onRestockMedicine(m)}
                          className="min-h-[38px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1 whitespace-nowrap"
                        >
                          <PackagePlus className="w-3.5 h-3.5" />
                          <span>+ Stock</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditMedicine(m)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 font-bold text-xs"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMedicine(m)}
                      aria-label={`Delete ${m.name}`}
                      className="min-h-[38px] w-9 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-200 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
