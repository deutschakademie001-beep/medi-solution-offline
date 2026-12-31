import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BookOpenCheck,
  CheckCircle2,
  Landmark,
  Minus,
  PackageCheck,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  BillingDoc,
  BusinessType,
  CurrencyCode,
  KhataParty,
  Medicine,
  Sale,
  SaleReturnRefundMethod,
} from '../../types/pos';
import {
  formatPharmacyMultiUnitStock,
  hasPharmacyMultiUnitConfig,
  resolvePharmacySellingUnitPricing,
  stripSellingUnitSuffix,
  type PharmacySellingUnit,
} from '../../utils/businessProfiles';
import { formatMoney, round2, roundQty } from '../../utils/posLogic';
import {
  computeDirectSaleReturnTotals,
  computeSaleReturnTotals,
  getReturnableItemsForSale,
  resolveDefaultReturnRefundMethod,
  type DirectSaleReturnLineInput,
} from '../../utils/returnLogic';

export interface ConfirmSaleReturnPayload {
  sale: Sale;
  quantitiesByLineIndex: Record<number, number>;
  restockItems: boolean;
  refundMethod: SaleReturnRefundMethod;
  bankAccountId?: string;
  reason: string;
  openPrintAfter: boolean;
}

export interface ConfirmDirectSaleReturnPayload {
  lines: DirectSaleReturnLineInput[];
  partyName: string;
  partyPhone: string;
  extraDiscount: number;
  restockItems: boolean;
  refundMethod: SaleReturnRefundMethod;
  bankAccountId?: string;
  reason: string;
  openPrintAfter: boolean;
}

interface DirectReturnDraftLine extends DirectSaleReturnLineInput {
  lineKey: string;
  isCustom?: boolean;
  medSnapshot?: Medicine;
}

interface SaleReturnModalProps {
  open: boolean;
  initialSale: Sale | null;
  initialMode?: 'invoice' | 'direct';
  sales: Sale[];
  medicines: Medicine[];
  businessType?: BusinessType;
  khataParties?: KhataParty[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  currency: CurrencyCode;
  onClose: () => void;
  onConfirmReturn: (payload: ConfirmSaleReturnPayload) => void;
  onConfirmDirectReturn?: (payload: ConfirmDirectSaleReturnPayload) => void;
}

export const SaleReturnModal: React.FC<SaleReturnModalProps> = ({
  open,
  initialSale,
  initialMode = 'invoice',
  sales,
  medicines = [],
  businessType = 'pharmacy',
  khataParties = [],
  billingDocs,
  bankAccounts,
  currency,
  onClose,
  onConfirmReturn,
  onConfirmDirectReturn,
}) => {
  const [returnMode, setReturnMode] = useState<'invoice' | 'direct'>('invoice');
  const [selectedSaleId, setSelectedSaleId] = useState<string>('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [qtyByLine, setQtyByLine] = useState<Record<number, number>>({});
  const [restockItems, setRestockItems] = useState(true);
  const [refundMethod, setRefundMethod] = useState<SaleReturnRefundMethod>('cash');
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [reason, setReason] = useState('');

  // Direct / No-Invoice return state
  const [itemSearch, setItemSearch] = useState('');
  const [directLines, setDirectLines] = useState<DirectReturnDraftLine[]>([]);
  const [directPartyName, setDirectPartyName] = useState('');
  const [directPartyPhone, setDirectPartyPhone] = useState('');
  const [directExtraDiscount, setDirectExtraDiscount] = useState<number>(0);

  const isPharmacy = businessType === 'pharmacy';

  const activeSale = useMemo(() => {
    const id = selectedSaleId || initialSale?.id || '';
    if (!id) return null;
    return sales.find((s) => s.id === id) || (initialSale?.id === id ? initialSale : null);
  }, [selectedSaleId, initialSale, sales]);

  const inspection = useMemo(() => {
    if (!activeSale) return null;
    return getReturnableItemsForSale(activeSale, billingDocs);
  }, [activeSale, billingDocs]);

  const returnableInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return [...sales]
      .filter((s) => s && s.status !== 'Voided' && (s.items || []).length > 0)
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
      .filter((s) => {
        if (!q) return true;
        return (
          s.id.toLowerCase().includes(q) ||
          (s.customerName || '').toLowerCase().includes(q) ||
          (s.customerPhone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [sales, invoiceSearch]);

  const matchingCatalogItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const list = [...medicines].filter((m) => m && m.name);
    if (!q) {
      return list.slice(0, 20);
    }
    return list
      .filter((m) => {
        return (
          m.name.toLowerCase().includes(q) ||
          (m.generic || '').toLowerCase().includes(q) ||
          (m.batch || '').toLowerCase().includes(q) ||
          (m.barcode || '').toLowerCase().includes(q) ||
          (m.category || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [medicines, itemSearch]);

  const customerSuggestions = useMemo(() => {
    const names = new Map<string, string>();
    for (const p of khataParties) {
      if (p.partyType === 'supplier') continue;
      const n = String(p.displayName || '').trim();
      if (n && n.toLowerCase() !== 'walk-in customer') {
        names.set(n.toLowerCase(), n);
      }
    }
    for (const s of sales) {
      const n = String(s.customerName || '').trim();
      if (n && n.toLowerCase() !== 'walk-in customer' && !names.has(n.toLowerCase())) {
        names.set(n.toLowerCase(), n);
      }
    }
    return Array.from(names.values()).slice(0, 60);
  }, [khataParties, sales]);

  // Initialize state whenever modal opens or target sale changes
  useEffect(() => {
    if (!open) return;
    const defaultBank =
      bankAccounts.find((b) => b.isDefault)?.id || bankAccounts[0]?.id || '';

    if (initialSale) {
      setReturnMode('invoice');
      setSelectedSaleId(initialSale.id);
    } else {
      setReturnMode(initialMode === 'direct' ? 'direct' : 'invoice');
      setSelectedSaleId('');
      setInvoiceSearch('');
      setItemSearch('');
      setDirectLines([]);
      setDirectPartyName('');
      setDirectPartyPhone('');
      setDirectExtraDiscount(0);
      setRestockItems(true);
      setRefundMethod('cash');
      setBankAccountId(defaultBank);
      setReason('');
    }
  }, [open, initialSale, initialMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !activeSale) return;
    const insp = getReturnableItemsForSale(activeSale, billingDocs);
    const defaults: Record<number, number> = {};
    for (const line of insp.lines) {
      defaults[line.lineIndex] = line.remainingQty;
    }
    setQtyByLine(defaults);
    setRestockItems(true);
    setRefundMethod(resolveDefaultReturnRefundMethod(activeSale));
    const defaultBank =
      activeSale.bankAccountId ||
      bankAccounts.find((b) => b.isDefault)?.id ||
      bankAccounts[0]?.id ||
      '';
    setBankAccountId(defaultBank);
    setReason('');
  }, [open, activeSale?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useMemo(() => {
    if (!activeSale || !inspection) return null;
    return computeSaleReturnTotals({
      sale: activeSale,
      quantitiesByLineIndex: qtyByLine,
      inspection,
    });
  }, [activeSale, inspection, qtyByLine]);

  const directPreview = useMemo(() => {
    return computeDirectSaleReturnTotals({
      lines: directLines,
      extraDiscount: directExtraDiscount,
      invoiceType: 'non_gst',
    });
  }, [directLines, directExtraDiscount]);

  const hasPhysicalItems = useMemo(
    () => Boolean(preview?.selectedItems.some((it) => it.itemType !== 'service')),
    [preview]
  );

  if (!open) return null;

  const setLineQty = (lineIndex: number, maxQty: number, nextVal: number) => {
    const clamped = Math.max(0, Math.min(maxQty, roundQty(Number.isFinite(nextVal) ? nextVal : 0)));
    setQtyByLine((prev) => ({ ...prev, [lineIndex]: clamped }));
  };

  const handleReturnAll = () => {
    if (!inspection) return;
    const next: Record<number, number> = {};
    for (const l of inspection.lines) {
      next[l.lineIndex] = l.remainingQty;
    }
    setQtyByLine(next);
  };

  const handleClearAll = () => {
    if (!inspection) return;
    const next: Record<number, number> = {};
    for (const l of inspection.lines) {
      next[l.lineIndex] = 0;
    }
    setQtyByLine(next);
  };

  // Direct Return Handlers
  const handleAddCatalogItemToReturn = (
    med: Medicine,
    requestedUnit?: PharmacySellingUnit
  ) => {
    const useMultiUnit = isPharmacy && hasPharmacyMultiUnitConfig(med);
    const chosenUnit: PharmacySellingUnit | undefined = useMultiUnit
      ? requestedUnit || ((Number(med.unitsPerStrip) || 1) > 1 ? 'strip' : 'loose')
      : undefined;

    const unitPricing = chosenUnit ? resolvePharmacySellingUnitPricing(med, chosenUnit) : null;
    const lineKey = chosenUnit ? `${med.id}::${chosenUnit}` : med.id;
    const displayName = chosenUnit
      ? `${stripSellingUnitSuffix(med.name)} (${unitPricing!.displayLabel})`
      : med.name;

    setDirectLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.lineKey === lineKey);
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx ? { ...l, qty: roundQty(l.qty + 1) } : l
        );
      }
      return [
        ...prev,
        {
          lineKey,
          medId: med.id,
          name: displayName,
          batch: med.batch || '',
          hsnCode: med.hsnCode || '',
          cost: unitPricing ? unitPricing.unitCost : Math.max(0, round2(Number(med.cost) || 0)),
          price: unitPricing ? unitPricing.unitPrice : Math.max(0, round2(Number(med.price) || 0)),
          qty: 1,
          discPct: 0,
          taxRate: Math.max(0, round2(Number(med.taxRate) || 0)),
          itemType: med.itemType === 'service' ? 'service' : 'product',
          ...(chosenUnit && unitPricing
            ? {
                sellingUnit: chosenUnit,
                unitMultiplier: unitPricing.unitMultiplier,
                unitsPerStrip: Number(med.unitsPerStrip) || 1,
                stripsPerBox: Number(med.stripsPerBox) || 1,
              }
            : {}),
          medSnapshot: med,
        },
      ];
    });
  };

  const handleAddUnlistedItemToReturn = () => {
    const cleanQuery = itemSearch.trim();
    const customId = `CUSTOM-RET-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setDirectLines((prev) => [
      ...prev,
      {
        lineKey: customId,
        medId: customId,
        name: cleanQuery || 'Legacy Item (Sold Before Software)',
        batch: '',
        hsnCode: '',
        cost: 0,
        price: 0,
        qty: 1,
        discPct: 0,
        taxRate: 0,
        itemType: 'product',
        isCustom: true,
      },
    ]);
    if (cleanQuery) setItemSearch('');
  };

  const handleSwitchDirectLineUnit = (lineKey: string, nextUnit: PharmacySellingUnit) => {
    setDirectLines((prev) =>
      prev.map((line) => {
        if (line.lineKey !== lineKey || !line.medSnapshot) return line;
        const med = line.medSnapshot;
        const resolved = resolvePharmacySellingUnitPricing(med, nextUnit);
        return {
          ...line,
          name: `${stripSellingUnitSuffix(med.name)} (${resolved.displayLabel})`,
          sellingUnit: nextUnit,
          unitMultiplier: resolved.unitMultiplier,
          price: resolved.unitPrice,
          cost: resolved.unitCost,
          unitsPerStrip: Number(med.unitsPerStrip) || 1,
          stripsPerBox: Number(med.stripsPerBox) || 1,
        };
      })
    );
  };

  const handleUpdateDirectLine = (
    lineKey: string,
    patch: Partial<DirectReturnDraftLine>
  ) => {
    setDirectLines((prev) =>
      prev.map((line) => (line.lineKey === lineKey ? { ...line, ...patch } : line))
    );
  };

  const handleRemoveDirectLine = (lineKey: string) => {
    setDirectLines((prev) => prev.filter((line) => line.lineKey !== lineKey));
  };

  const directNeedsCustomerForKhata =
    refundMethod === 'khata' &&
    (!directPartyName.trim() || directPartyName.trim().toLowerCase() === 'walk-in customer');

  const canSubmitInvoice = Boolean(
    activeSale &&
      inspection &&
      !inspection.isFullyReturned &&
      preview &&
      preview.selectedItems.length > 0 &&
      preview.grandTotal > 0.009 &&
      (refundMethod !== 'bank' || Boolean(bankAccountId))
  );

  const canSubmitDirect = Boolean(
    onConfirmDirectReturn &&
      directPreview.items.length > 0 &&
      directPreview.grandTotal > 0.009 &&
      !directNeedsCustomerForKhata &&
      (refundMethod !== 'bank' || Boolean(bankAccountId))
  );

  const handleConfirm = (openPrintAfter: boolean) => {
    if (returnMode === 'direct' && !activeSale) {
      if (!canSubmitDirect || !onConfirmDirectReturn) return;
      onConfirmDirectReturn({
        lines: directLines.map(({ lineKey: _lk, isCustom: _ic, medSnapshot: _ms, ...rest }) => rest),
        partyName: directPartyName.trim() || 'Walk-in Customer',
        partyPhone: directPartyPhone.trim(),
        extraDiscount: Math.max(0, round2(Number(directExtraDiscount) || 0)),
        restockItems: directPreview.hasRestockablePhysicalItems ? restockItems : false,
        refundMethod,
        bankAccountId: refundMethod === 'bank' ? bankAccountId : undefined,
        reason: reason.trim(),
        openPrintAfter,
      });
      return;
    }

    if (!activeSale || !canSubmitInvoice) return;
    onConfirmReturn({
      sale: activeSale,
      quantitiesByLineIndex: qtyByLine,
      restockItems: hasPhysicalItems ? restockItems : false,
      refundMethod,
      bankAccountId: refundMethod === 'bank' ? bankAccountId : undefined,
      reason,
      openPrintAfter,
    });
  };

  const isDirectView = !activeSale && returnMode === 'direct';

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/65 dark:bg-slate-950/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Process Sale Return"
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[94vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 bg-rose-700 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {!initialSale && activeSale && (
              <button
                type="button"
                onClick={() => setSelectedSaleId('')}
                aria-label="Back to invoice list"
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <RotateCcw className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {activeSale
                  ? `Sale Return · ${activeSale.id}`
                  : isDirectView
                  ? 'Return by Item Name (No Invoice)'
                  : 'Sale Return / Credit Note'}
              </h2>
              <p className="text-[11px] text-rose-100 truncate">
                {activeSale
                  ? `${activeSale.customerName || 'Walk-in Customer'} · ${activeSale.paymentMethod}`
                  : isDirectView
                  ? 'Return items sold without an invoice or prior to using this software'
                  : 'Return items by original invoice or directly by item name'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close return modal"
            className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher when not locked to a specific invoice */}
        {!activeSale && onConfirmDirectReturn && (
          <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setReturnMode('invoice')}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                returnMode === 'invoice'
                  ? 'bg-slate-900 dark:bg-emerald-700 border-slate-900 dark:border-emerald-700 text-white'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Return by Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => setReturnMode('direct')}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                returnMode === 'direct'
                  ? 'bg-rose-700 border-rose-700 text-white'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/30'
              }`}
            >
              <PackagePlus className="w-3.5 h-3.5 shrink-0" />
              <span>Return by Item Name (No Invoice)</span>
            </button>
          </div>
        )}

        {/* Body */}
        {!activeSale && returnMode === 'invoice' ? (
          <div className="p-4 flex-1 overflow-y-auto space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Search invoice # (e.g. INV-2026-1002), customer name, or phone..."
                className="w-full min-h-[40px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-600"
              />
              {invoiceSearch && (
                <button
                  type="button"
                  onClick={() => setInvoiceSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {onConfirmDirectReturn && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200">
                <span>Sold without an invoice or before using this software?</span>
                <button
                  type="button"
                  onClick={() => setReturnMode('direct')}
                  className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-extrabold cursor-pointer"
                >
                  Return by Item Name
                </button>
              </div>
            )}

            {returnableInvoices.length === 0 ? (
              <div className="py-10 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
                No matching active invoices found.
              </div>
            ) : (
              <div className="space-y-2">
                {returnableInvoices.map((inv) => {
                  const invInsp = getReturnableItemsForSale(inv, billingDocs);
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      disabled={invInsp.isFullyReturned}
                      onClick={() => setSelectedSaleId(inv.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                        invInsp.isFullyReturned
                          ? 'opacity-55 bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                          : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-rose-400 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-slate-100">
                            {inv.id}
                          </span>
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                            {inv.customerName || 'Walk-in Customer'}
                          </span>
                          {invInsp.isFullyReturned ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                              Fully Returned
                            </span>
                          ) : invInsp.alreadyReturnedAmount > 0.009 ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                              Returned {formatMoney(invInsp.alreadyReturnedAmount, currency)}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {new Date(inv.date).toLocaleDateString()} · {inv.items.length}{' '}
                          {inv.items.length === 1 ? 'item' : 'items'} · {inv.paymentMethod} ({inv.status})
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatMoney(inv.grandTotal, currency)}
                        </div>
                        {inv.pendingBalance > 0.009 && (
                          <div className="font-mono text-[10.5px] font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                            Due {formatMoney(inv.pendingBalance, currency)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : isDirectView ? (
          <div className="p-4 flex-1 overflow-y-auto space-y-3.5 text-xs">
            {/* Customer Details (Optional unless Khata) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="direct-return-customer-name"
                  className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Customer Name {refundMethod === 'khata' ? '(Required for Khata)' : '(Optional)'}
                </label>
                <input
                  id="direct-return-customer-name"
                  type="text"
                  list="direct-return-customer-list"
                  value={directPartyName}
                  onChange={(e) => setDirectPartyName(e.target.value)}
                  placeholder="Walk-in Customer or enter name..."
                  className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-600"
                />
                <datalist id="direct-return-customer-list">
                  {customerSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label
                  htmlFor="direct-return-customer-phone"
                  className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Phone (Optional)
                </label>
                <input
                  id="direct-return-customer-phone"
                  type="text"
                  value={directPartyPhone}
                  onChange={(e) => setDirectPartyPhone(e.target.value)}
                  placeholder="e.g. 0300-1234567"
                  className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-600"
                />
              </div>
            </div>

            {/* Catalog Search & Unlisted Legacy Item Add */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="direct-return-item-search"
                  className="font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300"
                >
                  {isPharmacy ? 'Search & Add Medicines to Return' : 'Search & Add Items to Return'}
                </label>
                <button
                  type="button"
                  onClick={handleAddUnlistedItemToReturn}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Unlisted Item</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="direct-return-item-search"
                  type="text"
                  autoFocus
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder={
                    isPharmacy
                      ? 'Type medicine name, salt/generic, batch, or barcode...'
                      : 'Type item name, SKU/batch, or barcode...'
                  }
                  className="w-full min-h-[40px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-600"
                />
                {itemSearch && (
                  <button
                    type="button"
                    onClick={() => setItemSearch('')}
                    aria-label="Clear item search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Matching Catalog Items */}
              <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-800/50">
                {matchingCatalogItems.length === 0 ? (
                  <div className="p-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>No matching item in catalog.</span>
                    <button
                      type="button"
                      onClick={handleAddUnlistedItemToReturn}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                    >
                      + Add &quot;{itemSearch.trim() || 'Custom Item'}&quot; Manually
                    </button>
                  </div>
                ) : (
                  matchingCatalogItems.map((med) => {
                    const useMultiUnit = isPharmacy && hasPharmacyMultiUnitConfig(med);
                    const stockLabel = useMultiUnit
                      ? formatPharmacyMultiUnitStock(
                          med.stock,
                          med.unitsPerStrip,
                          med.stripsPerBox
                        )
                      : String(roundQty(Number(med.stock) || 0));
                    const boxP = useMultiUnit
                      ? resolvePharmacySellingUnitPricing(med, 'box')
                      : null;
                    const stripP = useMultiUnit
                      ? resolvePharmacySellingUnitPricing(med, 'strip')
                      : null;
                    const looseP = useMultiUnit
                      ? resolvePharmacySellingUnitPricing(med, 'loose')
                      : null;

                    return (
                      <div
                        key={med.id}
                        className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/80"
                      >
                        <button
                          type="button"
                          onClick={() => handleAddCatalogItemToReturn(med)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {med.name}
                            {med.generic ? (
                              <span className="ml-1.5 font-normal text-[11px] text-slate-500 dark:text-slate-400">
                                ({med.generic})
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {med.batch ? `Batch ${med.batch} · ` : ''}
                            Stock: {stockLabel} · Rate: {formatMoney(med.price, currency)}
                          </div>
                        </button>

                        {useMultiUnit && boxP && stripP && looseP ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleAddCatalogItemToReturn(med, 'box')}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[10.5px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                            >
                              + Box ({formatMoney(boxP.unitPrice, currency)})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddCatalogItemToReturn(med, 'strip')}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[10.5px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                            >
                              + Strip ({formatMoney(stripP.unitPrice, currency)})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddCatalogItemToReturn(med, 'loose')}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[10.5px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                            >
                              + Loose ({formatMoney(looseP.unitPrice, currency)})
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAddCatalogItemToReturn(med)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold shrink-0 cursor-pointer"
                          >
                            + Add Return
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Returned Items List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                  Returned Items ({directLines.length})
                </span>
                {directLines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDirectLines([])}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Clear Items
                  </button>
                )}
              </div>

              {directLines.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-[11.5px] text-slate-500 dark:text-slate-400">
                  Click any item above (or &quot;Add Unlisted Item&quot;) to add medicines or products returned without an invoice.
                </div>
              ) : (
                <div className="space-y-2">
                  {directLines.map((line) => {
                    const lineTotal = round2(
                      (Number(line.price) || 0) *
                        (Number(line.qty) || 0) *
                        (1 - (Number(line.discPct) || 0) / 100)
                    );
                    const hasUnits = Boolean(
                      isPharmacy && line.medSnapshot && hasPharmacyMultiUnitConfig(line.medSnapshot)
                    );
                    const baseReturnUnits = roundQty(
                      (Number(line.qty) || 0) * (Number(line.unitMultiplier) || 1)
                    );
                    return (
                      <div
                        key={line.lineKey}
                        className="p-2.5 rounded-xl border bg-rose-50/40 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/80 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {line.isCustom ? (
                              <input
                                type="text"
                                aria-label="Custom returned item name"
                                value={line.name}
                                onChange={(e) =>
                                  handleUpdateDirectLine(line.lineKey, { name: e.target.value })
                                }
                                placeholder="Enter item name..."
                                className="w-full min-h-[32px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-xs text-slate-900 dark:text-slate-100"
                              />
                            ) : (
                              <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                {line.name}
                              </div>
                            )}
                            <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {line.isCustom
                                ? 'Unlisted legacy item (no catalog stock change)'
                                : restockItems && line.itemType !== 'service'
                                ? `Restocks +${baseReturnUnits} base ${
                                    isPharmacy ? 'tablets/units' : 'units'
                                  }`
                                : 'Refund only (stock unchanged)'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveDirectLine(line.lineKey)}
                            aria-label={`Remove ${line.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {hasUnits && (
                            <div className="flex items-center gap-1">
                              {(['box', 'strip', 'loose'] as const).map((unit) => (
                                <button
                                  key={unit}
                                  type="button"
                                  aria-pressed={line.sellingUnit === unit}
                                  onClick={() => handleSwitchDirectLineUnit(line.lineKey, unit)}
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-extrabold capitalize border cursor-pointer ${
                                    line.sellingUnit === unit
                                      ? 'bg-emerald-700 border-emerald-700 text-white'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  {unit}
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={line.qty <= 0}
                                onClick={() =>
                                  handleUpdateDirectLine(line.lineKey, {
                                    qty: Math.max(0, roundQty(line.qty - 1)),
                                  })
                                }
                                aria-label={`Decrease return qty for ${line.name}`}
                                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 disabled:opacity-40 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                aria-label={`Return qty for ${line.name}`}
                                value={line.qty}
                                onChange={(e) =>
                                  handleUpdateDirectLine(line.lineKey, {
                                    qty: Math.max(0, roundQty(parseFloat(e.target.value) || 0)),
                                  })
                                }
                                className="w-14 h-7 px-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono font-bold text-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateDirectLine(line.lineKey, {
                                    qty: roundQty(line.qty + 1),
                                  })
                                }
                                aria-label={`Increase return qty for ${line.name}`}
                                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                                Rate:
                              </span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                aria-label={`Return unit rate for ${line.name}`}
                                value={line.price}
                                onChange={(e) =>
                                  handleUpdateDirectLine(line.lineKey, {
                                    price: Math.max(0, round2(parseFloat(e.target.value) || 0)),
                                  })
                                }
                                className="w-20 h-7 px-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono font-bold text-slate-900 dark:text-slate-100"
                              />
                            </div>

                            <div className="w-24 text-right font-mono font-extrabold text-rose-700 dark:text-rose-400 tabular-nums">
                              {formatMoney(lineTotal, currency)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Settlement & Restock Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Refund / Khata Settlement
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRefundMethod('khata')}
                    className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                      refundMethod === 'khata'
                        ? 'bg-indigo-700 border-indigo-700 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Khata</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefundMethod('cash')}
                    className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                      refundMethod === 'cash'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5 shrink-0" />
                    <span>Cash</span>
                  </button>
                  <button
                    type="button"
                    disabled={bankAccounts.length === 0}
                    onClick={() => setRefundMethod('bank')}
                    className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 ${
                      refundMethod === 'bank'
                        ? 'bg-sky-700 border-sky-700 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Landmark className="w-3.5 h-3.5 shrink-0" />
                    <span>Bank</span>
                  </button>
                </div>
                {refundMethod === 'bank' && bankAccounts.length > 0 && (
                  <select
                    aria-label="Select Bank Account for Refund"
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} ({formatMoney(b.currentBalance, currency)})
                      </option>
                    ))}
                  </select>
                )}
                {directNeedsCustomerForKhata ? (
                  <p className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                    Enter customer name above to credit Khata.
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {refundMethod === 'khata'
                      ? 'Credits return value to Customer Khata ledger.'
                      : refundMethod === 'cash'
                      ? 'Records Cash Out refund in Cashbook, Shift Drawer, and Sales Summary.'
                      : 'Deducts refund from selected Bank Account & Sales Summary.'}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={directPreview.hasRestockablePhysicalItems ? restockItems : false}
                    disabled={!directPreview.hasRestockablePhysicalItems}
                    onChange={(e) => setRestockItems(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1">
                      <PackageCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Restock Returned Items</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {directPreview.hasRestockablePhysicalItems
                        ? 'Add returned quantities back into store inventory (uncheck if damaged).'
                        : 'Add catalog items to restock inventory, or refund custom items.'}
                    </div>
                  </div>
                </label>

                <div>
                  <label
                    htmlFor="direct-return-reason-input"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Return Reason / Note (Optional)
                  </label>
                  <input
                    id="direct-return-reason-input"
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Sold before software / no invoice, exchange..."
                    className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Live Summary Box */}
            <div className="rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/60 dark:bg-rose-950/30 p-3 space-y-1.5 font-mono tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Returned Items Subtotal</span>
                <span>{formatMoney(directPreview.subtotal, currency)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                <label htmlFor="direct-return-discount-input" className="text-xs">
                  Deduction / Original Discount
                </label>
                <input
                  id="direct-return-discount-input"
                  type="number"
                  min={0}
                  step="any"
                  value={directExtraDiscount || ''}
                  placeholder="0"
                  onChange={(e) =>
                    setDirectExtraDiscount(Math.max(0, round2(parseFloat(e.target.value) || 0)))
                  }
                  className="w-24 h-7 px-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-right font-mono font-bold text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="pt-1.5 border-t border-rose-200 dark:border-rose-800 flex justify-between items-center text-sm font-extrabold text-rose-800 dark:text-rose-300">
                <span>Net Credit / Refund Amount</span>
                <span>{formatMoney(directPreview.grandTotal, currency)}</span>
              </div>
            </div>
          </div>
        ) : activeSale ? (
          <div className="p-4 flex-1 overflow-y-auto space-y-3.5 text-xs">
            {/* Invoice Metadata Summary */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  Original Bill: {formatMoney(activeSale.grandTotal, currency)}
                  {activeSale.totalDiscount > 0.009 && (
                    <span className="ml-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      (Disc -{formatMoney(activeSale.totalDiscount, currency)})
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {new Date(activeSale.date).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {activeSale.pendingBalance > 0.009 &&
                    ` · Pending Udhaar: ${formatMoney(activeSale.pendingBalance, currency)}`}
                </div>
              </div>
              {inspection && inspection.alreadyReturnedAmount > 0.009 && (
                <div className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 font-mono text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  Already Returned: {formatMoney(inspection.alreadyReturnedAmount, currency)} · Max Left:{' '}
                  {formatMoney(inspection.remainingBillAmount, currency)}
                </div>
              )}
            </div>

            {inspection?.isFullyReturned ? (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-center space-y-1">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <div className="font-extrabold text-emerald-900 dark:text-emerald-200">
                  This invoice has already been fully returned.
                </div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  You can inspect or remove its Credit Note under Business &amp; Sales → Estimates &amp; Orders → Sale Returns.
                </div>
              </div>
            ) : (
              <>
                {/* Item Quantities Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold uppercase tracking-wider text-[11px] text-slate-600 dark:text-slate-300">
                      Select Items &amp; Return Qty
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleReturnAll}
                        className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                      >
                        Return All
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {inspection?.lines.map((line) => {
                      const val = qtyByLine[line.lineIndex] ?? 0;
                      const lineReturnPreview = round2(
                        line.price * val * (1 - line.discPct / 100)
                      );
                      return (
                        <div
                          key={`${line.lineIndex}-${line.itemKey}`}
                          className={`p-2.5 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                            val > 0
                              ? 'bg-rose-50/40 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/80'
                              : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                              {line.name}
                              {line.itemType === 'service' && (
                                <span className="ml-1.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                  (Service)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                              Rate: {formatMoney(line.price, currency)}
                              {line.discPct > 0 ? ` (-${line.discPct}%)` : ''} · Sold: {line.soldQty}
                              {line.alreadyReturnedQty > 0
                                ? ` · Returned: ${line.alreadyReturnedQty}`
                                : ''}{' '}
                              · Max Left: {line.remainingQty}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={line.remainingQty <= 0 || val <= 0}
                                onClick={() =>
                                  setLineQty(line.lineIndex, line.remainingQty, Math.max(0, val - 1))
                                }
                                aria-label={`Decrease return qty for ${line.name}`}
                                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 disabled:opacity-40 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={line.remainingQty}
                                step="any"
                                disabled={line.remainingQty <= 0}
                                aria-label={`Return qty for ${line.name}`}
                                value={val}
                                onChange={(e) =>
                                  setLineQty(
                                    line.lineIndex,
                                    line.remainingQty,
                                    parseFloat(e.target.value) || 0
                                  )
                                }
                                className="w-16 h-8 px-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono font-bold text-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                disabled={line.remainingQty <= 0 || val >= line.remainingQty}
                                onClick={() =>
                                  setLineQty(line.lineIndex, line.remainingQty, val + 1)
                                }
                                aria-label={`Increase return qty for ${line.name}`}
                                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 disabled:opacity-40 flex items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              {line.remainingQty > 0 && val < line.remainingQty && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLineQty(line.lineIndex, line.remainingQty, line.remainingQty)
                                  }
                                  className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                  Max
                                </button>
                              )}
                            </div>
                            <div className="w-24 text-right font-mono font-extrabold text-rose-700 dark:text-rose-400 tabular-nums">
                              {formatMoney(lineReturnPreview, currency)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Settlement & Restock Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Refund / Khata Settlement
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRefundMethod('khata')}
                        className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                          refundMethod === 'khata'
                            ? 'bg-indigo-700 border-indigo-700 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Khata</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRefundMethod('cash')}
                        className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                          refundMethod === 'cash'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Banknote className="w-3.5 h-3.5 shrink-0" />
                        <span>Cash</span>
                      </button>
                      <button
                        type="button"
                        disabled={bankAccounts.length === 0}
                        onClick={() => setRefundMethod('bank')}
                        className={`min-h-[38px] px-2 rounded-xl border text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 ${
                          refundMethod === 'bank'
                            ? 'bg-sky-700 border-sky-700 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Landmark className="w-3.5 h-3.5 shrink-0" />
                        <span>Bank</span>
                      </button>
                    </div>
                    {refundMethod === 'bank' && bankAccounts.length > 0 && (
                      <select
                        aria-label="Select Bank Account for Refund"
                        value={bankAccountId}
                        onChange={(e) => setBankAccountId(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} ({formatMoney(b.currentBalance, currency)})
                          </option>
                        ))}
                      </select>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {refundMethod === 'khata'
                        ? activeSale.pendingBalance > 0.009
                          ? `Reduces pending Udhaar (${formatMoney(activeSale.pendingBalance, currency)}) & adds Credit entry to Khata.`
                          : 'Credits return value to Customer Khata ledger as advance/credit.'
                        : refundMethod === 'cash'
                        ? 'Records Cash Out refund in Cashbook, Shift Drawer, and Sales Summary.'
                        : 'Deducts refund from selected Bank Account & Sales Summary.'}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasPhysicalItems ? restockItems : false}
                        disabled={!hasPhysicalItems}
                        onChange={(e) => setRestockItems(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1">
                          <PackageCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          <span>Restock Returned Items</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {hasPhysicalItems
                            ? 'Add returned quantities back into store inventory (uncheck if damaged).'
                            : 'Only service lines selected — no inventory change.'}
                        </div>
                      </div>
                    </label>

                    <div>
                      <label
                        htmlFor="return-reason-input"
                        className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Return Reason / Note (Optional)
                      </label>
                      <input
                        id="return-reason-input"
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Expired batch, wrong pack, damaged..."
                        className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Summary Box */}
                {preview && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/60 dark:bg-rose-950/30 p-3 space-y-1 font-mono tabular-nums">
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Returned Lines Subtotal</span>
                      <span>{formatMoney(preview.subtotal, currency)}</span>
                    </div>
                    {preview.discountAmount > 0.009 && (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>Proportional Discount</span>
                        <span>-{formatMoney(preview.discountAmount, currency)}</span>
                      </div>
                    )}
                    {preview.taxAmount > 0.009 && (
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>Proportional Tax / GST</span>
                        <span>+{formatMoney(preview.taxAmount, currency)}</span>
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-rose-200 dark:border-rose-800 flex justify-between items-center text-sm font-extrabold text-rose-800 dark:text-rose-300">
                      <span>Net Credit / Refund Amount</span>
                      <span>{formatMoney(preview.grandTotal, currency)}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          {(isDirectView || (activeSale && !inspection?.isFullyReturned)) && (
            <>
              <button
                type="button"
                disabled={isDirectView ? !canSubmitDirect : !canSubmitInvoice}
                onClick={() => handleConfirm(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-extrabold cursor-pointer"
              >
                Confirm Return
              </button>
              <button
                type="button"
                disabled={isDirectView ? !canSubmitDirect : !canSubmitInvoice}
                onClick={() => handleConfirm(true)}
                className="min-h-[40px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-45 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Confirm &amp; Print Credit Note</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
