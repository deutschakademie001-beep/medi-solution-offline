import React, { useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  FilePlus2,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  BillingDoc,
  BillingDocItem,
  BillingDocType,
  CurrencyCode,
  GroupedKhataAccount,
  Medicine,
  Sale,
  SaleReturnRefundMethod,
  VyaparSettings,
} from '../../types/pos';
import { formatMoney, round2, roundQty } from '../../utils/posLogic';
import {
  buildBillingDoc,
  computeDocLineTotals,
  resolveDefaultBankAccountId,
} from '../../utils/vyaparLogic';

interface BillingSuitePanelProps {
  billingDocs: BillingDoc[];
  sales?: Sale[];
  medicines: Medicine[];
  khataAccounts: GroupedKhataAccount[];
  bankAccounts?: BankAccount[];
  currency: CurrencyCode;
  vyaparSettings: VyaparSettings;
  onOpenSaleReturn?: (sale?: Sale | null) => void;
  onCreateDoc: (doc: BillingDoc) => void;
  onConvertToSale: (
    doc: BillingDoc,
    paymentMethod: Sale['paymentMethod'],
    bankAccountId?: string
  ) => void;
  onDeleteDoc: (doc: BillingDoc) => void;
  onPrintDoc: (doc: BillingDoc) => void;
}

const DOC_TYPE_LABELS: Record<BillingDocType, string> = {
  estimate: 'Estimate / Quotation',
  proforma: 'Proforma Invoice',
  sale_order: 'Sale Order',
  delivery_challan: 'Delivery Challan',
  sale_return: 'Sale Return / Cr. Note',
};

export const BillingSuitePanel: React.FC<BillingSuitePanelProps> = ({
  billingDocs,
  sales = [],
  medicines,
  khataAccounts,
  bankAccounts = [],
  currency,
  vyaparSettings,
  onOpenSaleReturn,
  onCreateDoc,
  onConvertToSale,
  onDeleteDoc,
  onPrintDoc,
}) => {
  const [filterType, setFilterType] = useState<'all' | BillingDocType>('all');
  const [search, setSearch] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [docType, setDocType] = useState<BillingDocType>('estimate');
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [invoiceType, setInvoiceType] = useState<'gst' | 'non_gst'>(vyaparSettings.defaultInvoiceType);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [notes, setNotes] = useState('');
  const [returnRefundMethod, setReturnRefundMethod] = useState<SaleReturnRefundMethod>('cash');
  const [returnBankAccountId, setReturnBankAccountId] = useState(bankAccounts[0]?.id || '');
  const [returnRestock, setReturnRestock] = useState(true);
  const [items, setItems] = useState<BillingDocItem[]>([]);

  // Item picker row
  const [selectedMedId, setSelectedMedId] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemPrice, setItemPrice] = useState('0');
  const [itemTaxRate, setItemTaxRate] = useState('0');

  // Conversion payment selector
  const [convertingDoc, setConvertingDoc] = useState<BillingDoc | null>(null);
  const [convertPayMethod, setConvertPayMethod] = useState<Sale['paymentMethod']>('Cash');
  const [convertBankId, setConvertBankId] = useState('');

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...billingDocs]
      .filter((d) => (filterType === 'all' ? true : d.docType === filterType))
      .filter((d) =>
        !q
          ? true
          : d.docNumber.toLowerCase().includes(q) ||
            d.partyName.toLowerCase().includes(q) ||
            d.notes.toLowerCase().includes(q)
      )
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }, [billingDocs, filterType, search]);

  const draftTotals = useMemo(
    () => computeDocLineTotals(items, invoiceType, parseFloat(discountAmount) || 0),
    [items, invoiceType, discountAmount]
  );

  const handlePartyInput = (val: string) => {
    setPartyName(val);
    const matched = khataAccounts.find(
      (a) => a.displayName.toLowerCase() === val.trim().toLowerCase()
    );
    if (matched && matched.phone) {
      setPartyPhone(matched.phone);
    }
  };

  const handleSelectMedicine = (medId: string) => {
    setSelectedMedId(medId);
    const med = medicines.find((m) => m.id === medId);
    if (med) {
      setCustomItemName(med.name);
      setItemPrice(String(med.price));
      setItemTaxRate(String(med.taxRate ?? 0));
    }
  };

  const handleAddLineItem = () => {
    const med = medicines.find((m) => m.id === selectedMedId);
    const name = (med?.name || customItemName).trim();
    if (!name) return;
    const qty = Math.max(0.01, roundQty(parseFloat(itemQty) || 1));
    const price = Math.max(0, round2(parseFloat(itemPrice) || med?.price || 0));
    const taxRate = Math.max(0, round2(parseFloat(itemTaxRate) || med?.taxRate || 0));
    setItems((prev) => [
      ...prev,
      {
        medId: med?.id || `CUSTOM-${Date.now()}`,
        name,
        batch: med?.batch || '',
        hsnCode: med?.hsnCode || '',
        cost: med?.cost || 0,
        price,
        qty,
        discPct: 0,
        taxRate,
        itemType: med?.itemType || 'product',
      },
    ]);
    setSelectedMedId('');
    setCustomItemName('');
    setItemQty('1');
    setItemPrice('0');
  };

  const handleSubmitDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    const chosenBank =
      docType === 'sale_return' && returnRefundMethod === 'bank'
        ? bankAccounts.find((b) => b.id === (returnBankAccountId || bankAccounts[0]?.id))
        : undefined;
    const effectiveRefundMethod: SaleReturnRefundMethod | undefined =
      docType === 'sale_return'
        ? returnRefundMethod === 'bank' && !chosenBank
          ? 'cash'
          : returnRefundMethod
        : undefined;
    const baseDoc = buildBillingDoc({
      docType,
      partyName: partyName.trim() || 'Walk-in Customer',
      partyPhone: partyPhone.trim(),
      items,
      discountAmount: parseFloat(discountAmount) || 0,
      invoiceType,
      dueDate,
      ewayBillNo,
      vehicleNo,
      notes,
      existingDocs: billingDocs,
      ...(effectiveRefundMethod ? { refundMethod: effectiveRefundMethod } : {}),
      ...(chosenBank ? { bankAccountId: chosenBank.id, bankAccountName: chosenBank.bankName } : {}),
    });
    const doc: BillingDoc =
      docType === 'sale_return'
        ? {
            ...baseDoc,
            stockAdjusted: returnRestock,
            ...(effectiveRefundMethod === 'cash' ? { cashRefundAmount: baseDoc.grandTotal } : {}),
            ...(effectiveRefundMethod === 'bank' ? { bankRefundAmount: baseDoc.grandTotal } : {}),
            ...(effectiveRefundMethod === 'khata' ? { khataCreditAmount: baseDoc.grandTotal } : {}),
          }
        : baseDoc;
    onCreateDoc(doc);
    setShowCreateForm(false);
    setItems([]);
    setPartyName('');
    setPartyPhone('');
    setNotes('');
    setEwayBillNo('');
    setVehicleNo('');
    setDiscountAmount('0');
  };

  const stats = useMemo(() => {
    const openOrders = billingDocs.filter(
      (d) => d.docType === 'sale_order' && d.status === 'open'
    ).length;
    const estTotal = billingDocs
      .filter((d) => d.docType === 'estimate' || d.docType === 'proforma')
      .reduce((s, d) => s + d.grandTotal, 0);
    const challans = billingDocs.filter((d) => d.docType === 'delivery_challan').length;
    const returnsTotal = billingDocs
      .filter((d) => d.docType === 'sale_return')
      .reduce((s, d) => s + d.grandTotal, 0);
    return { openOrders, estTotal, challans, returnsTotal };
  }, [billingDocs]);

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Estimates & Proforma
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(stats.estTotal, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Open Sale Orders
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-indigo-700 dark:text-indigo-400 tabular-nums whitespace-nowrap">
            {stats.openOrders} Active
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Delivery Challans
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {stats.challans} Dispatched
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Sale Returns / Cr. Notes
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(stats.returnsTotal, currency)}
          </div>
        </div>
      </div>

      {/* Filter & Create Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All Docs'],
                ['estimate', 'Estimates'],
                ['proforma', 'Proforma'],
                ['sale_order', 'Sale Orders'],
                ['delivery_challan', 'Delivery Challans'],
                ['sale_return', 'Sale Returns'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterType(k)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  filterType === k
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 lg:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search doc #, party..."
                className="w-full min-h-[38px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {onOpenSaleReturn && (
              <button
                type="button"
                onClick={() => onOpenSaleReturn(null)}
                className="min-h-[38px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-800 dark:text-amber-300 text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Return Invoice ({sales.filter((s) => s.status !== 'Voided').length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>{showCreateForm ? 'Close Form' : 'New Document'}</span>
            </button>
          </div>
        </div>

        {/* Create Form Drawer */}
        {showCreateForm && (
          <form
            onSubmit={handleSubmitDoc}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Document Type
                </label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as BillingDocType)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  {Object.entries(DOC_TYPE_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Party / Customer Name
                </label>
                <input
                  type="text"
                  list="billing-party-suggestions"
                  value={partyName}
                  onChange={(e) => handlePartyInput(e.target.value)}
                  placeholder="Customer name"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <datalist id="billing-party-suggestions">
                  {khataAccounts.map((a) => (
                    <option key={a.key} value={a.displayName} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={partyPhone}
                  onChange={(e) => setPartyPhone(e.target.value)}
                  placeholder="03xx-xxxxxxx"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Due / Validity Date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Tax Mode
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setInvoiceType('gst')}
                    className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${
                      invoiceType === 'gst'
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    GST Tax
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceType('non_gst')}
                    className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${
                      invoiceType === 'non_gst'
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    Non-GST
                  </button>
                </div>
              </div>
            </div>

            {/* Line Item Adder */}
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Select Item from Inventory
                </label>
                <select
                  value={selectedMedId}
                  onChange={(e) => handleSelectMedicine(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Choose item or type custom...</option>
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({formatMoney(m.price, currency)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Item Name
                </label>
                <input
                  type="text"
                  value={customItemName}
                  onChange={(e) => setCustomItemName(e.target.value)}
                  placeholder="Item / Service"
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Qty
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Rate / Price
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={handleAddLineItem}
                className="min-h-[38px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                + Add Line
              </button>
            </div>

            {items.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                    <tr>
                      <th className="p-2.5">Item</th>
                      <th className="p-2.5">Qty</th>
                      <th className="p-2.5">Price</th>
                      <th className="p-2.5">GST %</th>
                      <th className="p-2.5 text-right">Line Total</th>
                      <th className="p-2.5 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((it, idx) => (
                      <tr key={`${it.medId}-${idx}`}>
                        <td className="p-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {it.name}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums">{it.qty}</td>
                        <td className="p-2.5 font-mono tabular-nums">{formatMoney(it.price, currency)}</td>
                        <td className="p-2.5 font-mono tabular-nums">
                          {invoiceType === 'gst' ? `${it.taxRate}%` : '0%'}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-right tabular-nums">
                          {formatMoney(it.price * it.qty, currency)}
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 hover:text-rose-700 font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Extra Discount
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  E-Way Bill No (Optional)
                </label>
                <input
                  type="text"
                  value={ewayBillNo}
                  onChange={(e) => setEwayBillNo(e.target.value)}
                  placeholder="EWB-..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Vehicle No (Optional)
                </label>
                <input
                  type="text"
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value)}
                  placeholder="LEH-1234"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Terms / dispatch note..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {docType === 'delivery_challan' && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Truck className="w-4 h-4 shrink-0" />
                <span>
                  Delivery Challan deducts inventory immediately on dispatch and marks stockAdjusted so later conversion to a Sale Invoice will not double-deduct stock.
                </span>
              </div>
            )}

            {docType === 'sale_return' && (
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/80 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-rose-900 dark:text-rose-200">
                    Sale Return / Credit Note Settlement &amp; Restock
                  </div>
                  {onOpenSaleReturn && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateForm(false);
                        onOpenSaleReturn(null);
                      }}
                      className="min-h-[32px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Pick Original POS Invoice Instead</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Refund / Credit Mode
                    </label>
                    <select
                      value={returnRefundMethod}
                      onChange={(e) => setReturnRefundMethod(e.target.value as SaleReturnRefundMethod)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                    >
                      <option value="cash">Cash Refund (Drawer Out)</option>
                      <option value="khata">Khata Credit (Party Balance)</option>
                      <option value="bank">Bank / Wallet Refund</option>
                    </select>
                  </div>
                  {returnRefundMethod === 'bank' && bankAccounts.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Bank Account
                      </label>
                      <select
                        value={returnBankAccountId || bankAccounts[0]?.id || ''}
                        onChange={(e) => setReturnBankAccountId(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} ({formatMoney(b.currentBalance, currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <label className="flex items-center gap-2 pt-3 sm:pt-4 cursor-pointer font-bold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={returnRestock}
                      onChange={(e) => setReturnRestock(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700 rounded"
                    />
                    <span>Restock items to inventory</span>
                  </label>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                Subtotal: {formatMoney(draftTotals.subtotal, currency)} · Tax:{' '}
                {formatMoney(draftTotals.taxAmount, currency)} · Total:{' '}
                <strong className="text-slate-900 dark:text-white text-sm">
                  {formatMoney(draftTotals.grandTotal, currency)}
                </strong>
              </div>
              <button
                type="submit"
                disabled={items.length === 0}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Save {DOC_TYPE_LABELS[docType]}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Document List Table (Desktop) */}
      <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="p-3.5">Doc # & Date</th>
                <th className="p-3.5">Type & Mode</th>
                <th className="p-3.5">Party</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Amount</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400 dark:text-slate-500">
                    No billing documents found. Click "New Document" to create an Estimate, Order, Challan, or Sale Return.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((d) => {
                  const canConvert =
                    d.docType !== 'sale_return' && d.status !== 'converted';
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="p-3.5">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {d.docNumber}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {new Date(d.date).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {DOC_TYPE_LABELS[d.docType]}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {d.invoiceType === 'gst' ? 'GST' : 'Non-GST'} · {d.items.length} items
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {d.partyName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {d.partyPhone || 'No phone'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className="font-bold text-slate-700 dark:text-slate-200 uppercase text-[11px]">
                          {d.status}
                        </span>
                        {d.docType === 'sale_return' && (
                          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            {d.refundMethod === 'khata'
                              ? 'Khata Credit'
                              : d.refundMethod === 'bank'
                              ? `Bank Refund${d.bankAccountName ? ` (${d.bankAccountName})` : ''}`
                              : 'Cash Refund'}
                            {d.linkedSaleId ? ` · ${d.linkedSaleId}` : ''}
                          </div>
                        )}
                        {d.convertedSaleId && (
                          <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                            → {d.convertedSaleId}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatMoney(d.grandTotal, currency)}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canConvert && (
                            <button
                              type="button"
                              onClick={() => {
                                setConvertingDoc(d);
                                setConvertPayMethod('Cash');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowRightCircle className="w-3.5 h-3.5" />
                              <span>Convert to Sale</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPrintDoc(d)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteDoc(d)}
                            aria-label={`Delete ${d.docNumber}`}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 cursor-pointer"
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

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {filteredDocs.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400">
            No billing documents yet.
          </div>
        ) : (
          filteredDocs.map((d) => {
            const canConvert = d.docType !== 'sale_return' && d.status !== 'converted';
            return (
              <div
                key={d.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                      {d.docNumber} · {DOC_TYPE_LABELS[d.docType]}
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {d.partyName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {new Date(d.date).toLocaleDateString()} · {d.status.toUpperCase()}
                      {d.docType === 'sale_return'
                        ? ` · ${
                            d.refundMethod === 'khata'
                              ? 'Khata Credit'
                              : d.refundMethod === 'bank'
                              ? 'Bank Refund'
                              : 'Cash Refund'
                          }${d.linkedSaleId ? ` (${d.linkedSaleId})` : ''}`
                        : ''}
                    </div>
                  </div>
                  <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatMoney(d.grandTotal, currency)}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {canConvert && (
                    <button
                      type="button"
                      onClick={() => {
                        setConvertingDoc(d);
                        setConvertPayMethod('Cash');
                      }}
                      className="min-h-[38px] flex-1 px-3 rounded-lg bg-emerald-700 text-white text-xs font-bold"
                    >
                      Convert to Sale
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onPrintDoc(d)}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteDoc(d)}
                    className="min-h-[38px] px-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Convert to Sale Confirmation Modal */}
      {convertingDoc && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Convert {convertingDoc.docNumber} to Sale Invoice
              </h3>
              <button
                type="button"
                onClick={() => setConvertingDoc(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Party: <strong>{convertingDoc.partyName}</strong> · Total:{' '}
              <strong className="font-mono">{formatMoney(convertingDoc.grandTotal, currency)}</strong>
              {convertingDoc.stockAdjusted
                ? ' · Stock was already deducted on Delivery Challan (no double deduction).'
                : ' · Stock quantities will be deducted upon conversion.'}
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                Payment Mode
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {(['Cash', 'Wallet', 'Bank', 'Card', 'Udhaar'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setConvertPayMethod(m);
                      setConvertBankId(
                        m === 'Wallet' || m === 'Bank' || m === 'Card'
                          ? resolveDefaultBankAccountId(bankAccounts, m)
                          : ''
                      );
                    }}
                    className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                      convertPayMethod === m
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            {(convertPayMethod === 'Wallet' || convertPayMethod === 'Bank' || convertPayMethod === 'Card') &&
              bankAccounts.length > 0 && (
                <div>
                  <label
                    htmlFor="convert-bill-bank-account"
                    className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Receive Into Business Account
                  </label>
                  <select
                    id="convert-bill-bank-account"
                    value={convertBankId}
                    onChange={(e) => setConvertBankId(e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/30 text-xs font-bold text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Do not link to Business account</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} ({formatMoney(b.currentBalance, currency)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertingDoc(null)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onConvertToSale(convertingDoc, convertPayMethod, convertBankId || undefined);
                  setConvertingDoc(null);
                }}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                Create Sale Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
