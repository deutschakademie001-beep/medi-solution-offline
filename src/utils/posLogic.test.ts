import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendItemsToExistingBillInState,
  applyFifoKhataPayment,
  applyRestockToMedicine,
  buildBackupPayload,
  buildDigiKhataReminderText,
  buildPartyStatementLedger,
  buildWhatsAppShareUrl,
  calculateWeightedAverageCost,
  computeCartTotals,
  computeCashbookSummary,
  computeDiscPctFromAmount,
  computeKeepChangeAdjustment,
  computeLineDiscountAmount,
  computeRoundOff,
  computeSalesSummary,
  createKhataDirectBillInState,
  deleteKhataAccountFromState,
  deleteKhataEntryFromState,
  deleteKhataPaymentFromState,
  deleteSaleFromState,
  findAllSellableBatchesByBarcode,
  findMedicineByBarcode,
  formatMoney,
  generateInternalBarcode,
  generateNextInvoiceId,
  getDefaultStore,
  getExpiryStatus,
  getGroupedKhataAccounts,
  getNextKhataActivityTimestamp,
  getNextTopMedicineTimestamp,
  getSaleCheckoutPaidAmount,
  getSaleEffectiveBalanceStatus,
  getShiftStats,
  groupStatementRowsByDate,
  isBankOrDigitalMethod,
  isDateDueToday,
  isDateOverdue,
  normalizeBarcodeValue,
  normalizePakistaniPhoneForWhatsApp,
  normalizePosState,
  parseManualQtyDraft,
  recordDigiKhataEntry,
  renameKhataCustomerInState,
  resolveKhataKeyFromSale,
  round2,
  setKhataPartyDueDateInState,
  shouldChooseBatchOnScan,
  sortMedicines,
  sortMedicinesNewestFirst,
  stepCartQty,
  unvoidSaleInState,
  updateKhataDirectBillInState,
  updateSaleDiscountInState,
  upsertKhataPartyRecord,
  validateBackupJson,
  voidSaleInState,
} from './posLogic.ts';
import { buildKhataStatementPrintDoc, buildSalePrintDoc, buildSalesReportPrintDoc, getPaperSpec } from './pdfGenerator.ts';
import { computeBusinessDashboardMetrics, getDefaultVyaparSettings, normalizeVyaparSettings } from './vyaparLogic.ts';
import type { CashbookEntry, KhataEntry, KhataParty, KhataPayment, Medicine, Sale, ShiftInfo } from '../types/pos.ts';

test('round2 and formatMoney eliminate floating-point drift', () => {
  assert.equal(round2(4.5999999999999996), 4.6);
  assert.equal(formatMoney(197.47, 'PKR'), 'Rs. 197.47');
  assert.equal(formatMoney(-7.47, 'PKR'), '-Rs. 7.47');
  assert.equal(formatMoney(25.5, 'USD'), '$25.50');
});

test('computeCartTotals calculates item discounts, overall discount, GST, round-off, and profit accurately', () => {
  const totals = computeCartTotals({
    cart: [
      {
        medId: 'M1',
        name: 'Nexum 20mg cap',
        batch: 'B1',
        cost: 24.2,
        price: 28.21,
        qty: 7,
        discPct: 0,
        rx: false,
        maxStock: 50,
      },
    ],
    overallDiscValue: 7.47,
    overallDiscType: 'rs',
    gstRate: 0,
    roundOffMode: 'exact',
  });

  assert.equal(totals.grossSubtotal, 197.47);
  assert.equal(totals.totalDiscount, 7.47);
  assert.equal(totals.grandTotal, 190);
  assert.equal(totals.totalCost, 169.4);
  assert.equal(totals.netProfit, 20.6);
});

test('computeRoundOff supports round5, round10, keep, and exact modes', () => {
  assert.equal(computeRoundOff(192.4, 'exact'), 0);
  assert.equal(computeRoundOff(192.4, 'round5'), 2.6);
  assert.equal(computeRoundOff(192.4, 'round10'), 7.6);
  assert.equal(computeRoundOff(192.4, 'keep'), 0.6);
});

test('getExpiryStatus flags expired, near-expiry (<=60d), and safe batches', () => {
  const ref = new Date(2026, 11, 4); // Dec 4, 2026
  assert.equal(getExpiryStatus('2026-12-01', ref).status, 'expired');
  assert.equal(getExpiryStatus('2026-12-04', ref).status, 'expired');
  const near = getExpiryStatus('2027-01-15', ref);
  assert.equal(near.status, 'near');
  assert.equal(near.days, 42);
  assert.equal(getExpiryStatus('2027-12-03', ref).status, 'ok');
});

test('getGroupedKhataAccounts and applyFifoKhataPayment settle oldest bills first', () => {
  const sales: Sale[] = [
    {
      id: 'INV-2026-1001',
      date: '2026-12-01T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad',
      customerName: 'Ali Khan',
      customerPhone: '03001234567',
      doctorName: '',
      items: [],
      subtotal: 300,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 300,
      totalCost: 220,
      netProfit: 80,
      paymentMethod: 'Udhaar',
      amountPaid: 50,
      pendingBalance: 250,
      changeDue: 0,
      status: 'Partial',
    },
    {
      id: 'INV-2026-1002',
      date: '2026-12-02T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad',
      customerName: 'ali khan',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 200,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 200,
      totalCost: 150,
      netProfit: 50,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 200,
      changeDue: 0,
      status: 'Unpaid',
    },
    {
      id: 'INV-2026-1003',
      date: '2026-12-02T11:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad',
      customerName: 'Ali Khan',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 100,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 100,
      totalCost: 70,
      netProfit: 30,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 100,
      changeDue: 0,
      status: 'Voided',
    },
  ];

  const grouped = getGroupedKhataAccounts(sales);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].bills.length, 2); // voided excluded
  assert.equal(grouped[0].pendingBalance, 450);

  const settled = applyFifoKhataPayment({
    sales,
    khataPayments: [],
    customerKey: 'ali khan',
    amount: 300,
    method: 'Cash',
    note: 'Partial installment',
    shiftId: 'SH-1',
    nowIso: '2026-12-04T12:00:00.000Z',
  });

  assert.equal(settled.applied, 300);
  assert.equal(settled.sales[0].status, 'Paid');
  assert.equal(settled.sales[0].pendingBalance, 0);
  assert.equal(settled.sales[1].status, 'Partial');
  assert.equal(settled.sales[1].amountPaid, 50);
  assert.equal(settled.sales[1].pendingBalance, 150);
  assert.equal(settled.khataPayments.length, 1);
  assert.equal(settled.khataPayments[0].amount, 300);
});

test('getShiftStats and computeSalesSummary aggregate drawer math and payment modes accurately', () => {
  const shift: ShiftInfo = {
    id: 'SH-1',
    pharmacist: 'Asad ullah',
    shiftName: 'Morning',
    openingFloat: 5000,
    startedAt: '2026-12-04T06:00:00.000Z',
  };
  const sales: Sale[] = [
    {
      id: 'INV-2026-1010',
      date: '2026-12-04T09:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad ullah',
      customerName: 'Walk-in Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 500,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 500,
      totalCost: 400,
      netProfit: 100,
      paymentMethod: 'Cash',
      amountPaid: 500,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
    },
    {
      id: 'INV-2026-1011',
      date: '2026-12-04T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad ullah',
      customerName: 'Walk-in Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 300,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 300,
      totalCost: 240,
      netProfit: 60,
      paymentMethod: 'Wallet',
      amountPaid: 300,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
    },
  ];
  const khataPayments: KhataPayment[] = [
    {
      id: 'KP-1',
      date: '2026-12-04T11:00:00.000Z',
      shiftId: 'SH-1',
      customerKey: 'ali',
      customerName: 'Ali',
      amount: 150,
      method: 'Cash',
      note: '',
    },
  ];

  const stats = getShiftStats(shift, sales, khataPayments);
  assert.equal(stats.cashIn, 650);
  assert.equal(stats.digitalIn, 300);
  assert.equal(stats.expectedDrawer, 5650);
  // 500 Cash + 300 Wallet + 150 Udhaar recovery received in this shift = 950
  assert.equal(stats.totalSales, 950);
  assert.equal(stats.totalProfit, 160);

  const summary = computeSalesSummary(sales, khataPayments, 'all');
  assert.equal(summary.totalSales, 950);
  assert.equal(summary.cashSales, 500);
  assert.equal(summary.walletSales, 300);
  assert.equal(summary.khataRecoveries, 150);
  assert.equal(summary.marginPct, 20);
});

test('validateBackupJson normalizes floats and rejects invalid schemas', () => {
  const normalized = normalizePosState({
    medicines: [
      {
        id: 'M1',
        name: 'Twisto',
        generic: 'Candy',
        category: 'Other',
        pack: '1',
        batch: '',
        expiry: '2027-12-04',
        cost: 4.5999999999999996,
        price: 5,
        stock: 48,
        lowThreshold: 10,
        rx: false,
      },
    ],
    sales: [],
  });
  assert.equal(normalized.medicines[0].cost, 4.6);

  const payload = buildBackupPayload(normalized);
  const validated = validateBackupJson(JSON.stringify(payload));
  assert.equal(validated.app, 'MediSolutionPOS');
  assert.equal(validated.data.medicines[0].cost, 4.6);

  // Backward compatibility: legacy AlmadinaMedicalPOS .json backups still restore cleanly
  const legacyJson = JSON.stringify({
    app: 'AlmadinaMedicalPOS',
    version: '2.0',
    exportedAt: '2026-12-01T00:00:00.000Z',
    data: { medicines: normalized.medicines, sales: [] },
  });
  const legacyValidated = validateBackupJson(legacyJson);
  assert.equal(legacyValidated.data.medicines.length, 1);

  const defStore = getDefaultStore();
  assert.equal(defStore.name, 'My Medical Store');
  assert.equal(defStore.address, '');
  assert.equal(defStore.phone, '');

  assert.throws(() => validateBackupJson('{"app":"WrongApp"}'), /Invalid backup format/);
  assert.equal(generateNextInvoiceId([{ id: 'INV-2026-1070' } as Sale], new Date('2026-12-04')), 'INV-2026-1071');
});

test('computeCartTotals treats Injection / Service Fee as 100% net profit with zero purchase cost', () => {
  const base = computeCartTotals({
    cart: [
      {
        medId: 'M1',
        name: 'Syringe 5cc',
        batch: 'B1',
        cost: 12,
        price: 20,
        qty: 2,
        discPct: 0,
        rx: false,
        maxStock: 100,
      },
    ],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    serviceFee: 0,
    gstRate: 0,
    roundOffMode: 'exact',
  });

  const withInjection = computeCartTotals({
    cart: [
      {
        medId: 'M1',
        name: 'Syringe 5cc',
        batch: 'B1',
        cost: 12,
        price: 20,
        qty: 2,
        discPct: 0,
        rx: false,
        maxStock: 100,
      },
    ],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    serviceFee: 50,
    gstRate: 0,
    roundOffMode: 'exact',
  });

  assert.equal(base.grandTotal, 40);
  assert.equal(base.totalCost, 24);
  assert.equal(base.netProfit, 16);

  assert.equal(withInjection.serviceFee, 50);
  assert.equal(withInjection.grandTotal, 90);
  assert.equal(withInjection.totalCost, 24);
  assert.equal(withInjection.netProfit, 66);
});

test('normalizePosState preserves serviceFee metadata and defaults to Single Shift mode', () => {
  const normalized = normalizePosState({
    sales: [
      {
        id: 'INV-2026-1099',
        date: '2026-12-05T10:00:00.000Z',
        shiftId: 'SH-1',
        pharmacist: 'Asad ullah',
        customerName: 'Walk-in Customer',
        customerPhone: '',
        doctorName: '',
        items: [],
        subtotal: 40,
        totalDiscount: 0,
        serviceFee: 50,
        serviceFeeNote: 'IM Injection',
        gstRate: 0,
        gstAmount: 0,
        roundOff: 0,
        grandTotal: 90,
        totalCost: 24,
        netProfit: 66,
        paymentMethod: 'Cash',
        amountPaid: 90,
        pendingBalance: 0,
        changeDue: 0,
        status: 'Paid',
      },
    ],
  });

  assert.equal(normalized.shift.shiftName, 'Single Shift');
  assert.equal(normalized.sales[0].serviceFee, 50);
  assert.equal(normalized.sales[0].serviceFeeNote, 'IM Injection');
});

test('computeCartTotals and normalizePosState handle Delivery Charges accurately', () => {
  const withDelivery = computeCartTotals({
    cart: [
      {
        medId: 'M1',
        name: 'Panadol Tab',
        batch: 'B2',
        cost: 20,
        price: 30,
        qty: 3,
        discPct: 0,
        rx: false,
        maxStock: 50,
      },
    ],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    serviceFee: 50,
    deliveryFee: 150,
    gstRate: 0,
    roundOffMode: 'exact',
  });

  assert.equal(withDelivery.grossSubtotal, 90);
  assert.equal(withDelivery.serviceFee, 50);
  assert.equal(withDelivery.deliveryFee, 150);
  assert.equal(withDelivery.preRoundTotal, 290);
  assert.equal(withDelivery.grandTotal, 290);
  assert.equal(withDelivery.totalCost, 60);
  assert.equal(withDelivery.netProfit, 230);

  // Negative deliveryFee is safely clamped to 0
  const clamped = computeCartTotals({
    cart: [],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    deliveryFee: -25,
    gstRate: 0,
    roundOffMode: 'exact',
  });
  assert.equal(clamped.deliveryFee, 0);
  assert.equal(clamped.grandTotal, 0);

  const normalized = normalizePosState({
    sales: [
      {
        id: 'INV-2026-1100',
        date: '2026-12-05T10:30:00.000Z',
        shiftId: 'SH-1',
        pharmacist: 'Asad ullah',
        customerName: 'Usman',
        customerPhone: '03001112233',
        doctorName: '',
        items: [],
        subtotal: 90,
        totalDiscount: 0,
        serviceFee: 50,
        serviceFeeNote: 'Injection',
        deliveryFee: 150,
        gstRate: 0,
        gstAmount: 0,
        roundOff: 0,
        grandTotal: 290,
        totalCost: 60,
        netProfit: 230,
        paymentMethod: 'Cash',
        amountPaid: 290,
        pendingBalance: 0,
        changeDue: 0,
        status: 'Paid',
      },
    ],
    heldBills: [
      {
        id: 'HOLD-1',
        heldAt: '2026-12-05T10:25:00.000Z',
        customerName: 'Usman',
        customerPhone: '',
        doctorName: '',
        items: [],
        overallDiscValue: 0,
        overallDiscType: 'rs',
        deliveryFee: 100,
        gstRate: 0,
        roundOffMode: 'exact',
      },
    ],
  });

  assert.equal(normalized.sales[0].deliveryFee, 150);
  assert.equal(normalized.heldBills[0].deliveryFee, 100);
});

test('validateBackupJson restores store details from data.store, top-level store, and direct state JSON files', () => {
  const topLevelStoreJson = JSON.stringify({
    app: 'MediSolutionPOS',
    version: '2.0',
    store: {
      name: 'Almadina Medical Store',
      tagline: '24/7 Pharmacy',
      address: 'Main Bazaar, Quetta',
      phone: '0300-9998877',
      license: 'DL-786',
      ntn: 'NTN-1122',
    },
    data: {
      medicines: [],
      sales: [],
    },
  });
  const parsedTopLevel = validateBackupJson(topLevelStoreJson);
  assert.equal(parsedTopLevel.data.store.name, 'Almadina Medical Store');
  assert.equal(parsedTopLevel.data.store.tagline, '24/7 Pharmacy');
  assert.equal(parsedTopLevel.data.store.address, 'Main Bazaar, Quetta');
  assert.equal(parsedTopLevel.data.store.phone, '0300-9998877');
  assert.equal(parsedTopLevel.data.store.license, 'DL-786');
  assert.equal(parsedTopLevel.data.store.ntn, 'NTN-1122');

  const directStateJson = JSON.stringify({
    storeDetails: {
      storeName: 'Khilji Medical Store',
      phoneNumber: '0321-5556677',
      drugLicense: 'LIC-2026',
    },
    medicines: [],
    sales: [],
  });
  const parsedDirect = validateBackupJson(directStateJson);
  assert.equal(parsedDirect.data.store.name, 'Khilji Medical Store');
  assert.equal(parsedDirect.data.store.phone, '0321-5556677');
  assert.equal(parsedDirect.data.store.license, 'LIC-2026');
});

test('parseManualQtyDraft allows clearing digits to empty string and typing new quantities while clamping to maxStock', () => {
  // User deletes "2" or "3" with Backspace -> empty draft is preserved without forcing "2" back
  const cleared = parseManualQtyDraft('', 50);
  assert.equal(cleared.draft, '');
  assert.equal(cleared.numericQty, null);

  // User types "5" -> draft is "5" and numericQty is 5
  const typed = parseManualQtyDraft('5', 50);
  assert.equal(typed.draft, '5');
  assert.equal(typed.numericQty, 5);

  // User types "120" when maxStock is 45 -> clamped to 45
  const clamped = parseManualQtyDraft('120', 45);
  assert.equal(clamped.draft, '45');
  assert.equal(clamped.numericQty, 45);

  // Stepper + and - buttons increment and decrement cleanly
  assert.equal(stepCartQty(1, 1, 50), 2);
  assert.equal(stepCartQty(2, 1, 50), 3);
  assert.equal(stepCartQty(3, -1, 50), 2);
  assert.equal(stepCartQty(1, -1, 50), 1);
  assert.equal(stepCartQty(50, 1, 50), 50);
});

test('sortMedicinesNewestFirst and normalizePosState place newly added medicines at the top of inventory', () => {
  const rawMeds = [
    { id: 'M-101', name: 'Older Item 1', price: 10, stock: 20 },
    { id: 'M-102', name: 'Older Item 2', price: 20, stock: 30 },
    { id: 'MED-1765010000000', name: 'Added Earlier Today', price: 50, stock: 15 },
    { id: 'MED-1765020000000', name: 'Last Added Medicine', price: 120, stock: 40 },
  ];

  const sorted = sortMedicinesNewestFirst(rawMeds);
  assert.equal(sorted[0].name, 'Last Added Medicine');
  assert.equal(sorted[1].name, 'Added Earlier Today');
  assert.equal(sorted[2].name, 'Older Item 1');
  assert.equal(sorted[3].name, 'Older Item 2');

  const normalized = normalizePosState({ medicines: rawMeds, sales: [] });
  assert.equal(normalized.medicines[0].name, 'Last Added Medicine');
  assert.equal(normalized.medicines[1].name, 'Added Earlier Today');
});

test('sortMedicines supports Latest (newest), Oldest (oldest), A to Z (az), and Z to A (za) orders', () => {
  const sampleMeds = [
    { id: 'MED-1765010000000', name: 'Panadol 500mg', createdAt: 1765010000000 },
    { id: 'MED-1765030000000', name: 'Calamox 1g', createdAt: 1765030000000 },
    { id: 'MED-1765020000000', name: 'Amfast 250mg', createdAt: 1765020000000 },
    { id: 'MED-1765000000000', name: 'Zyrtec 10mg', createdAt: 1765000000000 },
  ];

  const newest = sortMedicines(sampleMeds, 'newest');
  assert.deepEqual(
    newest.map((m) => m.name),
    ['Calamox 1g', 'Amfast 250mg', 'Panadol 500mg', 'Zyrtec 10mg']
  );

  const oldest = sortMedicines(sampleMeds, 'oldest');
  assert.deepEqual(
    oldest.map((m) => m.name),
    ['Zyrtec 10mg', 'Panadol 500mg', 'Amfast 250mg', 'Calamox 1g']
  );

  const az = sortMedicines(sampleMeds, 'az');
  assert.deepEqual(
    az.map((m) => m.name),
    ['Amfast 250mg', 'Calamox 1g', 'Panadol 500mg', 'Zyrtec 10mg']
  );

  const za = sortMedicines(sampleMeds, 'za');
  assert.deepEqual(
    za.map((m) => m.name),
    ['Zyrtec 10mg', 'Panadol 500mg', 'Calamox 1g', 'Amfast 250mg']
  );
});

test('getGroupedKhataAccounts includes Udhaar, named customer bills, and khataPayments, and renameKhataCustomerInState updates customer names', () => {
  const sales: Sale[] = [
    {
      id: 'INV-2026-1091',
      date: '2026-12-06T09:16:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad ullah',
      customerName: 'Walk-in Udhaar (INV-2026-1091)',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 40,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 40,
      totalCost: 26,
      netProfit: 14,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 40,
      changeDue: 0,
      status: 'Unpaid',
    },
    {
      id: 'INV-2026-1024',
      date: '2026-12-03T18:54:12.350Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad ullah',
      customerName: 'Umair bhai 158',
      customerPhone: '0300-1112223',
      doctorName: '',
      items: [],
      subtotal: 1200,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 1200,
      totalCost: 900,
      netProfit: 300,
      paymentMethod: 'Wallet',
      amountPaid: 1200,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
    },
    {
      id: 'INV-2026-1001',
      date: '2026-12-03T14:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Asad ullah',
      customerName: 'Walk-in Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 100,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 100,
      totalCost: 80,
      netProfit: 20,
      paymentMethod: 'Cash',
      amountPaid: 100,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
    },
  ];

  const khataPayments: KhataPayment[] = [
    {
      id: 'KP-1',
      date: '2026-12-04T09:10:18.606Z',
      shiftId: 'SH-1',
      customerKey: 'umair bhai 158',
      customerName: 'Umair bhai 158',
      amount: 1200,
      method: 'Cash',
      note: '',
    },
  ];

  const accounts = getGroupedKhataAccounts(sales, khataPayments);
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].displayName, 'Walk-in Udhaar (INV-2026-1091)');
  assert.equal(accounts[1].displayName, 'Umair bhai 158');

  const renamed = renameKhataCustomerInState({
    sales,
    khataPayments,
    oldKey: 'walk-in udhaar (inv-2026-1091)',
    newName: 'Kashif Bhai',
    newPhone: '0321-9998887',
  });

  const afterAccounts = getGroupedKhataAccounts(renamed.sales, renamed.khataPayments);
  assert.equal(afterAccounts[0].displayName, 'Kashif Bhai');
  assert.equal(afterAccounts[0].phone, '0321-9998887');
});

test('barcode helpers normalize, prioritize sellable stock on lookup, generate unique codes, and preserve barcode in state', () => {
  assert.equal(normalizeBarcodeValue('  8964001234567\r\n '), '8964001234567');
  assert.equal(normalizeBarcodeValue('   '), '');

  const meds: Medicine[] = [
    {
      id: 'MED-1',
      name: 'Panadol 500mg (Empty Batch)',
      generic: 'Paracetamol',
      category: 'Analgesic',
      pack: '10',
      batch: 'B-OLD',
      expiry: '2028-12-01',
      cost: 20,
      price: 30,
      stock: 0,
      lowThreshold: 5,
      rx: false,
      barcode: '8964001234567',
    },
    {
      id: 'MED-2',
      name: 'Panadol 500mg (Fresh Batch)',
      generic: 'Paracetamol',
      category: 'Analgesic',
      pack: '10',
      batch: 'B-NEW',
      expiry: '2028-12-01',
      cost: 20,
      price: 30,
      stock: 40,
      lowThreshold: 5,
      rx: false,
      barcode: '8964001234567',
    },
    {
      id: 'MED-3',
      name: 'Augmentin 625mg',
      generic: 'Co-Amoxiclav',
      category: 'Antibiotic',
      pack: '6',
      batch: 'AUG-1',
      expiry: '2028-06-01',
      cost: 200,
      price: 250,
      stock: 15,
      lowThreshold: 5,
      rx: true,
      barcode: 'MED-ABC-99',
    },
  ];

  const foundPanadol = findMedicineByBarcode(meds, ' 8964001234567 ');
  assert.equal(foundPanadol?.id, 'MED-2');

  const foundAugmentin = findMedicineByBarcode(meds, 'med-abc-99');
  assert.equal(foundAugmentin?.id, 'MED-3');
  assert.equal(findMedicineByBarcode(meds, '0000000'), null);

  const generated = generateInternalBarcode(meds, 1765000000123);
  assert.match(generated, /^88\d{10}$/);
  assert.notEqual(generated, '8964001234567');

  const normalized = normalizePosState({ medicines: meds, sales: [] });
  const restoredAug = normalized.medicines.find((m) => m.id === 'MED-3');
  assert.equal(restoredAug?.barcode, 'MED-ABC-99');
});

test('applyRestockToMedicine supports separate new-rate batch and weighted-avg rate update', () => {
  const oldMed: Medicine = {
    id: 'MED-1765000000000',
    name: 'Panadol 500mg',
    generic: 'Paracetamol',
    category: 'Analgesic / Antipyretic',
    pack: '10',
    batch: 'B-OLD',
    expiry: '2026-10-01',
    cost: 3.0,
    price: 3.5,
    stock: 20,
    lowThreshold: 10,
    rx: false,
    barcode: '8964001234567',
    createdAt: 1765000000000,
  };

  // Strategy 1: Separate new batch when rate changed (keeps old 20 units at Rs. 3.50 untouched)
  const newBatchOutcome = applyRestockToMedicine({
    existing: oldMed,
    addedQty: 50,
    newCost: 4.0,
    newPrice: 4.8,
    newBatch: 'B-NEW',
    newExpiry: '2028-03-01',
    strategy: 'new_batch',
    nowMs: 1765100000000,
  });
  assert.equal(newBatchOutcome.updatedExisting, null);
  assert.ok(newBatchOutcome.createdBatch);
  assert.equal(newBatchOutcome.createdBatch.id, 'MED-1765100000000');
  assert.equal(newBatchOutcome.createdBatch.stock, 50);
  assert.equal(newBatchOutcome.createdBatch.cost, 4.0);
  assert.equal(newBatchOutcome.createdBatch.price, 4.8);
  assert.equal(newBatchOutcome.createdBatch.batch, 'B-NEW');
  assert.equal(newBatchOutcome.createdBatch.barcode, '8964001234567');
  assert.equal(oldMed.stock, 20);
  assert.equal(oldMed.price, 3.5);

  // Strategy 2: Update existing stock with Weighted Average Cost
  assert.equal(calculateWeightedAverageCost(20, 3.0, 50, 4.4), 4.0);
  const weightedOutcome = applyRestockToMedicine({
    existing: oldMed,
    addedQty: 50,
    newCost: 4.4,
    newPrice: 5.0,
    newBatch: 'B-REV',
    newExpiry: '2028-05-01',
    strategy: 'update_rate',
    costMode: 'weighted_avg',
  });
  assert.equal(weightedOutcome.createdBatch, null);
  assert.ok(weightedOutcome.updatedExisting);
  assert.equal(weightedOutcome.updatedExisting.stock, 70);
  assert.equal(weightedOutcome.updatedExisting.cost, 4.0);
  assert.equal(weightedOutcome.updatedExisting.price, 5.0);
  assert.equal(weightedOutcome.updatedExisting.batch, 'B-REV');

  // Strategy 3: Direct new cost & retail rate override when restocking zero-stock medicine
  const emptyOldMed: Medicine = { ...oldMed, stock: 0 };
  assert.equal(calculateWeightedAverageCost(0, 3.0, 30, 4.5), 4.5);
  const directOutcome = applyRestockToMedicine({
    existing: emptyOldMed,
    addedQty: 30,
    newCost: 4.5,
    newPrice: 5.2,
    strategy: 'update_rate',
    costMode: 'new_cost',
  });
  assert.equal(directOutcome.updatedExisting?.stock, 30);
  assert.equal(directOutcome.updatedExisting?.cost, 4.5);
  assert.equal(directOutcome.updatedExisting?.price, 5.2);
});

test('findAllSellableBatchesByBarcode orders FEFO first and flags multi-rate batch selection', () => {
  const newRateBatch: Medicine = {
    id: 'MED-NEW',
    name: 'Panadol 500mg',
    generic: 'Paracetamol',
    category: 'Analgesic',
    pack: '10',
    batch: 'B2',
    expiry: '2029-01-01',
    cost: 4.0,
    price: 4.8,
    stock: 50,
    lowThreshold: 10,
    rx: false,
    barcode: '8964001234567',
    createdAt: 1765200000000,
  };
  const oldRateBatch: Medicine = {
    ...newRateBatch,
    id: 'MED-OLD',
    batch: 'B1',
    expiry: '2027-08-01',
    cost: 3.0,
    price: 3.5,
    stock: 15,
    createdAt: 1765000000000,
  };
  const expiredBatch: Medicine = {
    ...newRateBatch,
    id: 'MED-EXP',
    batch: 'B0',
    expiry: '2020-01-01',
    stock: 10,
  };

  const sellable = findAllSellableBatchesByBarcode(
    [newRateBatch, expiredBatch, oldRateBatch],
    '8964001234567'
  );
  assert.equal(sellable.length, 2);
  assert.equal(sellable[0].id, 'MED-OLD');
  assert.equal(sellable[1].id, 'MED-NEW');
  assert.equal(shouldChooseBatchOnScan(sellable), true);
  assert.equal(shouldChooseBatchOnScan([oldRateBatch]), false);
});

test('getNextTopMedicineTimestamp and sortMedicinesNewestFirst keep newly added/restocked medicines at the very top even with clock skew', () => {
  const existing = [
    { id: 'M-1', name: 'Legacy Batch Item', createdAt: 1796675000000 },
    { id: 'MED-1796674000000', name: 'Earlier Item', createdAt: 1796674000000 },
  ];

  const behindClockNow = 1796674940000;
  const topTs = getNextTopMedicineTimestamp(existing, behindClockNow);
  assert.ok(topTs >= 1796675005000, 'topTs must be strictly > max existing timestamp + 5000ms');

  const newlyAdded = {
    id: `MED-${topTs}`,
    name: 'Brand New Medicine',
    createdAt: topTs,
  };

  const snapshotOrder = [...existing, newlyAdded];
  const sorted = sortMedicinesNewestFirst(snapshotOrder);
  assert.equal(sorted[0].name, 'Brand New Medicine');

  const afterSnapshot = [
    ...existing,
    { ...newlyAdded, createdAt: behindClockNow },
  ];
  const sortedAfterSnapshot = sortMedicinesNewestFirst(afterSnapshot);
  assert.equal(sortedAfterSnapshot[0].name, 'Brand New Medicine');

  const normalized = normalizePosState({ medicines: afterSnapshot });
  assert.equal(normalized.medicines[0].name, 'Brand New Medicine');
  assert.equal(normalized.medicines[0].createdAt, topTs);

  // Restock (update_rate) on an older medicine with legacy ID and older Firestore createdAt Timestamp
  // must remain on top when createdAtMs is persisted
  const restockTopTs = getNextTopMedicineTimestamp(normalized.medicines, topTs + 10000);
  const reloadedFromFirestore = [
    ...normalized.medicines,
    {
      id: 'MED-1700000000000',
      name: 'Restocked Legacy Medicine',
      createdAt: { seconds: 1700000000, nanoseconds: 0 },
      createdAtMs: restockTopTs,
    },
  ];
  const afterRestockLoad = normalizePosState({ medicines: reloadedFromFirestore });
  assert.equal(afterRestockLoad.medicines[0].name, 'Restocked Legacy Medicine');
  assert.equal(afterRestockLoad.medicines[0].createdAt, restockTopTs);
});

test('getGroupedKhataAccounts places most recently updated account on top, excludes cash change from Paid, sorts bills newest-first, and sums orphan payments', () => {
  const sales: Sale[] = [
    {
      id: 'INV-1001',
      date: '2026-12-01T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Ali',
      customerName: 'Older Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 500,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 500,
      totalCost: 350,
      netProfit: 150,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 500,
      changeDue: 0,
      status: 'Unpaid',
    },
    {
      id: 'INV-1002',
      date: '2026-12-02T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Ali',
      customerName: 'Older Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 300,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 300,
      totalCost: 200,
      netProfit: 100,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 300,
      changeDue: 0,
      status: 'Unpaid',
    },
    {
      id: 'INV-1003',
      date: '2026-12-05T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Ali',
      customerName: 'Cash Change Customer',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 450,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 450,
      totalCost: 300,
      netProfit: 150,
      paymentMethod: 'Cash',
      amountPaid: 5000,
      pendingBalance: 0,
      changeDue: 4550,
      status: 'Paid',
    },
  ];

  const orphanPayments: KhataPayment[] = [
    {
      id: 'KP-O1',
      date: '2026-12-03T10:00:00.000Z',
      shiftId: 'SH-1',
      customerKey: 'archive customer',
      customerName: 'Archive Customer',
      amount: 200,
      method: 'Cash',
      note: '',
    },
    {
      id: 'KP-O2',
      date: '2026-12-04T10:00:00.000Z',
      shiftId: 'SH-1',
      customerKey: 'archive customer',
      customerName: 'Archive Customer',
      amount: 350,
      method: 'Cash',
      note: '',
    },
  ];

  const initialAccounts = getGroupedKhataAccounts(sales, orphanPayments);
  assert.equal(initialAccounts[0].displayName, 'Cash Change Customer');
  assert.equal(initialAccounts[0].totalBilled, 450);
  assert.equal(initialAccounts[0].totalPaidOnBills, 450);
  assert.equal(initialAccounts[0].pendingBalance, 0);

  const olderAcc = initialAccounts.find((a) => a.key === 'older customer');
  assert.ok(olderAcc);
  assert.equal(olderAcc.bills[0].id, 'INV-1002');
  assert.equal(olderAcc.bills[1].id, 'INV-1001');

  const orphanAcc = initialAccounts.find((a) => a.key === 'archive customer');
  assert.ok(orphanAcc);
  assert.equal(orphanAcc.totalBilled, 550);
  assert.equal(orphanAcc.totalPaidOnBills, 550);

  // When Older Customer makes a payment or gets updated via recentActivityMap, it jumps to top (index 0)
  const paidResult = applyFifoKhataPayment({
    sales,
    khataPayments: orphanPayments,
    customerKey: '  OLDER CUSTOMER ',
    amount: 800,
    method: 'Cash',
    note: 'Settled',
    shiftId: 'SH-1',
    nowIso: '2026-12-06T12:00:00.000Z',
  });
  const bumpTs = getNextKhataActivityTimestamp(initialAccounts);
  const afterPayAccounts = getGroupedKhataAccounts(
    paidResult.sales,
    paidResult.khataPayments,
    { 'older customer': bumpTs }
  );
  assert.equal(afterPayAccounts[0].key, 'older customer');
  assert.equal(afterPayAccounts[0].pendingBalance, 0);

  // resolveKhataKeyFromSale handles generic walk-in names consistently
  assert.equal(
    resolveKhataKeyFromSale({ id: 'INV-99', customerName: 'Walk-in Customer' }),
    'walk-in udhaar (inv-99)'
  );
  assert.equal(
    resolveKhataKeyFromSale({ id: 'INV-100', customerName: '  Tariq Mahmood ' }),
    'tariq mahmood'
  );
});

test('applyFifoKhataPayment generates collision-free KP ids on rapid payments and settles exact balances', () => {
  const sales: Sale[] = [
    {
      id: 'INV-A',
      date: '2026-12-01T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Ali',
      customerName: 'Bilal Pharma',
      customerPhone: '',
      doctorName: '',
      items: [],
      subtotal: 100.34,
      totalDiscount: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 100.34,
      totalCost: 80,
      netProfit: 20.34,
      paymentMethod: 'Udhaar',
      amountPaid: 0,
      pendingBalance: 100.34,
      changeDue: 0,
      status: 'Unpaid',
    },
  ];
  const r1 = applyFifoKhataPayment({
    sales,
    khataPayments: [],
    customerKey: 'bilal pharma',
    amount: 40.34,
    method: 'Cash',
    note: '1st',
    shiftId: 'SH-1',
  });
  const r2 = applyFifoKhataPayment({
    sales: r1.sales,
    khataPayments: r1.khataPayments,
    customerKey: 'bilal pharma',
    amount: 60,
    method: 'Cash',
    note: '2nd',
    shiftId: 'SH-1',
  });
  assert.notEqual(r2.khataPayments[0].id, r2.khataPayments[1].id);
  const acc = getGroupedKhataAccounts(r2.sales, r2.khataPayments).find(
    (a) => a.key === 'bilal pharma'
  );
  assert.equal(acc?.pendingBalance, 0);
  assert.equal(r2.sales[0].status, 'Paid');
});

test('DigiKhata directory supports Customers & Suppliers, manual You Gave/Got entries, FIFO + excess settlement, and running statement balance', () => {
  const { khataParties: p1, party: cust } = upsertKhataPartyRecord({
    khataParties: [],
    displayName: 'Haji Aslam',
    phone: '0300-1234567',
    partyType: 'customer',
    dueDate: '2026-12-01',
    address: 'Main Bazaar',
    notes: 'Regular',
    nowMs: 1765000000000,
  });

  const { khataParties: p2, party: sup } = upsertKhataPartyRecord({
    khataParties: p1,
    displayName: 'Makkah Distributors',
    phone: '0321-7654321',
    partyType: 'supplier',
    dueDate: '2026-12-20',
    nowMs: 1765000010000,
  });

  assert.equal(cust.key, 'haji aslam');
  assert.equal(sup.key, 'sup:makkah distributors');

  // POS sale of Rs. 400 on Udhaar for Haji Aslam
  const sale: Sale = {
    id: 'INV-2026-2001',
    date: '2026-12-05T10:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Ali',
    customerName: 'Haji Aslam',
    customerPhone: '0300-1234567',
    doctorName: '',
    items: [],
    subtotal: 400,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 400,
    totalCost: 300,
    netProfit: 100,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 400,
    changeDue: 0,
    status: 'Unpaid',
  };

  // Manual You Gave Rs. 600 to Haji Aslam (total owed becomes 1000)
  const gaveRes = recordDigiKhataEntry({
    sales: [sale],
    khataPayments: [],
    khataParties: p2,
    khataEntries: [],
    partyKey: cust.key,
    partyName: cust.displayName,
    partyType: 'customer',
    entryType: 'gave',
    amount: 600,
    method: 'Cash',
    note: 'Cash loan',
    shiftId: 'SH-1',
    nowIso: '2026-12-06T10:00:00.000Z',
  });

  // Customer pays Rs. 750 -> settles Rs. 400 POS bill via FIFO + creates Rs. 350 manual Got entry
  const gotRes = recordDigiKhataEntry({
    sales: gaveRes.sales,
    khataPayments: gaveRes.khataPayments,
    khataParties: gaveRes.khataParties,
    khataEntries: gaveRes.khataEntries,
    partyKey: cust.key,
    partyName: cust.displayName,
    partyType: 'customer',
    entryType: 'got',
    amount: 750,
    method: 'Cash',
    note: 'Partial recovery',
    shiftId: 'SH-1',
    settlePosBillsFifo: true,
    nowIso: '2026-12-07T10:00:00.000Z',
  });

  assert.equal(gotRes.fifoSettledAmount, 400);
  assert.equal(gotRes.sales[0].status, 'Paid');
  assert.equal(gotRes.createdEntry?.amount, 350);

  // Supplier: Got stock Rs. 5000 (payable), then Paid Supplier Rs. 2000 -> Rs. 3000 payable remains
  const supStock = recordDigiKhataEntry({
    sales: gotRes.sales,
    khataPayments: gotRes.khataPayments,
    khataParties: gotRes.khataParties,
    khataEntries: gotRes.khataEntries,
    partyKey: sup.key,
    partyName: sup.displayName,
    partyType: 'supplier',
    entryType: 'got',
    amount: 5000,
    method: 'Adjustment',
    note: 'Monthly stock invoice',
    shiftId: 'SH-1',
    nowIso: '2026-12-07T11:00:00.000Z',
  });

  const supPaid = recordDigiKhataEntry({
    sales: supStock.sales,
    khataPayments: supStock.khataPayments,
    khataParties: supStock.khataParties,
    khataEntries: supStock.khataEntries,
    partyKey: sup.key,
    partyName: sup.displayName,
    partyType: 'supplier',
    entryType: 'gave',
    amount: 2000,
    method: 'Cash',
    note: 'First installment',
    shiftId: 'SH-1',
    nowIso: '2026-12-07T12:00:00.000Z',
  });

  const accounts = getGroupedKhataAccounts(
    supPaid.sales,
    supPaid.khataPayments,
    undefined,
    supPaid.khataParties,
    supPaid.khataEntries
  );

  const hajiAcc = accounts.find((a) => a.key === 'haji aslam')!;
  assert.equal(hajiAcc.pendingBalance, 250);
  assert.equal(hajiAcc.payableBalance, 0);

  const makkahAcc = accounts.find((a) => a.key === 'sup:makkah distributors')!;
  assert.equal(makkahAcc.pendingBalance, 0);
  assert.equal(makkahAcc.payableBalance, 3000);

  // Running statement ledger balances check
  const hajiLedger = buildPartyStatementLedger(hajiAcc, supPaid.khataPayments, 'oldest');
  assert.equal(hajiLedger.length, 4);
  assert.equal(hajiLedger[0].runningBalance, 400);
  assert.equal(hajiLedger[1].runningBalance, 1000);
  assert.equal(hajiLedger[2].runningBalance, 600);
  assert.equal(hajiLedger[3].runningBalance, 250);
});

test('WhatsApp normalization, due-date status checks, Cashbook summary, and normalizePosState preserve DigiKhata collections', () => {
  assert.equal(normalizePakistaniPhoneForWhatsApp('0300-1234567'), '923001234567');
  assert.equal(normalizePakistaniPhoneForWhatsApp('+92 321 9876543'), '923219876543');
  assert.equal(normalizePakistaniPhoneForWhatsApp('333-1112233'), '923331112233');

  const refDate = new Date('2026-12-08T12:00:00');
  assert.equal(isDateOverdue('2026-12-07', refDate), true);
  assert.equal(isDateOverdue('2026-12-08', refDate), false);
  assert.equal(isDateDueToday('2026-12-08', refDate), true);

  const cashbookEntries: CashbookEntry[] = [
    {
      id: 'CB-1',
      date: '2026-12-08T09:00:00',
      shiftId: 'SH-1',
      entryType: 'in',
      amount: 5000,
      category: 'Opening Cash',
      method: 'Cash',
      note: 'Morning drawer',
    },
    {
      id: 'CB-2',
      date: '2026-12-08T11:00:00',
      shiftId: 'SH-1',
      entryType: 'out',
      amount: 1200,
      category: 'Utility Bill',
      method: 'Cash',
      note: 'Internet',
    },
  ];
  const khataEntries: KhataEntry[] = [
    {
      id: 'KE-1',
      date: '2026-12-08T10:30:00',
      shiftId: 'SH-1',
      partyKey: 'ali',
      partyName: 'Ali',
      partyType: 'customer',
      entryType: 'got',
      amount: 800,
      method: 'Cash',
      note: 'Recovery',
    },
  ];
  const summary = computeCashbookSummary({
    sales: [],
    khataPayments: [],
    khataEntries,
    cashbookEntries,
    period: 'daily',
    includeAutoPosCash: true,
    refDate,
  });
  assert.equal(summary.todayIn, 5800);
  assert.equal(summary.todayOut, 1200);
  assert.equal(summary.totalCashInHand, 4600);

  const msg = buildDigiKhataReminderText({
    account: {
      key: 'ali',
      partyType: 'customer',
      displayName: 'Ali',
      phone: '03001234567',
      dueDate: '2026-12-08',
      bills: [],
      manualEntries: [],
      totalBilled: 1000,
      totalPaidOnBills: 200,
      pendingBalance: 800,
      payableBalance: 0,
      netBalance: 800,
      lastActivityAt: 1,
    },
    store: { ...getDefaultStore(), name: 'Al-Madina Pharmacy', phone: '03009998877' },
    currency: 'PKR',
  });
  const waUrl = buildWhatsAppShareUrl('0300-1234567', msg);
  assert.ok(waUrl.startsWith('https://wa.me/923001234567?text='));

  const normalized = normalizePosState({
    medicines: [],
    sales: [],
    khataParties: [
      { id: 'PARTY-1', key: 'sup:abc', displayName: 'ABC Pharma', phone: '0300', partyType: 'supplier' } satisfies KhataParty,
    ],
    khataEntries,
    cashbookEntries,
  });
  assert.equal(normalized.khataParties?.length, 1);
  assert.equal(normalized.khataEntries?.length, 1);
  assert.equal(normalized.cashbookEntries?.length, 2);
});

test('computeKeepChangeAdjustment keeps positive cash change as 100% profit and zeroes change due', () => {
  const cart = [
    {
      medId: 'M-1',
      name: 'Panadol 500mg',
      batch: 'B1',
      cost: 100,
      price: 137,
      qty: 1,
      discPct: 0,
      rx: false,
      maxStock: 20,
    },
  ];

  const adj = computeKeepChangeAdjustment({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 150,
  });

  assert.equal(adj.applied, true);
  assert.equal(adj.direction, 'keep_change');
  assert.equal(adj.delta, 13);
  assert.equal(adj.nextServiceFee, 13);
  assert.equal(adj.nextServiceFeeNote, 'Keep Change');
  assert.equal(adj.nextRoundOffMode, 'exact');
  assert.equal(adj.targetTotal, 150);

  const afterTotals = computeCartTotals({
    cart,
    overallDiscValue: adj.nextOverallDiscValue,
    overallDiscType: adj.nextOverallDiscType,
    gstRate: 0,
    serviceFee: adj.nextServiceFee,
    deliveryFee: 0,
    roundOffMode: adj.nextRoundOffMode,
  });
  assert.equal(afterTotals.grandTotal, 150);
  assert.equal(afterTotals.netProfit, 50); // 137 - 100 + 13 keep change
});

test('computeKeepChangeAdjustment preserves existing custom service fee and note when adding change', () => {
  const cart = [
    {
      medId: 'M-1',
      name: 'Augmentin',
      batch: 'B2',
      cost: 100,
      price: 137,
      qty: 1,
      discPct: 0,
      rx: true,
      maxStock: 10,
    },
  ];

  const adj = computeKeepChangeAdjustment({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 50,
    serviceFeeNote: 'IM Injection',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 200,
  });

  assert.equal(adj.applied, true);
  assert.equal(adj.direction, 'keep_change');
  assert.equal(adj.delta, 13);
  assert.equal(adj.nextServiceFee, 63);
  assert.equal(adj.nextServiceFeeNote, 'IM Injection');
  assert.equal(adj.targetTotal, 200);
});

test('computeKeepChangeAdjustment auto-adjusts lower direct bill entry via discount (including with GST)', () => {
  const cart = [
    {
      medId: 'M-2',
      name: 'Softin 10mg',
      batch: 'B3',
      cost: 24.2,
      price: 28.21,
      qty: 7,
      discPct: 0,
      rx: false,
      maxStock: 50,
    },
  ];
  // 28.21 * 7 = 197.47 -> pharmacist enters 190 directly at bottom and hits Keep Change
  const adj = computeKeepChangeAdjustment({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 190,
  });

  assert.equal(adj.applied, true);
  assert.equal(adj.direction, 'discount');
  assert.equal(adj.delta, -7.47);
  assert.equal(adj.nextOverallDiscType, 'rs');
  assert.equal(adj.nextOverallDiscValue, 7.47);
  assert.equal(adj.targetTotal, 190);

  // Also test with 18% GST: 100 + 18% = 118 -> target 110
  const gstCart = [
    {
      medId: 'M-3',
      name: 'Taxable Item',
      batch: 'B4',
      cost: 60,
      price: 100,
      qty: 1,
      discPct: 0,
      rx: false,
      maxStock: 10,
    },
  ];
  const gstAdj = computeKeepChangeAdjustment({
    cart: gstCart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 18,
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 110,
  });

  assert.equal(gstAdj.applied, true);
  assert.equal(gstAdj.targetTotal, 110);
  const afterGst = computeCartTotals({
    cart: gstCart,
    overallDiscValue: gstAdj.nextOverallDiscValue,
    overallDiscType: gstAdj.nextOverallDiscType,
    gstRate: 18,
    serviceFee: gstAdj.nextServiceFee,
    deliveryFee: 0,
    roundOffMode: gstAdj.nextRoundOffMode,
  });
  assert.equal(afterGst.grandTotal, 110);
});

test('computeKeepChangeAdjustment trims existing service fee first before discounting, and rounds loose coins when tendered is empty', () => {
  const cart = [
    {
      medId: 'M-4',
      name: 'Loose Item',
      batch: 'B5',
      cost: 120,
      price: 192.4,
      qty: 1,
      discPct: 0,
      rx: false,
      maxStock: 10,
    },
  ];

  // Trims serviceFee (20 -> 7.6) to land at 200 without adding discount
  const trimAdj = computeKeepChangeAdjustment({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 20,
    serviceFeeNote: 'Keep Change',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 200,
  });
  assert.equal(trimAdj.applied, true);
  assert.equal(trimAdj.nextServiceFee, 7.6);
  assert.equal(trimAdj.nextOverallDiscValue, 0);
  assert.equal(trimAdj.targetTotal, 200);

  // Empty tendered on 192.40 rounds up to 193 via roundOffMode 'keep'
  const ceilAdj = computeKeepChangeAdjustment({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 0,
  });
  assert.equal(ceilAdj.applied, true);
  assert.equal(ceilAdj.direction, 'ceil');
  assert.equal(ceilAdj.delta, 0.6);
  assert.equal(ceilAdj.nextRoundOffMode, 'keep');
  assert.equal(ceilAdj.targetTotal, 193);

  // Empty cart is always a no-op
  const emptyAdj = computeKeepChangeAdjustment({
    cart: [],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    roundOffMode: 'exact',
    tenderedAmount: 100,
  });
  assert.equal(emptyAdj.applied, false);
});

test('createKhataDirectBillInState creates itemized Udhaar bill with medicines + drip service and deducts only inventory stock', () => {
  const medicines: Medicine[] = [
    {
      id: 'MED-1',
      name: 'Normal Saline 500ml',
      generic: 'NaCl 0.9%',
      category: 'IV Fluids',
      pack: 'Bottle',
      batch: 'NS-1',
      expiry: '2028-01-01',
      cost: 80,
      price: 120,
      stock: 10,
      lowThreshold: 2,
      rx: false,
    },
  ];

  const res = createKhataDirectBillInState({
    medicines,
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Haji Aslam',
    customerPhone: '03001234567',
    items: [
      { medId: 'MED-1', name: 'Normal Saline 500ml', batch: 'NS-1', cost: 80, price: 120, qty: 2, discPct: 0, rx: false },
      { medId: 'SVC-1', name: 'IV Drip Visit', batch: 'SERVICE', cost: 0, price: 300, qty: 1, discPct: 0, rx: false, itemType: 'service' },
    ],
    paidNow: 100,
    note: 'Evening drip at home',
  });

  assert.equal(res.medicines[0].stock, 8);
  assert.equal(res.createdSale.grandTotal, 540);
  assert.equal(res.createdSale.amountPaid, 100);
  assert.equal(res.createdSale.pendingBalance, 440);
  assert.equal(res.createdSale.status, 'Partial');
  assert.equal(res.createdSale.netProfit, 380); // (240 - 160) + 300 drip service
  assert.equal(res.createdSale.notes, 'Evening drip at home');

  // Verify ledger statement shows both items and note
  const accounts = getGroupedKhataAccounts(res.sales, [], undefined, [], []);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].pendingBalance, 440);
  const rows = buildPartyStatementLedger(accounts[0], [], 'newest');
  assert.ok(rows[0].subtitle.includes('Normal Saline 500ml ×2'));
  assert.ok(rows[0].subtitle.includes('IV Drip Visit ×1'));
  assert.ok(rows[0].subtitle.includes('Evening drip at home'));
});

test('deleteSaleFromState, deleteKhataPaymentFromState, and deleteKhataAccountFromState restore stock and remove all records cleanly', () => {
  const medicines: Medicine[] = [
    {
      id: 'MED-1',
      name: 'Panadol',
      generic: 'Paracetamol',
      category: 'Pain',
      pack: 'Strip',
      batch: 'B1',
      expiry: '2028-01-01',
      cost: 50,
      price: 100,
      stock: 10,
      lowThreshold: 2,
      rx: false,
    },
  ];

  // Create a Khata bill for Ali (2 packs -> stock drops to 8, pending 200)
  const billed = createKhataDirectBillInState({
    medicines,
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Ali Mistake',
    customerPhone: '03000000000',
    items: [
      { medId: 'MED-1', name: 'Panadol', batch: 'B1', cost: 50, price: 100, qty: 2, discPct: 0, rx: false },
    ],
  });
  assert.equal(billed.medicines[0].stock, 8);

  // Record a Rs. 80 FIFO payment against Ali's bill (pending becomes 120)
  const paid = recordDigiKhataEntry({
    sales: billed.sales,
    khataPayments: [],
    khataParties: [{ id: 'PARTY-1', key: 'ali mistake', displayName: 'Ali Mistake', phone: '03000000000', partyType: 'customer' }],
    khataEntries: [],
    partyKey: 'ali mistake',
    partyName: 'Ali Mistake',
    partyType: 'customer',
    entryType: 'got',
    amount: 80,
    method: 'Cash',
    note: 'Mistaken payment',
    shiftId: 'SH-1',
    settlePosBillsFifo: true,
  });
  assert.equal(paid.sales[0].pendingBalance, 120);
  assert.equal(paid.khataPayments.length, 1);

  // 1) Deleting the mistaken FIFO payment reverses bill balance back to 200
  const afterDelPay = deleteKhataPaymentFromState({
    sales: paid.sales,
    khataPayments: paid.khataPayments,
    paymentId: paid.khataPayments[0].id,
  });
  assert.equal(afterDelPay.khataPayments.length, 0);
  assert.equal(afterDelPay.sales[0].pendingBalance, 200);
  assert.equal(afterDelPay.sales[0].status, 'Unpaid');

  // 2) Deleting a single mistaken bill restores medicine stock back to 10
  const afterDelBill = deleteSaleFromState({
    medicines: billed.medicines,
    sales: afterDelPay.sales,
    saleId: billed.createdSale.id,
  });
  assert.equal(afterDelBill.sales.length, 0);
  assert.equal(afterDelBill.medicines[0].stock, 10);

  // 3) Deleting an entire customer Khata removes party, manual entries, payments, and bills + restores stock
  const withManual = recordDigiKhataEntry({
    sales: paid.sales,
    khataPayments: paid.khataPayments,
    khataParties: paid.khataParties,
    khataEntries: paid.khataEntries,
    partyKey: 'ali mistake',
    partyName: 'Ali Mistake',
    partyType: 'customer',
    entryType: 'gave',
    amount: 500,
    method: 'Cash',
    note: 'Mistaken cash udhaar',
    shiftId: 'SH-1',
  });
  const wiped = deleteKhataAccountFromState({
    medicines: billed.medicines,
    sales: withManual.sales,
    khataPayments: withManual.khataPayments,
    khataParties: withManual.khataParties,
    khataEntries: withManual.khataEntries,
    accountKey: 'ali mistake',
    partyType: 'customer',
  });
  assert.equal(wiped.deletedPartyIds.length, 1);
  assert.equal(wiped.deletedEntryIds.length, 1);
  assert.equal(wiped.deletedPaymentIds.length, 1);
  assert.equal(wiped.deletedSaleIds.length, 1);
  assert.equal(wiped.medicines[0].stock, 10);
  assert.equal(
    getGroupedKhataAccounts(wiped.sales, wiped.khataPayments, undefined, wiped.khataParties, wiped.khataEntries).length,
    0
  );
});

test('appendItemsToExistingBillInState merges matching meds, adds new services, preserves discount/payments, and deducts only newly added stock', () => {
  const medicines: Medicine[] = [
    {
      id: 'MED-AMOX',
      name: 'Amoxil 500mg cap',
      generic: 'Amoxicillin',
      category: 'Antibiotic',
      pack: '1',
      batch: 'AX-1',
      expiry: '2028-12-01',
      cost: 12,
      price: 20,
      stock: 50,
      lowThreshold: 5,
      rx: false,
    },
    {
      id: 'MED-PAN',
      name: 'Panadol 500mg',
      generic: 'Paracetamol',
      category: 'Analgesic / Antipyretic',
      pack: '10',
      batch: 'PN-1',
      expiry: '2028-12-01',
      cost: 5,
      price: 10,
      stock: 40,
      lowThreshold: 5,
      rx: false,
    },
  ];

  // Morning bill: 2x Amoxil (40) with Rs. 5 discount and Rs. 15 paid now -> total 35, pending 20
  const morning = createKhataDirectBillInState({
    medicines,
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Haji Aslam',
    customerPhone: '03001234567',
    items: [
      { medId: 'MED-AMOX', name: 'Amoxil 500mg cap', batch: 'AX-1', cost: 12, price: 20, qty: 2, discPct: 0, rx: false },
    ],
    overallDiscountRs: 5,
    paidNow: 15,
    note: 'Morning dose',
    dateIso: '2026-12-09T09:00:00.000Z',
  });
  assert.equal(morning.medicines[0].stock, 48);
  assert.equal(morning.createdSale.grandTotal, 35);
  assert.equal(morning.createdSale.pendingBalance, 20);

  // Later addition into the SAME bill: +1x Amoxil (20) + 3x Panadol (30) + IV Drip service (250) = +300
  const appended = appendItemsToExistingBillInState({
    medicines: morning.medicines,
    sales: morning.sales,
    saleId: morning.createdSale.id,
    items: [
      { medId: 'MED-AMOX', name: 'Amoxil 500mg cap', batch: 'AX-1', cost: 12, price: 20, qty: 1, discPct: 0, rx: false },
      { medId: 'MED-PAN', name: 'Panadol 500mg', batch: 'PN-1', cost: 5, price: 10, qty: 3, discPct: 0, rx: false },
      { medId: 'SVC-DRIP', name: 'IV Drip', batch: 'SERVICE', cost: 0, price: 250, qty: 1, discPct: 0, rx: false, itemType: 'service' },
    ],
    extraDiscountRs: 10,
    extraPaidNow: 50,
    appendNote: 'Evening drip added',
  });

  // Only newly added stock deducted: Amoxil 48 -> 47, Panadol 40 -> 37
  assert.equal(appended.medicines[0].stock, 47);
  assert.equal(appended.medicines[1].stock, 37);

  // Merged Amoxil qty = 3, Panadol qty = 3, IV Drip qty = 1
  assert.equal(appended.updatedSale.items.length, 3);
  assert.equal(appended.updatedSale.items.find((i) => i.medId === 'MED-AMOX')?.qty, 3);
  assert.equal(appended.updatedSale.items.find((i) => i.medId === 'MED-PAN')?.qty, 3);

  // Gross = 60 + 30 + 250 = 340, totalDiscount = 5 + 10 = 15, grandTotal = 325
  assert.equal(appended.updatedSale.subtotal, 340);
  assert.equal(appended.updatedSale.totalDiscount, 15);
  assert.equal(appended.updatedSale.grandTotal, 325);
  // Paid = 15 + 50 = 65 -> Pending = 260
  assert.equal(appended.updatedSale.amountPaid, 65);
  assert.equal(appended.updatedSale.pendingBalance, 260);
  assert.equal(appended.updatedSale.status, 'Partial');
  assert.equal(appended.updatedSale.notes, 'Morning dose · Evening drip added');
  assert.equal(appended.updatedSale.date, '2026-12-09T09:00:00.000Z');
});

test('groupStatementRowsByDate groups multi-day entries under one customer Khata with Today/Yesterday labels and daily subtotals', () => {
  const med: Medicine = {
    id: 'MED-1',
    name: 'Panadol',
    generic: 'Paracetamol',
    category: 'Analgesic',
    pack: '10',
    batch: 'B1',
    expiry: '2028-12-01',
    cost: 10,
    price: 20,
    stock: 100,
    lowThreshold: 5,
    rx: false,
  };

  // Two purchases on Dec 9 + one purchase on Dec 10 under the SAME customer Khata
  const b1 = createKhataDirectBillInState({
    medicines: [med],
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Chaudhary Bilal',
    items: [{ medId: 'MED-1', name: 'Panadol', batch: 'B1', cost: 10, price: 20, qty: 5, discPct: 0, rx: false }],
    dateIso: '2026-12-09T10:00:00',
  });
  const b2 = createKhataDirectBillInState({
    medicines: b1.medicines,
    sales: b1.sales,
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Chaudhary Bilal',
    items: [{ medId: 'MED-1', name: 'Panadol', batch: 'B1', cost: 10, price: 20, qty: 10, discPct: 0, rx: false }],
    dateIso: '2026-12-09T16:30:00',
  });
  const b3 = createKhataDirectBillInState({
    medicines: b2.medicines,
    sales: b2.sales,
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Chaudhary Bilal',
    items: [{ medId: 'MED-1', name: 'Panadol', batch: 'B1', cost: 10, price: 20, qty: 15, discPct: 0, rx: false }],
    dateIso: '2026-12-10T11:15:00',
  });

  const accounts = getGroupedKhataAccounts(b3.sales, []);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].pendingBalance, 600);

  const ledger = buildPartyStatementLedger(accounts[0], [], 'newest');
  const groups = groupStatementRowsByDate(ledger, new Date('2026-12-10T18:00:00'));

  assert.equal(groups.length, 2);
  assert.ok(groups[0].dateLabel.startsWith('Today ·'));
  assert.equal(groups[0].rows.length, 1);
  assert.equal(groups[0].dayGave, 300);
  assert.ok(groups[1].dateLabel.startsWith('Yesterday ·'));
  assert.equal(groups[1].rows.length, 2);
  assert.equal(groups[1].dayGave, 300);
});

test('partial payment 950 on 1000 bill shows Remaining 50, then full payment shows Got Full with date-wise log', () => {
  const store = getDefaultStore();
  const bill1000: Sale = {
    id: 'INV-2026-9001',
    date: '2026-12-10T10:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Ali',
    customerName: 'Usman Traders',
    customerPhone: '03001112233',
    doctorName: '',
    items: [
      { medId: 'M1', name: 'Detergent Pack', batch: 'B1', cost: 400, price: 500, qty: 2, discPct: 0, rx: false },
    ],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 800,
    netProfit: 200,
    paymentMethod: 'Udhaar',
    amountPaid: 950,
    pendingBalance: 50,
    changeDue: 0,
    status: 'Partial',
    paymentLog: [
      { id: 'LOG-1', date: '2026-12-10T10:00:00.000Z', type: 'got', amount: 950, method: 'Cash', note: 'Paid at bill' },
    ],
  };

  const beforeStatus = getSaleEffectiveBalanceStatus(bill1000);
  assert.equal(beforeStatus.remainingToGet, 50);
  assert.equal(beforeStatus.leftToGive, 0);
  assert.equal(beforeStatus.isSettled, false);

  const docBefore = buildSalePrintDoc(bill1000, store, [bill1000], 'PKR');
  assert.ok(docBefore.lines.some((l) => l.left === 'REMAINING TO GET:' && l.right === formatMoney(50, 'PKR')));
  assert.ok(!docBefore.lines.some((l) => l.right === 'GOT FULL (SETTLED)'));

  const paid = applyFifoKhataPayment({
    sales: [bill1000],
    khataPayments: [],
    customerKey: 'usman traders',
    amount: 50,
    method: 'Cash',
    note: 'Remaining recovery',
    shiftId: 'SH-1',
    nowIso: '2026-12-11T11:30:00.000Z',
  });

  assert.equal(paid.applied, 50);
  const settledSale = paid.sales[0];
  const afterStatus = getSaleEffectiveBalanceStatus(settledSale);
  assert.equal(afterStatus.remainingToGet, 0);
  assert.equal(afterStatus.totalGot, 1000);
  assert.equal(afterStatus.isSettled, true);
  assert.equal(afterStatus.paymentLog.length, 2);

  const docAfter = buildSalePrintDoc(settledSale, store, paid.sales, 'PKR');
  assert.ok(!docAfter.lines.some((l) => l.left === 'REMAINING TO GET:'));
  assert.ok(docAfter.lines.some((l) => l.left === 'PAYMENT STATUS:' && l.right === 'GOT FULL (SETTLED)'));
  assert.ok(docAfter.lines.some((l) => (l.left || '').startsWith('2026-12-10 · Got') && l.right === formatMoney(950, 'PKR')));
  assert.ok(docAfter.lines.some((l) => (l.left || '').startsWith('2026-12-11 · Got') && l.right === formatMoney(50, 'PKR')));
});

test('held change (Left to Give) 50 on 50 bill when paying 100 tracks payableBalance, bill summary, return via You Gave, and delete rollback', () => {
  const store = getDefaultStore();
  const billWithHeldChange: Sale = {
    id: 'INV-2026-9002',
    date: '2026-12-10T12:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Ali',
    customerName: 'Bilal Shop',
    customerPhone: '03219998877',
    doctorName: '',
    items: [
      { medId: 'M1', name: 'Soap Bar', batch: 'B1', cost: 30, price: 50, qty: 1, discPct: 0, rx: false },
    ],
    subtotal: 50,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 50,
    totalCost: 30,
    netProfit: 20,
    paymentMethod: 'Cash',
    amountPaid: 100,
    pendingBalance: 0,
    changeDue: 0,
    changeLeftToGive: 50,
    status: 'Paid',
    paymentLog: [
      { id: 'LOG-INIT', date: '2026-12-10T12:00:00.000Z', type: 'got', amount: 100, method: 'Cash', note: 'Change kept' },
    ],
  };

  const accountsBefore = getGroupedKhataAccounts([billWithHeldChange], []);
  assert.equal(accountsBefore.length, 1);
  assert.equal(accountsBefore[0].payableBalance, 50);
  assert.equal(accountsBefore[0].pendingBalance, 0);

  const billDocBefore = buildSalePrintDoc(billWithHeldChange, store, [billWithHeldChange], 'PKR');
  assert.ok(billDocBefore.lines.some((l) => l.left === 'LEFT TO GIVE (CHANGE):' && l.right === formatMoney(50, 'PKR')));

  const returned = recordDigiKhataEntry({
    sales: [billWithHeldChange],
    khataPayments: [],
    khataParties: [],
    khataEntries: [],
    partyKey: 'bilal shop',
    partyName: 'Bilal Shop',
    partyType: 'customer',
    entryType: 'gave',
    amount: 50,
    method: 'Cash',
    note: 'Returned remaining change',
    shiftId: 'SH-1',
    nowIso: '2026-12-11T09:15:00.000Z',
  });

  assert.equal(returned.sales[0].changeReturnedTotal, 50);
  assert.equal(returned.createdEntry?.linkedSaleReturns?.[0]?.saleId, 'INV-2026-9002');
  assert.equal(returned.createdEntry?.linkedSaleReturns?.[0]?.amount, 50);

  const accountsAfter = getGroupedKhataAccounts(
    returned.sales,
    returned.khataPayments,
    undefined,
    returned.khataParties,
    returned.khataEntries
  );
  assert.equal(accountsAfter[0].payableBalance, 0);
  assert.equal(accountsAfter[0].pendingBalance, 0);

  const billDocAfter = buildSalePrintDoc(returned.sales[0], store, returned.sales, 'PKR');
  assert.ok(!billDocAfter.lines.some((l) => l.left === 'LEFT TO GIVE (CHANGE):'));
  assert.ok(billDocAfter.lines.some((l) => l.left === 'PAYMENT STATUS:' && l.right === 'GOT FULL (SETTLED)'));
  assert.ok(docAfterHasGaveLog(billDocAfter, '2026-12-11 · Gave', formatMoney(50, 'PKR')));

  const reverted = deleteKhataEntryFromState({
    sales: returned.sales,
    khataEntries: returned.khataEntries,
    entryId: returned.createdEntry!.id,
  });
  assert.equal(reverted.sales[0].changeReturnedTotal, 0);
  const accountsReverted = getGroupedKhataAccounts(
    reverted.sales,
    returned.khataPayments,
    undefined,
    returned.khataParties,
    reverted.khataEntries
  );
  assert.equal(accountsReverted[0].payableBalance, 50);
});

function docAfterHasGaveLog(doc: ReturnType<typeof buildSalePrintDoc>, prefix: string, right: string): boolean {
  return doc.lines.some((l) => (l.left || '').startsWith(prefix) && l.right === right);
}

test('Distributor boxed Party Khata Statement PDF payload, B2B/B2C labels, and all 6 PDF paper sizes work accurately', () => {
  const distStore = {
    ...getDefaultStore(),
    businessType: 'distributor' as const,
    name: 'DROP DETERGENTS',
    tagline: 'Complete Cleaning Solution • Lahore, Pakistan',
    address: 'Lahore, Pakistan',
    website: 'www.dropdetergents.com',
    phone: '0324-4201147',
  };
  const vSettings = normalizeVyaparSettings({
    ...getDefaultVyaparSettings(),
    b2bB2cMode: 'both',
    khataPrintTheme: 'a4_landscape',
    invoicePrintTheme: 'letter_standard',
  });
  assert.equal(vSettings.b2bB2cMode, 'both');
  assert.equal(vSettings.khataPrintTheme, 'a4_landscape');
  assert.equal(vSettings.invoicePrintTheme, 'letter_standard');

  const b2bSale: Sale = {
    id: 'INV-2026-7701',
    date: '2026-12-10T09:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Ali',
    customerName: 'Saeed Family General Store (Shop)',
    customerPhone: '0308 4123276',
    doctorName: 'Saeed Bahl',
    saleChannel: 'b2b',
    priceTier: 'wholesale',
    items: [
      { medId: 'M1', name: 'Drop Antibacterial Hand Wash (500ml)', batch: 'D1', cost: 150, price: 200, qty: 4, discPct: 0, rx: false },
    ],
    subtotal: 800,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 800,
    totalCost: 600,
    netProfit: 200,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 800,
    changeDue: 0,
    status: 'Unpaid',
  };

  const b2bPrint = buildSalePrintDoc(b2bSale, distStore, [b2bSale], 'PKR', vSettings);
  assert.ok(b2bPrint.lines.some((l) => (l.text || '').includes('B2B WHOLESALE')));
  assert.equal(b2bPrint.defaultTheme, 'letter_standard');

  const accounts = getGroupedKhataAccounts([b2bSale], [], undefined, [
    {
      id: 'P-1',
      key: 'saeed family general store (shop)',
      displayName: 'Saeed Family General Store (Shop)',
      phone: '0308 4123276',
      address: 'Canal forts',
      partyType: 'customer',
      updatedAt: 1,
    },
  ]);

  const stmtDoc = buildKhataStatementPrintDoc(accounts[0], distStore, 'PKR', [], vSettings);
  assert.equal(stmtDoc.defaultTheme, 'a4_landscape');
  assert.ok(stmtDoc.khataStatement);
  assert.equal(stmtDoc.khataStatement!.storeName, 'DROP DETERGENTS');
  assert.equal(stmtDoc.khataStatement!.storeWeb, 'www.dropdetergents.com');
  assert.equal(stmtDoc.khataStatement!.partyAddress, 'Canal forts');
  assert.equal(stmtDoc.khataStatement!.netLabel, 'Net Pending Udhar');
  assert.equal(stmtDoc.khataStatement!.rows.length, 1);
  assert.equal(stmtDoc.khataStatement!.rows[0].subItems?.[0]?.name, 'Drop Antibacterial Hand Wash (500ml)');
  assert.equal(stmtDoc.khataStatement!.rows[0].subItems?.[0]?.qty, 4);
  assert.equal(stmtDoc.khataStatement!.rows[0].subItems?.[0]?.rate, 200);
  assert.equal(stmtDoc.khataStatement!.rows[0].subItems?.[0]?.lineTotal, 800);

  const sizes = (['thermal_58mm', 'thermal_80mm', 'a5_compact', 'a4_gst', 'a4_landscape', 'letter_standard'] as const).map(
    (theme) => getPaperSpec(theme)
  );
  assert.equal(sizes[0].pdfW, 164.41);
  assert.equal(sizes[1].pdfW, 226.77);
  assert.equal(sizes[3].pdfW, 595.28);
  assert.equal(sizes[4].pdfW, 841.89);
  assert.equal(sizes[5].pdfW, 612);
});

test('buildKhataStatementPrintDoc includes bill discount, GST, and extra charges on statement rows and thermal lines', () => {
  const store = getDefaultStore();
  const discountedBill: Sale = {
    id: 'INV-2026-1002',
    date: '2026-12-11T12:29:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Cashier',
    customerName: 'Discountmart',
    customerPhone: '03278842722',
    doctorName: '',
    items: [
      {
        medId: 'M-HW',
        name: 'Handwash',
        batch: 'B1',
        cost: 150,
        price: 200,
        qty: 6,
        discPct: 0,
        rx: false,
      },
    ],
    subtotal: 1200,
    totalDiscount: 50,
    serviceFee: 20,
    serviceFeeNote: 'Delivery',
    deliveryFee: 0,
    gstRate: 5,
    gstAmount: 57.5,
    roundOff: 0,
    roundOffMode: 'exact',
    grandTotal: 1227.5,
    totalCost: 900,
    netProfit: 270,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 1227.5,
    changeDue: 0,
    status: 'Unpaid',
  };

  const accounts = getGroupedKhataAccounts([discountedBill], []);
  assert.equal(accounts.length, 1);

  const stmt = buildKhataStatementPrintDoc(accounts[0], store, 'PKR', []);
  assert.ok(stmt.khataStatement);
  assert.equal(stmt.khataStatement!.rows.length, 1);
  const row = stmt.khataStatement!.rows[0];
  assert.equal(row.billPlus, 1227.5);
  assert.equal(row.subItems?.[0]?.lineTotal, 1200);
  assert.equal(row.discountAmount, 50);
  assert.equal(row.gstAmount, 57.5);
  assert.equal(row.gstRate, 5);
  assert.equal(row.extraCharges, 20);
  assert.ok(stmt.lines.some((l) => (l.left || '').includes('Discount') && (l.right || '').includes('50.00')));
});

test('Distributor carbonless receipt pad payload populates circular stamp, payment checkboxes, partial/change split amounts, and date-wise log', () => {
  const validPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const distStore = {
    ...getDefaultStore(),
    businessType: 'distributor' as const,
    name: 'Drop Detergents',
    address: 'Plot 14, Sundar Industrial Estate\nLahore, Pakistan',
    phone: '0324-4201147',
    email: 'orders@dropdetergents.com',
    website: 'www.dropdetergents.com',
    logoImageUrl: validPngDataUrl,
  };

  // Partial payment Rs. 950 against Rs. 1,000 B2B invoice without explicit vyaparSettings -> defaults to A4 Portrait
  const partialSale: Sale = {
    id: 'INV-88901',
    date: '2026-12-10T10:30:00.000Z',
    shiftId: 'SH-2',
    pharmacist: 'Tariq Booker',
    salesmanName: 'Tariq Booker',
    customerName: 'Al-Rehman Traders',
    customerPhone: '0300-1112233',
    doctorName: '',
    routeArea: 'Ferozepur Road',
    saleChannel: 'b2b',
    priceTier: 'wholesale',
    items: [
      { medId: 'M1', name: 'Detergent Powder 1kg', batch: 'B1', cost: 180, price: 250, qty: 4, discPct: 0, rx: false },
    ],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 720,
    netProfit: 280,
    paymentMethod: 'Cash',
    amountPaid: 950,
    pendingBalance: 50,
    changeDue: 0,
    status: 'Partial',
    paymentLog: [{ id: 'PL-1', date: '2026-12-10T10:30:00.000Z', amount: 950, note: 'Paid at bill', type: 'got' }],
  };

  const padDoc = buildSalePrintDoc(partialSale, distStore, [partialSale], 'PKR');
  assert.equal(padDoc.defaultTheme, 'a4_gst');
  assert.ok(padDoc.distributorBill);
  const db = padDoc.distributorBill!;
  assert.equal(db.invoiceNo, 'INV-88901');
  assert.equal(db.storeName, 'DROP DETERGENTS');
  assert.equal(db.storeInitials, 'DD');
  assert.equal(db.storeLogoUrl, validPngDataUrl);
  assert.equal(db.storeEmailOrWeb, 'orders@dropdetergents.com | www.dropdetergents.com');
  assert.equal(db.invoiceHeading, 'B2B WHOLESALE TAX INVOICE');
  assert.equal(db.paymentMethod, 'Cash');
  assert.equal(db.amountDueWhole, 'Rs. 1,000');
  assert.equal(db.amountDueCents, '00');
  assert.equal(db.thisPaymentWhole, 'Rs. 950');
  assert.equal(db.balanceLabel, 'BALANCE DUE');
  assert.equal(db.balanceDueWhole, 'Rs. 50');
  assert.equal(db.isSettled, false);
  assert.equal(db.termsFlags.onAcct, true);
  assert.equal(db.items.length, 1);
  assert.equal(db.items[0].qtyLabel, '4');
  assert.equal(db.items[0].amountWhole, 'Rs. 1,000');
  assert.equal(db.items[0].amountCents, '00');
  assert.equal(db.paymentLogLines.length, 1);
  assert.equal(db.paymentLogLines[0].verb, 'Got');

  // Settled + Change Kept ("LEFT TO GIVE") scenarios
  const settledSale: Sale = {
    ...partialSale,
    id: 'INV-88902',
    amountPaid: 1000,
    pendingBalance: 0,
    status: 'Paid',
  };
  const settledDoc = buildSalePrintDoc(settledSale, distStore, [settledSale], 'PKR');
  assert.equal(settledDoc.distributorBill?.isSettled, true);
  assert.equal(settledDoc.distributorBill?.termsFlags.cash, true);

  const changeKeptSale: Sale = {
    ...partialSale,
    id: 'INV-88903',
    amountPaid: 1050,
    pendingBalance: 0,
    changeLeftToGive: 50,
    changeReturnedTotal: 0,
    status: 'Paid',
  };
  const changeDoc = buildSalePrintDoc(changeKeptSale, distStore, [changeKeptSale], 'PKR');
  assert.equal(changeDoc.distributorBill?.balanceLabel, 'LEFT TO GIVE');
  assert.equal(changeDoc.distributorBill?.balanceDueWhole, 'Rs. 50');
  assert.equal(changeDoc.distributorBill?.isSettled, false);

  // Pharmacy mode must NOT attach distributorBill payload
  const pharmaDoc = buildSalePrintDoc(partialSale, { ...distStore, businessType: 'pharmacy' }, [partialSale], 'PKR');
  assert.equal(pharmaDoc.distributorBill, undefined);
});

test('normalizePosState preserves valid store email & raster logoImageUrl while stripping unsafe SVG URLs', () => {
  const safePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const normalizedSafe = normalizePosState({
    store: {
      ...getDefaultStore(),
      email: 'sales@agency.pk',
      logoImageUrl: safePng,
    },
  });
  assert.equal(normalizedSafe.store.email, 'sales@agency.pk');
  assert.equal(normalizedSafe.store.logoImageUrl, safePng);

  const normalizedUnsafe = normalizePosState({
    store: {
      ...getDefaultStore(),
      logoImageUrl: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Pjwvc2NyaXB0Pjwvc3ZnPg==',
    },
  });
  assert.equal(normalizedUnsafe.store.logoImageUrl || '', '');
});

test('validateBackupJson returns clean user-facing errors for empty or malformed JSON strings', () => {
  assert.throws(
    () => validateBackupJson('   '),
    /Backup file is empty/
  );
  assert.throws(
    () => validateBackupJson('{not valid json'),
    /Invalid JSON backup file/
  );
});

test('Udhaar is excluded from sales when saved as pending and recorded into sales on the exact day received without double-counting', () => {
  const day1 = new Date('2026-12-01T10:00:00');
  const day3 = new Date('2026-12-03T15:00:00');
  const day5 = new Date('2026-12-05T16:30:00');

  const shiftDay1: ShiftInfo = {
    id: 'SH-DAY1',
    pharmacist: 'Danish',
    shiftName: 'Morning',
    openingFloat: 1000,
    startedAt: day1.toISOString(),
  };
  const shiftDay5: ShiftInfo = {
    id: 'SH-DAY5',
    pharmacist: 'Danish',
    shiftName: 'Morning',
    openingFloat: 1000,
    startedAt: day5.toISOString(),
  };

  // Pure Udhaar bill on Day 1: Rs. 1,000 total, Rs. 700 cost, Rs. 300 profit, Rs. 0 paid at bill
  const pureUdhaarBill: Sale = {
    id: 'INV-UDH-1',
    date: day1.toISOString(),
    shiftId: 'SH-DAY1',
    pharmacist: 'Danish',
    customerName: 'Bilal',
    customerPhone: '03001112233',
    doctorName: '',
    items: [
      { medId: 'M1', name: 'Panadol', batch: 'B1', cost: 70, price: 100, qty: 10, discPct: 0, rx: false },
    ],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 700,
    netProfit: 300,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 1000,
    changeDue: 0,
    status: 'Unpaid',
  };

  // Partial Udhaar bill on Day 1: Rs. 1,000 total, Rs. 700 cost, Rs. 300 profit, Rs. 400 paid at bill, Rs. 600 pending
  const partialUdhaarBill: Sale = {
    ...pureUdhaarBill,
    id: 'INV-UDH-2',
    customerName: 'Usman',
    amountPaid: 400,
    pendingBalance: 600,
    status: 'Partial',
    paymentLog: [
      { id: 'LOG-INV-UDH-2-INIT', date: day1.toISOString(), type: 'got', amount: 400, method: 'Udhaar', note: 'Paid at bill' },
    ],
  };

  // 1. On Day 1 before any recovery:
  // Pure Udhaar contributes 0; Partial Udhaar contributes only the 400 received at bill
  let sales: Sale[] = [pureUdhaarBill, partialUdhaarBill];
  let khataPayments: KhataPayment[] = [];

  const day1Before = computeSalesSummary(sales, khataPayments, 'daily', day1);
  assert.equal(day1Before.totalSales, 400);
  assert.equal(day1Before.totalCost, 280);
  assert.equal(day1Before.totalProfit, 120);
  assert.equal(day1Before.udhaarBilled, 2000);
  assert.equal(day1Before.udhaarRecvAtSale, 400);
  assert.equal(day1Before.udhaarPending, 1600);
  assert.equal(day1Before.udhaarExcluded, 1600);
  assert.equal(day1Before.khataRecoveries, 0);

  const shift1Before = getShiftStats(shiftDay1, sales, khataPayments);
  assert.equal(shift1Before.totalSales, 400);
  assert.equal(shift1Before.cashIn, 400);
  assert.equal(shift1Before.totalProfit, 120);

  // 2. On Day 3, Bilal pays Rs. 500 partial recovery on his Rs. 1,000 Udhaar
  const recDay3 = applyFifoKhataPayment({
    sales,
    khataPayments,
    customerKey: 'bilal',
    amount: 500,
    method: 'Cash',
    note: 'First installment',
    shiftId: 'SH-DAY3',
    nowIso: day3.toISOString(),
  });
  sales = recDay3.sales;
  khataPayments = recDay3.khataPayments;

  // 3. On Day 5, Bilal pays remaining Rs. 500 AND Usman pays remaining Rs. 600
  const recDay5Bilal = applyFifoKhataPayment({
    sales,
    khataPayments,
    customerKey: 'bilal',
    amount: 500,
    method: 'Cash',
    note: 'Final settlement',
    shiftId: 'SH-DAY5',
    nowIso: day5.toISOString(),
  });
  sales = recDay5Bilal.sales;
  khataPayments = recDay5Bilal.khataPayments;

  const recDay5Usman = applyFifoKhataPayment({
    sales,
    khataPayments,
    customerKey: 'usman',
    amount: 600,
    method: 'Wallet',
    note: 'Cleared udhaar',
    shiftId: 'SH-DAY5',
    nowIso: day5.toISOString(),
  });
  sales = recDay5Usman.sales;
  khataPayments = recDay5Usman.khataPayments;

  // CRITICAL: Day 1 sales MUST STILL BE 400 (not retroactively inflated when settled on Day 3 / Day 5!)
  const day1After = computeSalesSummary(sales, khataPayments, 'daily', day1);
  assert.equal(day1After.totalSales, 400);
  assert.equal(day1After.totalCost, 280);
  assert.equal(day1After.totalProfit, 120);
  assert.equal(day1After.udhaarRecvAtSale, 400);
  assert.equal(day1After.udhaarPending, 0);

  // Day 3 (zero POS bills created that day) MUST show Rs. 500 sale, Rs. 350 cost, Rs. 150 profit!
  const day3Summary = computeSalesSummary(sales, khataPayments, 'daily', day3);
  assert.equal(day3Summary.activeSales.length, 0);
  assert.equal(day3Summary.totalSales, 500);
  assert.equal(day3Summary.totalCost, 350);
  assert.equal(day3Summary.totalProfit, 150);
  assert.equal(day3Summary.khataRecoveries, 500);
  assert.equal(day3Summary.dayByDay.length, 1);
  assert.equal(day3Summary.dayByDay[0].sales, 500);

  // Day 5 (zero POS bills created that day) MUST show Rs. 1,100 sale (500 + 600), Rs. 770 cost, Rs. 330 profit!
  const day5Summary = computeSalesSummary(sales, khataPayments, 'daily', day5);
  assert.equal(day5Summary.totalSales, 1100);
  assert.equal(day5Summary.totalCost, 770);
  assert.equal(day5Summary.totalProfit, 330);
  assert.equal(day5Summary.khataRecoveries, 1100);

  // All-Time MUST equal exact total Rs. 2,000 (400 + 500 + 1100), cost 1400, profit 600 — ZERO double-counting!
  const allTime = computeSalesSummary(sales, khataPayments, 'all', day5);
  assert.equal(allTime.totalSales, 2000);
  assert.equal(allTime.totalCost, 1400);
  assert.equal(allTime.totalProfit, 600);
  assert.equal(allTime.marginPct, 30);

  // Shift 1 still 400 (no double count); Shift 5 shows 1100 (500 Cash + 600 Wallet)
  const shift1After = getShiftStats(shiftDay1, sales, khataPayments);
  assert.equal(shift1After.totalSales, 400);
  assert.equal(shift1After.cashIn, 400);
  const shift5After = getShiftStats(shiftDay5, sales, khataPayments);
  assert.equal(shift5After.totalSales, 1100);
  assert.equal(shift5After.cashIn, 500);
  assert.equal(shift5After.digitalIn, 600);
  assert.equal(shift5After.totalProfit, 330);

  // Cashbook total cash in hand = 400 (Day 1 partial) + 500 (Day 3 Cash) + 500 (Day 5 Cash) = 1400 (NO double-counting!)
  const cashbookAll = computeCashbookSummary({
    sales,
    khataPayments,
    khataEntries: [],
    cashbookEntries: [],
    period: 'all',
    includeAutoPosCash: true,
    refDate: day5,
  });
  assert.equal(cashbookAll.totalCashInHand, 1400);

  // Business Dashboard on Day 5 (today preset) records only Day 5 Udhaar recoveries (1100), not Day 1 bills
  const dashState = normalizePosState({ sales, khataPayments });
  const dashDay5 = computeBusinessDashboardMetrics(dashState, 'today', undefined, undefined, day5);
  assert.equal(dashDay5.totalSales, 1100);
  assert.equal(dashDay5.grossSalesProfit, 330);

  // Printed Sales Report on Day 5 shows Udhaar Received in Sales
  const reportDay5 = buildSalesReportPrintDoc(
    sales,
    khataPayments,
    'daily',
    getDefaultStore(),
    false,
    'PKR',
    day5
  );
  assert.ok(reportDay5.lines.some((l) => (l.text || '').includes('UDHAAR RECEIVED IN SALES')));
  assert.ok(reportDay5.lines.some((l) => l.left === 'TOTAL NET SALES:' && l.right === 'Rs. 1,100.00'));

  // Deleting Day 5 payment reverses it cleanly back out of Day 5 sales
  const deleted = deleteKhataPaymentFromState({
    sales,
    khataPayments,
    paymentId: recDay5Usman.khataPayments[0].id,
  });
  const day5AfterDelete = computeSalesSummary(deleted.sales, deleted.khataPayments, 'daily', day5);
  assert.equal(day5AfterDelete.totalSales, 500);
  const allAfterDelete = computeSalesSummary(deleted.sales, deleted.khataPayments, 'all', day5);
  assert.equal(allAfterDelete.totalSales, 1400);
  assert.equal(allAfterDelete.udhaarPending, 600);
});

test('voidSaleInState and unvoidSaleInState toggle inventory stock, Udhaar balances, and normalizePosState cleanly', () => {
  const medicines: Medicine[] = [
    {
      id: 'MED-V1',
      name: 'Augmentin 625mg',
      generic: 'Co-Amoxiclav',
      category: 'Antibiotic',
      pack: 'Strip',
      batch: 'AUG-1',
      expiry: '2028-06-01',
      cost: 200,
      price: 300,
      stock: 15,
      lowThreshold: 3,
      rx: true,
    },
    {
      id: 'SVC-V1',
      name: 'Consultation Fee',
      generic: '',
      category: 'Service',
      pack: '1',
      batch: 'SVC',
      expiry: '',
      cost: 0,
      price: 200,
      stock: 0,
      lowThreshold: 1,
      rx: false,
      itemType: 'service',
    },
  ];

  const udhaarSale: Sale = {
    id: 'INV-VOID-1',
    date: '2026-12-12T10:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Bilal Khan',
    customerPhone: '03001112233',
    doctorName: '',
    items: [
      { medId: 'MED-V1', name: 'Augmentin 625mg', batch: 'AUG-1', cost: 200, price: 300, qty: 3, discPct: 0, rx: true },
      { medId: 'SVC-V1', name: 'Consultation Fee', batch: 'SVC', cost: 0, price: 200, qty: 1, discPct: 0, rx: false, itemType: 'service' },
    ],
    subtotal: 1100,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1100,
    totalCost: 600,
    netProfit: 500,
    paymentMethod: 'Udhaar',
    amountPaid: 400,
    pendingBalance: 700,
    changeDue: 0,
    status: 'Partial',
  };

  // Void: restores 3 units to MED-V1 (15 -> 18), leaves service stock at 0, sets Voided + voidMeta
  const voidedRes = voidSaleInState({
    medicines,
    sales: [udhaarSale],
    saleId: 'INV-VOID-1',
    nowMs: 1700000100000,
  });
  assert.ok(voidedRes.voidedSale);
  assert.equal(voidedRes.medicines.find((m) => m.id === 'MED-V1')?.stock, 18);
  assert.equal(voidedRes.medicines.find((m) => m.id === 'SVC-V1')?.stock, 0);
  assert.equal(voidedRes.sales[0].status, 'Voided');
  assert.equal(voidedRes.sales[0].pendingBalance, 0);
  assert.equal(voidedRes.sales[0].statusUpdatedAt, 1700000100000);
  assert.deepEqual(voidedRes.sales[0].voidMeta, {
    voidedAt: new Date(1700000100000).toISOString(),
    previousStatus: 'Partial',
    previousPendingBalance: 700,
  });

  // normalizePosState preserves voidMeta & statusUpdatedAt
  const normalized = normalizePosState({ medicines: voidedRes.medicines, sales: voidedRes.sales });
  assert.equal(normalized.sales[0].statusUpdatedAt, 1700000100000);
  assert.equal(normalized.sales[0].voidMeta?.previousStatus, 'Partial');
  assert.equal(normalized.sales[0].voidMeta?.previousPendingBalance, 700);

  // Unvoid: deducts 3 units back (18 -> 15) and restores Partial + 700 pendingBalance
  const unvoidedRes = unvoidSaleInState({
    medicines: normalized.medicines,
    sales: normalized.sales,
    saleId: 'INV-VOID-1',
    nowMs: 1700000200000,
  });
  assert.ok(unvoidedRes.restoredSale);
  assert.equal(unvoidedRes.medicines.find((m) => m.id === 'MED-V1')?.stock, 15);
  assert.equal(unvoidedRes.sales[0].status, 'Partial');
  assert.equal(unvoidedRes.sales[0].pendingBalance, 700);
  assert.equal(unvoidedRes.sales[0].statusUpdatedAt, 1700000200000);
  assert.equal(unvoidedRes.sales[0].voidMeta, undefined);
});

test('isBankOrDigitalMethod and computeSalesSummary split Cash and Bank/Wallet accurately per day and overall', () => {
  assert.equal(isBankOrDigitalMethod('Cash'), false);
  assert.equal(isBankOrDigitalMethod('Bank'), true);
  assert.equal(isBankOrDigitalMethod('Wallet'), true);
  assert.equal(isBankOrDigitalMethod('Card'), true);
  assert.equal(isBankOrDigitalMethod('Udhaar'), false);
  assert.equal(isBankOrDigitalMethod('Udhaar', 'BNK-1'), true);

  const day1 = new Date(2026, 11, 12, 12, 0, 0);
  const day2 = new Date(2026, 11, 13, 12, 0, 0);

  const makeSale = (overrides: Partial<Sale>): Sale => ({
    id: 'INV-BC-1',
    date: day1.toISOString(),
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Walk-in',
    customerPhone: '',
    doctorName: '',
    items: [
      { medId: 'M1', name: 'Panadol', batch: 'B1', cost: 60, price: 100, qty: 10, discPct: 0, rx: false },
    ],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 600,
    netProfit: 400,
    paymentMethod: 'Cash',
    amountPaid: 1000,
    pendingBalance: 0,
    changeDue: 0,
    status: 'Paid',
    ...overrides,
  });

  const sales: Sale[] = [
    // Day 1: Cash 1000 + Wallet 1500 + Udhaar 2000 (500 cash advance, 1500 pending) + Voided 999 (ignored)
    makeSale({ id: 'INV-D1-CASH', date: new Date(2026, 11, 12, 10, 0, 0).toISOString(), grandTotal: 1000, amountPaid: 1000, paymentMethod: 'Cash' }),
    makeSale({ id: 'INV-D1-WALLET', date: new Date(2026, 11, 12, 11, 0, 0).toISOString(), grandTotal: 1500, amountPaid: 1500, paymentMethod: 'Wallet', bankAccountId: 'BNK-EP', bankAccountName: 'EasyPaisa' }),
    makeSale({
      id: 'INV-D1-UDHAAR',
      date: new Date(2026, 11, 12, 13, 0, 0).toISOString(),
      customerName: 'Hashim Sahab',
      grandTotal: 2000,
      // 500 cash advance on Day 1 + 1500 recovered on Day 2 (1000 Wallet + 500 Cash)
      amountPaid: 2000,
      pendingBalance: 0,
      paymentMethod: 'Udhaar',
      status: 'Paid',
    }),
    makeSale({
      id: 'INV-D1-VOID',
      date: new Date(2026, 11, 12, 14, 0, 0).toISOString(),
      grandTotal: 999,
      amountPaid: 999,
      paymentMethod: 'Bank',
      status: 'Voided',
    }),
    // Day 2: Bank 2500 + Cash 800
    makeSale({ id: 'INV-D2-BANK', date: new Date(2026, 11, 13, 9, 0, 0).toISOString(), grandTotal: 2500, amountPaid: 2500, paymentMethod: 'Bank', bankAccountId: 'BNK-MZ', bankAccountName: 'Meezan Bank' }),
    makeSale({ id: 'INV-D2-CASH', date: new Date(2026, 11, 13, 10, 0, 0).toISOString(), grandTotal: 800, amountPaid: 800, paymentMethod: 'Cash' }),
  ];

  // Day 2 Udhaar recovery: 1000 via Wallet (EasyPaisa) + 500 via Cash
  const khataPayments: KhataPayment[] = [
    {
      id: 'KP-D2-WALLET',
      date: new Date(2026, 11, 13, 11, 0, 0).toISOString(),
      shiftId: 'SH-1',
      customerKey: 'hashim sahab',
      customerName: 'Hashim Sahab',
      amount: 1000,
      method: 'Wallet',
      bankAccountId: 'BNK-EP',
      bankAccountName: 'EasyPaisa',
      note: 'EasyPaisa recovery',
    },
    {
      id: 'KP-D2-CASH',
      date: new Date(2026, 11, 13, 12, 0, 0).toISOString(),
      shiftId: 'SH-1',
      customerKey: 'hashim sahab',
      customerName: 'Hashim Sahab',
      amount: 500,
      method: 'Cash',
      note: 'Cash recovery',
    },
  ];

  // Day 2 daily summary: Cash = 800 + 500 = 1300; Bank = 2500 + 1000 = 3500; Total = 4800
  const day2Summary = computeSalesSummary(sales, khataPayments, 'daily', day2);
  assert.equal(day2Summary.totalCashReceived, 1300);
  assert.equal(day2Summary.totalBankReceived, 3500);
  assert.equal(day2Summary.totalSales, 4800);
  assert.equal(day2Summary.dayByDay.length, 1);
  assert.equal(day2Summary.dayByDay[0].cash, 1300);
  assert.equal(day2Summary.dayByDay[0].bank, 3500);
  assert.equal(day2Summary.dayByDay[0].sales, 4800);

  // All-time summary across both days:
  // Day 1: Cash = 1000 + 500 = 1500; Bank = 1500; Total = 3000
  // Day 2: Cash = 1300; Bank = 3500; Total = 4800
  // Overall: Cash = 2800; Bank = 5000; Total = 7800
  const allSummary = computeSalesSummary(sales, khataPayments, 'all', day2);
  assert.equal(allSummary.totalCashReceived, 2800);
  assert.equal(allSummary.totalBankReceived, 5000);
  assert.equal(allSummary.totalSales, 7800);
  assert.equal(round2(allSummary.totalCashReceived + allSummary.totalBankReceived), allSummary.totalSales);
  assert.equal(allSummary.dayByDay.length, 2);
  assert.equal(allSummary.dayByDay[0].cash, 1300);
  assert.equal(allSummary.dayByDay[0].bank, 3500);
  assert.equal(allSummary.dayByDay[1].cash, 1500);
  assert.equal(allSummary.dayByDay[1].bank, 1500);
});

test('DigiKhata bill creation and editing supports Unpaid/Cash/Online modes, Advance, Disc %, Tax, and exact stock reconciliation', () => {
  const medicines: Medicine[] = [
    {
      id: 'MED-NS100',
      name: 'Ns 100ml',
      generic: 'NaCl',
      category: 'IV Fluids',
      pack: 'Bottle',
      batch: 'B1',
      expiry: '2028-01-01',
      cost: 50,
      price: 84,
      stock: 20,
      lowThreshold: 2,
      rx: false,
    },
    {
      id: 'MED-DRIP',
      name: 'Dripsets (shifa)',
      generic: 'IV Set',
      category: 'Surgical',
      pack: 'Pc',
      batch: 'B2',
      expiry: '2028-01-01',
      cost: 80,
      price: 120,
      stock: 15,
      lowThreshold: 2,
      rx: false,
    },
  ];

  // 1) Cash full bill (Bill No. 423 like video): 1x Ns 100ml (84) + 2x Dripsets (240) + Service charges (300) = 624
  const createdCash = createKhataDirectBillInState({
    medicines,
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Amber Lissa18 A Amg',
    customerPhone: '03469190949',
    customBillNumber: 'Bill-423',
    items: [
      { medId: 'MED-NS100', name: 'Ns 100ml', batch: 'B1', cost: 50, price: 84, qty: 1 },
      { medId: 'MED-DRIP', name: 'Dripsets (shifa)', batch: 'B2', cost: 80, price: 120, qty: 2 },
      { medId: 'SVC-1', name: 'Service charges', batch: 'SERVICE', cost: 0, price: 300, qty: 1, itemType: 'service' },
    ],
    billPaymentMode: 'Cash',
    paidNow: 624,
  });

  assert.equal(createdCash.createdSale.id, 'Bill-423');
  assert.equal(createdCash.createdSale.paymentMethod, 'Cash');
  assert.equal(createdCash.createdSale.status, 'Paid');
  assert.equal(createdCash.createdSale.grandTotal, 624);
  assert.equal(createdCash.createdSale.pendingBalance, 0);
  assert.equal(createdCash.medicines[0].stock, 19);
  assert.equal(createdCash.medicines[1].stock, 13);

  // Verify Cash bill still appears in Customer Ledger with Gave=624, Got=624, Bal=0
  const cashAccounts = getGroupedKhataAccounts(createdCash.sales, []);
  assert.equal(cashAccounts.length, 1);
  assert.equal(cashAccounts[0].pendingBalance, 0);
  const cashLedger = buildPartyStatementLedger(cashAccounts[0], [], 'newest');
  assert.equal(cashLedger.length, 1);
  assert.equal(cashLedger[0].gaveAmount, 624);
  assert.equal(cashLedger[0].gotAmount, 624);
  assert.equal(cashLedger[0].runningBalance, 0);

  // 2) Edit Bill-423 in-Khata: increase Dripsets from 2 -> 3 (+120 = 744), switch to Unpaid with Advance 200 -> Due 544
  const editedUnpaid = updateKhataDirectBillInState({
    medicines: createdCash.medicines,
    sales: createdCash.sales,
    saleId: 'Bill-423',
    items: [
      { medId: 'MED-NS100', name: 'Ns 100ml', batch: 'B1', cost: 50, price: 84, qty: 1 },
      { medId: 'MED-DRIP', name: 'Dripsets (shifa)', batch: 'B2', cost: 80, price: 120, qty: 3 },
      { medId: 'SVC-1', name: 'Service charges', batch: 'SERVICE', cost: 0, price: 300, qty: 1, itemType: 'service' },
    ],
    billPaymentMode: 'Unpaid',
    paidNow: 200,
    note: 'Updated after follow-up',
  });

  assert.equal(editedUnpaid.updatedSale.grandTotal, 744);
  assert.equal(editedUnpaid.updatedSale.amountPaid, 200);
  assert.equal(editedUnpaid.updatedSale.pendingBalance, 544);
  assert.equal(editedUnpaid.updatedSale.status, 'Partial');
  assert.equal(editedUnpaid.updatedSale.paymentMethod, 'Udhaar');
  assert.equal(editedUnpaid.medicines[0].stock, 19);
  assert.equal(editedUnpaid.medicines[1].stock, 12); // 15 - 3 = 12

  // 3) Edit Bill-423 to Online full paid linked to Bank account + 10% discount
  const editedOnline = updateKhataDirectBillInState({
    medicines: editedUnpaid.medicines,
    sales: editedUnpaid.sales,
    saleId: 'Bill-423',
    items: [
      { medId: 'MED-NS100', name: 'Ns 100ml', batch: 'B1', cost: 50, price: 100, qty: 2 },
    ],
    overallDiscountRs: 10,
    overallDiscountType: 'pct',
    gstRate: 0,
    billPaymentMode: 'Online',
    bankAccountId: 'BNK-EP',
    bankAccountName: 'EasyPaisa',
    paidNow: 180,
  });

  assert.equal(editedOnline.updatedSale.grandTotal, 180);
  assert.equal(editedOnline.updatedSale.paymentMethod, 'Bank');
  assert.equal(editedOnline.updatedSale.bankAccountId, 'BNK-EP');
  assert.equal(editedOnline.updatedSale.status, 'Paid');
  assert.equal(editedOnline.updatedSale.pendingBalance, 0);
  assert.equal(editedOnline.medicines[0].stock, 18); // 20 - 2 = 18
  assert.equal(editedOnline.medicines[1].stock, 15); // Dripsets fully restored!

  // 4) Quick Set Date helper updates or creates party due date cleanly
  const partiesWithDate = setKhataPartyDueDateInState({
    khataParties: [],
    account: {
      key: 'amber lissa18 a amg',
      displayName: 'Amber Lissa18 A Amg',
      phone: '03469190949',
      partyType: 'customer',
    },
    dueDate: '2026-12-20',
  });
  assert.equal(partiesWithDate.length, 1);
  assert.equal(partiesWithDate[0].dueDate, '2026-12-20');
});

test('Discountmart regression: discount add/remove, legacy corrupted state healing, and statement PDF totals match running balance exactly', () => {
  const store = { ...getDefaultStore(), name: 'Drop Detergents' };
  const inv1: Sale = {
    id: 'INV-2026-1001',
    date: '2026-12-06T12:29:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Discountmart',
    customerPhone: '03278842722',
    doctorName: '',
    items: [
      { medId: 'M-SJ', name: 'Shower Jell', batch: 'B1', cost: 180, price: 250, qty: 1, discPct: 0, rx: false },
      { medId: 'M-HW', name: 'Handwash', batch: 'B2', cost: 140, price: 200, qty: 3, discPct: 0, rx: false },
    ],
    subtotal: 850,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 850,
    totalCost: 600,
    netProfit: 250,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 850,
    changeDue: 0,
    status: 'Unpaid',
  };
  const inv2: Sale = {
    id: 'INV-2026-1002',
    date: '2026-12-11T12:29:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Discountmart',
    customerPhone: '03278842722',
    doctorName: '',
    items: [
      { medId: 'M-HW', name: 'Handwash', batch: 'B2', cost: 140, price: 200, qty: 6, discPct: 0, rx: false },
    ],
    subtotal: 1200,
    totalDiscount: 50,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1150,
    totalCost: 840,
    netProfit: 310,
    paymentMethod: 'Udhaar',
    amountPaid: 0,
    pendingBalance: 1150,
    changeDue: 0,
    status: 'Unpaid',
  };

  // Apply Rs. 850 FIFO Khata Recovery on 2026-12-12
  const paidRes = applyFifoKhataPayment({
    sales: [inv2, inv1],
    khataPayments: [],
    customerKey: 'discountmart',
    amount: 850,
    method: 'Cash',
    note: 'FIFO Bill Settlement',
    shiftId: 'SH-1',
    nowIso: '2026-12-12T10:00:00.000Z',
  });

  // 1) Discount INV-2026-1001 by Rs. 50 -> Billed 800 + 1150 = 1950; Vasooli 850 cascades 50 to INV-2026-1002; Pending = 1100!
  const discAdded = updateSaleDiscountInState({
    sales: paidRes.sales,
    khataPayments: paidRes.khataPayments,
    saleId: 'INV-2026-1001',
    newDiscount: 50,
  });
  const accDisc = getGroupedKhataAccounts(discAdded.sales, paidRes.khataPayments)[0];
  assert.equal(accDisc.totalBilled, 1950);
  assert.equal(accDisc.totalPaidOnBills, 850);
  assert.equal(accDisc.pendingBalance, 1100);
  assert.equal(accDisc.payableBalance, 0);
  const discStmt = buildKhataStatementPrintDoc(accDisc, store, 'PKR', paidRes.khataPayments);
  assert.equal(discStmt.khataStatement?.totalBilled, 1950);
  assert.equal(discStmt.khataStatement?.totalVasooli, 850);
  assert.equal(discStmt.khataStatement?.netPending, 1100);
  assert.equal(discStmt.khataStatement?.rows.at(-1)?.balance, 1100);

  // 2) Revert INV-2026-1001 discount back to 0 -> Billed 2000; Vasooli 850; Pending = 1150; zero changeDue!
  const discReverted = updateSaleDiscountInState({
    sales: discAdded.sales,
    khataPayments: paidRes.khataPayments,
    saleId: 'INV-2026-1001',
    newDiscount: 0,
  });
  const healedInv1 = discReverted.sales.find((s) => s.id === 'INV-2026-1001')!;
  const healedInv2 = discReverted.sales.find((s) => s.id === 'INV-2026-1002')!;
  assert.equal(healedInv1.amountPaid, 850);
  assert.equal(healedInv1.pendingBalance, 0);
  assert.equal(healedInv1.changeDue, 0);
  assert.equal(healedInv2.amountPaid, 0);
  assert.equal(healedInv2.pendingBalance, 1150);

  // 3) Loading pre-corrupted legacy state from bug report ({ amountPaid: 800, changeDue: 50, pendingBalance: 50 })
  // into normalizePosState repairs it automatically!
  const corruptedLegacyState = normalizePosState({
    sales: [
      { ...inv1, amountPaid: 800, changeDue: 50, pendingBalance: 50, status: 'Partial' },
      inv2,
    ],
    khataPayments: paidRes.khataPayments,
  });
  const accRepaired = getGroupedKhataAccounts(corruptedLegacyState.sales, corruptedLegacyState.khataPayments)[0];
  assert.equal(accRepaired.totalBilled, 2000);
  assert.equal(accRepaired.totalPaidOnBills, 850);
  assert.equal(accRepaired.pendingBalance, 1150);
  assert.equal(accRepaired.payableBalance, 0);

  const ledger = buildPartyStatementLedger(accRepaired, corruptedLegacyState.khataPayments, 'newest');
  assert.equal(ledger[0].runningBalance, 1150);
  assert.equal(ledger[1].runningBalance, 2000);
  assert.equal(ledger[2].runningBalance, 850);

  const repairedStmt = buildKhataStatementPrintDoc(accRepaired, store, 'PKR', corruptedLegacyState.khataPayments);
  assert.equal(repairedStmt.khataStatement?.totalBilled, 2000);
  assert.equal(repairedStmt.khataStatement?.totalVasooli, 850);
  assert.equal(repairedStmt.khataStatement?.netPending, 1150);
  assert.equal(repairedStmt.khataStatement?.rows.at(-1)?.balance, 1150);
  assert.ok(repairedStmt.lines.some((l) => l.left === 'Total Billed:' && l.right === 'Rs. 2,000.00'));
  assert.ok(repairedStmt.lines.some((l) => l.left === 'Total Vasooli:' && l.right === 'Rs. 850.00'));
  assert.ok(repairedStmt.lines.some((l) => l.left === 'NET PENDING UDHAR:' && l.right === 'Rs. 1,150.00'));
});

test('Mixed Cash, Partial Udhaar, and Khata Recovery calculate checkout vs FIFO accurately in ledger and statement PDF', () => {
  const store = getDefaultStore();
  const cashBill: Sale = {
    id: 'INV-MIX-1',
    date: '2026-12-01T10:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Mixed Party',
    customerPhone: '03001234567',
    doctorName: '',
    items: [{ medId: 'M1', name: 'Item A', batch: 'B1', cost: 700, price: 1000, qty: 1, discPct: 0, rx: false }],
    subtotal: 1000,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: 1000,
    totalCost: 700,
    netProfit: 300,
    paymentMethod: 'Cash',
    amountPaid: 1000,
    pendingBalance: 0,
    changeDue: 0,
    status: 'Paid',
    paymentLog: [{ id: 'LOG-INV-MIX-1-INIT', date: '2026-12-01T10:00:00.000Z', type: 'got', amount: 1000, method: 'Cash', note: 'Paid at bill' }],
  };
  const partialBill: Sale = {
    ...cashBill,
    id: 'INV-MIX-2',
    date: '2026-12-02T10:00:00.000Z',
    paymentMethod: 'Udhaar',
    amountPaid: 400,
    pendingBalance: 600,
    status: 'Partial',
    paymentLog: [{ id: 'LOG-INV-MIX-2-INIT', date: '2026-12-02T10:00:00.000Z', type: 'got', amount: 400, method: 'Cash', note: 'Paid at bill' }],
  };

  const rec = applyFifoKhataPayment({
    sales: [partialBill, cashBill],
    khataPayments: [],
    customerKey: 'mixed party',
    amount: 300,
    method: 'Cash',
    note: 'Installment',
    shiftId: 'SH-1',
    nowIso: '2026-12-03T10:00:00.000Z',
  });

  // Checkout-only paid amounts must ignore the Rs. 300 KP recovery!
  assert.equal(getSaleCheckoutPaidAmount(rec.sales.find((s) => s.id === 'INV-MIX-1')!, rec.khataPayments), 1000);
  assert.equal(getSaleCheckoutPaidAmount(rec.sales.find((s) => s.id === 'INV-MIX-2')!, rec.khataPayments), 400);

  const acc = getGroupedKhataAccounts(rec.sales, rec.khataPayments)[0];
  assert.equal(acc.totalBilled, 2000);
  assert.equal(acc.totalPaidOnBills, 1700);
  assert.equal(acc.pendingBalance, 300);

  const ledger = buildPartyStatementLedger(acc, rec.khataPayments, 'oldest');
  assert.equal(ledger[0].gaveAmount, 1000);
  assert.equal(ledger[0].gotAmount, 1000);
  assert.equal(ledger[0].runningBalance, 0);
  assert.equal(ledger[1].gaveAmount, 1000);
  assert.equal(ledger[1].gotAmount, 400);
  assert.equal(ledger[1].runningBalance, 600);
  assert.equal(ledger[2].gaveAmount, 0);
  assert.equal(ledger[2].gotAmount, 300);
  assert.equal(ledger[2].runningBalance, 300);

  const stmt = buildKhataStatementPrintDoc(acc, store, 'PKR', rec.khataPayments);
  assert.equal(stmt.khataStatement?.rows[1].billPlus, 1000);
  assert.equal(stmt.khataStatement?.rows[1].paidMinus, 400);
  assert.equal(stmt.khataStatement?.rows[1].balance, 600);
  assert.ok(stmt.lines.some((l) => l.left === '  Paid at bill:' && l.right === 'Got Rs. 400.00'));
});

test('Discount overpayment cascades FIFO to newer bills, tracks Left to Give, and edit/void/unvoid re-reconcile KP recoveries without double-counting', () => {
  const medicines: Medicine[] = [
    { id: 'M-1', name: 'Soap', generic: '', category: 'General', pack: '1', batch: 'B1', expiry: '2029-01-01', cost: 60, price: 100, stock: 20, lowThreshold: 2, rx: false },
  ];
  const b1 = createKhataDirectBillInState({
    medicines,
    sales: [],
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Cascade Mart',
    items: [{ medId: 'M-1', name: 'Soap', batch: 'B1', cost: 60, price: 100, qty: 5 }],
    billPaymentMode: 'Unpaid',
    paidNow: 0,
    dateIso: '2026-12-01T10:00:00.000Z',
  });
  const b2 = createKhataDirectBillInState({
    medicines: b1.medicines,
    sales: b1.sales,
    shiftId: 'SH-1',
    pharmacist: 'Danish',
    customerName: 'Cascade Mart',
    items: [{ medId: 'M-1', name: 'Soap', batch: 'B1', cost: 60, price: 100, qty: 5 }],
    billPaymentMode: 'Unpaid',
    paidNow: 0,
    dateIso: '2026-12-02T10:00:00.000Z',
  });

  // Total billed = 1000; pay 700 via Khata Recovery -> Bill 1 paid 500, Bill 2 paid 200 (due 300)
  const paid = applyFifoKhataPayment({
    sales: b2.sales,
    khataPayments: [],
    customerKey: 'cascade mart',
    amount: 700,
    method: 'Cash',
    note: 'Bulk recovery',
    shiftId: 'SH-1',
    nowIso: '2026-12-03T10:00:00.000Z',
  });

  // Discount Bill 1 by Rs. 400 (total becomes 100):
  // Bill 1 takes 100 of the 700 KP, cascading 600 to Bill 2 -> Bill 2 (500) settled, 100 becomes payableBalance (Left to Give)!
  const afterDisc = updateSaleDiscountInState({
    sales: paid.sales,
    khataPayments: paid.khataPayments,
    saleId: b1.createdSale.id,
    newDiscount: 400,
  });
  const accOver = getGroupedKhataAccounts(afterDisc.sales, paid.khataPayments)[0];
  assert.equal(accOver.totalBilled, 600);
  assert.equal(accOver.totalPaidOnBills, 700);
  assert.equal(accOver.pendingBalance, 0);
  assert.equal(accOver.payableBalance, 100);

  // Edit Bill 1 in-Khata back to 500 with paidNow: 0 -> KP 700 cleanly re-allocates 500 to Bill 1 and 200 to Bill 2!
  const edited = updateKhataDirectBillInState({
    medicines: b2.medicines,
    sales: afterDisc.sales,
    khataPayments: paid.khataPayments,
    saleId: b1.createdSale.id,
    items: [{ medId: 'M-1', name: 'Soap', batch: 'B1', cost: 60, price: 100, qty: 5 }],
    overallDiscountRs: 0,
    billPaymentMode: 'Unpaid',
    paidNow: 0,
  });
  const accEdited = getGroupedKhataAccounts(edited.sales, paid.khataPayments)[0];
  assert.equal(accEdited.totalBilled, 1000);
  assert.equal(accEdited.totalPaidOnBills, 700);
  assert.equal(accEdited.pendingBalance, 300);
  assert.equal(accEdited.payableBalance, 0);

  // Void Bill 2 -> Total billed 500, Paid 700 -> Left to Give 200; Unvoid Bill 2 -> back to Pending 300!
  const voided = voidSaleInState({
    medicines: edited.medicines,
    sales: edited.sales,
    khataPayments: paid.khataPayments,
    saleId: b2.createdSale.id,
  });
  const accVoided = getGroupedKhataAccounts(voided.sales, paid.khataPayments)[0];
  assert.equal(accVoided.totalBilled, 500);
  assert.equal(accVoided.totalPaidOnBills, 700);
  assert.equal(accVoided.pendingBalance, 0);
  assert.equal(accVoided.payableBalance, 200);

  const unvoided = unvoidSaleInState({
    medicines: voided.medicines,
    sales: voided.sales,
    khataPayments: paid.khataPayments,
    saleId: b2.createdSale.id,
  });
  const accRestored = getGroupedKhataAccounts(unvoided.sales, paid.khataPayments)[0];
  assert.equal(accRestored.totalBilled, 1000);
  assert.equal(accRestored.totalPaidOnBills, 700);
  assert.equal(accRestored.pendingBalance, 300);
  assert.equal(accRestored.payableBalance, 0);
});

test('computeLineDiscountAmount and computeDiscPctFromAmount convert accurately two-way and clamp bounds', () => {
  // 250 * 1 with 5% -> Rs. 12.50 (matches screenshot example)
  assert.equal(computeLineDiscountAmount(250, 1, 5), 12.5);
  assert.equal(computeDiscPctFromAmount(250, 1, 12.5), 5);
  // 250 * 1 with Rs. 25 discount -> 10%
  assert.equal(computeDiscPctFromAmount(250, 1, 25), 10);
  assert.equal(computeLineDiscountAmount(250, 1, 10), 25);
  // Multi-qty: 300 * 3 = 900; Rs. 90 -> 10%
  assert.equal(computeDiscPctFromAmount(300, 3, 90), 10);
  assert.equal(computeLineDiscountAmount(300, 3, 10), 90);
  // Clamping over 100% / over line gross
  assert.equal(computeLineDiscountAmount(200, 2, 150), 400);
  assert.equal(computeDiscPctFromAmount(200, 2, 999), 100);
  // Negative and zero-gross safety
  assert.equal(computeLineDiscountAmount(200, 0, 10), 0);
  assert.equal(computeDiscPctFromAmount(0, 5, 50), 0);
  assert.equal(computeLineDiscountAmount(200, 1, -10), 0);
  assert.equal(computeDiscPctFromAmount(200, 1, -10), 0);
});






