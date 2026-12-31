import React, { useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  CreditCard,
  FileText,
  FileUp,
  Plus,
  Printer,
  RotateCcw,
  ScanText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  BusinessType,
  CurrencyCode,
  GroupedKhataAccount,
  Medicine,
  PurchaseDoc,
  PurchaseDocItem,
  PurchaseDocType,
  PurchaseReturnSettlement,
} from '../../types/pos';
import { formatMoney, round2, roundQty } from '../../utils/posLogic';
import { buildPurchaseDoc, parseSupplierBillTextOcr } from '../../utils/vyaparLogic';
import { getReturnableItemsForPurchaseBill } from '../../utils/returnLogic';
import { getBusinessProfile } from '../../utils/businessProfiles';

interface PurchaseSuitePanelProps {
  businessType?: BusinessType;
  purchaseDocs: PurchaseDoc[];
  medicines: Medicine[];
  khataAccounts: GroupedKhataAccount[];
  bankAccounts: BankAccount[];
  currency: CurrencyCode;
  onCreatePurchaseDoc: (doc: PurchaseDoc) => void;
  onConvertPoToBill: (po: PurchaseDoc) => void;
  onRecordPaymentOut: (params: {
    supplierName: string;
    supplierPhone: string;
    amount: number;
    paymentMode: PurchaseDoc['paymentMode'];
    bankAccountId?: string;
    linkedBillId?: string;
    note?: string;
  }) => void;
  onDeletePurchaseDoc: (doc: PurchaseDoc) => void;
  onPrintPurchaseDoc: (doc: PurchaseDoc) => void;
}

const PURCHASE_TYPE_LABELS: Record<PurchaseDocType, string> = {
  purchase_bill: 'Purchase Bill',
  purchase_order: 'Purchase Order',
  purchase_return: 'Debit Note / Return',
  payment_out: 'Payment-Out',
};

export const PurchaseSuitePanel: React.FC<PurchaseSuitePanelProps> = ({
  businessType = 'pharmacy',
  purchaseDocs,
  medicines,
  khataAccounts,
  bankAccounts,
  currency,
  onCreatePurchaseDoc,
  onConvertPoToBill,
  onRecordPaymentOut,
  onDeletePurchaseDoc,
  onPrintPurchaseDoc,
}) => {
  const profile = getBusinessProfile(businessType);
  const [filterType, setFilterType] = useState<'all' | PurchaseDocType>('all');
  const [search, setSearch] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showPayOutModal, setShowPayOutModal] = useState(false);

  // Create form state
  const [docType, setDocType] = useState<PurchaseDocType>('purchase_bill');
  const [linkedBillId, setLinkedBillId] = useState('');
  const [refundSettlement, setRefundSettlement] = useState<PurchaseReturnSettlement>('credit');
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [paymentMode, setPaymentMode] = useState<PurchaseDoc['paymentMode']>('Cash');
  const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id || '');
  const [amountPaid, setAmountPaid] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [attachmentDataUrl, setAttachmentDataUrl] = useState('');
  const [ocrInputText, setOcrInputText] = useState('');
  const [items, setItems] = useState<PurchaseDocItem[]>([]);

  // Line picker state
  const [selectedMedId, setSelectedMedId] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemQty, setItemQty] = useState('10');
  const [itemCost, setItemCost] = useState('0');
  const [itemPrice, setItemPrice] = useState('0');
  const [itemBatch, setItemBatch] = useState('');
  const [itemExpiry, setItemExpiry] = useState('');
  const [itemTax, setItemTax] = useState('0');

  // Payment-out modal state
  const [paySupplierName, setPaySupplierName] = useState('');
  const [paySupplierPhone, setPaySupplierPhone] = useState('');
  const [payLinkedBillId, setPayLinkedBillId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<PurchaseDoc['paymentMode']>('Cash');
  const [payBankId, setPayBankId] = useState(bankAccounts[0]?.id || '');
  const [payNote, setPayNote] = useState('');

  const suppliers = useMemo(
    () => khataAccounts.filter((k) => k.partyType === 'supplier'),
    [khataAccounts]
  );

  const openPayableBills = useMemo(
    () => purchaseDocs.filter((p) => p.docType === 'purchase_bill' && p.balanceDue > 0.01),
    [purchaseDocs]
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...purchaseDocs]
      .filter((d) => (filterType === 'all' ? true : d.docType === filterType))
      .filter((d) =>
        !q
          ? true
          : d.docNumber.toLowerCase().includes(q) ||
            d.supplierName.toLowerCase().includes(q) ||
            d.notes.toLowerCase().includes(q)
      )
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }, [purchaseDocs, filterType, search]);

  const stats = useMemo(() => {
    const totalBills = purchaseDocs
      .filter((p) => p.docType === 'purchase_bill')
      .reduce((s, p) => s + p.grandTotal, 0);
    const unpaidPayables = purchaseDocs
      .filter((p) => p.docType === 'purchase_bill')
      .reduce((s, p) => s + p.balanceDue, 0);
    const openPos = purchaseDocs.filter(
      (p) => p.docType === 'purchase_order' && p.status === 'open'
    ).length;
    const debitReturns = purchaseDocs
      .filter((p) => p.docType === 'purchase_return')
      .reduce((s, p) => s + p.grandTotal, 0);
    return { totalBills, unpaidPayables, openPos, debitReturns };
  }, [purchaseDocs]);

  const draftTotals = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const it of items) {
      const line = it.cost * it.qty;
      subtotal += line;
      tax += line * ((it.taxRate || 0) / 100);
    }
    const disc = Math.min(subtotal, Math.max(0, round2(parseFloat(discountAmount) || 0)));
    return {
      subtotal: round2(subtotal),
      tax: round2(tax),
      grandTotal: round2(Math.max(0, subtotal - disc + tax)),
    };
  }, [items, discountAmount]);

  const handleSelectMed = (medId: string) => {
    setSelectedMedId(medId);
    const m = medicines.find((x) => x.id === medId);
    if (m) {
      setItemName(m.name);
      setItemCost(String(m.cost));
      setItemPrice(String(m.price));
      setItemBatch(m.batch || '');
      setItemExpiry(m.expiry || '');
      setItemTax(String(m.taxRate ?? 0));
    }
  };

  const handleAddItem = () => {
    const m = medicines.find((x) => x.id === selectedMedId);
    const name = (m?.name || itemName).trim();
    if (!name) return;
    setItems((prev) => [
      ...prev,
      {
        medId: m?.id || '',
        name,
        batch: itemBatch.trim(),
        expiry: itemExpiry.trim(),
        hsnCode: m?.hsnCode || '',
        cost: Math.max(0, round2(parseFloat(itemCost) || 0)),
        price: Math.max(0, round2(parseFloat(itemPrice) || 0)),
        qty: Math.max(0.01, roundQty(parseFloat(itemQty) || 1)),
        taxRate: Math.max(0, round2(parseFloat(itemTax) || 0)),
      },
    ]);
    setSelectedMedId('');
    setItemName('');
    setItemQty('10');
    setItemCost('0');
    setItemPrice('0');
  };

  const handleRunOcrParse = () => {
    const parsed = parseSupplierBillTextOcr(ocrInputText, medicines);
    if (parsed.length === 0) return;
    setItems((prev) => [
      ...prev,
      ...parsed.map((p) => ({
        medId: p.medId,
        name: p.name,
        cost: p.cost,
        price: p.price,
        qty: p.qty,
        taxRate: 0,
      })),
    ]);
  };

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 1.5 * 1024 * 1024) return;
      setAttachmentName(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        const rawResult = typeof reader.result === 'string' ? reader.result : '';
        if (file.type.startsWith('image/')) {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            let w = img.width;
            let h = img.height;
            const maxDim = 600;
            if (w > maxDim || h > maxDim) {
              if (w > h) {
                h = Math.round((h * maxDim) / w);
                w = maxDim;
              } else {
                w = Math.round((w * maxDim) / h);
                h = maxDim;
              }
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, w, h);
              const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
              setAttachmentDataUrl(compressedDataUrl);
            } else {
              setAttachmentDataUrl(rawResult);
            }
          };
          img.onerror = () => setAttachmentDataUrl(rawResult);
          img.src = rawResult;
        } else {
          setAttachmentDataUrl(rawResult);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const allPurchaseBills = useMemo(
    () =>
      purchaseDocs
        .filter((p) => p.docType === 'purchase_bill')
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)),
    [purchaseDocs]
  );

  const handleSelectReturnBill = (billId: string) => {
    setLinkedBillId(billId);
    const bill = allPurchaseBills.find((b) => b.id === billId);
    if (!bill) return;
    setSupplierName(bill.supplierName);
    setSupplierPhone(bill.supplierPhone);
    const returnable = getReturnableItemsForPurchaseBill(bill, purchaseDocs)
      .filter((it) => it.remainingQty > 0.0001)
      .map(({ purchasedQty: _p, alreadyReturnedQty: _r, remainingQty, ...rest }) => ({
        ...rest,
        qty: remainingQty,
      }));
    setItems(returnable);
    const nextSettlement: PurchaseReturnSettlement =
      bill.balanceDue > 0.01 ? 'credit' : bill.paymentMode === 'Bank' ? 'bank' : 'cash';
    setRefundSettlement(nextSettlement);
    if (bill.bankAccountId) setBankAccountId(bill.bankAccountId);
    setNotes(`Return against ${bill.docNumber}`);
  };

  const handleOpenReturnForBill = (bill: PurchaseDoc) => {
    setDocType('purchase_return');
    setShowCreateForm(true);
    handleSelectReturnBill(bill.id);
  };

  const handleSubmitDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    const effectiveMode: PurchaseDoc['paymentMode'] =
      docType === 'purchase_return'
        ? refundSettlement === 'cash'
          ? 'Cash'
          : refundSettlement === 'bank'
          ? 'Bank'
          : 'Credit'
        : paymentMode;
    const paidVal =
      docType === 'purchase_return'
        ? refundSettlement === 'credit'
          ? 0
          : draftTotals.grandTotal
        : paymentMode === 'Credit'
        ? parseFloat(amountPaid) || 0
        : parseFloat(amountPaid) || draftTotals.grandTotal;
    const doc = buildPurchaseDoc({
      docType,
      supplierName: supplierName.trim() || 'Supplier',
      supplierPhone: supplierPhone.trim(),
      items,
      discountAmount: parseFloat(discountAmount) || 0,
      amountPaid: paidVal,
      paymentMode: effectiveMode,
      bankAccountId: effectiveMode === 'Bank' ? bankAccountId || bankAccounts[0]?.id || '' : '',
      linkedBillId: docType === 'purchase_return' ? linkedBillId : '',
      refundSettlement: docType === 'purchase_return' ? refundSettlement : undefined,
      dueDate,
      attachmentName,
      attachmentDataUrl,
      ocrSummary: ocrInputText.trim().slice(0, 480),
      notes,
      existingDocs: purchaseDocs,
    });
    onCreatePurchaseDoc(doc);
    setShowCreateForm(false);
    setLinkedBillId('');
    setItems([]);
    setSupplierName('');
    setSupplierPhone('');
    setAttachmentName('');
    setAttachmentDataUrl('');
    setOcrInputText('');
    setAmountPaid('0');
    setDiscountAmount('0');
    setNotes('');
  };

  const handleOpenPayOutForBill = (bill?: PurchaseDoc) => {
    if (bill) {
      setPaySupplierName(bill.supplierName);
      setPaySupplierPhone(bill.supplierPhone);
      setPayLinkedBillId(bill.id);
      setPayAmount(String(bill.balanceDue));
    } else {
      setPaySupplierName(suppliers[0]?.displayName || '');
      setPaySupplierPhone(suppliers[0]?.phone || '');
      setPayLinkedBillId('');
      setPayAmount('');
    }
    setShowPayOutModal(true);
  };

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Total Purchase Bills
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(stats.totalBills, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Payable Balance Due
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(stats.unpaidPayables, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Open Purchase Orders
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-indigo-700 dark:text-indigo-400 tabular-nums whitespace-nowrap">
            {stats.openPos} Open POs
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Debit Notes / Returns
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(stats.debitReturns, currency)}
          </div>
        </div>
      </div>

      {/* Controls & Create Drawer */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All Purchases'],
                ['purchase_bill', 'Purchase Bills'],
                ['purchase_order', 'Purchase Orders'],
                ['purchase_return', 'Debit Notes'],
                ['payment_out', 'Payment-Out'],
              ] as const
            ).map(([k, label], idx) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterType(k)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold text-center whitespace-nowrap cursor-pointer transition-colors ${
                  idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                } ${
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
            <div className="relative flex-1 lg:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search supplier or bill #..."
                className="w-full min-h-[38px] pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenPayOutForBill()}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Payment-Out</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{showCreateForm ? 'Close Form' : 'New Purchase'}</span>
              </button>
            </div>
          </div>
        </div>

        {showCreateForm && (
          <form
            onSubmit={handleSubmitDoc}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Document Type
                </label>
                <select
                  value={docType}
                  onChange={(e) => {
                    const nextType = e.target.value as PurchaseDocType;
                    setDocType(nextType);
                    if (nextType !== 'purchase_return') setLinkedBillId('');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  <option value="purchase_bill">Purchase Bill (Stock-In)</option>
                  <option value="purchase_order">Purchase Order (PO)</option>
                  <option value="purchase_return">Debit Note / Purchase Return (Stock-Out)</option>
                </select>
              </div>
              {docType === 'purchase_return' && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-bold text-amber-700 dark:text-amber-300 mb-1">
                    Link to Original Purchase Bill (Auto-fills remaining returnable items)
                  </label>
                  <select
                    value={linkedBillId}
                    onChange={(e) => handleSelectReturnBill(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Optional: Pick Purchase Bill to return items from...</option>
                    {allPurchaseBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.docNumber} · {b.supplierName} · {formatMoney(b.grandTotal, currency)}
                        {b.balanceDue > 0.01 ? ` (Due: ${formatMoney(b.balanceDue, currency)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Supplier Name
                </label>
                <input
                  type="text"
                  list="purchase-supplier-list"
                  value={supplierName}
                  onChange={(e) => {
                    setSupplierName(e.target.value);
                    const s = suppliers.find(
                      (x) => x.displayName.toLowerCase() === e.target.value.trim().toLowerCase()
                    );
                    if (s?.phone) setSupplierPhone(s.phone);
                  }}
                  placeholder="Distributor / Supplier name"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <datalist id="purchase-supplier-list">
                  {suppliers.map((s) => (
                    <option key={s.key} value={s.displayName} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Supplier Phone
                </label>
                <input
                  type="text"
                  value={supplierPhone}
                  onChange={(e) => setSupplierPhone(e.target.value)}
                  placeholder="03xx-xxxxxxx"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Bill Attachment + OCR Line Parser */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <ScanText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Supplier Bill Upload & OCR Line Parser</span>
                </div>
                <label className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer">
                  <FileUp className="w-3.5 h-3.5" />
                  <span>{attachmentName || 'Attach Bill Image / PDF'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleAttachmentChange}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  value={ocrInputText}
                  onChange={(e) => setOcrInputText(e.target.value)}
                  placeholder={profile.purchaseOcrPlaceholder}
                  className="flex-1 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleRunOcrParse}
                  className="min-h-[40px] px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Parse Lines (OCR)
                </button>
              </div>
            </div>

            {/* Manual Line Adder */}
            <div className="grid grid-cols-1 sm:grid-cols-7 gap-2 items-end bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Catalog {profile.labels.itemSingular}
                </label>
                <select
                  value={selectedMedId}
                  onChange={(e) => handleSelectMed(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select or type item...</option>
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (Stock: {m.stock})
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
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="Name"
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
                  Purchase Cost
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={itemCost}
                  onChange={(e) => setItemCost(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Batch
                </label>
                <input
                  type="text"
                  value={itemBatch}
                  onChange={(e) => setItemBatch(e.target.value)}
                  placeholder="Batch"
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={handleAddItem}
                className="min-h-[38px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                + Add
              </button>
            </div>

            {items.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                    <tr>
                      <th className="p-2.5">Item</th>
                      <th className="p-2.5">Qty</th>
                      <th className="p-2.5">Unit Cost</th>
                      <th className="p-2.5 text-right">Line Cost</th>
                      <th className="p-2.5 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((it, idx) => (
                      <tr key={`${it.name}-${idx}`}>
                        <td className="p-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {it.name}
                          {it.batch && (
                            <span className="ml-1.5 text-[11px] text-slate-400">· {it.batch}</span>
                          )}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums">
                          {docType === 'purchase_return' ? (
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              aria-label={`Return quantity for ${it.name}`}
                              value={it.qty}
                              onChange={(e) => {
                                const q = Math.max(0.01, roundQty(parseFloat(e.target.value) || 0.01));
                                setItems((prev) =>
                                  prev.map((row, rIdx) => (rIdx === idx ? { ...row, qty: q } : row))
                                );
                              }}
                              className="w-20 min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            it.qty
                          )}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums">{formatMoney(it.cost, currency)}</td>
                        <td className="p-2.5 font-mono font-bold text-right tabular-nums">
                          {formatMoney(it.cost * it.qty, currency)}
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-600 font-bold cursor-pointer"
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

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              {docType === 'purchase_return' ? (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Debit Note Settlement
                    </label>
                    <select
                      value={refundSettlement}
                      onChange={(e) => setRefundSettlement(e.target.value as PurchaseReturnSettlement)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      <option value="credit">Reduce Supplier Payable / Khata</option>
                      <option value="cash">Cash Refund Received</option>
                      <option value="bank">Bank Refund Received</option>
                    </select>
                  </div>
                  {refundSettlement === 'bank' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Deposit Bank Account
                      </label>
                      <select
                        value={bankAccountId || bankAccounts[0]?.id || ''}
                        onChange={(e) => setBankAccountId(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} ({formatMoney(b.currentBalance, currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as PurchaseDoc['paymentMode'])}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                    >
                      <option value="Cash">Cash</option>
                      <option value="Bank">Bank Transfer</option>
                      <option value="Wallet">Wallet</option>
                      <option value="Credit">Credit (Payable)</option>
                    </select>
                  </div>
                  {paymentMode === 'Bank' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Bank Account
                      </label>
                      <select
                        value={bankAccountId}
                        onChange={(e) => setBankAccountId(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} ({formatMoney(b.currentBalance, currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Amount Paid Now
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      placeholder={String(draftTotals.grandTotal)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Supplier bill reference..."
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                Total Purchase Value:{' '}
                <strong className="text-slate-900 dark:text-white text-sm">
                  {formatMoney(draftTotals.grandTotal, currency)}
                </strong>
              </div>
              <button
                type="submit"
                disabled={items.length === 0}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Save {PURCHASE_TYPE_LABELS[docType]}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Purchase Ledger Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="p-3.5">Doc # & Date</th>
                <th className="p-3.5">Type</th>
                <th className="p-3.5">Supplier</th>
                <th className="p-3.5 text-right">Total</th>
                <th className="p-3.5 text-right">Due</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400 dark:text-slate-500">
                    No purchase bills, purchase orders, or debit notes recorded yet.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="p-3.5">
                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {d.docNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {new Date(d.date).toLocaleDateString()}
                        {d.attachmentName ? ` · ${d.attachmentName}` : ''}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {PURCHASE_TYPE_LABELS[d.docType]}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {d.paymentMode} · {d.status.toUpperCase()}
                        {d.docType === 'purchase_return' && d.refundSettlement
                          ? ` · ${
                              d.refundSettlement === 'credit'
                                ? 'Payable Adjusted'
                                : d.refundSettlement === 'bank'
                                ? 'Bank Refund'
                                : 'Cash Refund'
                            }`
                          : ''}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {d.supplierName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {d.supplierPhone || 'No phone'}
                      </div>
                    </td>
                    <td className="p-3.5 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatMoney(d.grandTotal, currency)}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                      {d.balanceDue > 0 ? formatMoney(d.balanceDue, currency) : '—'}
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {d.docType === 'purchase_order' && d.status !== 'converted' && (
                          <button
                            type="button"
                            onClick={() => onConvertPoToBill(d)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3.5 h-3.5" />
                            <span>Convert to Bill</span>
                          </button>
                        )}
                        {d.docType === 'purchase_bill' && d.balanceDue > 0.01 && (
                          <button
                            type="button"
                            onClick={() => handleOpenPayOutForBill(d)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Pay</span>
                          </button>
                        )}
                        {d.docType === 'purchase_bill' && (
                          <button
                            type="button"
                            onClick={() => handleOpenReturnForBill(d)}
                            aria-label={`Return purchase bill ${d.docNumber}`}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Return</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintPurchaseDoc(d)}
                          aria-label={`Print ${d.docNumber}`}
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePurchaseDoc(d)}
                          aria-label={`Delete ${d.docNumber}`}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment-Out Modal */}
      {showPayOutModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Record Supplier Payment-Out
              </h3>
              <button
                type="button"
                onClick={() => setShowPayOutModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Supplier Name
                </label>
                <input
                  type="text"
                  value={paySupplierName}
                  onChange={(e) => setPaySupplierName(e.target.value)}
                  placeholder="Supplier name"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              {openPayableBills.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Link to Specific Bill (or FIFO auto-allocate)
                  </label>
                  <select
                    value={payLinkedBillId}
                    onChange={(e) => {
                      setPayLinkedBillId(e.target.value);
                      const found = openPayableBills.find((b) => b.id === e.target.value);
                      if (found) {
                        setPaySupplierName(found.supplierName);
                        setPaySupplierPhone(found.supplierPhone);
                        setPayAmount(String(found.balanceDue));
                      }
                    }}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">FIFO Auto-Allocate Across Supplier Bills</option>
                    {openPayableBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.docNumber} · {b.supplierName} (Due: {formatMoney(b.balanceDue, currency)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Amount Paid
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PurchaseDoc['paymentMode'])}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Wallet">Wallet</option>
                  </select>
                </div>
              </div>
              {payMode === 'Bank' && bankAccounts.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Bank Account
                  </label>
                  <select
                    value={payBankId}
                    onChange={(e) => setPayBankId(e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} ({formatMoney(b.currentBalance, currency)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Note
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Receipt ref / remarks"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPayOutModal(false)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const amt = parseFloat(payAmount) || 0;
                  if (!paySupplierName.trim() || amt <= 0) return;
                  onRecordPaymentOut({
                    supplierName: paySupplierName.trim(),
                    supplierPhone: paySupplierPhone.trim(),
                    amount: amt,
                    paymentMode: payMode,
                    bankAccountId: payMode === 'Bank' ? payBankId : undefined,
                    linkedBillId: payLinkedBillId || undefined,
                    note: payNote.trim(),
                  });
                  setShowPayOutModal(false);
                }}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                Save Payment-Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
