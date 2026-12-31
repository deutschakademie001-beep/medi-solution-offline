import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  BankAccount,
  LoanAccount,
  Medicine,
  PosStateData,
  Sale,
} from '../types/pos';
import {
  computeCashbookSummary,
  getDefaultCategories,
  getDefaultShift,
  getDefaultStore,
  normalizePosState,
} from './posLogic';
import {
  applyBankAccountTransaction,
  applyBillingDocInventoryEffect,
  applyPurchaseInventoryEffect,
  applyStockAdjustmentRecord,
  applySupplierPaymentOut,
  buildBillingDoc,
  buildCsvContent,
  buildInventoryCsvTemplate,
  buildPurchaseDoc,
  calculateMonthlyEmi,
  canRoleAccessFeature,
  computeBusinessDashboardMetrics,
  convertBillingDocToSale,
  createOnlineOrderRecord,
  deleteBankAccountInState,
  deleteBankTransactionInState,
  generateBarcodeBars,
  generateDeterministicQrMatrix,
  generateVyaparReport,
  getDefaultVyaparSettings,
  parseInventoryCsvImport,
  parseSupplierBillTextOcr,
  recordCustomerReceiptInBankState,
  recordLoanEmiPayment,
  removeBankTransactionsBySource,
  resolveDefaultBankAccountId,
  syncSaleBankTransactionInState,
  updateBankAccountInState,
  updateBankTransactionInState,
} from './vyaparLogic';

function makeBaseState(): PosStateData {
  const todayIso = new Date().toISOString();
  const med1: Medicine = {
    id: 'MED-1',
    name: 'Panadol 500mg',
    generic: 'Paracetamol',
    category: 'Analgesic',
    pack: '10s',
    batch: 'B1',
    expiry: '2028-01-01',
    cost: 20,
    price: 30,
    wholesalePrice: 26,
    taxRate: 5,
    hsnCode: '3004',
    stock: 50,
    lowThreshold: 10,
    rx: false,
    barcode: '8964001',
  };
  const service1: Medicine = {
    id: 'MED-SVC',
    name: 'BP Checkup',
    generic: 'Consultation',
    category: 'Other',
    pack: '1 Visit',
    batch: '',
    expiry: '',
    cost: 0,
    price: 200,
    taxRate: 0,
    hsnCode: '9993',
    stock: 0,
    lowThreshold: 1,
    rx: false,
    itemType: 'service',
  };
  const sale1: Sale = {
    id: 'INV-2026-1001',
    date: todayIso,
    shiftId: 'SH-1',
    pharmacist: 'Pharmacist',
    customerName: 'Ali Clinic',
    customerPhone: '03001112233',
    doctorName: '',
    items: [
      { medId: 'MED-1', name: 'Panadol 500mg', batch: 'B1', cost: 20, price: 30, qty: 10, discPct: 0, rx: false, hsnCode: '3004', taxRate: 5 },
    ],
    subtotal: 300,
    totalDiscount: 0,
    serviceFee: 0,
    serviceFeeNote: '',
    deliveryFee: 0,
    gstRate: 5,
    gstAmount: 15,
    roundOff: 0,
    roundOffMode: 'exact',
    grandTotal: 315,
    totalCost: 200,
    netProfit: 100,
    paymentMethod: 'Cash',
    amountPaid: 315,
    pendingBalance: 0,
    changeDue: 0,
    status: 'Paid',
    invoiceType: 'gst',
  };

  return {
    medicines: [med1, service1],
    sales: [sale1],
    khataPayments: [],
    khataParties: [
      { id: 'PARTY-1', key: 'ali clinic', displayName: 'Ali Clinic', phone: '03001112233', partyType: 'customer', partyGroup: 'Hospitals / Clinics' },
    ],
    khataEntries: [],
    cashbookEntries: [],
    heldBills: [],
    store: getDefaultStore(),
    categories: getDefaultCategories(),
    shift: getDefaultShift(),
    shiftHistory: [],
    currency: 'PKR',
    hideProfit: false,
    billingDocs: [],
    purchaseDocs: [],
    accountingEntries: [],
    bankAccounts: [],
    bankTransactions: [],
    cheques: [],
    loans: [],
    stockAdjustments: [],
    onlineOrders: [],
    staffMembers: [],
    vyaparSettings: getDefaultVyaparSettings(),
  };
}

test('billing doc conversion avoids double-deducting stock on delivery challan', () => {
  const base = makeBaseState();
  const challan = buildBillingDoc({
    docType: 'delivery_challan',
    partyName: 'Ali Clinic',
    partyPhone: '03001112233',
    items: [
      { medId: 'MED-1', name: 'Panadol 500mg', cost: 20, price: 30, qty: 5, discPct: 0, taxRate: 5, itemType: 'product' },
      { medId: 'MED-SVC', name: 'BP Checkup', cost: 0, price: 200, qty: 1, discPct: 0, taxRate: 0, itemType: 'service' },
    ],
    invoiceType: 'gst',
  });
  assert.equal(challan.status, 'dispatched');
  assert.equal(challan.stockAdjusted, true);

  // Dispatch immediately deducts physical product stock (50 -> 45), leaves service untouched
  const afterDispatch = applyBillingDocInventoryEffect(base.medicines, challan.items, 'deduct');
  assert.equal(afterDispatch[0].stock, 45);
  assert.equal(afterDispatch[1].stock, 0);

  // Converting challan to Sale must NOT double-deduct stock (remains 45)
  const convChallan = convertBillingDocToSale({
    doc: challan,
    medicines: afterDispatch,
    nextInvoiceId: 'INV-2026-1002',
    shiftId: 'SH-1',
    pharmacist: 'Pharmacist',
  });
  assert.equal(convChallan.updatedDoc.status, 'converted');
  assert.equal(convChallan.updatedMedicines[0].stock, 45);

  // Estimate has stockAdjusted: false, so converting Estimate DOES deduct stock (45 -> 42)
  const estimate = buildBillingDoc({
    docType: 'estimate',
    partyName: 'Walk-in Customer',
    partyPhone: '',
    items: [{ medId: 'MED-1', name: 'Panadol 500mg', cost: 20, price: 30, qty: 3, discPct: 0, taxRate: 0, itemType: 'product' }],
    invoiceType: 'non_gst',
  });
  assert.equal(estimate.stockAdjusted, false);
  const convEst = convertBillingDocToSale({
    doc: estimate,
    medicines: convChallan.updatedMedicines,
    nextInvoiceId: 'INV-2026-1003',
    shiftId: 'SH-1',
    pharmacist: 'Pharmacist',
  });
  assert.equal(convEst.updatedMedicines[0].stock, 42);
  assert.equal(convEst.sale.gstAmount, 0);
});

test('purchases, supplier payment-out FIFO allocation, and OCR line parser', () => {
  const base = makeBaseState();
  const bill1 = buildPurchaseDoc({
    docType: 'purchase_bill',
    supplierName: 'Pharma Distributors',
    supplierPhone: '03211234567',
    items: [{ medId: 'MED-1', name: 'Panadol 500mg', cost: 18, price: 32, qty: 20, taxRate: 5, batch: 'B2' }],
    amountPaid: 100,
    paymentMode: 'Credit',
  });
  // subtotal=360, tax=18 => grandTotal=378, due=278
  assert.equal(bill1.grandTotal, 378);
  assert.equal(bill1.balanceDue, 278);
  assert.equal(bill1.status, 'partial');

  const stockedIn = applyPurchaseInventoryEffect(base.medicines, bill1.items, 'stock_in');
  assert.equal(stockedIn[0].stock, 70);
  assert.equal(stockedIn[0].cost, 18);
  assert.equal(stockedIn[0].price, 32);

  const payRes = applySupplierPaymentOut({
    purchaseDocs: [bill1],
    supplierName: 'Pharma Distributors',
    supplierPhone: '03211234567',
    amount: 278,
    paymentMode: 'Bank',
  });
  assert.equal(payRes.paymentDoc.docType, 'payment_out');
  assert.equal(payRes.updatedDocs[1].balanceDue, 0);
  assert.equal(payRes.updatedDocs[1].status, 'paid');

  const ocrLines = parseSupplierBillTextOcr('Panadol x 12 @ 19.5\nUnknown Syrup | 5 | 120', base.medicines);
  assert.equal(ocrLines.length, 2);
  assert.equal(ocrLines[0].medId, 'MED-1');
  assert.equal(ocrLines[0].qty, 12);
  assert.equal(ocrLines[0].cost, 19.5);
  assert.equal(ocrLines[1].name, 'Unknown Syrup');
});

test('bank transfers, loan EMI math, and stock adjustments update balances accurately', () => {
  const bankA: BankAccount = {
    id: 'BANK-1',
    bankName: 'Meezan Bank',
    accountTitle: 'Main Account',
    accountNumber: '0101',
    ifscOrIban: 'PK12MEZN',
    upiOrRaastId: '03001112233',
    openingBalance: 10000,
    currentBalance: 10000,
    isDefault: true,
  };
  const bankB: BankAccount = {
    id: 'BANK-2',
    bankName: 'HBL',
    accountTitle: 'Reserve',
    accountNumber: '0202',
    ifscOrIban: 'PK99HABB',
    upiOrRaastId: '',
    openingBalance: 2000,
    currentBalance: 2000,
    isDefault: false,
  };

  const transfer = applyBankAccountTransaction({
    accounts: [bankA, bankB],
    bankAccountId: 'BANK-1',
    targetBankAccountId: 'BANK-2',
    txType: 'transfer_out',
    amount: 2500,
    counterparty: 'HBL',
  });
  assert.equal(transfer.updatedAccounts[0].currentBalance, 7500);
  assert.equal(transfer.updatedAccounts[1].currentBalance, 4500);
  assert.equal(transfer.transactions.length, 2);

  const emi = calculateMonthlyEmi(120000, 12, 12);
  assert.ok(emi > 10600 && emi < 10700);
  const loan: LoanAccount = {
    id: 'LOAN-1',
    lenderName: 'Meezan Finance',
    accountNo: 'LN-90',
    principalAmount: 120000,
    interestRateAnnual: 12,
    tenureMonths: 12,
    emiAmount: emi,
    paidEmis: 0,
    outstandingPrincipal: 120000,
    startDate: '2026-01-01',
    nextDueDate: '2026-02-01',
    status: 'active',
    notes: '',
  };
  const emiRes = recordLoanEmiPayment({ loan });
  assert.equal(emiRes.interestPortion, 1200);
  assert.ok(emiRes.updatedLoan.outstandingPrincipal < 120000);
  assert.equal(emiRes.updatedLoan.paidEmis, 1);

  const base = makeBaseState();
  const adj = applyStockAdjustmentRecord({
    medicines: base.medicines,
    med: base.medicines[0],
    adjustmentType: 'reduce',
    qty: 4,
    reason: 'expired',
    note: 'Damaged blister pack',
  });
  assert.equal(adj.updatedMedicines[0].stock, 46);
  assert.equal(adj.record.reason, 'expired');
});

test('dashboard metrics, 5-category reports, CSV round-trip, QR/barcode, roles & online orders', () => {
  const state = makeBaseState();
  state.accountingEntries = [
    {
      id: 'ACC-1',
      kind: 'expense',
      date: new Date().toISOString(),
      category: 'Rent',
      title: 'Shop Rent',
      amount: 50,
      paymentMode: 'Cash',
      note: '',
    },
    {
      id: 'ACC-2',
      kind: 'other_income',
      date: new Date().toISOString(),
      category: 'Commission Received',
      title: 'Referral',
      amount: 40,
      paymentMode: 'Cash',
      note: '',
    },
  ];
  state.bankAccounts = [
    {
      id: 'BANK-1',
      bankName: 'Meezan',
      accountTitle: 'Store',
      accountNumber: '123',
      ifscOrIban: '',
      upiOrRaastId: 'store@raast',
      openingBalance: 5000,
      currentBalance: 5000,
      isDefault: true,
    },
  ];

  const metrics = computeBusinessDashboardMetrics(state, '30d');
  assert.equal(metrics.totalSales, 315);
  assert.equal(metrics.totalExpenses, 50);
  assert.equal(metrics.otherIncome, 40);
  assert.equal(metrics.totalBankBalance, 5000);
  // grossSalesProfit (100) + otherIncome (40) - expense (50) = 90
  assert.equal(metrics.netBusinessProfit, 90);
  assert.ok(metrics.trends.length >= 1);

  const pnl = generateVyaparReport({ key: 'profit_loss', state, currency: 'PKR', preset: '30d' });
  assert.equal(pnl.category, 'financial');
  assert.ok(pnl.rows.length >= 5);

  const bal = generateVyaparReport({ key: 'balance_sheet', state, currency: 'PKR', preset: 'all' });
  assert.equal(bal.rows.length, 8);

  const gst3b = generateVyaparReport({ key: 'gstr_3b', state, currency: 'PKR', preset: '30d' });
  assert.equal(gst3b.category, 'tax');

  const parties = generateVyaparReport({ key: 'all_parties_dues', state, currency: 'PKR', preset: 'all' });
  assert.equal(parties.rows.length, 1);

  const stock = generateVyaparReport({ key: 'stock_summary', state, currency: 'PKR', preset: 'all' });
  assert.equal(stock.rows.length, 2);

  // CSV template -> parse round trip & quoting
  const tpl = buildInventoryCsvTemplate();
  const parsed = parseInventoryCsvImport(tpl, []);
  assert.equal(parsed.imported.length, 2);
  assert.equal(parsed.imported[1].itemType, 'service');
  const csv = buildCsvContent(['Col1', 'Col2'], [['Panadol, 500mg', 'Said "Hi"']]);
  assert.ok(csv.includes('"Panadol, 500mg"'));
  assert.ok(csv.includes('"Said ""Hi"""'));

  // Barcode & deterministic QR matrix
  const bars = generateBarcodeBars('8964001');
  assert.ok(bars.length > 10);
  const qr1 = generateDeterministicQrMatrix('store@raast');
  const qr2 = generateDeterministicQrMatrix('store@raast');
  assert.equal(qr1.length, 21);
  assert.deepEqual(qr1, qr2);

  // Role permissions & online order builder
  assert.equal(canRoleAccessFeature('Salesman', 'pos'), true);
  assert.equal(canRoleAccessFeature('Salesman', 'settings_admin'), false);
  assert.equal(canRoleAccessFeature('Accountant', 'reports'), true);
  assert.equal(canRoleAccessFeature('Stock Manager', 'purchases'), true);
  const webOrder = createOnlineOrderRecord({
    customerName: 'Zainab',
    customerPhone: '03009998877',
    customerAddress: 'Lahore',
    items: [{ medId: 'MED-1', name: 'Panadol 500mg', price: 30, qty: 2 }],
    paymentPreference: 'Cash on Delivery',
  });
  assert.equal(webOrder.totalAmount, 60);
  assert.equal(webOrder.status, 'pending');

  // Backward-compatible normalizePosState check
  const normalizedLegacy = normalizePosState({ medicines: [state.medicines[0]], sales: state.sales });
  assert.equal(Array.isArray(normalizedLegacy.billingDocs), true);
  assert.equal(Array.isArray(normalizedLegacy.purchaseDocs), true);
  assert.equal(normalizedLegacy.medicines[0].hsnCode, '3004');
});

test('Wallet & Bank customer receipts sync cleanly into Business accounts with edit, void, unvoid, and zero cash double-counting', () => {
  const base = makeBaseState();
  const easyPaisa: BankAccount = {
    id: 'BNK-EP',
    bankName: 'EasyPaisa',
    accountTitle: 'Shop Wallet',
    accountNumber: '03001234567',
    ifscOrIban: '',
    upiOrRaastId: '03001234567',
    openingBalance: 0,
    currentBalance: 0,
    isDefault: false,
  };
  const meezan: BankAccount = {
    id: 'BNK-MZ',
    bankName: 'Meezan Bank',
    accountTitle: 'Main Store Bank',
    accountNumber: '0011223344',
    ifscOrIban: '',
    upiOrRaastId: 'store@raast',
    openingBalance: 1000,
    currentBalance: 1000,
    isDefault: true,
  };
  const accounts = [easyPaisa, meezan];

  // Auto-picks EasyPaisa for Wallet and Meezan Bank for Bank/Card
  assert.equal(resolveDefaultBankAccountId(accounts, 'Wallet'), 'BNK-EP');
  assert.equal(resolveDefaultBankAccountId(accounts, 'Bank'), 'BNK-MZ');
  assert.equal(resolveDefaultBankAccountId(accounts, 'Card'), 'BNK-MZ');

  // 1. Wallet sale of 200 into EasyPaisa
  const walletSale: Sale = {
    ...base.sales[0],
    id: 'INV-2026-2001',
    customerName: 'Bilal',
    grandTotal: 200,
    amountPaid: 200,
    pendingBalance: 0,
    paymentMethod: 'Wallet',
    bankAccountId: 'BNK-EP',
    bankAccountName: 'EasyPaisa',
    status: 'Paid',
  };
  const step1 = syncSaleBankTransactionInState({
    bankAccounts: accounts,
    bankTransactions: [],
    sale: walletSale,
  });
  assert.equal(step1.addedTx?.txType, 'sale_receipt');
  assert.equal(step1.addedTx?.sourceSaleId, 'INV-2026-2001');
  assert.equal(step1.bankAccounts.find((b) => b.id === 'BNK-EP')?.currentBalance, 200);
  assert.equal(step1.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1000);

  // 2. Edit sale to switch from EasyPaisa (200) -> Meezan Bank (350)
  const editedSale: Sale = {
    ...walletSale,
    grandTotal: 350,
    amountPaid: 350,
    paymentMethod: 'Bank',
    bankAccountId: 'BNK-MZ',
    bankAccountName: 'Meezan Bank',
  };
  const step2 = syncSaleBankTransactionInState({
    bankAccounts: step1.bankAccounts,
    bankTransactions: step1.bankTransactions,
    sale: editedSale,
  });
  assert.equal(step2.removedTxIds.length, 1);
  assert.equal(step2.bankAccounts.find((b) => b.id === 'BNK-EP')?.currentBalance, 0);
  assert.equal(step2.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1350);

  // 3. Void sale reverses Meezan Bank back to 1000; Unvoid restores to 1350
  const voidedSale: Sale = {
    ...editedSale,
    status: 'Voided',
    voidMeta: {
      voidedAt: new Date().toISOString(),
      previousStatus: 'Paid',
      previousPendingBalance: 0,
    },
  };
  const step3 = syncSaleBankTransactionInState({
    bankAccounts: step2.bankAccounts,
    bankTransactions: step2.bankTransactions,
    sale: voidedSale,
  });
  assert.equal(step3.addedTx, null);
  assert.equal(step3.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1000);
  assert.equal(step3.bankTransactions.length, 0);

  const step4 = syncSaleBankTransactionInState({
    bankAccounts: step3.bankAccounts,
    bankTransactions: step3.bankTransactions,
    sale: editedSale,
  });
  assert.equal(step4.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1350);
  assert.equal(step4.bankTransactions.length, 1);

  // 4. Udhaar sale paid-now = 200 via EasyPaisa + later FIFO KP recovery = 800 via Meezan Bank (no double-counting on re-sync!)
  const udhaarSaleAfterFifo: Sale = {
    ...base.sales[0],
    id: 'INV-2026-2002',
    customerName: 'Usman',
    grandTotal: 1000,
    amountPaid: 1000,
    pendingBalance: 0,
    paymentMethod: 'Udhaar',
    bankAccountId: 'BNK-EP',
    bankAccountName: 'EasyPaisa',
    status: 'Paid',
    paymentLog: [
      { id: 'LOG-INV-2026-2002-INIT', date: base.sales[0].date, type: 'got', amount: 200, method: 'Udhaar', bankAccountId: 'BNK-EP', note: 'Paid at bill' },
      { id: 'KP-5001', date: base.sales[0].date, type: 'got', amount: 800, method: 'Bank', bankAccountId: 'BNK-MZ', note: 'FIFO Recovery' },
    ],
  };
  const step5 = syncSaleBankTransactionInState({
    bankAccounts: step4.bankAccounts,
    bankTransactions: step4.bankTransactions,
    sale: udhaarSaleAfterFifo,
  });
  assert.equal(step5.bankAccounts.find((b) => b.id === 'BNK-EP')?.currentBalance, 200);

  const step6 = recordCustomerReceiptInBankState({
    bankAccounts: step5.bankAccounts,
    bankTransactions: step5.bankTransactions,
    bankAccountId: 'BNK-MZ',
    txType: 'khata_receipt',
    amount: 800,
    counterparty: 'Usman',
    referenceNo: 'KP-5001',
    note: 'Khata recovery via Bank',
    paymentMethod: 'Bank',
    sourceKhataPaymentId: 'KP-5001',
  });
  assert.equal(step6.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 2150);

  // Deleting KP-5001 removes its bank transaction and restores balance cleanly
  const step7 = removeBankTransactionsBySource({
    bankAccounts: step6.bankAccounts,
    bankTransactions: step6.bankTransactions,
    sourceKhataPaymentIds: ['KP-5001'],
  });
  assert.equal(step7.removedTxIds.length, 1);
  assert.equal(step7.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1350);

  // Cashbook must NOT double-count bank/wallet sales or bank-linked Udhaar paid-now
  const cb = computeCashbookSummary({
    sales: [editedSale, udhaarSaleAfterFifo],
    khataPayments: [
      { id: 'KP-5001', date: base.sales[0].date, shiftId: 'SH-1', customerKey: 'usman', customerName: 'Usman', amount: 800, method: 'Bank', bankAccountId: 'BNK-MZ', bankAccountName: 'Meezan Bank', note: '' },
    ],
    khataEntries: [],
    cashbookEntries: [],
    period: 'all',
    includeAutoPosCash: true,
  });
  assert.equal(cb.totalCashInHand, 0);

  // Normalization preserves Bank method & sale_receipt / khata_receipt fields
  const normalized = normalizePosState({
    sales: [editedSale],
    bankAccounts: step6.bankAccounts,
    bankTransactions: step6.bankTransactions,
  });
  assert.equal(normalized.sales[0].paymentMethod, 'Bank');
  assert.equal(normalized.sales[0].bankAccountId, 'BNK-MZ');
  assert.equal(normalized.bankTransactions?.some((t) => t.txType === 'sale_receipt' && t.sourceSaleId === editedSale.id), true);
  assert.equal(normalized.bankTransactions?.some((t) => t.txType === 'khata_receipt' && t.sourceKhataPaymentId === 'KP-5001'), true);
});

test('updateBankAccountInState and deleteBankAccountInState edit balances/names and promote default safely', () => {
  const accounts: BankAccount[] = [
    {
      id: 'BNK-EP',
      bankName: 'EasyPaisa',
      accountTitle: 'Ali Wallet',
      accountNumber: '0345-1111111',
      ifscOrIban: '',
      upiOrRaastId: '03451111111',
      openingBalance: 1000,
      currentBalance: 1500, // Includes +500 prior receipt
      isDefault: true,
    },
    {
      id: 'BNK-MZ',
      bankName: 'Meezan Bank',
      accountTitle: 'Pharmacy Account',
      accountNumber: 'PK11MEZN',
      ifscOrIban: 'MEZN',
      upiOrRaastId: 'PK11MEZN',
      openingBalance: 5000,
      currentBalance: 5000,
      isDefault: false,
    },
  ];
  const txs = [
    {
      id: 'BTX-1',
      bankAccountId: 'BNK-EP',
      bankName: 'EasyPaisa',
      date: '2026-12-12T10:00:00.000Z',
      txType: 'sale_receipt' as const,
      amount: 500,
      counterparty: 'Walk-in',
      referenceNo: 'INV-1',
      note: 'POS Sale',
    },
  ];

  // Edit opening balance (+250 delta) & rename wallet
  const edited = updateBankAccountInState({
    bankAccounts: accounts,
    bankTransactions: txs,
    bankAccountId: 'BNK-EP',
    updates: {
      bankName: 'EasyPaisa Business',
      accountTitle: 'Al Madina Wallet',
      accountNumber: '0345-2222222',
      ifscOrIban: '',
      upiOrRaastId: '03452222222',
      openingBalance: 1250,
    },
  });
  assert.equal(edited.updatedAccount?.bankName, 'EasyPaisa Business');
  assert.equal(edited.updatedAccount?.currentBalance, 1750); // 1500 + (1250 - 1000)
  assert.equal(edited.bankTransactions[0].bankName, 'EasyPaisa Business');

  // Delete default account -> next remaining account promoted to default
  const afterDel1 = deleteBankAccountInState({
    bankAccounts: edited.bankAccounts,
    bankAccountId: 'BNK-EP',
  });
  assert.equal(afterDel1.deletedAccount?.id, 'BNK-EP');
  assert.equal(afterDel1.bankAccounts.length, 1);
  assert.equal(afterDel1.bankAccounts[0].id, 'BNK-MZ');
  assert.equal(afterDel1.bankAccounts[0].isDefault, true);

  // Delete last remaining account -> clean empty list
  const afterDel2 = deleteBankAccountInState({
    bankAccounts: afterDel1.bankAccounts,
    bankAccountId: 'BNK-MZ',
  });
  assert.equal(afterDel2.bankAccounts.length, 0);
});

test('deleteBankTransactionInState and updateBankTransactionInState adjust account balances accurately', () => {
  const accounts: BankAccount[] = [
    {
      id: 'BNK-EP',
      bankName: 'EasyPaisa',
      accountTitle: 'Store Wallet',
      accountNumber: '0345-1111111',
      ifscOrIban: '',
      upiOrRaastId: '',
      openingBalance: 1000,
      currentBalance: 4600, // 1000 + 1800 (dep) + 1800 (khata)
      isDefault: true,
    },
    {
      id: 'BNK-MZ',
      bankName: 'Meezan Bank',
      accountTitle: 'Store Bank',
      accountNumber: 'PK11MEZN',
      ifscOrIban: '',
      upiOrRaastId: '',
      openingBalance: 2000,
      currentBalance: 2000,
      isDefault: false,
    },
  ];
  const txs = [
    {
      id: 'BTX-DUP',
      bankAccountId: 'BNK-EP',
      bankName: 'EasyPaisa',
      date: '2026-12-12T11:40:00.000Z',
      txType: 'deposit' as const,
      amount: 1800,
      counterparty: 'Cash Drawer',
      referenceNo: '',
      note: 'Duplicate deposit',
    },
    {
      id: 'BTX-KP',
      bankAccountId: 'BNK-EP',
      bankName: 'EasyPaisa',
      date: '2026-12-12T10:17:00.000Z',
      txType: 'khata_receipt' as const,
      amount: 1800,
      counterparty: 'Hashim Sahab',
      referenceNo: 'KP-1',
      note: 'Udhaar Recovery',
    },
  ];

  // Delete duplicate deposit -> EasyPaisa drops from 4600 to 2800
  const afterDelete = deleteBankTransactionInState({
    bankAccounts: accounts,
    bankTransactions: txs,
    txId: 'BTX-DUP',
  });
  assert.equal(afterDelete.deletedTx?.id, 'BTX-DUP');
  assert.equal(afterDelete.bankTransactions.length, 1);
  assert.equal(afterDelete.bankAccounts.find((b) => b.id === 'BNK-EP')?.currentBalance, 2800);

  // Edit remaining receipt -> move from EasyPaisa (+1800) to Meezan Bank as +1500
  const afterEdit = updateBankTransactionInState({
    bankAccounts: afterDelete.bankAccounts,
    bankTransactions: afterDelete.bankTransactions,
    txId: 'BTX-KP',
    updates: {
      bankAccountId: 'BNK-MZ',
      txType: 'khata_receipt',
      amount: 1500,
      counterparty: 'Hashim Sahab',
      note: 'Moved to Meezan Bank',
    },
  });
  assert.equal(afterEdit.updatedTx?.bankName, 'Meezan Bank');
  assert.equal(afterEdit.updatedTx?.amount, 1500);
  assert.equal(afterEdit.bankAccounts.find((b) => b.id === 'BNK-EP')?.currentBalance, 1000);
  assert.equal(afterEdit.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 3500);

  // Switch deposit/receipt to withdrawal -> reverses +1500 and applies -500 (net -2000 on Meezan)
  const afterTypeFlip = updateBankTransactionInState({
    bankAccounts: afterEdit.bankAccounts,
    bankTransactions: afterEdit.bankTransactions,
    txId: 'BTX-KP',
    updates: {
      bankAccountId: 'BNK-MZ',
      txType: 'withdrawal',
      amount: 500,
      counterparty: 'Cash Drawer',
      note: 'Bank withdrawal',
    },
  });
  assert.equal(afterTypeFlip.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 1500);

  // Delete withdrawal -> restores +500 back to 2000
  const afterDelWithdrawal = deleteBankTransactionInState({
    bankAccounts: afterTypeFlip.bankAccounts,
    bankTransactions: afterTypeFlip.bankTransactions,
    txId: 'BTX-KP',
  });
  assert.equal(afterDelWithdrawal.bankAccounts.find((b) => b.id === 'BNK-MZ')?.currentBalance, 2000);
  assert.equal(afterDelWithdrawal.bankTransactions.length, 0);
});



