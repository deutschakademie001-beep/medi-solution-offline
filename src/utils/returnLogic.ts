import type {
  BankAccount,
  BankTransaction,
  BillingDoc,
  BillingDocItem,
  CashbookEntry,
  KhataEntry,
  KhataPayment,
  Medicine,
  PurchaseDoc,
  PurchaseDocItem,
  PurchaseReturnSettlement,
  Sale,
  SaleItem,
  SaleReturnRefundMethod,
} from '../types/pos';
import {
  generateSafeUniqueId,
  reconcileCustomerFifoAllocations,
  resolveKhataKeyFromSale,
  resolveKhataPartyKey,
  round2,
  roundQty,
} from './posLogic.ts';
import {
  applyBankAccountTransaction,
  applyBillingDocInventoryEffect,
  applyPurchaseInventoryEffect,
  buildBillingDoc,
  computeDocLineTotals,
} from './vyaparLogic.ts';

export interface ReturnableSaleLine {
  lineIndex: number;
  itemKey: string;
  medId: string;
  name: string;
  batch: string;
  hsnCode: string;
  cost: number;
  price: number;
  discPct: number;
  taxRate: number;
  itemType: 'product' | 'service';
  soldQty: number;
  alreadyReturnedQty: number;
  remainingQty: number;
  sellingUnit?: 'box' | 'strip' | 'loose';
  unitMultiplier?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
}

export interface SaleReturnInspection {
  lines: ReturnableSaleLine[];
  alreadyReturnedAmount: number;
  remainingBillAmount: number;
  totalReturnableQty: number;
  isFullyReturned: boolean;
}

export function getSaleReturnItemKey(item: Pick<SaleItem | BillingDocItem, 'medId' | 'name' | 'sellingUnit'>): string {
  const medId = String(item.medId || '').trim();
  const cleanName = String(item.name || '').trim().toLowerCase();
  const unitSuffix = item.sellingUnit ? `::${item.sellingUnit}` : '';
  if (medId && !medId.startsWith('CUSTOM-') && !medId.startsWith('SVC-')) {
    return `${medId}::${cleanName}${unitSuffix}`;
  }
  return `name::${cleanName}${unitSuffix}`;
}

export function getReturnableItemsForSale(
  sale: Sale,
  billingDocs: BillingDoc[] = []
): SaleReturnInspection {
  const linkedReturns = (billingDocs || []).filter(
    (d) => d && d.docType === 'sale_return' && d.linkedSaleId === sale.id
  );

  const returnedQtyByKey = new Map<string, number>();
  let alreadyReturnedAmount = 0;

  for (const ret of linkedReturns) {
    alreadyReturnedAmount = round2(alreadyReturnedAmount + Math.max(0, Number(ret.grandTotal) || 0));
    for (const it of ret.items || []) {
      const key = getSaleReturnItemKey(it);
      returnedQtyByKey.set(
        key,
        roundQty((returnedQtyByKey.get(key) || 0) + Math.max(0, Number(it.qty) || 0))
      );
    }
  }

  // Allocate returned quantities across matching sale lines sequentially
  const remainingPoolByKey = new Map(returnedQtyByKey);
  const lines: ReturnableSaleLine[] = (sale.items || []).map((it, idx) => {
    const key = getSaleReturnItemKey(it);
    const soldQty = Math.max(0, roundQty(Number(it.qty) || 0));
    const pool = remainingPoolByKey.get(key) || 0;
    const matchedReturned = Math.min(soldQty, pool);
    remainingPoolByKey.set(key, Math.max(0, roundQty(pool - matchedReturned)));
    const remainingQty = Math.max(0, roundQty(soldQty - matchedReturned));

    return {
      lineIndex: idx,
      itemKey: key,
      medId: String(it.medId || ''),
      name: String(it.name || ''),
      batch: String(it.batch || ''),
      hsnCode: String(it.hsnCode || ''),
      cost: Math.max(0, round2(Number(it.cost) || 0)),
      price: Math.max(0, round2(Number(it.price) || 0)),
      discPct: Math.min(100, Math.max(0, round2(Number(it.discPct) || 0))),
      taxRate: Math.max(0, round2(Number(it.taxRate) ?? Number(sale.gstRate) ?? 0)),
      itemType: it.itemType === 'service' ? 'service' : 'product',
      soldQty,
      alreadyReturnedQty: matchedReturned,
      remainingQty,
      ...(it.sellingUnit ? { sellingUnit: it.sellingUnit } : {}),
      ...(it.unitMultiplier ? { unitMultiplier: it.unitMultiplier } : {}),
      ...(it.unitsPerStrip ? { unitsPerStrip: it.unitsPerStrip } : {}),
      ...(it.stripsPerBox ? { stripsPerBox: it.stripsPerBox } : {}),
    };
  });

  const remainingBillAmount = Math.max(
    0,
    round2((Number(sale.grandTotal) || 0) - alreadyReturnedAmount)
  );
  const totalReturnableQty = roundQty(lines.reduce((sum, l) => sum + l.remainingQty, 0));

  return {
    lines,
    alreadyReturnedAmount,
    remainingBillAmount,
    totalReturnableQty,
    isFullyReturned: totalReturnableQty <= 0.0001 || remainingBillAmount <= 0.009,
  };
}

export interface SaleReturnPreviewTotals {
  selectedItems: BillingDocItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  returnCost: number;
  returnProfit: number;
  isFullRemainingReturn: boolean;
}

export function computeSaleReturnTotals(params: {
  sale: Sale;
  quantitiesByLineIndex: Record<number, number>;
  inspection: SaleReturnInspection;
}): SaleReturnPreviewTotals {
  const { sale, quantitiesByLineIndex, inspection } = params;

  const selectedItems: BillingDocItem[] = [];
  let selectedLineNetSum = 0;
  let returnCost = 0;

  // Total net of all original lines on the invoice (after per-line discount)
  let saleOriginalLineNetSum = 0;
  let saleOriginalLineDiscSum = 0;
  for (const line of inspection.lines) {
    const gross = line.price * line.soldQty;
    const net = gross * (1 - line.discPct / 100);
    saleOriginalLineNetSum += net;
    saleOriginalLineDiscSum += gross - net;
  }

  let isFullRemainingReturn = inspection.lines.length > 0 && inspection.totalReturnableQty > 0;

  for (const line of inspection.lines) {
    const requested = Math.max(0, roundQty(Number(quantitiesByLineIndex[line.lineIndex]) || 0));
    const clampedQty = Math.min(line.remainingQty, requested);
    if (Math.abs(clampedQty - line.remainingQty) > 0.0001) {
      isFullRemainingReturn = false;
    }
    if (clampedQty <= 0.0001) continue;

    const lineNet = round2(line.price * clampedQty * (1 - line.discPct / 100));
    selectedLineNetSum = round2(selectedLineNetSum + lineNet);
    returnCost = round2(returnCost + line.cost * clampedQty);

    selectedItems.push({
      medId: line.medId,
      name: line.name,
      batch: line.batch,
      hsnCode: line.hsnCode,
      cost: line.cost,
      price: line.price,
      qty: clampedQty,
      discPct: line.discPct,
      taxRate: Math.max(0, round2(Number(sale.gstRate) || line.taxRate || 0)),
      itemType: line.itemType,
      ...(line.sellingUnit ? { sellingUnit: line.sellingUnit } : {}),
      ...(line.unitMultiplier ? { unitMultiplier: line.unitMultiplier } : {}),
      ...(line.unitsPerStrip ? { unitsPerStrip: line.unitsPerStrip } : {}),
      ...(line.stripsPerBox ? { stripsPerBox: line.stripsPerBox } : {}),
    });
  }

  if (selectedItems.length === 0) {
    return {
      selectedItems: [],
      subtotal: 0,
      discountAmount: 0,
      taxAmount: 0,
      grandTotal: 0,
      returnCost: 0,
      returnProfit: 0,
      isFullRemainingReturn: false,
    };
  }

  const ratioOfOriginal =
    saleOriginalLineNetSum > 0.009
      ? Math.min(1, Math.max(0, selectedLineNetSum / saleOriginalLineNetSum))
      : 0;

  const overallBillDiscount = Math.max(
    0,
    round2((Number(sale.totalDiscount) || 0) - saleOriginalLineDiscSum)
  );
  const discountAmount = round2(overallBillDiscount * ratioOfOriginal);
  const taxableAmount = Math.max(0, round2(selectedLineNetSum - discountAmount));
  const taxAmount = round2(Math.max(0, Number(sale.gstAmount) || 0) * ratioOfOriginal);

  const hasExtraFees =
    Math.max(0, Number(sale.serviceFee) || 0) + Math.max(0, Number(sale.deliveryFee) || 0) > 0.009;

  let grandTotal = round2(Math.max(0, taxableAmount + taxAmount));
  if (isFullRemainingReturn && !hasExtraFees) {
    grandTotal = inspection.remainingBillAmount;
  } else {
    grandTotal = Math.min(inspection.remainingBillAmount, grandTotal);
  }

  const preTaxReturn = Math.max(0, round2(grandTotal - taxAmount));
  const returnProfit = round2(preTaxReturn - returnCost);

  return {
    selectedItems,
    subtotal: selectedLineNetSum,
    discountAmount,
    taxAmount,
    grandTotal,
    returnCost,
    returnProfit,
    isFullRemainingReturn,
  };
}

export function resolveDefaultReturnRefundMethod(sale: Sale): SaleReturnRefundMethod {
  if ((Number(sale.pendingBalance) || 0) > 0.009 || sale.paymentMethod === 'Udhaar') {
    return 'khata';
  }
  if (sale.paymentMethod === 'Bank' && sale.bankAccountId) {
    return 'bank';
  }
  return 'cash';
}

export function applySaleReturnToState(params: {
  sale: Sale;
  quantitiesByLineIndex: Record<number, number>;
  restockItems: boolean;
  refundMethod: SaleReturnRefundMethod;
  bankAccountId?: string;
  reason?: string;
  shiftId: string;
  medicines: Medicine[];
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  nowIso?: string;
}): {
  returnDoc: BillingDoc;
  medicines: Medicine[];
  sales: Sale[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
} {
  if (params.sale.status === 'Voided') {
    throw new Error(`Cannot process a return on voided invoice ${params.sale.id}.`);
  }

  const inspection = getReturnableItemsForSale(params.sale, params.billingDocs);
  const preview = computeSaleReturnTotals({
    sale: params.sale,
    quantitiesByLineIndex: params.quantitiesByLineIndex,
    inspection,
  });

  if (preview.selectedItems.length === 0 || preview.grandTotal <= 0.009) {
    throw new Error('Select at least one returnable item with quantity greater than zero.');
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const reasonClean = String(params.reason || '').trim();
  const selectedBank =
    params.refundMethod === 'bank' && params.bankAccountId
      ? params.bankAccounts.find((b) => b.id === params.bankAccountId)
      : undefined;
  const effectiveMethod: SaleReturnRefundMethod =
    params.refundMethod === 'bank' && !selectedBank ? 'cash' : params.refundMethod;

  const baseDoc = buildBillingDoc({
    docType: 'sale_return',
    partyName: params.sale.customerName || 'Walk-in Customer',
    partyPhone: params.sale.customerPhone || '',
    items: preview.selectedItems,
    discountAmount: preview.discountAmount,
    invoiceType: preview.taxAmount > 0.009 || params.sale.invoiceType === 'gst' ? 'gst' : 'non_gst',
    linkedSaleId: params.sale.id,
    refundMethod: effectiveMethod,
    bankAccountId: selectedBank?.id,
    bankAccountName: selectedBank?.bankName,
    notes: reasonClean
      ? `Return for ${params.sale.id}: ${reasonClean}`
      : `Return against Invoice ${params.sale.id}`,
    existingDocs: params.billingDocs,
    idSeed: nowMs,
  });

  const cashRefundAmount = effectiveMethod === 'cash' ? preview.grandTotal : 0;
  const bankRefundAmount = effectiveMethod === 'bank' ? preview.grandTotal : 0;
  const khataCreditAmount = effectiveMethod === 'khata' ? preview.grandTotal : 0;

  const returnDoc: BillingDoc = {
    ...baseDoc,
    date: nowIso,
    taxAmount: preview.taxAmount,
    grandTotal: preview.grandTotal,
    stockAdjusted: params.restockItems,
    refundMethod: effectiveMethod,
    ...(cashRefundAmount > 0 ? { cashRefundAmount } : {}),
    ...(bankRefundAmount > 0 ? { bankRefundAmount } : {}),
    ...(khataCreditAmount > 0 ? { khataCreditAmount } : {}),
  };

  const nextMedicines = params.restockItems
    ? applyBillingDocInventoryEffect(params.medicines, preview.selectedItems, 'restock')
    : params.medicines;

  let nextKhataEntries = params.khataEntries;
  let nextCashbookEntries = params.cashbookEntries;
  let nextBankAccounts = params.bankAccounts;
  let nextBankTransactions = params.bankTransactions;

  const customerKey = resolveKhataKeyFromSale(params.sale);
  const currentPending = Math.max(0, round2(Number(params.sale.pendingBalance) || 0));
  const creditAppliedToBillPending =
    effectiveMethod === 'khata' ? round2(Math.min(currentPending, returnDoc.grandTotal)) : 0;

  if (effectiveMethod === 'khata') {
    const existingEntryIds = new Set(nextKhataEntries.map((e) => e.id));
    const entryId = generateSafeUniqueId('KE', existingEntryIds, nowMs);
    const creditEntry: KhataEntry = {
      id: entryId,
      date: nowIso,
      shiftId: params.shiftId || params.sale.shiftId || 'SH-DEFAULT',
      partyKey: customerKey,
      partyName: params.sale.customerName || 'Walk-in Customer',
      partyType: 'customer',
      entryType: 'got',
      amount: returnDoc.grandTotal,
      method: 'Adjustment',
      note: `${returnDoc.docNumber} · Return on ${params.sale.id}${reasonClean ? ` (${reasonClean})` : ''}`,
      linkedReturnDocId: returnDoc.id,
    };
    nextKhataEntries = [creditEntry, ...nextKhataEntries];
  } else if (effectiveMethod === 'cash') {
    const existingCbIds = new Set(nextCashbookEntries.map((c) => c.id));
    const cbId = generateSafeUniqueId('CB', existingCbIds, nowMs);
    const refundCb: CashbookEntry = {
      id: cbId,
      date: nowIso,
      shiftId: params.shiftId || params.sale.shiftId || 'SH-DEFAULT',
      entryType: 'out',
      amount: returnDoc.grandTotal,
      category: 'Sale Refund',
      method: 'Cash',
      note: `${returnDoc.docNumber} · Cash refund for ${params.sale.id} (${params.sale.customerName})`,
      linkedReturnDocId: returnDoc.id,
    };
    nextCashbookEntries = [refundCb, ...nextCashbookEntries];
  } else if (effectiveMethod === 'bank' && selectedBank) {
    const bankRes = applyBankAccountTransaction({
      accounts: nextBankAccounts,
      bankAccountId: selectedBank.id,
      txType: 'withdrawal',
      amount: returnDoc.grandTotal,
      counterparty: params.sale.customerName || 'Customer',
      referenceNo: returnDoc.docNumber,
      note: `Sale Return Refund (${params.sale.id})`,
      date: nowIso,
      paymentMethod: 'Bank',
      sourceReturnDocId: returnDoc.id,
    });
    nextBankAccounts = bankRes.updatedAccounts;
    nextBankTransactions = [...bankRes.transactions, ...nextBankTransactions];
  }

  let nextSales = params.sales.map((s) => {
    if (s.id !== params.sale.id) return s;
    const nextReturnedAmount = round2((Number(s.returnedAmount) || 0) + returnDoc.grandTotal);
    const nextKhataReturnCredit = round2(
      (Number(s.khataReturnCredit) || 0) + creditAppliedToBillPending
    );
    const nextPending = Math.max(0, round2(currentPending - creditAppliedToBillPending));
    const paidPortion = Math.max(0, round2((Number(s.amountPaid) || 0) - (Number(s.changeDue) || 0)));
    const nextStatus: Sale['status'] =
      effectiveMethod === 'khata'
        ? nextPending <= 0.009
          ? 'Paid'
          : paidPortion > 0.009 || nextKhataReturnCredit > 0.009
          ? 'Partial'
          : 'Unpaid'
        : s.status;

    return {
      ...s,
      returnedAmount: nextReturnedAmount,
      ...(nextKhataReturnCredit > 0.009 ? { khataReturnCredit: nextKhataReturnCredit } : {}),
      pendingBalance: nextPending,
      status: nextStatus,
    };
  });

  if (effectiveMethod === 'khata' && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey,
    });
  }

  return {
    returnDoc,
    medicines: nextMedicines,
    sales: nextSales,
    khataEntries: nextKhataEntries,
    cashbookEntries: nextCashbookEntries,
    billingDocs: [returnDoc, ...params.billingDocs],
    bankAccounts: nextBankAccounts,
    bankTransactions: nextBankTransactions,
  };
}

export interface DirectSaleReturnLineInput {
  medId: string;
  name: string;
  batch?: string;
  hsnCode?: string;
  cost: number;
  price: number;
  qty: number;
  discPct?: number;
  taxRate?: number;
  itemType?: 'product' | 'service';
  sellingUnit?: 'box' | 'strip' | 'loose';
  unitMultiplier?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
}

export interface DirectSaleReturnTotals {
  items: BillingDocItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  returnCost: number;
  hasRestockablePhysicalItems: boolean;
}

export function computeDirectSaleReturnTotals(params: {
  lines: DirectSaleReturnLineInput[];
  extraDiscount?: number;
  invoiceType?: 'gst' | 'non_gst';
}): DirectSaleReturnTotals {
  const invoiceType: 'gst' | 'non_gst' = params.invoiceType === 'gst' ? 'gst' : 'non_gst';
  const items: BillingDocItem[] = [];

  for (const line of params.lines || []) {
    const cleanName = String(line.name || '').trim();
    const qty = Math.max(0, roundQty(Number(line.qty) || 0));
    if (!cleanName || qty <= 0.0001) continue;

    const price = Math.max(0, round2(Number(line.price) || 0));
    const cost = Math.max(0, round2(Number(line.cost) || 0));
    const discPct = Math.min(100, Math.max(0, round2(Number(line.discPct) || 0)));
    const taxRate = Math.max(0, round2(Number(line.taxRate) || 0));
    const itemType: 'product' | 'service' = line.itemType === 'service' ? 'service' : 'product';

    items.push({
      medId: String(line.medId || '').trim(),
      name: cleanName,
      batch: String(line.batch || '').trim(),
      hsnCode: String(line.hsnCode || '').trim(),
      cost,
      price,
      qty,
      discPct,
      taxRate,
      itemType,
      ...(line.sellingUnit ? { sellingUnit: line.sellingUnit } : {}),
      ...(line.unitMultiplier ? { unitMultiplier: line.unitMultiplier } : {}),
      ...(line.unitsPerStrip ? { unitsPerStrip: line.unitsPerStrip } : {}),
      ...(line.stripsPerBox ? { stripsPerBox: line.stripsPerBox } : {}),
    });
  }

  if (items.length === 0) {
    return {
      items: [],
      subtotal: 0,
      discountAmount: 0,
      taxAmount: 0,
      grandTotal: 0,
      returnCost: 0,
      hasRestockablePhysicalItems: false,
    };
  }

  const totals = computeDocLineTotals(items, invoiceType, Math.max(0, Number(params.extraDiscount) || 0));
  const returnCost = round2(items.reduce((sum, it) => sum + it.cost * it.qty, 0));
  const hasRestockablePhysicalItems = items.some(
    (it) => it.itemType !== 'service' && Boolean(it.medId) && !it.medId.startsWith('CUSTOM-')
  );

  return {
    items,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxAmount: totals.taxAmount,
    grandTotal: totals.grandTotal,
    returnCost,
    hasRestockablePhysicalItems,
  };
}

export function applyDirectSaleReturnToState(params: {
  lines: DirectSaleReturnLineInput[];
  partyName?: string;
  partyPhone?: string;
  extraDiscount?: number;
  invoiceType?: 'gst' | 'non_gst';
  restockItems: boolean;
  refundMethod: SaleReturnRefundMethod;
  bankAccountId?: string;
  reason?: string;
  shiftId: string;
  medicines: Medicine[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  nowIso?: string;
}): {
  returnDoc: BillingDoc;
  medicines: Medicine[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
} {
  const totals = computeDirectSaleReturnTotals({
    lines: params.lines,
    extraDiscount: params.extraDiscount,
    invoiceType: params.invoiceType,
  });

  if (totals.items.length === 0 || totals.grandTotal <= 0.009) {
    throw new Error('Add at least one returned item with quantity and rate greater than zero.');
  }

  const cleanPartyName = String(params.partyName || '').trim() || 'Walk-in Customer';
  const cleanPartyPhone = String(params.partyPhone || '').trim();
  if (params.refundMethod === 'khata' && cleanPartyName.toLowerCase() === 'walk-in customer') {
    throw new Error('Enter a customer name to credit Khata for a no-invoice return.');
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const reasonClean = String(params.reason || '').trim();
  const selectedBank =
    params.refundMethod === 'bank' && params.bankAccountId
      ? params.bankAccounts.find((b) => b.id === params.bankAccountId)
      : undefined;
  const effectiveMethod: SaleReturnRefundMethod =
    params.refundMethod === 'bank' && !selectedBank ? 'cash' : params.refundMethod;
  const shouldRestock = Boolean(params.restockItems && totals.hasRestockablePhysicalItems);
  const invoiceType: 'gst' | 'non_gst' = params.invoiceType === 'gst' ? 'gst' : 'non_gst';

  const baseDoc = buildBillingDoc({
    docType: 'sale_return',
    partyName: cleanPartyName,
    partyPhone: cleanPartyPhone,
    items: totals.items,
    discountAmount: Math.max(0, Number(params.extraDiscount) || 0),
    invoiceType,
    refundMethod: effectiveMethod,
    bankAccountId: selectedBank?.id,
    bankAccountName: selectedBank?.bankName,
    restockItems: shouldRestock,
    returnReason: reasonClean || 'Direct item return (no invoice)',
    notes: reasonClean
      ? `Direct Return (No Invoice): ${reasonClean}`
      : 'Direct item return (no invoice)',
    existingDocs: params.billingDocs,
    idSeed: nowMs,
  });

  const cashRefundAmount = effectiveMethod === 'cash' ? totals.grandTotal : 0;
  const bankRefundAmount = effectiveMethod === 'bank' ? totals.grandTotal : 0;
  const khataCreditAmount = effectiveMethod === 'khata' ? totals.grandTotal : 0;

  const returnDoc: BillingDoc = {
    ...baseDoc,
    date: nowIso,
    taxAmount: totals.taxAmount,
    grandTotal: totals.grandTotal,
    stockAdjusted: shouldRestock,
    refundMethod: effectiveMethod,
    ...(cashRefundAmount > 0 ? { cashRefundAmount } : {}),
    ...(bankRefundAmount > 0 ? { bankRefundAmount } : {}),
    ...(khataCreditAmount > 0 ? { khataCreditAmount } : {}),
  };

  const nextMedicines = shouldRestock
    ? applyBillingDocInventoryEffect(params.medicines, totals.items, 'restock')
    : params.medicines;

  let nextKhataEntries = params.khataEntries;
  let nextCashbookEntries = params.cashbookEntries;
  let nextBankAccounts = params.bankAccounts;
  let nextBankTransactions = params.bankTransactions;

  if (effectiveMethod === 'khata') {
    const existingEntryIds = new Set(nextKhataEntries.map((e) => e.id));
    const entryId = generateSafeUniqueId('KE', existingEntryIds, nowMs);
    const partyKey = resolveKhataPartyKey(cleanPartyName, 'customer');
    const creditEntry: KhataEntry = {
      id: entryId,
      date: nowIso,
      shiftId: params.shiftId || 'SH-DEFAULT',
      partyKey,
      partyName: cleanPartyName,
      partyType: 'customer',
      entryType: 'got',
      amount: returnDoc.grandTotal,
      method: 'Adjustment',
      note: `${returnDoc.docNumber} · Direct item return${reasonClean ? ` (${reasonClean})` : ''}`,
      linkedReturnDocId: returnDoc.id,
    };
    nextKhataEntries = [creditEntry, ...nextKhataEntries];
  } else if (effectiveMethod === 'cash') {
    const existingCbIds = new Set(nextCashbookEntries.map((c) => c.id));
    const cbId = generateSafeUniqueId('CB', existingCbIds, nowMs);
    const refundCb: CashbookEntry = {
      id: cbId,
      date: nowIso,
      shiftId: params.shiftId || 'SH-DEFAULT',
      entryType: 'out',
      amount: returnDoc.grandTotal,
      category: 'Sale Refund',
      method: 'Cash',
      note: `${returnDoc.docNumber} · Cash refund (Direct item return · ${cleanPartyName})`,
      linkedReturnDocId: returnDoc.id,
    };
    nextCashbookEntries = [refundCb, ...nextCashbookEntries];
  } else if (effectiveMethod === 'bank' && selectedBank) {
    const bankRes = applyBankAccountTransaction({
      accounts: nextBankAccounts,
      bankAccountId: selectedBank.id,
      txType: 'withdrawal',
      amount: returnDoc.grandTotal,
      counterparty: cleanPartyName,
      referenceNo: returnDoc.docNumber,
      note: `Direct Sale Return Refund (${returnDoc.docNumber})`,
      date: nowIso,
      paymentMethod: 'Bank',
      sourceReturnDocId: returnDoc.id,
    });
    nextBankAccounts = bankRes.updatedAccounts;
    nextBankTransactions = [...bankRes.transactions, ...nextBankTransactions];
  }

  return {
    returnDoc,
    medicines: nextMedicines,
    khataEntries: nextKhataEntries,
    cashbookEntries: nextCashbookEntries,
    billingDocs: [returnDoc, ...params.billingDocs],
    bankAccounts: nextBankAccounts,
    bankTransactions: nextBankTransactions,
  };
}

export function revertSaleReturnInState(params: {
  doc: BillingDoc;
  medicines: Medicine[];
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
}): {
  medicines: Medicine[];
  sales: Sale[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  billingDocs: BillingDoc[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  removedKhataEntryIds: string[];
  removedCashbookIds: string[];
  removedBankTxIds: string[];
} {
  const { doc } = params;
  const nextDocs = (params.billingDocs || []).filter((d) => d.id !== doc.id);

  // Reverse restocked physical inventory if stockAdjusted was true
  const nextMedicines =
    doc.docType === 'sale_return' && doc.stockAdjusted
      ? applyBillingDocInventoryEffect(params.medicines, doc.items || [], 'deduct')
      : doc.docType === 'delivery_challan' && doc.stockAdjusted && !doc.convertedSaleId
      ? applyBillingDocInventoryEffect(params.medicines, doc.items || [], 'restock')
      : params.medicines;

  const removedKhataEntryIds = (params.khataEntries || [])
    .filter((e) => e.linkedReturnDocId === doc.id)
    .map((e) => e.id);
  const nextKhataEntries = (params.khataEntries || []).filter(
    (e) => e.linkedReturnDocId !== doc.id
  );

  const removedCashbookIds = (params.cashbookEntries || [])
    .filter((c) => c.linkedReturnDocId === doc.id)
    .map((c) => c.id);
  const nextCashbookEntries = (params.cashbookEntries || []).filter(
    (c) => c.linkedReturnDocId !== doc.id
  );

  const matchingBankTxs = (params.bankTransactions || []).filter(
    (t) => t.sourceReturnDocId === doc.id
  );
  const removedBankTxIds = matchingBankTxs.map((t) => t.id);

  let nextBankAccounts = params.bankAccounts;
  if (matchingBankTxs.length > 0) {
    const deltaByBank = new Map<string, number>();
    for (const tx of matchingBankTxs) {
      // Withdrawal reduced balance; reverting adds it back. Deposit increased; reverting subtracts.
      const isCredit =
        tx.txType === 'deposit' ||
        tx.txType === 'transfer_in' ||
        tx.txType === 'cheque_clear' ||
        tx.txType === 'sale_receipt' ||
        tx.txType === 'khata_receipt';
      const revertDelta = isCredit ? -tx.amount : tx.amount;
      deltaByBank.set(tx.bankAccountId, round2((deltaByBank.get(tx.bankAccountId) || 0) + revertDelta));
    }
    nextBankAccounts = nextBankAccounts.map((acc) => {
      const delta = deltaByBank.get(acc.id);
      if (!delta) return acc;
      return { ...acc, currentBalance: round2(acc.currentBalance + delta) };
    });
  }
  const nextBankTransactions = (params.bankTransactions || []).filter(
    (t) => t.sourceReturnDocId !== doc.id
  );

  let nextSales = params.sales;
  if (doc.docType === 'sale_return' && doc.linkedSaleId) {
    const remainingForSale = nextDocs.filter(
      (d) => d.docType === 'sale_return' && d.linkedSaleId === doc.linkedSaleId
    );
    const nextReturnedSum = round2(
      remainingForSale.reduce((sum, d) => sum + Math.max(0, Number(d.grandTotal) || 0), 0)
    );
    const nextKhataCreditSum = round2(
      remainingForSale
        .filter((d) => d.refundMethod === 'khata')
        .reduce((sum, d) => sum + Math.max(0, Number(d.khataCreditedAmount ?? d.grandTotal) || 0), 0)
    );

    const linkedSale = nextSales.find((s) => s.id === doc.linkedSaleId);
    nextSales = nextSales.map((s) => {
      if (s.id !== doc.linkedSaleId) return s;
      const gt = Math.max(0, round2(Number(s.grandTotal) || 0));
      const paidPortion = Math.max(0, round2((Number(s.amountPaid) || 0) - (Number(s.changeDue) || 0)));
      const clampedCredit = Math.min(Math.max(0, round2(gt - paidPortion)), nextKhataCreditSum);
      const nextPending =
        s.status === 'Voided'
          ? 0
          : Math.max(0, round2(gt - paidPortion - clampedCredit));
      const nextStatus: Sale['status'] =
        s.status === 'Voided'
          ? 'Voided'
          : nextPending <= 0.009
          ? 'Paid'
          : paidPortion > 0.009 || clampedCredit > 0.009
          ? 'Partial'
          : 'Unpaid';

      const {
        returnedAmount: _oldRet,
        khataReturnCredit: _oldKhataCredit,
        ...restSale
      } = s;
      return {
        ...restSale,
        pendingBalance: nextPending,
        status: nextStatus,
        ...(nextReturnedSum > 0.009 ? { returnedAmount: nextReturnedSum } : {}),
        ...(clampedCredit > 0.009 ? { khataReturnCredit: clampedCredit } : {}),
      };
    });

    if (linkedSale) {
      nextSales = reconcileCustomerFifoAllocations({
        sales: nextSales,
        khataPayments: params.khataPayments,
        customerKey: resolveKhataKeyFromSale(linkedSale),
      });
    }
  }

  return {
    medicines: nextMedicines,
    sales: nextSales,
    khataEntries: nextKhataEntries,
    cashbookEntries: nextCashbookEntries,
    billingDocs: nextDocs,
    bankAccounts: nextBankAccounts,
    bankTransactions: nextBankTransactions,
    removedKhataEntryIds,
    removedCashbookIds,
    removedBankTxIds,
  };
}

// ============================================================================
// Purchase Return / Debit Note Helpers
// ============================================================================

export function getReturnableItemsForPurchaseBill(
  bill: PurchaseDoc,
  purchaseDocs: PurchaseDoc[] = []
): Array<PurchaseDocItem & { purchasedQty: number; alreadyReturnedQty: number; remainingQty: number }> {
  const linkedReturns = (purchaseDocs || []).filter(
    (d) => d && d.docType === 'purchase_return' && d.linkedBillId === bill.id
  );
  const returnedByKey = new Map<string, number>();
  for (const ret of linkedReturns) {
    for (const it of ret.items || []) {
      const key = `${it.medId || ''}::${(it.name || '').trim().toLowerCase()}`;
      returnedByKey.set(key, roundQty((returnedByKey.get(key) || 0) + Math.max(0, Number(it.qty) || 0)));
    }
  }
  return (bill.items || []).map((it) => {
    const key = `${it.medId || ''}::${(it.name || '').trim().toLowerCase()}`;
    const purchasedQty = Math.max(0, roundQty(Number(it.qty) || 0));
    const alreadyReturnedQty = Math.min(purchasedQty, returnedByKey.get(key) || 0);
    const remainingQty = Math.max(0, roundQty(purchasedQty - alreadyReturnedQty));
    return {
      ...it,
      qty: remainingQty,
      purchasedQty,
      alreadyReturnedQty,
      remainingQty,
    };
  });
}

export function applyPurchaseReturnToState(params: {
  doc: PurchaseDoc;
  settlement: PurchaseReturnSettlement;
  shiftId: string;
  medicines: Medicine[];
  purchaseDocs: PurchaseDoc[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
}): {
  savedDoc: PurchaseDoc;
  medicines: Medicine[];
  purchaseDocs: PurchaseDoc[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
} {
  const { doc } = params;
  const settlement: PurchaseReturnSettlement =
    params.settlement === 'bank' && !doc.bankAccountId ? 'cash' : params.settlement;
  const nowIso = doc.date || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const nextMedicines = applyPurchaseInventoryEffect(params.medicines, doc.items || [], 'stock_out');

  let nextPurchaseDocs = [...(params.purchaseDocs || [])];
  let nextKhataEntries = params.khataEntries || [];
  let nextCashbookEntries = params.cashbookEntries || [];
  let nextBankAccounts = params.bankAccounts || [];
  let nextBankTransactions = params.bankTransactions || [];

  const savedDoc: PurchaseDoc = {
    ...doc,
    refundSettlement: settlement,
    paymentMode: settlement === 'cash' ? 'Cash' : settlement === 'bank' ? 'Bank' : 'Credit',
    amountPaid: settlement === 'credit' ? 0 : doc.grandTotal,
    balanceDue: 0,
    status: 'closed',
  };

  if (settlement === 'credit') {
    let rem = doc.grandTotal;
    const targetSupplierKey = resolveKhataPartyKey(doc.supplierKey || doc.supplierName, 'supplier');
    nextPurchaseDocs = nextPurchaseDocs.map((p) => {
      if (p.docType !== 'purchase_bill' || p.balanceDue <= 0.009 || rem <= 0.009) return p;
      if (doc.linkedBillId && p.id !== doc.linkedBillId) return p;
      if (!doc.linkedBillId && p.supplierKey !== targetSupplierKey) return p;
      const take = round2(Math.min(p.balanceDue, rem));
      rem = round2(rem - take);
      const nextDue = round2(Math.max(0, p.balanceDue - take));
      const nextPaid = round2(Math.max(0, p.grandTotal - nextDue));
      return {
        ...p,
        amountPaid: nextPaid,
        balanceDue: nextDue,
        status: nextDue <= 0.009 ? ('paid' as const) : ('partial' as const),
      };
    });

    // If credit exceeds open purchase bills (or no open purchase bill), record supplier Khata debit note adjustment
    if (rem > 0.009) {
      const existingIds = new Set(nextKhataEntries.map((e) => e.id));
      const keId = generateSafeUniqueId('KE', existingIds, nowMs);
      nextKhataEntries = [
        {
          id: keId,
          date: nowIso,
          shiftId: params.shiftId || 'SH-DEFAULT',
          partyKey: targetSupplierKey,
          partyName: doc.supplierName,
          partyType: 'supplier',
          entryType: 'gave',
          amount: rem,
          method: 'Adjustment',
          note: `${doc.docNumber} · Purchase Return Credit${doc.linkedBillId ? ` (${doc.linkedBillId})` : ''}`,
          linkedReturnDocId: doc.id,
        },
        ...nextKhataEntries,
      ];
    }
  } else if (settlement === 'cash') {
    const existingCbIds = new Set(nextCashbookEntries.map((c) => c.id));
    const cbId = generateSafeUniqueId('CB', existingCbIds, nowMs);
    nextCashbookEntries = [
      {
        id: cbId,
        date: nowIso,
        shiftId: params.shiftId || 'SH-DEFAULT',
        entryType: 'in',
        amount: doc.grandTotal,
        category: 'Purchase Return Refund',
        method: 'Cash',
        note: `${doc.docNumber} · Refund from ${doc.supplierName}`,
        linkedReturnDocId: doc.id,
      },
      ...nextCashbookEntries,
    ];
  } else if (settlement === 'bank' && doc.bankAccountId) {
    const bRes = applyBankAccountTransaction({
      accounts: nextBankAccounts,
      bankAccountId: doc.bankAccountId,
      txType: 'deposit',
      amount: doc.grandTotal,
      counterparty: doc.supplierName,
      referenceNo: doc.docNumber,
      note: `Purchase Return Refund (${doc.docNumber})`,
      date: nowIso,
      paymentMethod: 'Bank',
      sourceReturnDocId: doc.id,
    });
    nextBankAccounts = bRes.updatedAccounts;
    nextBankTransactions = [...bRes.transactions, ...nextBankTransactions];
  }

  return {
    savedDoc,
    medicines: nextMedicines,
    purchaseDocs: [savedDoc, ...nextPurchaseDocs],
    khataEntries: nextKhataEntries,
    cashbookEntries: nextCashbookEntries,
    bankAccounts: nextBankAccounts,
    bankTransactions: nextBankTransactions,
  };
}

export function revertPurchaseDocInState(params: {
  doc: PurchaseDoc;
  medicines: Medicine[];
  purchaseDocs: PurchaseDoc[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
}): {
  medicines: Medicine[];
  purchaseDocs: PurchaseDoc[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  removedKhataEntryIds: string[];
  removedCashbookIds: string[];
  removedBankTxIds: string[];
} {
  const { doc } = params;
  let nextMedicines = params.medicines;
  if (doc.docType === 'purchase_return') {
    nextMedicines = applyPurchaseInventoryEffect(params.medicines, doc.items || [], 'stock_in');
  } else if (doc.docType === 'purchase_bill') {
    nextMedicines = applyPurchaseInventoryEffect(params.medicines, doc.items || [], 'stock_out');
  }

  const removedKhataEntryIds = (params.khataEntries || [])
    .filter((e) => e.linkedReturnDocId === doc.id)
    .map((e) => e.id);
  const nextKhataEntries = (params.khataEntries || []).filter(
    (e) => e.linkedReturnDocId !== doc.id
  );

  const removedCashbookIds = (params.cashbookEntries || [])
    .filter((c) => c.linkedReturnDocId === doc.id)
    .map((c) => c.id);
  const nextCashbookEntries = (params.cashbookEntries || []).filter(
    (c) => c.linkedReturnDocId !== doc.id
  );

  const matchingBankTxs = (params.bankTransactions || []).filter(
    (t) => t.sourceReturnDocId === doc.id
  );
  const removedBankTxIds = matchingBankTxs.map((t) => t.id);

  let nextBankAccounts = params.bankAccounts;
  if (matchingBankTxs.length > 0) {
    const deltaByBank = new Map<string, number>();
    for (const tx of matchingBankTxs) {
      const isCredit =
        tx.txType === 'deposit' ||
        tx.txType === 'transfer_in' ||
        tx.txType === 'cheque_clear' ||
        tx.txType === 'sale_receipt' ||
        tx.txType === 'khata_receipt';
      const revertDelta = isCredit ? -tx.amount : tx.amount;
      deltaByBank.set(tx.bankAccountId, round2((deltaByBank.get(tx.bankAccountId) || 0) + revertDelta));
    }
    nextBankAccounts = nextBankAccounts.map((acc) => {
      const delta = deltaByBank.get(acc.id);
      if (!delta) return acc;
      return { ...acc, currentBalance: round2(acc.currentBalance + delta) };
    });
  }
  const nextBankTransactions = (params.bankTransactions || []).filter(
    (t) => t.sourceReturnDocId !== doc.id
  );

  let nextPurchaseDocs = (params.purchaseDocs || []).filter((d) => d.id !== doc.id);
  if (doc.docType === 'purchase_return' && doc.refundSettlement === 'credit') {
    const khataOverflow = (params.khataEntries || [])
      .filter((e) => e.linkedReturnDocId === doc.id)
      .reduce((s, e) => s + Math.max(0, Number(e.amount) || 0), 0);
    let restoreRemaining = round2(Math.max(0, doc.grandTotal - khataOverflow));
    const targetSupplierKey = resolveKhataPartyKey(doc.supplierKey || doc.supplierName, 'supplier');
    if (restoreRemaining > 0.009) {
      nextPurchaseDocs = nextPurchaseDocs.map((p) => {
        if (p.docType !== 'purchase_bill' || restoreRemaining <= 0.009) return p;
        if (doc.linkedBillId && p.id !== doc.linkedBillId) return p;
        if (!doc.linkedBillId && p.supplierKey !== targetSupplierKey) return p;
        const maxRestorable = round2(Math.max(0, p.grandTotal - p.balanceDue));
        if (maxRestorable <= 0.009) return p;
        const restoreHere = round2(Math.min(maxRestorable, restoreRemaining));
        restoreRemaining = round2(restoreRemaining - restoreHere);
        const nextDue = Math.min(p.grandTotal, round2(p.balanceDue + restoreHere));
        const nextPaid = round2(Math.max(0, p.grandTotal - nextDue));
        return {
          ...p,
          amountPaid: nextPaid,
          balanceDue: nextDue,
          status: nextDue <= 0.009 ? ('paid' as const) : nextPaid > 0 ? ('partial' as const) : ('open' as const),
        };
      });
    }
  }

  return {
    medicines: nextMedicines,
    purchaseDocs: nextPurchaseDocs,
    khataEntries: nextKhataEntries,
    cashbookEntries: nextCashbookEntries,
    bankAccounts: nextBankAccounts,
    bankTransactions: nextBankTransactions,
    removedKhataEntryIds,
    removedCashbookIds,
    removedBankTxIds,
  };
}
