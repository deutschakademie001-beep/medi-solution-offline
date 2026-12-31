import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  BankAccount,
  BillingDoc,
  Medicine,
  PurchaseDoc,
  Sale,
  ShiftInfo,
} from '../types/pos';
import {
  buildPartyStatementLedger,
  computeSalesSummary,
  deleteSaleFromState,
  getDefaultStore,
  getGroupedKhataAccounts,
  getSaleReturnInventorySummary,
  getShiftStats,
  normalizePosState,
  reconcileCustomerFifoAllocations,
  unvoidSaleInState,
  voidSaleInState,
} from './posLogic';
import {
  buildKhataStatementPrintDoc,
  buildSalePrintDoc,
  buildVyaparDocPrintDoc,
} from './pdfGenerator';
import {
  buildPurchaseDoc,
  computeBusinessDashboardMetrics,
  getDefaultVyaparSettings,
} from './vyaparLogic';
import {
  applyDirectSaleReturnToState,
  applyPurchaseReturnToState,
  applySaleReturnToState,
  computeDirectSaleReturnTotals,
  computeSaleReturnTotals,
  getReturnableItemsForPurchaseBill,
  getReturnableItemsForSale,
  revertPurchaseDocInState,
  revertSaleReturnInState,
} from './returnLogic';

function makeMedicine(overrides: Partial<Medicine> = {}): Medicine {
  return {
    id: 'MED-1',
    name: 'Amoxil 500mg',
    generic: 'Amoxicillin',
    category: 'Antibiotic',
    pack: '10s',
    batch: 'B-101',
    expiry: '2028-12-31',
    cost: 40,
    price: 60,
    taxRate: 0,
    stock: 20,
    lowThreshold: 5,
    rx: false,
    ...overrides,
  };
}

function makeShift(): ShiftInfo {
  return {
    id: 'SH-TEST',
    pharmacist: 'Tariq',
    shiftName: 'Morning',
    openingFloat: 1000,
    startedAt: new Date(Date.now() - 3600000).toISOString(),
  };
}

function makeBank(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    id: 'BANK-1',
    bankName: 'HBL Business',
    accountTitle: 'Medi Store',
    accountNumber: '1234567890',
    ifscOrIban: 'PK11HBL00001234',
    upiOrRaastId: '03001234567',
    openingBalance: 5000,
    currentBalance: 5000,
    isDefault: true,
    ...overrides,
  };
}

test('partial and sequential sale returns calculate proportional discount & GST and block over-return', () => {
  const nowIso = new Date().toISOString();
  const sale: Sale = {
    id: 'INV-1001',
    date: nowIso,
    shiftId: 'SH-TEST',
    pharmacist: 'Tariq',
    customerName: 'Ali Pharmacy',
    customerPhone: '',
    doctorName: '',
    paymentMethod: 'Cash',
    items: [
      { medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 40, price: 100, qty: 4, discPct: 0, rx: false, taxRate: 10 },
      { medId: 'MED-2', name: 'Panadol', batch: 'B2', cost: 10, price: 20, qty: 5, discPct: 0, rx: false, taxRate: 10 },
    ],
    // Line sum = 400 + 100 = 500; Overall discount = 50 => taxable = 450; GST 10% = 45 => grandTotal = 495
    subtotal: 500,
    totalDiscount: 50,
    gstRate: 10,
    gstAmount: 45,
    roundOff: 0,
    grandTotal: 495,
    totalCost: 210,
    netProfit: 240,
    amountPaid: 495,
    changeDue: 0,
    pendingBalance: 0,
    status: 'Paid',
  };

  const med1 = makeMedicine({ id: 'MED-1', stock: 16 });
  const med2 = makeMedicine({ id: 'MED-2', name: 'Panadol', cost: 10, price: 20, stock: 45 });

  // Return 2x Amoxil (200 of 500 = 40%): proportional disc = 20, GST = 18 => net = 198
  const firstRes = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 2 },
    restockItems: true,
    refundMethod: 'cash',
    reason: 'Extra stock',
    shiftId: 'SH-TEST',
    medicines: [med1, med2],
    sales: [sale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });

  assert.equal(firstRes.returnDoc.docType, 'sale_return');
  assert.equal(firstRes.returnDoc.linkedSaleId, 'INV-1001');
  assert.equal(firstRes.returnDoc.discountAmount, 20);
  assert.equal(firstRes.returnDoc.taxAmount, 18);
  assert.equal(firstRes.returnDoc.grandTotal, 198);
  assert.equal(firstRes.medicines.find((m) => m.id === 'MED-1')?.stock, 18);
  assert.equal(firstRes.cashbookEntries.length, 1);
  assert.equal(firstRes.cashbookEntries[0].entryType, 'out');
  assert.equal(firstRes.cashbookEntries[0].amount, 198);

  const updatedSale = firstRes.sales[0];
  assert.equal(updatedSale.returnedAmount, 198);

  // Check remaining returnable quantities
  const inspection = getReturnableItemsForSale(updatedSale, firstRes.billingDocs);
  assert.equal(inspection.lines[0].alreadyReturnedQty, 2);
  assert.equal(inspection.lines[0].remainingQty, 2);
  assert.equal(inspection.lines[1].remainingQty, 5);
  assert.equal(inspection.remainingBillAmount, 297);
  assert.equal(inspection.isFullyReturned, false);

  // Attempting to request qty 10 on line 0 clamps to remainingQty 2 and full remaining snaps cleanly
  const preview = computeSaleReturnTotals({
    sale: updatedSale,
    quantitiesByLineIndex: { 0: 10, 1: 5 },
    inspection,
  });
  assert.equal(preview.selectedItems[0].qty, 2);
  assert.equal(preview.selectedItems[1].qty, 5);
  assert.equal(preview.grandTotal, 297);
});

test('cash sale return updates computeSalesSummary, getShiftStats drawer, and reverts cleanly on delete', () => {
  const nowIso = new Date().toISOString();
  const shift = makeShift();
  const med = makeMedicine({ cost: 50, price: 100, stock: 10 });
  const sale: Sale = {
    id: 'INV-2001',
    date: nowIso,
    shiftId: shift.id,
    pharmacist: shift.pharmacist,
    customerName: 'Walk-in Customer',
    customerPhone: '',
    doctorName: '',
    paymentMethod: 'Cash',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 50, price: 100, qty: 3, discPct: 0, rx: false }],
    subtotal: 300,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 300,
    totalCost: 150,
    netProfit: 150,
    amountPaid: 300,
    changeDue: 0,
    pendingBalance: 0,
    status: 'Paid',
  };

  const res = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 1 },
    restockItems: true,
    refundMethod: 'cash',
    shiftId: shift.id,
    medicines: [med],
    sales: [sale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });

  const summary = computeSalesSummary(res.sales, [], 'daily', new Date(nowIso), res.billingDocs);
  assert.equal(summary.totalCashReceived, 200);
  assert.equal(summary.totalSales, 200);
  assert.equal(summary.totalCost, 100);
  assert.equal(summary.totalProfit, 100);

  const shiftStats = getShiftStats(shift, res.sales, [], res.billingDocs);
  assert.equal(shiftStats.cashIn, 200);
  assert.equal(shiftStats.expectedDrawer, 1200);

  // Revert / delete return document
  const reverted = revertSaleReturnInState({
    doc: res.returnDoc,
    medicines: res.medicines,
    sales: res.sales,
    khataPayments: [],
    khataEntries: res.khataEntries,
    cashbookEntries: res.cashbookEntries,
    billingDocs: res.billingDocs,
    bankAccounts: res.bankAccounts,
    bankTransactions: res.bankTransactions,
  });
  assert.equal(reverted.medicines[0].stock, 10);
  assert.equal(reverted.billingDocs.length, 0);
  assert.equal(reverted.cashbookEntries.length, 0);
  assert.equal(reverted.removedCashbookIds.length, 1);
  assert.equal(reverted.sales[0].returnedAmount, undefined);

  const restoredSummary = computeSalesSummary(
    reverted.sales,
    [],
    'daily',
    new Date(nowIso),
    reverted.billingDocs
  );
  assert.equal(restoredSummary.totalSales, 300);
});

test('bank sale return deducts bank account balance, reduces bank sales, and reverts cleanly', () => {
  const nowIso = new Date().toISOString();
  const bank = makeBank({ openingBalance: 5000, currentBalance: 5600 });
  const med = makeMedicine({ cost: 100, price: 200, stock: 8 });
  const sale: Sale = {
    id: 'INV-3001',
    date: nowIso,
    shiftId: 'SH-TEST',
    pharmacist: 'Tariq',
    customerName: 'Bilal',
    customerPhone: '',
    doctorName: '',
    paymentMethod: 'Bank',
    bankAccountId: bank.id,
    bankAccountName: bank.bankName,
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 100, price: 200, qty: 3, discPct: 0, rx: false }],
    subtotal: 600,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 600,
    totalCost: 300,
    netProfit: 300,
    amountPaid: 600,
    changeDue: 0,
    pendingBalance: 0,
    status: 'Paid',
  };

  const res = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 1 },
    restockItems: true,
    refundMethod: 'bank',
    bankAccountId: bank.id,
    shiftId: 'SH-TEST',
    medicines: [med],
    sales: [sale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [bank],
    bankTransactions: [],
    nowIso,
  });

  assert.equal(res.bankAccounts[0].currentBalance, 5400);
  assert.equal(res.bankTransactions.length, 1);
  assert.equal(res.bankTransactions[0].sourceReturnDocId, res.returnDoc.id);

  const summary = computeSalesSummary(res.sales, [], 'daily', new Date(nowIso), res.billingDocs);
  assert.equal(summary.totalBankReceived, 400);
  assert.equal(summary.totalSales, 400);

  const reverted = revertSaleReturnInState({
    doc: res.returnDoc,
    medicines: res.medicines,
    sales: res.sales,
    khataPayments: [],
    khataEntries: res.khataEntries,
    cashbookEntries: res.cashbookEntries,
    billingDocs: res.billingDocs,
    bankAccounts: res.bankAccounts,
    bankTransactions: res.bankTransactions,
  });
  assert.equal(reverted.bankAccounts[0].currentBalance, 5600);
  assert.equal(reverted.bankTransactions.length, 0);
  assert.equal(reverted.removedBankTxIds.length, 1);
});

test('khata credit return on Udhaar bill reduces pending balance, keeps cash sales clean, and reconciles FIFO payments', () => {
  const nowIso = new Date().toISOString();
  const med = makeMedicine({ cost: 50, price: 100, stock: 10 });
  const udhaarSale: Sale = {
    id: 'INV-4001',
    date: nowIso,
    shiftId: 'SH-TEST',
    pharmacist: 'Tariq',
    customerName: 'Discountmart',
    customerPhone: '03001112223',
    doctorName: '',
    paymentMethod: 'Udhaar',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 50, price: 100, qty: 10, discPct: 0, rx: false }],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 500,
    netProfit: 500,
    amountPaid: 0,
    changeDue: 0,
    pendingBalance: 1000,
    status: 'Unpaid',
  };

  // Customer returns 4 units = Rs. 400 credit on Khata
  const res = applySaleReturnToState({
    sale: udhaarSale,
    quantitiesByLineIndex: { 0: 4 },
    restockItems: true,
    refundMethod: 'khata',
    shiftId: 'SH-TEST',
    medicines: [med],
    sales: [udhaarSale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });

  const updatedSale = res.sales[0];
  assert.equal(updatedSale.pendingBalance, 600);
  assert.equal(updatedSale.khataReturnCredit, 400);
  assert.equal(updatedSale.status, 'Partial');
  assert.equal(res.khataEntries.length, 1);
  assert.equal(res.khataEntries[0].linkedReturnDocId, res.returnDoc.id);

  // Cash/Bank realized sales must stay 0 (NOT -400!), pending Udhaar must be 600
  const salesSummary = computeSalesSummary(res.sales, [], 'daily', new Date(nowIso), res.billingDocs);
  assert.equal(salesSummary.totalSales, 0);
  assert.equal(salesSummary.udhaarPending, 600);

  // Dashboard metrics must not subtract unpaid Khata return credit from realized cash sales
  const normalized = normalizePosState({
    medicines: res.medicines,
    sales: res.sales,
    khataEntries: res.khataEntries,
    billingDocs: res.billingDocs,
  });
  const dash = computeBusinessDashboardMetrics(normalized);
  assert.equal(dash.totalSales, 0);

  // Statement ledger renders Sale Return Credit and running balance = 600
  const accounts = getGroupedKhataAccounts(
    res.sales,
    [],
    undefined,
    [],
    res.khataEntries
  );
  const acc = accounts.find((a) => a.key === 'discountmart');
  assert.ok(acc);
  assert.equal(acc.pendingBalance, 600);
  const ledger = buildPartyStatementLedger(acc, [], 'oldest');
  assert.equal(ledger.length, 2);
  assert.equal(ledger[1].title, 'Sale Return Credit');
  assert.equal(ledger[1].runningBalance, 600);

  // Later KhataPayment of Rs. 600 settles the exact remaining 600 via FIFO without over-allocating
  const reconciled = reconcileCustomerFifoAllocations({
    sales: res.sales,
    khataPayments: [
      {
        id: 'KP-1',
        date: nowIso,
        shiftId: 'SH-TEST',
        customerKey: 'discountmart',
        customerName: 'Discountmart',
        amount: 600,
        method: 'Cash',
        note: 'Settlement',
      },
    ],
    customerKey: 'discountmart',
  });
  assert.equal(reconciled[0].pendingBalance, 0);
  assert.equal(reconciled[0].status, 'Paid');
});

test('purchase return supports credit payable reduction, cash refund, bank refund, and full deletion reversal', () => {
  const nowIso = new Date().toISOString();
  const med = makeMedicine({ id: 'MED-1', cost: 50, price: 80, stock: 30 });
  const bank = makeBank({ id: 'BANK-1', currentBalance: 4000 });

  const bill: PurchaseDoc = buildPurchaseDoc({
    docType: 'purchase_bill',
    supplierName: 'MedCo Distributors',
    supplierPhone: '03009998887',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 50, price: 80, qty: 10, taxRate: 0 }],
    discountAmount: 0,
    amountPaid: 0,
    paymentMode: 'Credit',
    existingDocs: [],
  });

  // Return 4 units (cost 200) on credit settlement against bill (balanceDue 500 -> 300)
  const dbnCredit = buildPurchaseDoc({
    docType: 'purchase_return',
    supplierName: 'MedCo Distributors',
    supplierPhone: '03009998887',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 50, price: 80, qty: 4, taxRate: 0 }],
    amountPaid: 0,
    paymentMode: 'Credit',
    linkedBillId: bill.id,
    refundSettlement: 'credit',
    existingDocs: [bill],
  });

  const creditRes = applyPurchaseReturnToState({
    doc: dbnCredit,
    settlement: 'credit',
    shiftId: 'SH-TEST',
    medicines: [med],
    purchaseDocs: [bill],
    khataEntries: [],
    cashbookEntries: [],
    bankAccounts: [bank],
    bankTransactions: [],
  });

  assert.equal(creditRes.medicines[0].stock, 26);
  const updatedBill = creditRes.purchaseDocs.find((p) => p.id === bill.id);
  assert.equal(updatedBill?.balanceDue, 300);
  assert.equal(updatedBill?.status, 'partial');

  // Verify remaining returnable items on purchase bill
  const remItems = getReturnableItemsForPurchaseBill(bill, creditRes.purchaseDocs);
  assert.equal(remItems[0].remainingQty, 6);

  // Revert credit purchase return
  const revertedCredit = revertPurchaseDocInState({
    doc: creditRes.savedDoc,
    medicines: creditRes.medicines,
    purchaseDocs: creditRes.purchaseDocs,
    khataEntries: creditRes.khataEntries,
    cashbookEntries: creditRes.cashbookEntries,
    bankAccounts: creditRes.bankAccounts,
    bankTransactions: creditRes.bankTransactions,
  });
  assert.equal(revertedCredit.medicines[0].stock, 30);
  assert.equal(revertedCredit.purchaseDocs.find((p) => p.id === bill.id)?.balanceDue, 500);

  // Bank refund purchase return
  const dbnBank = buildPurchaseDoc({
    docType: 'purchase_return',
    supplierName: 'MedCo Distributors',
    supplierPhone: '03009998887',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 50, price: 80, qty: 2, taxRate: 0 }],
    amountPaid: 100,
    paymentMode: 'Bank',
    bankAccountId: bank.id,
    linkedBillId: bill.id,
    refundSettlement: 'bank',
    existingDocs: [bill],
  });
  const bankRes = applyPurchaseReturnToState({
    doc: dbnBank,
    settlement: 'bank',
    shiftId: 'SH-TEST',
    medicines: [med],
    purchaseDocs: [bill],
    khataEntries: [],
    cashbookEntries: [],
    bankAccounts: [bank],
    bankTransactions: [],
  });
  assert.equal(bankRes.medicines[0].stock, 28);
  assert.equal(bankRes.bankAccounts[0].currentBalance, 4100);
  assert.equal(bankRes.bankTransactions.length, 1);

  const revertedBank = revertPurchaseDocInState({
    doc: bankRes.savedDoc,
    medicines: bankRes.medicines,
    purchaseDocs: bankRes.purchaseDocs,
    khataEntries: bankRes.khataEntries,
    cashbookEntries: bankRes.cashbookEntries,
    bankAccounts: bankRes.bankAccounts,
    bankTransactions: bankRes.bankTransactions,
  });
  assert.equal(revertedBank.medicines[0].stock, 30);
  assert.equal(revertedBank.bankAccounts[0].currentBalance, 4000);
  assert.equal(revertedBank.removedBankTxIds.length, 1);

  // Avoid unused import lint on nowIso
  assert.ok(nowIso.length > 0);
});

test('returning all items blocks voidSaleInState double-refill, and partial returns never double-restock on void/unvoid/delete', () => {
  const nowIso = new Date().toISOString();
  const shift = makeShift();
  // Starting stock was 10, sold 5 => stock remaining = 5
  const med = makeMedicine({ id: 'MED-1', cost: 40, price: 100, stock: 5 });
  const sale: Sale = {
    id: 'INV-5001',
    date: nowIso,
    shiftId: shift.id,
    pharmacist: shift.pharmacist,
    customerName: 'Walk-in Customer',
    customerPhone: '',
    doctorName: '',
    paymentMethod: 'Cash',
    items: [
      { medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 40, price: 100, qty: 5, discPct: 0, rx: false },
    ],
    subtotal: 500,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 500,
    totalCost: 200,
    netProfit: 300,
    amountPaid: 500,
    changeDue: 0,
    pendingBalance: 0,
    status: 'Paid',
  };

  // 1) Return ALL 5 items & refill stock => stock becomes 10
  const fullRet = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 5 },
    restockItems: true,
    refundMethod: 'cash',
    shiftId: shift.id,
    medicines: [med],
    sales: [sale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });
  assert.equal(fullRet.medicines[0].stock, 10);

  const fullSummary = getSaleReturnInventorySummary(fullRet.sales[0], fullRet.billingDocs);
  assert.equal(fullSummary.isFullyReturned, true);
  assert.equal(fullSummary.hasActiveReturn, true);

  // Attempting to void the fully returned invoice must fail and keep stock at 10 (no double refill!)
  const blockedVoid = voidSaleInState({
    medicines: fullRet.medicines,
    sales: fullRet.sales,
    billingDocs: fullRet.billingDocs,
    saleId: sale.id,
  });
  assert.equal(blockedVoid.voidedSale, null);
  assert.equal(blockedVoid.medicines[0].stock, 10);

  // Attempting to delete the fully returned invoice also must NOT double-refill stock above 10
  const safeDelFull = deleteSaleFromState({
    medicines: fullRet.medicines,
    sales: fullRet.sales,
    billingDocs: fullRet.billingDocs,
    saleId: sale.id,
  });
  assert.equal(safeDelFull.medicines[0].stock, 10);

  // 2) Partial return of 2 out of 5 items => stock goes 5 -> 7
  const partialRet = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 2 },
    restockItems: true,
    refundMethod: 'cash',
    shiftId: shift.id,
    medicines: [med],
    sales: [sale],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });
  assert.equal(partialRet.medicines[0].stock, 7);

  // If voidSaleInState is called on partially returned invoice, only remaining 3 (5 - 2) are restored => stock 10!
  const voidPartial = voidSaleInState({
    medicines: partialRet.medicines,
    sales: partialRet.sales,
    billingDocs: partialRet.billingDocs,
    saleId: sale.id,
  });
  assert.ok(voidPartial.voidedSale);
  assert.equal(voidPartial.medicines[0].stock, 10);

  // Summary & shift drawer must stay clean at 0 (no double subtraction of CRN after sale is Voided)
  const summaryAfterVoid = computeSalesSummary(
    voidPartial.sales,
    [],
    'daily',
    new Date(nowIso),
    partialRet.billingDocs
  );
  assert.equal(summaryAfterVoid.totalSales, 0);
  const shiftAfterVoid = getShiftStats(shift, voidPartial.sales, [], partialRet.billingDocs);
  assert.equal(shiftAfterVoid.cashIn, 0);

  // Unvoiding only re-deducts the 3 remaining qty => stock returns cleanly to 7
  const unvoidPartial = unvoidSaleInState({
    medicines: voidPartial.medicines,
    sales: voidPartial.sales,
    billingDocs: partialRet.billingDocs,
    saleId: sale.id,
  });
  assert.equal(unvoidPartial.medicines[0].stock, 7);

  // Deleting partially returned invoice only restores remaining 3 => stock 10
  const delPartial = deleteSaleFromState({
    medicines: partialRet.medicines,
    sales: partialRet.sales,
    billingDocs: partialRet.billingDocs,
    saleId: sale.id,
  });
  assert.equal(delPartial.medicines[0].stock, 10);
});

test('returned receipts, distributor/grocery bills, credit notes, and Khata statements clearly mention Returned', () => {
  const nowIso = new Date().toISOString();
  const baseSale: Sale = {
    id: 'INV-6001',
    date: nowIso,
    shiftId: 'SH-TEST',
    pharmacist: 'Tariq',
    customerName: 'Usman Traders',
    customerPhone: '03001112233',
    doctorName: '',
    paymentMethod: 'Cash',
    items: [
      { medId: 'MED-1', name: 'Amoxil 500mg', batch: 'B1', cost: 40, price: 100, qty: 4, discPct: 0, rx: false },
    ],
    subtotal: 400,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 400,
    totalCost: 160,
    netProfit: 240,
    amountPaid: 400,
    changeDue: 0,
    pendingBalance: 0,
    status: 'Paid',
  };

  const fullReturnedSale: Sale = {
    ...baseSale,
    returnedAmount: 400,
  };

  // 1) Pharmacy 80mm receipt
  const pharmaStore = { ...getDefaultStore(), businessType: 'pharmacy' as const };
  const pharmaDoc = buildSalePrintDoc(fullReturnedSale, pharmaStore, [fullReturnedSale], 'PKR');
  assert.ok(pharmaDoc.lines.some((l) => /RETURNED IN FULL/i.test(l.text || '')));
  assert.ok(pharmaDoc.lines.some((l) => l.left === 'RETURNED (FULL):' && /400/.test(l.right || '')));
  assert.ok(pharmaDoc.lines.some((l) => l.left === 'PAYMENT STATUS:' && l.right === 'RETURNED IN FULL'));

  // 2) Distributor A4 bill pad
  const distStore = { ...getDefaultStore(), businessType: 'distributor' as const, name: 'Drop Detergents' };
  const distDoc = buildSalePrintDoc(fullReturnedSale, distStore, [fullReturnedSale], 'PKR');
  assert.ok(distDoc.distributorBill?.invoiceHeading.includes('RETURNED'));
  assert.equal(distDoc.distributorBill?.balanceLabel, 'RETURNED');
  assert.ok(distDoc.distributorBill?.adjustmentLines.some((a) => /Returned/i.test(a.label)));

  // 3) Grocery hex invoice + credit note doc
  const groceryStore = { ...getDefaultStore(), businessType: 'retail_shop' as const };
  const grocerySettings = { ...getDefaultVyaparSettings('retail_shop'), invoiceHeaderStyle: 'grocery_hex_orange' as const };
  const groceryDoc = buildSalePrintDoc(fullReturnedSale, groceryStore, [fullReturnedSale], 'PKR', grocerySettings);
  assert.equal(groceryDoc.groceryInvoice?.invoiceHeading, 'INVOICE (RETURNED)');
  assert.ok(/Returned in Full/i.test(groceryDoc.groceryInvoice?.paymentStatus || ''));

  const retDoc: BillingDoc = {
    id: 'BD-RET-1',
    docType: 'sale_return',
    docNumber: 'CRN-2026-0001',
    date: nowIso,
    partyName: 'Usman Traders',
    partyKey: 'usman_traders',
    partyPhone: '03001112233',
    invoiceType: 'non_gst',
    items: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 40, price: 100, qty: 4, discPct: 0, taxRate: 0 }],
    subtotal: 400,
    discountAmount: 0,
    taxAmount: 0,
    grandTotal: 400,
    status: 'converted',
    notes: 'Full return credit note',
    linkedSaleId: 'INV-6001',
    refundMethod: 'cash',
  };
  const crnPrint = buildVyaparDocPrintDoc(retDoc, groceryStore, 'PKR', grocerySettings);
  assert.equal(crnPrint.groceryInvoice?.invoiceHeading, 'SALE RETURN / CREDIT NOTE');

  // 4) Khata Statement 80mm + A4 rows
  const khataRes = applySaleReturnToState({
    sale: { ...baseSale, paymentMethod: 'Udhaar', amountPaid: 0, pendingBalance: 400, status: 'Unpaid' },
    quantitiesByLineIndex: { 0: 4 },
    restockItems: true,
    refundMethod: 'khata',
    shiftId: 'SH-TEST',
    medicines: [makeMedicine({ stock: 6 })],
    sales: [{ ...baseSale, paymentMethod: 'Udhaar', amountPaid: 0, pendingBalance: 400, status: 'Unpaid' }],
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });
  const accs = getGroupedKhataAccounts(
    khataRes.sales,
    [],
    undefined,
    [],
    khataRes.khataEntries
  );
  const khataPrint = buildKhataStatementPrintDoc(accs[0], pharmaStore, 'PKR', []);
  assert.ok(khataPrint.lines.some((l) => /Returned/i.test(l.left || '')));
  assert.ok(khataPrint.khataStatement?.rows.some((r) => /\[RETURNED\]/.test(r.particulars)));
});

test('direct no-invoice pharmacy multi-unit return restocks fractional base units, updates cash/shift/summary, and reverts cleanly', () => {
  const nowIso = new Date().toISOString();
  const shift = makeShift();
  const med = makeMedicine({
    id: 'MED-AUG',
    name: 'Augmentin 625mg',
    unitsPerStrip: 10,
    stripsPerBox: 10,
    boxPurchasePrice: 800,
    boxRetailPrice: 1000,
    stripPurchasePrice: 80,
    stripRetailPrice: 100,
    cost: 8,
    price: 10,
    stock: 100,
  });

  const totalsPreview = computeDirectSaleReturnTotals({
    lines: [
      {
        medId: 'MED-AUG',
        name: 'Augmentin 625mg (STRIP)',
        cost: 80,
        price: 100,
        qty: 1.5,
        sellingUnit: 'strip',
        unitMultiplier: 10,
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
      {
        medId: 'MED-AUG',
        name: 'Augmentin 625mg (LOOSE)',
        cost: 8,
        price: 10,
        qty: 3,
        sellingUnit: 'loose',
        unitMultiplier: 1,
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
    ],
    extraDiscount: 10,
  });
  assert.equal(totalsPreview.subtotal, 180);
  assert.equal(totalsPreview.discountAmount, 10);
  assert.equal(totalsPreview.grandTotal, 170);
  assert.equal(totalsPreview.hasRestockablePhysicalItems, true);

  const res = applyDirectSaleReturnToState({
    lines: [
      {
        medId: 'MED-AUG',
        name: 'Augmentin 625mg (STRIP)',
        cost: 80,
        price: 100,
        qty: 1.5,
        sellingUnit: 'strip',
        unitMultiplier: 10,
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
      {
        medId: 'MED-AUG',
        name: 'Augmentin 625mg (LOOSE)',
        cost: 8,
        price: 10,
        qty: 3,
        sellingUnit: 'loose',
        unitMultiplier: 1,
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
    ],
    partyName: '',
    extraDiscount: 10,
    restockItems: true,
    refundMethod: 'cash',
    reason: 'Sold before software',
    shiftId: shift.id,
    medicines: [med],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });

  assert.equal(res.returnDoc.docType, 'sale_return');
  assert.equal(res.returnDoc.linkedSaleId, undefined);
  assert.equal(res.returnDoc.partyName, 'Walk-in Customer');
  assert.equal(res.returnDoc.grandTotal, 170);
  assert.equal(res.returnDoc.stockAdjusted, true);
  // 1.5 strips * 10 + 3 loose * 1 = +18 base units => 100 + 18 = 118
  assert.equal(res.medicines[0].stock, 118);
  assert.equal(res.cashbookEntries.length, 1);
  assert.equal(res.cashbookEntries[0].entryType, 'out');
  assert.equal(res.cashbookEntries[0].amount, 170);

  const shiftStats = getShiftStats(shift, [], [], res.billingDocs);
  assert.equal(shiftStats.cashIn, -170);
  assert.equal(shiftStats.expectedDrawer, 830);

  const printDoc = buildVyaparDocPrintDoc(res.returnDoc, getDefaultStore(), 'PKR', getDefaultVyaparSettings('pharmacy'));
  assert.ok(printDoc.lines.some((l) => /Direct Item Return \(No Invoice\)/.test(l.right || '')));

  const reverted = revertSaleReturnInState({
    doc: res.returnDoc,
    medicines: res.medicines,
    sales: [],
    khataPayments: [],
    khataEntries: res.khataEntries,
    cashbookEntries: res.cashbookEntries,
    billingDocs: res.billingDocs,
    bankAccounts: res.bankAccounts,
    bankTransactions: res.bankTransactions,
  });
  assert.equal(reverted.medicines[0].stock, 100);
  assert.equal(reverted.cashbookEntries.length, 0);
  assert.equal(reverted.billingDocs.length, 0);
});

test('direct no-invoice return supports unlisted legacy items and Khata credit validation', () => {
  const nowIso = new Date().toISOString();
  const bank = makeBank({ currentBalance: 5000 });

  // Unlisted legacy item should refund via bank without adjusting stock
  const customRes = applyDirectSaleReturnToState({
    lines: [
      {
        medId: 'CUSTOM-RET-1',
        name: 'Old Legacy Syrup 120ml',
        cost: 0,
        price: 250,
        qty: 2,
      },
    ],
    restockItems: true,
    refundMethod: 'bank',
    bankAccountId: bank.id,
    reason: 'Pre-software batch return',
    shiftId: 'SH-TEST',
    medicines: [makeMedicine({ stock: 20 })],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [bank],
    bankTransactions: [],
    nowIso,
  });
  assert.equal(customRes.returnDoc.stockAdjusted, false);
  assert.equal(customRes.returnDoc.grandTotal, 500);
  assert.equal(customRes.medicines[0].stock, 20);
  assert.equal(customRes.bankAccounts[0].currentBalance, 4500);
  assert.equal(customRes.bankTransactions.length, 1);

  // Khata credit requires named customer
  assert.throws(() => {
    applyDirectSaleReturnToState({
      lines: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 40, price: 60, qty: 1 }],
      partyName: '',
      restockItems: true,
      refundMethod: 'khata',
      shiftId: 'SH-TEST',
      medicines: [makeMedicine({ stock: 20 })],
      khataEntries: [],
      cashbookEntries: [],
      billingDocs: [],
      bankAccounts: [],
      bankTransactions: [],
      nowIso,
    });
  }, /customer name/i);

  const khataDirect = applyDirectSaleReturnToState({
    lines: [{ medId: 'MED-1', name: 'Amoxil 500mg', cost: 40, price: 60, qty: 2 }],
    partyName: 'Bilal Medical',
    partyPhone: '03001234567',
    restockItems: true,
    refundMethod: 'khata',
    shiftId: 'SH-TEST',
    medicines: [makeMedicine({ stock: 20 })],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso,
  });
  assert.equal(khataDirect.medicines[0].stock, 22);
  assert.equal(khataDirect.khataEntries.length, 1);
  assert.equal(khataDirect.khataEntries[0].entryType, 'got');
  assert.equal(khataDirect.khataEntries[0].amount, 120);

  const accs = getGroupedKhataAccounts([], [], undefined, [], khataDirect.khataEntries);
  assert.equal(accs.length, 1);
  assert.equal(accs[0].displayName, 'Bilal Medical');
  assert.equal(accs[0].netBalance, -120);

  const revertedKhata = revertSaleReturnInState({
    doc: khataDirect.returnDoc,
    medicines: khataDirect.medicines,
    sales: [],
    khataPayments: [],
    khataEntries: khataDirect.khataEntries,
    cashbookEntries: khataDirect.cashbookEntries,
    billingDocs: khataDirect.billingDocs,
    bankAccounts: khataDirect.bankAccounts,
    bankTransactions: khataDirect.bankTransactions,
  });
  assert.equal(revertedKhata.medicines[0].stock, 20);
  assert.equal(revertedKhata.khataEntries.length, 0);
});


