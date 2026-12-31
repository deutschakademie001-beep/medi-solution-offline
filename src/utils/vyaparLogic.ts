import type {
  BankAccount,
  BankTransaction,
  BankTxType,
  BillingDoc,
  BillingDocItem,
  BillingDocType,
  BusinessType,
  CurrencyCode,
  InvoicePrintTheme,
  ItemType,
  LoanAccount,
  Medicine,
  OnlineStoreOrder,
  PosStateData,
  PrintPaperSetting,
  PurchaseDoc,
  PurchaseDocItem,
  PurchaseDocType,
  Sale,
  SaleItem,
  StaffRole,
  StockAdjustmentReason,
  StockAdjustmentRecord,
  VyaparSettings,
} from '../types/pos';
import {
  getBusinessProfile,
  resolveOnlineStoreTaglineForBusiness,
  resolvePartyGroupsForBusiness,
  resolveSignatureTitleForBusiness,
  resolveTermsForBusiness,
} from './businessProfiles.ts';
import {
  buildKhataRecoveryAllocationMap,
  computeCashbookSummary,
  getGroupedKhataAccounts,
  getSaleCostAndProfit,
  resolveKhataPartyKey,
  round2,
  roundQty,
} from './posLogic.ts';
import { sanitizePaymentQrImageUrl } from './qrImageHelper.ts';

export function normalizePrintTheme(
  raw: unknown,
  fallback: InvoicePrintTheme = 'thermal_80mm'
): InvoicePrintTheme {
  if (
    raw === 'thermal_80mm' ||
    raw === 'thermal_58mm' ||
    raw === 'a4_gst' ||
    raw === 'a4_landscape' ||
    raw === 'a5_compact' ||
    raw === 'letter_standard'
  ) {
    return raw;
  }
  return fallback;
}

export function normalizePrintPaperMode(
  raw: unknown,
  fallback: PrintPaperSetting = 'auto'
): PrintPaperSetting {
  if (raw === 'auto') return 'auto';
  if (
    raw === 'thermal_80mm' ||
    raw === 'thermal_58mm' ||
    raw === 'a4_gst' ||
    raw === 'a4_landscape' ||
    raw === 'a5_compact' ||
    raw === 'letter_standard'
  ) {
    return raw;
  }
  return fallback;
}

export function getDefaultVyaparSettings(businessType?: BusinessType): VyaparSettings {
  const profile = getBusinessProfile(businessType);
  return {
    defaultInvoiceType: 'gst',
    invoicePrintTheme: 'thermal_80mm',
    printPaperMode: 'auto',
    khataPrintTheme: 'a4_landscape',
    khataStatementFooterNote: '',
    invoiceHeaderStyle: 'modern_clean',
    invoiceAccentColor: 'emerald',
    showTaxNumberOnBill: true,
    showLicenseOnBill: true,
    showKhataBalanceOnBill: true,
    showTermsOnBill: true,
    showCashierOnBill: true,
    showPaymentQrOnBill: true,
    showCustomerDetailsOnThermal: true,
    customBillFooterMessage: '',
    invoiceBankAccount: '',
    invoiceBankAccountName: '',
    invoiceBankDetails: '',
    b2bB2cMode: 'both',
    invoicePrefix: 'INV-',
    estimatePrefix: 'EST-',
    purchasePrefix: 'PUR-',
    termsAndConditions: profile.defaultTermsAndConditions,
    signatureName: 'Authorized Signatory',
    signatureTitle: profile.defaultSignatureTitle,
    logoText: '',
    paymentQrLabel: 'Scan & Pay (Raast / UPI / Wallet)',
    paymentQrValue: '',
    paymentQrImageUrl: '',
    paymentLinkBase: '',
    taxSlabs: [0, 5, 12, 17, 18],
    partyGroups: [...profile.defaultPartyGroups],
    expenseCategories: [
      'Rent',
      'Staff Salaries',
      'Electricity & Utilities',
      'Transport & Delivery',
      'Packaging & Supplies',
      'Maintenance',
      'Marketing',
      'Miscellaneous',
    ],
    otherIncomeCategories: [
      'Commission Received',
      'Supplier Rebate / Bonus',
      'Interest Income',
      'Scrap / Empty Box Sale',
      'Service Consultation',
    ],
    reminderTemplate:
      'Assalam-o-Alaikum {partyName}, gentle reminder that {amount} is pending with {storeName}. Kindly clear your balance at your convenience. Thank you!',
    transactionSmsTemplate:
      'Thank you {partyName} for shopping at {storeName}. Bill {invoiceId}: {amount}. Balance due: {balance}.',
    customPartyFields: ['Area / Route', 'Credit Days'],
    customItemFields: ['Rack / Shelf', 'Manufacturer'],
    onlineStoreEnabled: true,
    onlineStoreTagline: profile.defaultOnlineStoreTagline,
  };
}

export function normalizeVyaparSettings(raw: unknown, businessType?: BusinessType): VyaparSettings {
  const def = getDefaultVyaparSettings(businessType);
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const cleanArrStr = (v: unknown, fallback: string[], max = 25) => {
    if (!Array.isArray(v)) return fallback;
    const cleaned = Array.from(new Set(v.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, max);
    return cleaned.length > 0 ? cleaned : fallback;
  };
  const cleanNumArr = (v: unknown, fallback: number[]) => {
    if (!Array.isArray(v)) return fallback;
    const cleaned = Array.from(
      new Set(v.map((x) => round2(Math.max(0, Number(x) || 0))).filter((n) => n >= 0 && n <= 100))
    ).slice(0, 12);
    return cleaned.length > 0 ? cleaned : fallback;
  };

  const headerStyles = [
    'modern_clean',
    'compact_mart',
    'classic_tax',
    'official_seal',
    'grocery_hex_orange',
    'bookshop_sale_invoice',
  ] as const;
  const accentColors = ['emerald', 'navy', 'slate', 'crimson', 'indigo', 'orange'] as const;

  const normalizedInvoiceTheme = normalizePrintTheme(r.invoicePrintTheme, 'thermal_80mm');
  const rawPrintPaperMode =
    (r.printPaperMode === undefined || r.printPaperMode === 'auto') &&
    normalizedInvoiceTheme !== 'thermal_80mm'
      ? normalizedInvoiceTheme
      : r.printPaperMode;
  return {
    defaultInvoiceType: r.defaultInvoiceType === 'non_gst' ? 'non_gst' : 'gst',
    invoicePrintTheme: normalizedInvoiceTheme,
    printPaperMode: normalizePrintPaperMode(rawPrintPaperMode, 'auto'),
    khataPrintTheme: normalizePrintTheme(r.khataPrintTheme, 'a4_landscape'),
    khataStatementFooterNote: String(r.khataStatementFooterNote ?? '').slice(0, 200),
    invoiceHeaderStyle:
      headerStyles.includes(r.invoiceHeaderStyle as any) &&
      !(businessType && businessType !== 'retail_shop' && r.invoiceHeaderStyle === 'grocery_hex_orange')
        ? (r.invoiceHeaderStyle as any)
        : 'modern_clean',
    invoiceAccentColor: accentColors.includes(r.invoiceAccentColor as any)
      ? (r.invoiceAccentColor as any)
      : 'emerald',
    showTaxNumberOnBill: r.showTaxNumberOnBill !== false,
    showLicenseOnBill: r.showLicenseOnBill !== false,
    showKhataBalanceOnBill: r.showKhataBalanceOnBill !== false,
    showTermsOnBill: r.showTermsOnBill !== false,
    showCashierOnBill: r.showCashierOnBill !== false,
    showPaymentQrOnBill: r.showPaymentQrOnBill !== false,
    showCustomerDetailsOnThermal: r.showCustomerDetailsOnThermal !== false,
    customBillFooterMessage: String(r.customBillFooterMessage ?? '').slice(0, 160),
    invoiceBankAccount: String(r.invoiceBankAccount ?? '').slice(0, 120),
    invoiceBankAccountName: String(r.invoiceBankAccountName ?? '').slice(0, 120),
    invoiceBankDetails: String(r.invoiceBankDetails ?? '').slice(0, 160),
    b2bB2cMode: r.b2bB2cMode === 'b2b' || r.b2bB2cMode === 'b2c' ? r.b2bB2cMode : 'both',
    invoicePrefix: String(r.invoicePrefix || def.invoicePrefix).trim().slice(0, 16) || 'INV-',
    estimatePrefix: String(r.estimatePrefix || def.estimatePrefix).trim().slice(0, 16) || 'EST-',
    purchasePrefix: String(r.purchasePrefix || def.purchasePrefix).trim().slice(0, 16) || 'PUR-',
    termsAndConditions: (
      businessType
        ? resolveTermsForBusiness(r.termsAndConditions, businessType)
        : String(r.termsAndConditions ?? def.termsAndConditions)
    ).slice(0, 600),
    signatureName: String(r.signatureName ?? def.signatureName).slice(0, 120),
    signatureTitle: (
      businessType
        ? resolveSignatureTitleForBusiness(r.signatureTitle, businessType)
        : String(r.signatureTitle ?? def.signatureTitle)
    ).slice(0, 120),
    logoText: String(r.logoText ?? '').slice(0, 120),
    paymentQrLabel: String(r.paymentQrLabel ?? def.paymentQrLabel).slice(0, 120),
    paymentQrValue: String(r.paymentQrValue ?? '').slice(0, 200),
    paymentQrImageUrl: sanitizePaymentQrImageUrl(r.paymentQrImageUrl),
    paymentLinkBase: String(r.paymentLinkBase ?? '').slice(0, 200),
    taxSlabs: cleanNumArr(r.taxSlabs, def.taxSlabs),
    partyGroups: businessType
      ? resolvePartyGroupsForBusiness(cleanArrStr(r.partyGroups, def.partyGroups, 20), businessType)
      : cleanArrStr(r.partyGroups, def.partyGroups, 20),
    expenseCategories: cleanArrStr(r.expenseCategories, def.expenseCategories, 30),
    otherIncomeCategories: cleanArrStr(r.otherIncomeCategories, def.otherIncomeCategories, 20),
    reminderTemplate: String(r.reminderTemplate ?? def.reminderTemplate).slice(0, 400),
    transactionSmsTemplate: String(r.transactionSmsTemplate ?? def.transactionSmsTemplate).slice(0, 400),
    customPartyFields: cleanArrStr(r.customPartyFields, def.customPartyFields, 10),
    customItemFields: cleanArrStr(r.customItemFields, def.customItemFields, 10),
    onlineStoreEnabled: r.onlineStoreEnabled !== false,
    onlineStoreTagline: (
      businessType
        ? resolveOnlineStoreTaglineForBusiness(r.onlineStoreTagline, businessType)
        : String(r.onlineStoreTagline ?? def.onlineStoreTagline)
    ).slice(0, 240),
    ...(typeof r.activeStaffId === 'string' && r.activeStaffId.trim()
      ? { activeStaffId: r.activeStaffId.trim().slice(0, 128) }
      : {}),
    ...(typeof r.activeCompanyId === 'string' && r.activeCompanyId.trim()
      ? { activeCompanyId: r.activeCompanyId.trim().slice(0, 128) }
      : {}),
  };
}

// ============================================================================
// 1. Business Dashboard Metrics & Visual Trend Series
// ============================================================================

export type DashboardRangePreset = 'today' | '7d' | '30d' | 'all' | 'custom';

export interface DashboardTrendPoint {
  dateKey: string;
  label: string;
  sales: number;
  purchases: number;
  expenses: number;
  cashIn: number;
  cashOut: number;
  profit: number;
}

export interface BusinessDashboardMetrics {
  totalSales: number;
  salesCount: number;
  totalReturns: number;
  totalPurchases: number;
  purchasesCount: number;
  totalExpenses: number;
  otherIncome: number;
  toReceive: number;
  toPay: number;
  cashInHand: number;
  totalBankBalance: number;
  stockValueCost: number;
  stockValueRetail: number;
  grossSalesProfit: number;
  netBusinessProfit: number;
  openOrdersCount: number;
  pendingOnlineOrdersCount: number;
  openChequesTotal: number;
  activeLoanBalance: number;
  trends: DashboardTrendPoint[];
}

export function isDateInCustomRange(
  isoDate: string,
  preset: DashboardRangePreset,
  customStart?: string,
  customEnd?: string,
  refDate: Date = new Date()
): boolean {
  if (preset === 'all') return true;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const refDayStart = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();

  if (preset === 'today') {
    return dayStart === refDayStart;
  }
  if (preset === '7d') {
    return dayStart >= refDayStart - 6 * 86400000 && dayStart <= refDayStart;
  }
  if (preset === '30d') {
    return dayStart >= refDayStart - 29 * 86400000 && dayStart <= refDayStart;
  }
  // custom
  let ok = true;
  if (customStart) {
    const [y, m, da] = customStart.split('-').map(Number);
    if (y && m && da) {
      ok = ok && dayStart >= new Date(y, m - 1, da).getTime();
    }
  }
  if (customEnd) {
    const [y, m, da] = customEnd.split('-').map(Number);
    if (y && m && da) {
      ok = ok && dayStart <= new Date(y, m - 1, da).getTime();
    }
  }
  return ok;
}

function toDayKeyLocal(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeBusinessDashboardMetrics(
  state: PosStateData,
  preset: DashboardRangePreset = '30d',
  customStart?: string,
  customEnd?: string,
  refDate: Date = new Date()
): BusinessDashboardMetrics {
  const sales = state.sales || [];
  const billingDocs = state.billingDocs || [];
  const purchaseDocs = state.purchaseDocs || [];
  const accounting = state.accountingEntries || [];
  const bankAccounts = state.bankAccounts || [];
  const cheques = state.cheques || [];
  const loans = state.loans || [];
  const onlineOrders = state.onlineOrders || [];

  const allKhataPayments = state.khataPayments || [];
  const alloc = buildKhataRecoveryAllocationMap(sales, allKhataPayments);

  const activeSales = sales.filter(
    (s) => s.status !== 'Voided' && isDateInCustomRange(s.date, preset, customStart, customEnd, refDate)
  );
  const rangeKhataPayments = allKhataPayments.filter((kp) =>
    isDateInCustomRange(kp.date, preset, customStart, customEnd, refDate)
  );
  const saleReturns = billingDocs.filter(
    (b) => b.docType === 'sale_return' && isDateInCustomRange(b.date, preset, customStart, customEnd, refDate)
  );
  const purchases = purchaseDocs.filter(
    (p) => p.docType === 'purchase_bill' && isDateInCustomRange(p.date, preset, customStart, customEnd, refDate)
  );
  const purchaseReturns = purchaseDocs.filter(
    (p) => p.docType === 'purchase_return' && isDateInCustomRange(p.date, preset, customStart, customEnd, refDate)
  );
  const expenses = accounting.filter(
    (a) => a.kind === 'expense' && isDateInCustomRange(a.date, preset, customStart, customEnd, refDate)
  );
  const otherIncomes = accounting.filter(
    (a) => a.kind === 'other_income' && isDateInCustomRange(a.date, preset, customStart, customEnd, refDate)
  );

  const grossSales = round2(
    activeSales.reduce((s, x) => s + alloc.getSaleInitialRealization(x).initialReceived, 0) +
      rangeKhataPayments.reduce((s, kp) => s + alloc.getRecoveryRealization(kp).revenue, 0)
  );
  const getRealizedReturnRefund = (r: BillingDoc): number => {
    const cashRef = Math.max(0, Number(r.cashRefundAmount) || (r.refundMethod === 'cash' ? Number(r.grandTotal) || 0 : 0));
    const bankRef = Math.max(0, Number(r.bankRefundAmount) || (r.refundMethod === 'bank' ? Number(r.grandTotal) || 0 : 0));
    const explicitPaid = round2(cashRef + bankRef);
    if (explicitPaid > 0.009) return explicitPaid;
    if (r.refundMethod === 'khata') return 0;
    return Number(r.grandTotal) || 0;
  };
  const totalReturns = round2(saleReturns.reduce((s, x) => s + getRealizedReturnRefund(x), 0));
  const totalSales = round2(Math.max(0, grossSales - totalReturns));

  const grossPurchases = round2(purchases.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0));
  const purchaseReturnTotal = round2(purchaseReturns.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0));
  const totalPurchases = round2(Math.max(0, grossPurchases - purchaseReturnTotal));

  const totalExpenses = round2(expenses.reduce((s, x) => s + (Number(x.amount) || 0), 0));
  const otherIncome = round2(otherIncomes.reduce((s, x) => s + (Number(x.amount) || 0), 0));

  const grossSalesProfit = round2(
    activeSales.reduce((sum, s) => sum + alloc.getSaleInitialRealization(s).profit, 0) +
      rangeKhataPayments.reduce((sum, kp) => sum + alloc.getRecoveryRealization(kp).profit, 0) -
      saleReturns.reduce((sum, r) => {
        const realized = getRealizedReturnRefund(r);
        if (realized <= 0.009 || (Number(r.grandTotal) || 0) <= 0.009) return sum;
        const ratio = Math.min(1, realized / (Number(r.grandTotal) || 1));
        const retProfit = r.items.reduce((isum, it) => isum + Math.max(0, it.price - it.cost) * it.qty, 0);
        return sum + round2(retProfit * ratio);
      }, 0)
  );
  const netBusinessProfit = round2(grossSalesProfit + otherIncome - totalExpenses);

  const groupedParties = getGroupedKhataAccounts(
    sales,
    state.khataPayments || [],
    undefined,
    state.khataParties || [],
    state.khataEntries || []
  );
  const partyReceivable = groupedParties.reduce((s, a) => s + (Number(a.pendingBalance) || 0), 0);
  const partyPayable = groupedParties.reduce((s, a) => s + (Number(a.payableBalance) || 0), 0);
  const purchasePayable = purchaseDocs
    .filter((p) => p.docType === 'purchase_bill')
    .reduce((s, p) => s + Math.max(0, Number(p.balanceDue) || 0), 0);

  const toReceive = round2(partyReceivable);
  const toPay = round2(partyPayable + purchasePayable);

  const cbSummary = computeCashbookSummary({
    sales,
    khataPayments: state.khataPayments || [],
    khataEntries: state.khataEntries || [],
    cashbookEntries: state.cashbookEntries || [],
    period: 'all',
    includeAutoPosCash: true,
    refDate,
  });

  // Adjust cash in hand by cash purchases, cash expenses, and cash other income
  const cashExpenses = accounting
    .filter((a) => a.kind === 'expense' && a.paymentMode === 'Cash')
    .reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const cashOtherIn = accounting
    .filter((a) => a.kind === 'other_income' && a.paymentMode === 'Cash')
    .reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const cashPurchases = purchaseDocs
    .filter((p) => (p.docType === 'purchase_bill' || p.docType === 'payment_out') && p.paymentMode === 'Cash')
    .reduce((s, p) => s + (Number(p.amountPaid) || 0), 0);
  const cashInHand = round2(cbSummary.totalCashInHand + cashOtherIn - cashExpenses - cashPurchases);

  const totalBankBalance = round2(
    bankAccounts.reduce((s, b) => s + (Number(b.currentBalance) || 0), 0)
  );

  const stockValueCost = round2(
    (state.medicines || [])
      .filter((m) => m.itemType !== 'service')
      .reduce((s, m) => s + Math.max(0, Number(m.stock) || 0) * Math.max(0, Number(m.cost) || 0), 0)
  );
  const stockValueRetail = round2(
    (state.medicines || [])
      .filter((m) => m.itemType !== 'service')
      .reduce((s, m) => s + Math.max(0, Number(m.stock) || 0) * Math.max(0, Number(m.price) || 0), 0)
  );

  const openOrdersCount =
    billingDocs.filter((b) => b.docType === 'sale_order' && (b.status === 'open' || b.status === 'overdue')).length +
    purchaseDocs.filter((p) => p.docType === 'purchase_order' && (p.status === 'open' || p.status === 'overdue')).length;

  const pendingOnlineOrdersCount = onlineOrders.filter(
    (o) => o.status === 'pending' || o.status === 'accepted'
  ).length;

  const openChequesTotal = round2(
    cheques
      .filter((c) => c.status === 'open' || c.status === 'deposited')
      .reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );

  const activeLoanBalance = round2(
    loans
      .filter((l) => l.status === 'active')
      .reduce((s, l) => s + Math.max(0, Number(l.outstandingPrincipal) || 0), 0)
  );

  // Build daily trend buckets
  const bucketMap = new Map<string, DashboardTrendPoint>();
  const ensureBucket = (iso: string) => {
    const key = toDayKeyLocal(iso);
    if (!key) return null;
    let b = bucketMap.get(key);
    if (!b) {
      const dt = new Date(key + 'T00:00:00');
      b = {
        dateKey: key,
        label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        sales: 0,
        purchases: 0,
        expenses: 0,
        cashIn: 0,
        cashOut: 0,
        profit: 0,
      };
      bucketMap.set(key, b);
    }
    return b;
  };

  for (const s of activeSales) {
    const b = ensureBucket(s.date);
    if (!b) continue;
    const real = alloc.getSaleInitialRealization(s);
    b.sales = round2(b.sales + real.initialReceived);
    b.profit = round2(b.profit + real.profit);
    b.cashIn = round2(b.cashIn + real.initialReceived);
  }
  for (const kp of rangeKhataPayments) {
    const b = ensureBucket(kp.date);
    if (!b) continue;
    const rec = alloc.getRecoveryRealization(kp);
    b.sales = round2(b.sales + rec.revenue);
    b.profit = round2(b.profit + rec.profit);
    b.cashIn = round2(b.cashIn + rec.revenue);
  }
  for (const p of purchases) {
    const b = ensureBucket(p.date);
    if (!b) continue;
    b.purchases = round2(b.purchases + (Number(p.grandTotal) || 0));
    b.cashOut = round2(b.cashOut + (Number(p.amountPaid) || 0));
  }
  for (const e of expenses) {
    const b = ensureBucket(e.date);
    if (!b) continue;
    b.expenses = round2(b.expenses + (Number(e.amount) || 0));
    b.cashOut = round2(b.cashOut + (Number(e.amount) || 0));
    b.profit = round2(b.profit - (Number(e.amount) || 0));
  }
  for (const inc of otherIncomes) {
    const b = ensureBucket(inc.date);
    if (!b) continue;
    b.cashIn = round2(b.cashIn + (Number(inc.amount) || 0));
    b.profit = round2(b.profit + (Number(inc.amount) || 0));
  }

  const trends = Array.from(bucketMap.values())
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .slice(-14);

  return {
    totalSales,
    salesCount: activeSales.length,
    totalReturns,
    totalPurchases,
    purchasesCount: purchases.length,
    totalExpenses,
    otherIncome,
    toReceive,
    toPay,
    cashInHand,
    totalBankBalance,
    stockValueCost,
    stockValueRetail,
    grossSalesProfit,
    netBusinessProfit,
    openOrdersCount,
    pendingOnlineOrdersCount,
    openChequesTotal,
    activeLoanBalance,
    trends,
  };
}

// ============================================================================
// 2. Sales & Billing Workflows (Estimates, Orders, Challans, Returns)
// ============================================================================

export function computeDocLineTotals(
  items: Array<{ price: number; qty: number; discPct?: number; taxRate?: number }>,
  invoiceType: 'gst' | 'non_gst',
  extraDiscount = 0
): { subtotal: number; discountAmount: number; taxAmount: number; grandTotal: number } {
  let subtotal = 0;
  let itemDisc = 0;
  let taxAmount = 0;
  for (const it of items) {
    const qty = Math.max(0, roundQty(Number(it.qty) || 0));
    const price = Math.max(0, round2(Number(it.price) || 0));
    const discPct = Math.min(100, Math.max(0, Number(it.discPct) || 0));
    const lineGross = price * qty;
    const disc = lineGross * (discPct / 100);
    const taxable = Math.max(0, lineGross - disc);
    const rate = invoiceType === 'gst' ? Math.max(0, Number(it.taxRate) || 0) : 0;
    subtotal += lineGross;
    itemDisc += disc;
    taxAmount += taxable * (rate / 100);
  }
  subtotal = round2(subtotal);
  const afterItem = Math.max(0, subtotal - itemDisc);
  const clampedExtra = Math.min(afterItem, Math.max(0, round2(extraDiscount)));
  const discountAmount = round2(itemDisc + clampedExtra);
  const taxableAfterExtra = Math.max(0, subtotal - discountAmount);
  // Scale tax proportionally if extra overall discount applied
  const ratio = afterItem > 0 ? taxableAfterExtra / afterItem : 1;
  taxAmount = round2(taxAmount * ratio);
  const grandTotal = round2(taxableAfterExtra + taxAmount);
  return { subtotal, discountAmount, taxAmount, grandTotal };
}

export function generateDocCode(prefix: string, existingCodes: string[]): string {
  let maxNum = 1000;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}(\\d+)$`, 'i');
  for (const c of existingCodes) {
    const m = String(c || '').match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${maxNum + 1}`;
}

export function buildBillingDoc(params: {
  docType: BillingDocType;
  partyName: string;
  partyPhone: string;
  items: BillingDocItem[];
  discountAmount?: number;
  invoiceType?: 'gst' | 'non_gst';
  dueDate?: string;
  ewayBillNo?: string;
  vehicleNo?: string;
  notes?: string;
  linkedSaleId?: string;
  refundMethod?: BillingDoc['refundMethod'];
  bankAccountId?: string;
  bankAccountName?: string;
  restockItems?: boolean;
  returnReason?: string;
  existingDocs?: BillingDoc[];
  idSeed?: number;
}): BillingDoc {
  const prefixMap: Record<BillingDocType, string> = {
    estimate: 'EST-',
    proforma: 'PRO-',
    sale_order: 'SO-',
    delivery_challan: 'DC-',
    sale_return: 'CRN-',
  };
  const prefix = prefixMap[params.docType];
  const existing = (params.existingDocs || []).filter((d) => d.docType === params.docType);
  const docNumber = generateDocCode(prefix, existing.map((d) => d.docNumber));
  const invoiceType = params.invoiceType === 'non_gst' ? 'non_gst' : 'gst';
  const totals = computeDocLineTotals(params.items, invoiceType, params.discountAmount || 0);
  const now = params.idSeed ?? Date.now();
  const cleanName = params.partyName.trim() || 'Walk-in Customer';
  const shouldRestock = params.docType === 'sale_return' ? params.restockItems !== false : false;
  return {
    id: `BDOC-${now}-${Math.random().toString(36).slice(2, 6)}`,
    docNumber,
    docType: params.docType,
    date: new Date().toISOString(),
    dueDate: params.dueDate || '',
    partyKey: resolveKhataPartyKey(cleanName, 'customer'),
    partyName: cleanName,
    partyPhone: params.partyPhone.trim(),
    items: params.items,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxAmount: totals.taxAmount,
    grandTotal: totals.grandTotal,
    status:
      params.docType === 'sale_return'
        ? 'returned'
        : params.docType === 'delivery_challan'
        ? 'dispatched'
        : 'open',
    invoiceType,
    ...(params.linkedSaleId ? { linkedSaleId: params.linkedSaleId } : {}),
    stockAdjusted: params.docType === 'delivery_challan' || shouldRestock,
    ...(params.docType === 'sale_return' && params.refundMethod
      ? { refundMethod: params.refundMethod }
      : {}),
    ...(params.docType === 'sale_return' && params.bankAccountId
      ? { bankAccountId: params.bankAccountId }
      : {}),
    ...(params.docType === 'sale_return' && params.bankAccountName
      ? { bankAccountName: params.bankAccountName }
      : {}),
    ...(params.docType === 'sale_return' ? { restockItems: shouldRestock } : {}),
    ...(params.docType === 'sale_return' && params.returnReason?.trim()
      ? { returnReason: params.returnReason.trim() }
      : {}),
    ewayBillNo: params.ewayBillNo?.trim() || '',
    vehicleNo: params.vehicleNo?.trim() || '',
    notes: params.notes?.trim() || '',
  };
}

export function applyBillingDocInventoryEffect(
  medicines: Medicine[],
  items: BillingDocItem[],
  direction: 'deduct' | 'restock'
): Medicine[] {
  const qtyByMed = new Map<string, number>();
  for (const it of items) {
    if (it.itemType === 'service' || !it.medId) continue;
    const mult = Number(it.unitMultiplier) || 1;
    const baseQty = (Number(it.qty) || 0) * mult;
    qtyByMed.set(it.medId, roundQty((qtyByMed.get(it.medId) || 0) + baseQty));
  }
  if (qtyByMed.size === 0) return medicines;
  return medicines.map((m) => {
    const delta = qtyByMed.get(m.id);
    if (!delta || m.itemType === 'service') return m;
    const nextStock =
      direction === 'deduct'
        ? Math.max(0, roundQty((Number(m.stock) || 0) - delta))
        : roundQty((Number(m.stock) || 0) + delta);
    return { ...m, stock: nextStock };
  });
}

export function convertBillingDocToSale(params: {
  doc: BillingDoc;
  medicines: Medicine[];
  nextInvoiceId: string;
  shiftId: string;
  pharmacist: string;
  paymentMethod?: Sale['paymentMethod'];
  bankAccountId?: string;
  bankAccountName?: string;
  amountPaid?: number;
}): {
  sale: Sale;
  updatedDoc: BillingDoc;
  updatedMedicines: Medicine[];
} {
  const { doc } = params;
  const saleItems: SaleItem[] = doc.items.map((it) => ({
    medId: it.medId,
    name: it.name,
    batch: it.batch || '',
    cost: round2(Number(it.cost) || 0),
    price: round2(Number(it.price) || 0),
    qty: roundQty(Number(it.qty) || 0),
    discPct: round2(Number(it.discPct) || 0),
    rx: false,
    itemType: it.itemType,
    taxRate: it.taxRate,
    hsnCode: it.hsnCode,
    ...(it.sellingUnit ? { sellingUnit: it.sellingUnit } : {}),
    ...(it.unitMultiplier ? { unitMultiplier: it.unitMultiplier } : {}),
    ...(it.unitsPerStrip ? { unitsPerStrip: it.unitsPerStrip } : {}),
    ...(it.stripsPerBox ? { stripsPerBox: it.stripsPerBox } : {}),
  }));
  const totalCost = round2(saleItems.reduce((s, it) => s + it.cost * it.qty, 0));
  const taxable = Math.max(0, round2(doc.subtotal - doc.discountAmount));
  const netProfit = round2(taxable - totalCost);
  const method: Sale['paymentMethod'] = params.paymentMethod || 'Cash';
  const paid =
    params.amountPaid !== undefined
      ? round2(Math.max(0, params.amountPaid))
      : method === 'Udhaar'
      ? 0
      : doc.grandTotal;
  const pendingBalance = round2(Math.max(0, doc.grandTotal - paid));
  const changeDue = round2(Math.max(0, paid - doc.grandTotal));
  const status: Sale['status'] =
    pendingBalance <= 0.009 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';

  const avgTaxRate = taxable > 0 ? round2((doc.taxAmount / taxable) * 100) : 0;

  const sale: Sale = {
    id: params.nextInvoiceId,
    date: new Date().toISOString(),
    shiftId: params.shiftId,
    pharmacist: params.pharmacist,
    customerName: doc.partyName,
    customerPhone: doc.partyPhone,
    doctorName: '',
    items: saleItems,
    subtotal: doc.subtotal,
    totalDiscount: doc.discountAmount,
    serviceFee: 0,
    serviceFeeNote: 'Service Fee',
    deliveryFee: 0,
    gstRate: avgTaxRate,
    gstAmount: doc.taxAmount,
    roundOff: 0,
    roundOffMode: 'exact',
    grandTotal: doc.grandTotal,
    totalCost,
    netProfit,
    paymentMethod: method,
    ...(params.bankAccountId ? { bankAccountId: params.bankAccountId } : {}),
    ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
    amountPaid: paid,
    pendingBalance,
    changeDue,
    status,
    invoiceType: doc.invoiceType,
    ewayBillNo: doc.ewayBillNo || '',
    vehicleNo: doc.vehicleNo || '',
    sourceDocId: doc.id,
    notes: doc.notes,
  };

  // Prevent double stock deduction if Delivery Challan already deducted stock on dispatch
  const updatedMedicines = doc.stockAdjusted
    ? params.medicines
    : applyBillingDocInventoryEffect(params.medicines, doc.items, 'deduct');

  const updatedDoc: BillingDoc = {
    ...doc,
    status: 'converted',
    convertedSaleId: sale.id,
    stockAdjusted: true,
  };

  return { sale, updatedDoc, updatedMedicines };
}

// ============================================================================
// 3. Purchase Management (Bills, Payment-Out, Purchase Orders, Debit Notes)
// ============================================================================

export function buildPurchaseDoc(params: {
  docType: PurchaseDocType;
  supplierName: string;
  supplierPhone: string;
  items: PurchaseDocItem[];
  discountAmount?: number;
  amountPaid?: number;
  paymentMode?: PurchaseDoc['paymentMode'];
  bankAccountId?: string;
  dueDate?: string;
  linkedBillId?: string;
  refundSettlement?: PurchaseDoc['refundSettlement'];
  attachmentName?: string;
  attachmentDataUrl?: string;
  ocrSummary?: string;
  notes?: string;
  existingDocs?: PurchaseDoc[];
  overrideTotal?: number;
  idSeed?: number;
}): PurchaseDoc {
  const prefixMap: Record<PurchaseDocType, string> = {
    purchase_bill: 'PB-',
    purchase_order: 'PO-',
    purchase_return: 'DBN-',
    payment_out: 'POUT-',
  };
  const existing = (params.existingDocs || []).filter((d) => d.docType === params.docType);
  const docNumber = generateDocCode(prefixMap[params.docType], existing.map((d) => d.docNumber));

  let subtotal = 0;
  let taxAmount = 0;
  for (const it of params.items) {
    const qty = Math.max(0, roundQty(Number(it.qty) || 0));
    const cost = Math.max(0, round2(Number(it.cost) || 0));
    const line = cost * qty;
    subtotal += line;
    taxAmount += line * (Math.max(0, Number(it.taxRate) || 0) / 100);
  }
  subtotal = round2(subtotal);
  taxAmount = round2(taxAmount);
  const discountAmount = Math.min(subtotal, Math.max(0, round2(params.discountAmount || 0)));
  const computedGrand = round2(Math.max(0, subtotal - discountAmount + taxAmount));
  const grandTotal =
    params.overrideTotal !== undefined ? round2(Math.max(0, params.overrideTotal)) : computedGrand;
  const amountPaid =
    params.docType === 'payment_out'
      ? grandTotal
      : round2(Math.min(grandTotal, Math.max(0, params.amountPaid ?? 0)));
  const balanceDue =
    params.docType === 'payment_out' || params.docType === 'purchase_order' || params.docType === 'purchase_return'
      ? 0
      : round2(Math.max(0, grandTotal - amountPaid));

  const status: PurchaseDoc['status'] =
    params.docType === 'purchase_order'
      ? 'open'
      : params.docType === 'purchase_return'
      ? 'closed'
      : params.docType === 'payment_out'
      ? 'paid'
      : balanceDue <= 0.009
      ? 'paid'
      : amountPaid > 0
      ? 'partial'
      : 'open';

  const cleanSupplier = params.supplierName.trim() || 'Supplier';
  const now = params.idSeed ?? Date.now();
  return {
    id: `PDOC-${now}-${Math.random().toString(36).slice(2, 6)}`,
    docNumber,
    docType: params.docType,
    date: new Date().toISOString(),
    dueDate: params.dueDate || '',
    supplierKey: resolveKhataPartyKey(cleanSupplier, 'supplier'),
    supplierName: cleanSupplier,
    supplierPhone: params.supplierPhone.trim(),
    items: params.items,
    subtotal,
    discountAmount,
    taxAmount,
    grandTotal,
    amountPaid,
    balanceDue,
    paymentMode: params.paymentMode || (amountPaid >= grandTotal && grandTotal > 0 ? 'Cash' : 'Credit'),
    bankAccountId: params.bankAccountId || '',
    linkedBillId: params.linkedBillId || '',
    ...(params.docType === 'purchase_return' && params.refundSettlement
      ? { refundSettlement: params.refundSettlement }
      : {}),
    attachmentName: params.attachmentName || '',
    ocrSummary: params.ocrSummary || '',
    status,
    notes: params.notes?.trim() || '',
  };
}

export function applyPurchaseInventoryEffect(
  medicines: Medicine[],
  items: PurchaseDocItem[],
  direction: 'stock_in' | 'stock_out'
): Medicine[] {
  const byId = new Map<string, PurchaseDocItem[]>();
  for (const it of items) {
    if (!it.medId) continue;
    const list = byId.get(it.medId) || [];
    list.push(it);
    byId.set(it.medId, list);
  }
  return medicines.map((m) => {
    const entries = byId.get(m.id);
    if (!entries || m.itemType === 'service') return m;
    const totalQty = entries.reduce((s, e) => s + Math.max(0, Number(e.qty) || 0), 0);
    const last = entries[entries.length - 1];
    if (direction === 'stock_in') {
      return {
        ...m,
        stock: roundQty((Number(m.stock) || 0) + totalQty),
        cost: last.cost > 0 ? round2(last.cost) : m.cost,
        price: last.price > 0 ? round2(last.price) : m.price,
        batch: last.batch?.trim() ? last.batch.trim() : m.batch,
        expiry: last.expiry?.trim() ? last.expiry.trim() : m.expiry,
      };
    }
    return {
      ...m,
      stock: Math.max(0, roundQty((Number(m.stock) || 0) - totalQty)),
    };
  });
}

export function applySupplierPaymentOut(params: {
  purchaseDocs: PurchaseDoc[];
  supplierName: string;
  supplierPhone: string;
  amount: number;
  paymentMode: PurchaseDoc['paymentMode'];
  bankAccountId?: string;
  linkedBillId?: string;
  note?: string;
}): {
  updatedDocs: PurchaseDoc[];
  paymentDoc: PurchaseDoc;
} {
  const payAmount = round2(Math.max(0.01, params.amount));
  const paymentDoc = buildPurchaseDoc({
    docType: 'payment_out',
    supplierName: params.supplierName,
    supplierPhone: params.supplierPhone,
    items: [],
    paymentMode: params.paymentMode,
    bankAccountId: params.bankAccountId,
    linkedBillId: params.linkedBillId,
    overrideTotal: payAmount,
    notes: params.note || 'Supplier Payment-Out',
    existingDocs: params.purchaseDocs,
  });

  let remaining = payAmount;
  const targetKey = resolveKhataPartyKey(params.supplierName, 'supplier');
  const updatedList = params.purchaseDocs.map((d) => {
    if (d.docType !== 'purchase_bill' || d.balanceDue <= 0.009 || remaining <= 0.009) return d;
    if (params.linkedBillId && d.id !== params.linkedBillId) return d;
    if (!params.linkedBillId && d.supplierKey !== targetKey) return d;

    const alloc = round2(Math.min(d.balanceDue, remaining));
    remaining = round2(remaining - alloc);
    const nextPaid = round2(d.amountPaid + alloc);
    const nextDue = round2(Math.max(0, d.grandTotal - nextPaid));
    return {
      ...d,
      amountPaid: nextPaid,
      balanceDue: nextDue,
      status: nextDue <= 0.009 ? ('paid' as const) : ('partial' as const),
    };
  });

  return {
    updatedDocs: [paymentDoc, ...updatedList],
    paymentDoc,
  };
}

/**
 * Parses pasted/extracted supplier invoice text (from an uploaded bill photo/PDF or clipboard)
 * into structured item lines matching catalog items where possible.
 */
export function parseSupplierBillTextOcr(
  rawText: string,
  medicines: Medicine[]
): Array<{ name: string; medId: string; qty: number; cost: number; price: number }> {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: Array<{ name: string; medId: string; qty: number; cost: number; price: number }> = [];

  for (const line of lines) {
    // Pattern examples: "Panadol 500mg x 20 @ 25" or "Augmentin 625 | 10 | 320"
    const match = line.match(/^([A-Za-z0-9\s\-+./()]{2,60}?)\s*(?:x|\*|\||qty[:\s]*)\s*(\d+(?:\.\d+)?)\s*(?:@|\||cost[:\s]*|rs\.?\s*)?\s*(\d+(?:\.\d+)?)?/i);
    if (!match) continue;
    const rawName = match[1].trim();
    const qty = roundQty(parseFloat(match[2]) || 1);
    const parsedCost = round2(parseFloat(match[3] || '0') || 0);
    const matchedMed = medicines.find(
      (m) =>
        m.name.toLowerCase().includes(rawName.toLowerCase()) ||
        rawName.toLowerCase().includes(m.name.toLowerCase())
    );
    out.push({
      name: matchedMed?.name || rawName,
      medId: matchedMed?.id || '',
      qty: qty > 0 ? qty : 1,
      cost: parsedCost > 0 ? parsedCost : matchedMed?.cost || 0,
      price: matchedMed?.price || round2((parsedCost || 10) * 1.15),
    });
  }
  return out;
}

// ============================================================================
// 4. Cash, Bank, Cheques & Loans
// ============================================================================

export function isBankTxCredit(txType: BankTxType): boolean {
  return (
    txType === 'deposit' ||
    txType === 'transfer_in' ||
    txType === 'cheque_clear' ||
    txType === 'sale_receipt' ||
    txType === 'khata_receipt'
  );
}

const MOBILE_WALLET_REGEX = /easypaisa|jazzcash|sadapay|nayapay|wallet|mobile|upaisa|zindigi/i;

export function resolveDefaultBankAccountId(accounts: BankAccount[], method: string): string {
  if (!Array.isArray(accounts) || accounts.length === 0) return '';
  if (method === 'Wallet') {
    const walletMatches = accounts.filter(
      (b) => MOBILE_WALLET_REGEX.test(b.bankName || '') || MOBILE_WALLET_REGEX.test(b.upiOrRaastId || '')
    );
    if (walletMatches.length > 0) {
      return (walletMatches.find((b) => b.isDefault) || walletMatches[0]).id;
    }
  } else if (method === 'Bank' || method === 'Card') {
    const bankMatches = accounts.filter(
      (b) => !MOBILE_WALLET_REGEX.test(b.bankName || '')
    );
    if (bankMatches.length > 0) {
      return (bankMatches.find((b) => b.isDefault) || bankMatches[0]).id;
    }
  }
  return (accounts.find((b) => b.isDefault) || accounts[0]).id;
}

export function applyBankAccountTransaction(params: {
  accounts: BankAccount[];
  bankAccountId: string;
  txType: BankTxType;
  amount: number;
  counterparty: string;
  referenceNo?: string;
  note?: string;
  targetBankAccountId?: string;
  date?: string;
  paymentMethod?: string;
  sourceSaleId?: string;
  sourceKhataPaymentId?: string;
  sourceKhataEntryId?: string;
  sourceReturnDocId?: string;
}): {
  updatedAccounts: BankAccount[];
  transactions: BankTransaction[];
} {
  const amt = round2(Math.max(0.01, params.amount));
  const now = params.date || new Date().toISOString();
  const baseId = Date.now();
  const txs: BankTransaction[] = [];

  const updatedAccounts = params.accounts.map((acc) => {
    if (acc.id === params.bankAccountId) {
      const isCredit = isBankTxCredit(params.txType);
      const delta = isCredit ? amt : -amt;
      txs.push({
        id: `BTX-${baseId}-${Math.random().toString(36).slice(2, 6)}`,
        bankAccountId: acc.id,
        bankName: acc.bankName,
        txType: params.txType,
        date: now,
        amount: amt,
        counterparty: params.counterparty || 'Store Cash',
        referenceNo: params.referenceNo || '',
        note: params.note || '',
        ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
        ...(params.sourceSaleId ? { sourceSaleId: params.sourceSaleId } : {}),
        ...(params.sourceKhataPaymentId ? { sourceKhataPaymentId: params.sourceKhataPaymentId } : {}),
        ...(params.sourceKhataEntryId ? { sourceKhataEntryId: params.sourceKhataEntryId } : {}),
        ...(params.sourceReturnDocId ? { sourceReturnDocId: params.sourceReturnDocId } : {}),
      });
      return { ...acc, currentBalance: round2(acc.currentBalance + delta) };
    }
    if (params.txType === 'transfer_out' && params.targetBankAccountId && acc.id === params.targetBankAccountId) {
      txs.push({
        id: `BTX-${baseId + 1}-${Math.random().toString(36).slice(2, 6)}`,
        bankAccountId: acc.id,
        bankName: acc.bankName,
        txType: 'transfer_in',
        date: now,
        amount: amt,
        counterparty: params.counterparty || 'Bank Transfer',
        referenceNo: params.referenceNo || '',
        note: params.note || '',
      });
      return { ...acc, currentBalance: round2(acc.currentBalance + amt) };
    }
    return acc;
  });

  return { updatedAccounts, transactions: txs };
}

function getSaleInitialBankReceiptAmount(sale: Sale): number {
  if (sale.status === 'Voided') return 0;
  if (!sale.bankAccountId) return 0;
  const gt = Math.max(0, round2(Number(sale.grandTotal) || 0));
  if (sale.paymentMethod === 'Wallet' || sale.paymentMethod === 'Bank' || sale.paymentMethod === 'Card') {
    return gt;
  }
  if (sale.paymentMethod === 'Udhaar') {
    if (Array.isArray(sale.paymentLog) && sale.paymentLog.length > 0) {
      let initialPaid = 0;
      for (const entry of sale.paymentLog) {
        if (!entry || entry.type !== 'got') continue;
        if (String(entry.id || '').startsWith('KP-')) continue;
        initialPaid += Math.max(0, Number(entry.amount) || 0);
      }
      return Math.min(gt, Math.max(0, round2(initialPaid)));
    }
    return Math.min(
      gt,
      Math.max(0, round2((Number(sale.amountPaid) || 0) - (Number(sale.changeDue) || 0)))
    );
  }
  return 0;
}

export function removeBankTransactionsBySource(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  sourceSaleIds?: string[];
  sourceKhataPaymentIds?: string[];
  sourceKhataEntryIds?: string[];
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  removedTxIds: string[];
} {
  const saleIdSet = new Set(params.sourceSaleIds || []);
  const kpIdSet = new Set(params.sourceKhataPaymentIds || []);
  const keIdSet = new Set(params.sourceKhataEntryIds || []);

  if (saleIdSet.size === 0 && kpIdSet.size === 0 && keIdSet.size === 0) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      removedTxIds: [],
    };
  }

  const removedTxIds: string[] = [];
  const balanceDeltaByAcc = new Map<string, number>();
  const keptTransactions: BankTransaction[] = [];

  for (const tx of params.bankTransactions) {
    const matches =
      (tx.sourceSaleId && saleIdSet.has(tx.sourceSaleId)) ||
      (tx.sourceKhataPaymentId && kpIdSet.has(tx.sourceKhataPaymentId)) ||
      (tx.sourceKhataEntryId && keIdSet.has(tx.sourceKhataEntryId));

    if (matches) {
      removedTxIds.push(tx.id);
      const amt = round2(Math.max(0, Number(tx.amount) || 0));
      const reverseDelta = isBankTxCredit(tx.txType) ? -amt : amt;
      balanceDeltaByAcc.set(
        tx.bankAccountId,
        round2((balanceDeltaByAcc.get(tx.bankAccountId) || 0) + reverseDelta)
      );
    } else {
      keptTransactions.push(tx);
    }
  }

  if (removedTxIds.length === 0) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      removedTxIds: [],
    };
  }

  const nextAccounts = params.bankAccounts.map((acc) => {
    const delta = balanceDeltaByAcc.get(acc.id);
    if (!delta) return acc;
    return { ...acc, currentBalance: round2(acc.currentBalance + delta) };
  });

  return {
    bankAccounts: nextAccounts,
    bankTransactions: keptTransactions,
    removedTxIds,
  };
}

export function syncSaleBankTransactionInState(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  sale: Sale;
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  removedTxIds: string[];
  addedTx: BankTransaction | null;
} {
  const cleaned = removeBankTransactionsBySource({
    bankAccounts: params.bankAccounts,
    bankTransactions: params.bankTransactions,
    sourceSaleIds: [params.sale.id],
  });

  let nextAccounts = cleaned.bankAccounts;
  let nextTransactions = cleaned.bankTransactions;
  let addedTx: BankTransaction | null = null;

  const receiptAmt = getSaleInitialBankReceiptAmount(params.sale);
  const targetAcc = params.sale.bankAccountId
    ? nextAccounts.find((b) => b.id === params.sale.bankAccountId)
    : undefined;

  if (receiptAmt > 0.009 && targetAcc) {
    const applied = applyBankAccountTransaction({
      accounts: nextAccounts,
      bankAccountId: targetAcc.id,
      txType: 'sale_receipt',
      amount: receiptAmt,
      counterparty: params.sale.customerName || 'Walk-in Customer',
      referenceNo: params.sale.id,
      note: `POS Sale ${params.sale.id} · ${params.sale.paymentMethod}`,
      date: params.sale.date,
      paymentMethod: params.sale.paymentMethod,
      sourceSaleId: params.sale.id,
    });
    nextAccounts = applied.updatedAccounts;
    addedTx = applied.transactions[0] || null;
    nextTransactions = [...applied.transactions, ...nextTransactions];
  }

  return {
    bankAccounts: nextAccounts,
    bankTransactions: nextTransactions,
    removedTxIds: cleaned.removedTxIds,
    addedTx,
  };
}

export function recordCustomerReceiptInBankState(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  bankAccountId?: string;
  txType?: BankTxType;
  amount: number;
  counterparty: string;
  date?: string;
  referenceNo?: string;
  note?: string;
  paymentMethod?: string;
  sourceKhataPaymentId?: string;
  sourceKhataEntryId?: string;
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  addedTx: BankTransaction | null;
} {
  const amt = round2(Math.max(0, Number(params.amount) || 0));
  const targetAcc = params.bankAccountId
    ? params.bankAccounts.find((b) => b.id === params.bankAccountId)
    : undefined;
  if (!targetAcc || amt <= 0.009) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      addedTx: null,
    };
  }
  const applied = applyBankAccountTransaction({
    accounts: params.bankAccounts,
    bankAccountId: targetAcc.id,
    txType: params.txType || 'khata_receipt',
    amount: amt,
    counterparty: params.counterparty || 'Customer',
    referenceNo: params.referenceNo,
    note: params.note,
    date: params.date,
    paymentMethod: params.paymentMethod,
    sourceKhataPaymentId: params.sourceKhataPaymentId,
    sourceKhataEntryId: params.sourceKhataEntryId,
  });
  return {
    bankAccounts: applied.updatedAccounts,
    bankTransactions: [...applied.transactions, ...params.bankTransactions],
    addedTx: applied.transactions[0] || null,
  };
}

export function updateBankAccountInState(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  bankAccountId: string;
  updates: {
    bankName: string;
    accountTitle: string;
    accountNumber: string;
    ifscOrIban: string;
    upiOrRaastId: string;
    openingBalance: number;
  };
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  updatedAccount: BankAccount | null;
} {
  const target = params.bankAccounts.find((b) => b.id === params.bankAccountId);
  const cleanName = params.updates.bankName.trim();
  if (!target || !cleanName) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      updatedAccount: null,
    };
  }

  const nextOpening = round2(Number(params.updates.openingBalance) || 0);
  const openingDelta = round2(nextOpening - (Number(target.openingBalance) || 0));
  const updatedAccount: BankAccount = {
    ...target,
    bankName: cleanName,
    accountTitle: params.updates.accountTitle.trim() || 'Business Account',
    accountNumber: params.updates.accountNumber.trim(),
    ifscOrIban: params.updates.ifscOrIban.trim(),
    upiOrRaastId: params.updates.upiOrRaastId.trim(),
    openingBalance: nextOpening,
    currentBalance: round2((Number(target.currentBalance) || 0) + openingDelta),
  };

  const bankAccounts = params.bankAccounts.map((b) =>
    b.id === params.bankAccountId ? updatedAccount : b
  );
  const bankTransactions =
    cleanName !== target.bankName
      ? params.bankTransactions.map((tx) =>
          tx.bankAccountId === params.bankAccountId ? { ...tx, bankName: cleanName } : tx
        )
      : params.bankTransactions;

  return { bankAccounts, bankTransactions, updatedAccount };
}

export function deleteBankAccountInState(params: {
  bankAccounts: BankAccount[];
  bankAccountId: string;
}): {
  bankAccounts: BankAccount[];
  deletedAccount: BankAccount | null;
} {
  const deletedAccount = params.bankAccounts.find((b) => b.id === params.bankAccountId) || null;
  if (!deletedAccount) {
    return { bankAccounts: params.bankAccounts, deletedAccount: null };
  }

  const remaining = params.bankAccounts.filter((b) => b.id !== params.bankAccountId);
  if (deletedAccount.isDefault && remaining.length > 0 && !remaining.some((b) => b.isDefault)) {
    remaining[0] = { ...remaining[0], isDefault: true };
  }

  return { bankAccounts: remaining, deletedAccount };
}

export function deleteBankTransactionInState(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  txId: string;
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  deletedTx: BankTransaction | null;
} {
  const deletedTx = params.bankTransactions.find((t) => t.id === params.txId) || null;
  if (!deletedTx) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      deletedTx: null,
    };
  }

  const amt = round2(Math.max(0, Number(deletedTx.amount) || 0));
  const reverseDelta = isBankTxCredit(deletedTx.txType) ? -amt : amt;
  const bankAccounts = params.bankAccounts.map((acc) =>
    acc.id === deletedTx.bankAccountId
      ? { ...acc, currentBalance: round2((Number(acc.currentBalance) || 0) + reverseDelta) }
      : acc
  );
  const bankTransactions = params.bankTransactions.filter((t) => t.id !== params.txId);

  return { bankAccounts, bankTransactions, deletedTx };
}

export function updateBankTransactionInState(params: {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  txId: string;
  updates: {
    bankAccountId: string;
    txType: BankTxType;
    amount: number;
    counterparty: string;
    referenceNo?: string;
    note?: string;
  };
}): {
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  updatedTx: BankTransaction | null;
} {
  const existing = params.bankTransactions.find((t) => t.id === params.txId);
  const nextAmt = round2(Number(params.updates.amount) || 0);
  if (!existing || nextAmt <= 0) {
    return {
      bankAccounts: params.bankAccounts,
      bankTransactions: params.bankTransactions,
      updatedTx: null,
    };
  }

  const targetAcc =
    params.bankAccounts.find((b) => b.id === params.updates.bankAccountId) ||
    params.bankAccounts.find((b) => b.id === existing.bankAccountId);
  const nextBankAccountId = targetAcc ? targetAcc.id : existing.bankAccountId;
  const nextBankName = targetAcc ? targetAcc.bankName : existing.bankName;

  const oldAmt = round2(Math.max(0, Number(existing.amount) || 0));
  const oldReverseDelta = isBankTxCredit(existing.txType) ? -oldAmt : oldAmt;
  const newApplyDelta = isBankTxCredit(params.updates.txType) ? nextAmt : -nextAmt;

  const bankAccounts = params.bankAccounts.map((acc) => {
    let delta = 0;
    if (acc.id === existing.bankAccountId) delta = round2(delta + oldReverseDelta);
    if (acc.id === nextBankAccountId) delta = round2(delta + newApplyDelta);
    if (!delta) return acc;
    return { ...acc, currentBalance: round2((Number(acc.currentBalance) || 0) + delta) };
  });

  const updatedTx: BankTransaction = {
    ...existing,
    bankAccountId: nextBankAccountId,
    bankName: nextBankName,
    txType: params.updates.txType,
    amount: nextAmt,
    counterparty: params.updates.counterparty.trim() || existing.counterparty || 'Cash Drawer',
    referenceNo:
      params.updates.referenceNo !== undefined
        ? params.updates.referenceNo.trim()
        : existing.referenceNo,
    note: params.updates.note !== undefined ? params.updates.note.trim() : existing.note,
  };

  const bankTransactions = params.bankTransactions.map((t) =>
    t.id === params.txId ? updatedTx : t
  );

  return { bankAccounts, bankTransactions, updatedTx };
}

export function calculateMonthlyEmi(
  principal: number,
  annualRatePct: number,
  tenureMonths: number
): number {
  const P = Math.max(0, Number(principal) || 0);
  const n = Math.max(1, Math.round(Number(tenureMonths) || 1));
  const monthlyRate = Math.max(0, Number(annualRatePct) || 0) / 12 / 100;
  if (P <= 0) return 0;
  if (monthlyRate === 0) return round2(P / n);
  const factor = Math.pow(1 + monthlyRate, n);
  return round2((P * monthlyRate * factor) / (factor - 1));
}

export function recordLoanEmiPayment(params: {
  loan: LoanAccount;
  paidAmount?: number;
}): {
  updatedLoan: LoanAccount;
  interestPortion: number;
  principalPortion: number;
} {
  const { loan } = params;
  const amount = round2(Math.max(0.01, params.paidAmount ?? loan.emiAmount));
  const monthlyRate = Math.max(0, loan.interestRateAnnual) / 12 / 100;
  const interestPortion = round2(loan.outstandingPrincipal * monthlyRate);
  const principalPortion = round2(Math.min(loan.outstandingPrincipal, Math.max(0, amount - interestPortion)));
  const nextOutstanding = round2(Math.max(0, loan.outstandingPrincipal - principalPortion));

  const nextDue = new Date(loan.nextDueDate || new Date().toISOString().slice(0, 10));
  if (!Number.isNaN(nextDue.getTime())) {
    nextDue.setMonth(nextDue.getMonth() + 1);
  }
  const nextDueIso = Number.isNaN(nextDue.getTime())
    ? new Date().toISOString().slice(0, 10)
    : nextDue.toISOString().slice(0, 10);

  return {
    updatedLoan: {
      ...loan,
      paidEmis: loan.paidEmis + 1,
      outstandingPrincipal: nextOutstanding,
      nextDueDate: nextDueIso,
      status: nextOutstanding <= 0.01 ? 'closed' : 'active',
    },
    interestPortion,
    principalPortion,
  };
}

// ============================================================================
// 5. Stock Adjustments & CSV Bulk Import / Export
// ============================================================================

export function applyStockAdjustmentRecord(params: {
  medicines: Medicine[];
  med: Medicine;
  adjustmentType: 'add' | 'reduce';
  qty: number;
  reason: StockAdjustmentReason;
  note: string;
}): {
  updatedMedicines: Medicine[];
  record: StockAdjustmentRecord;
} {
  const cleanQty = roundQty(Math.max(0.01, params.qty));
  const updatedMedicines = params.medicines.map((m) => {
    if (m.id !== params.med.id) return m;
    const nextStock =
      params.adjustmentType === 'add'
        ? roundQty((Number(m.stock) || 0) + cleanQty)
        : Math.max(0, roundQty((Number(m.stock) || 0) - cleanQty));
    return { ...m, stock: nextStock };
  });

  const record: StockAdjustmentRecord = {
    id: `SADJ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    date: new Date().toISOString(),
    medId: params.med.id,
    medName: params.med.name,
    batch: params.med.batch || '',
    adjustmentType: params.adjustmentType,
    qty: cleanQty,
    unitCost: round2(Number(params.med.cost) || 0),
    reason: params.reason,
    note: params.note.trim(),
  };

  return { updatedMedicines, record };
}

export function buildCsvContent(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\r\n');
}

export function buildInventoryCsvTemplate(): string {
  return buildCsvContent(
    [
      'name',
      'generic',
      'category',
      'itemType',
      'pack',
      'batch',
      'mfgDate',
      'expiry',
      'cost',
      'price',
      'wholesalePrice',
      'mrp',
      'taxRate',
      'hsnCode',
      'stock',
      'lowThreshold',
      'barcode',
      'sizeVariant',
      'serialNumber',
      'rx',
    ],
    [
      [
        'Panadol 500mg Tab',
        'Paracetamol',
        'Analgesic / Antipyretic',
        'product',
        '10x10',
        'B2026A',
        '2026-01-15',
        '2028-01-15',
        25,
        35,
        31,
        38,
        0,
        '300490',
        120,
        15,
        '8964001234567',
        '10s Strip',
        '',
        'false',
      ],
      [
        'BP Checkup Service',
        'Consultation',
        'Equipment',
        'service',
        '1 Visit',
        '',
        '',
        '',
        0,
        200,
        200,
        200,
        5,
        '999312',
        0,
        1,
        '',
        '',
        '',
        'false',
      ],
    ]
  );
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseInventoryCsvImport(
  csvText: string,
  existingMedicines: Medicine[]
): { imported: Medicine[]; skippedRows: number } {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { imported: [], skippedRows: lines.length };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const colIndex = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const idxName = colIndex(['name', 'item name', 'medicine', 'product']);
  if (idxName === -1) {
    throw new Error('CSV must include a "name" column header.');
  }

  const getVal = (row: string[], aliases: string[]) => {
    const idx = colIndex(aliases);
    return idx >= 0 && idx < row.length ? row[idx] : '';
  };

  const imported: Medicine[] = [];
  let skippedRows = 0;
  const baseMs = Date.now() + existingMedicines.length * 10;

  for (let i = 1; i < lines.length; i += 1) {
    const row = splitCsvLine(lines[i]);
    const name = (row[idxName] || '').trim();
    if (!name) {
      skippedRows += 1;
      continue;
    }
    const price = Math.max(0.01, round2(parseFloat(getVal(row, ['price', 'sale price', 'retail'])) || 1));
    const cost = Math.max(0, round2(parseFloat(getVal(row, ['cost', 'purchase price'])) || 0));
    const wholesalePrice = round2(parseFloat(getVal(row, ['wholesaleprice', 'wholesale'])) || 0);
    const mrp = round2(parseFloat(getVal(row, ['mrp'])) || 0);
    const taxRate = Math.max(0, round2(parseFloat(getVal(row, ['taxrate', 'tax', 'gst'])) || 0));
    const stock = Math.max(0, roundQty(parseFloat(getVal(row, ['stock', 'qty', 'quantity'])) || 0));
    const lowThreshold = Math.max(1, Math.round(parseFloat(getVal(row, ['lowthreshold', 'minstock'])) || 10));
    const itemType: ItemType = getVal(row, ['itemtype', 'type']).toLowerCase() === 'service' ? 'service' : 'product';

    imported.push({
      id: `MED-${baseMs + i}`,
      name,
      generic: getVal(row, ['generic', 'formula']),
      category: getVal(row, ['category', 'group']) || 'Other',
      pack: getVal(row, ['pack', 'unit']) || '1',
      batch: getVal(row, ['batch', 'batchno']),
      mfgDate: getVal(row, ['mfgdate', 'mfg']),
      expiry: getVal(row, ['expiry', 'expdate']),
      cost,
      price,
      wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
      mrp: mrp > 0 ? mrp : undefined,
      taxRate: taxRate > 0 ? taxRate : undefined,
      hsnCode: getVal(row, ['hsncode', 'hsn']) || undefined,
      sizeVariant: getVal(row, ['sizevariant', 'size']) || undefined,
      serialNumber: getVal(row, ['serialnumber', 'serial']) || undefined,
      itemType,
      stock: itemType === 'service' ? 0 : stock,
      lowThreshold,
      rx: getVal(row, ['rx']).toLowerCase() === 'true',
      barcode: getVal(row, ['barcode', 'sku']) || undefined,
      createdAt: baseMs + i,
    });
  }

  return { imported, skippedRows };
}

// ============================================================================
// 6. Barcode SVG & Payment QR Matrix SVG Builders
// ============================================================================

export function generateBarcodeBars(code: string): number[] {
  const clean = String(code || '8800000001').trim() || '8800000001';
  const bars: number[] = [2, 1, 2, 1];
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean.charCodeAt(i);
    bars.push(((ch >> 4) & 3) + 1);
    bars.push(((ch >> 2) & 3) + 1);
    bars.push((ch & 3) + 1);
    bars.push(((ch + i) % 2) + 1);
  }
  bars.push(2, 1, 2);
  return bars;
}

export function generateDeterministicQrMatrix(payload: string, size = 21): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = edge || core;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  const text = String(payload || 'PAYMENT');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17 + text.charCodeAt((r + c) % text.length)) >>> 0;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

// ============================================================================
// 7. Complete 5-Category Business Reports Engine
// ============================================================================

export type VyaparReportCategory = 'financial' | 'party' | 'item_stock' | 'tax' | 'order_expense';

export type VyaparReportKey =
  | 'profit_loss'
  | 'bill_wise_profit'
  | 'balance_sheet'
  | 'cash_flow'
  | 'all_transactions'
  | 'party_statement'
  | 'all_parties_dues'
  | 'party_wise_pl'
  | 'party_by_items'
  | 'sale_purchase_by_group'
  | 'stock_summary'
  | 'low_stock_summary'
  | 'item_wise_pl'
  | 'item_detail_movement'
  | 'item_by_party'
  | 'gstr_1'
  | 'gstr_2'
  | 'gstr_3b'
  | 'gstr_9_annual'
  | 'hsn_summary'
  | 'open_closed_orders'
  | 'expense_by_category';

export interface VyaparReportTable {
  key: VyaparReportKey;
  category: VyaparReportCategory;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryCards: Array<{ label: string; value: string }>;
}

export function generateVyaparReport(params: {
  key: VyaparReportKey;
  state: PosStateData;
  currency: CurrencyCode;
  preset?: DashboardRangePreset;
  customStart?: string;
  customEnd?: string;
  selectedPartyKey?: string;
}): VyaparReportTable {
  const { key, state, preset = '30d', customStart, customEnd } = params;
  const allSales = state.sales || [];
  const allKhataPayments = state.khataPayments || [];
  const alloc = buildKhataRecoveryAllocationMap(allSales, allKhataPayments);
  const sales = allSales.filter(
    (s) => s.status !== 'Voided' && isDateInCustomRange(s.date, preset, customStart, customEnd)
  );
  const rangeKhataPayments = allKhataPayments.filter((kp) =>
    isDateInCustomRange(kp.date, preset, customStart, customEnd)
  );
  const billingDocs = (state.billingDocs || []).filter((d) =>
    isDateInCustomRange(d.date, preset, customStart, customEnd)
  );
  const purchaseDocs = (state.purchaseDocs || []).filter((d) =>
    isDateInCustomRange(d.date, preset, customStart, customEnd)
  );
  const accounting = (state.accountingEntries || []).filter((a) =>
    isDateInCustomRange(a.date, preset, customStart, customEnd)
  );
  const dash = computeBusinessDashboardMetrics(state, preset, customStart, customEnd);
  const groupedParties = getGroupedKhataAccounts(
    allSales,
    allKhataPayments,
    undefined,
    state.khataParties || [],
    state.khataEntries || []
  );
  const fmt = (n: number) => round2(n).toFixed(2);

  switch (key) {
    case 'profit_loss': {
      const cogs = round2(
        sales.reduce((s, x) => s + alloc.getSaleInitialRealization(x).cost, 0) +
          rangeKhataPayments.reduce((s, kp) => s + alloc.getRecoveryRealization(kp).cost, 0)
      );
      const netMargin = dash.totalSales > 0 ? round2((dash.netBusinessProfit / dash.totalSales) * 100) : 0;
      return {
        key,
        category: 'financial',
        title: 'Profit & Loss Statement',
        subtitle: 'Realized trading revenue (excluding unpaid Udhaar, including Udhaar received), COGS, and expenses',
        summaryCards: [
          { label: 'Net Sales', value: fmt(dash.totalSales) },
          { label: 'Gross Profit', value: fmt(dash.grossSalesProfit) },
          { label: 'Total Expenses', value: fmt(dash.totalExpenses) },
          { label: 'Net Profit', value: fmt(dash.netBusinessProfit) },
        ],
        headers: ['Particulars', 'Category', 'Amount'],
        rows: [
          ['Sale Revenue (Net of Returns & Unpaid Udhaar)', 'Income', fmt(dash.totalSales)],
          ['Other Business Income', 'Non-Operating Income', fmt(dash.otherIncome)],
          ['Cost of Goods Sold (COGS)', 'Direct Cost', fmt(-cogs)],
          ['Gross Trading Profit', 'Subtotal', fmt(dash.grossSalesProfit)],
          ['Total Operating Expenses', 'Expense', fmt(-dash.totalExpenses)],
          ['Net Business Profit', `Margin ${netMargin}%`, fmt(dash.netBusinessProfit)],
        ],
      };
    }

    case 'bill_wise_profit': {
      const rows = [
        ...sales.map((s) => {
          const real = alloc.getSaleInitialRealization(s);
          return [
            s.id,
            new Date(s.date).toLocaleDateString(),
            s.customerName,
            real.udhaarDeferred > 0.009 ? `${s.paymentMethod} (Udhaar Excl.)` : s.paymentMethod,
            fmt(real.initialReceived),
            fmt(real.cost),
            fmt(real.profit),
          ];
        }),
        ...rangeKhataPayments.map((kp) => {
          const rec = alloc.getRecoveryRealization(kp);
          return [
            kp.id,
            new Date(kp.date).toLocaleDateString(),
            kp.customerName,
            `Udhaar Received (${kp.method})`,
            fmt(rec.revenue),
            fmt(rec.cost),
            fmt(rec.profit),
          ];
        }),
      ];
      return {
        key,
        category: 'financial',
        title: 'Bill-wise Profit & Loss',
        subtitle: 'Invoice & Udhaar recovery realized sale value, cost, and net profit margin',
        summaryCards: [
          { label: 'Records', value: String(rows.length) },
          { label: 'Sales Value', value: fmt(dash.totalSales) },
          { label: 'Gross Profit', value: fmt(dash.grossSalesProfit) },
        ],
        headers: ['Invoice / Ref #', 'Date', 'Customer', 'Mode', 'Realized Sale', 'COGS', 'Net Profit'],
        rows,
      };
    }

    case 'balance_sheet': {
      const assetsTotal = round2(dash.cashInHand + dash.totalBankBalance + dash.toReceive + dash.stockValueCost);
      const liabTotal = round2(dash.toPay + dash.activeLoanBalance);
      const netEquity = round2(assetsTotal - liabTotal);
      return {
        key,
        category: 'financial',
        title: 'Balance Sheet (Assets & Liabilities)',
        subtitle: 'Live business financial position across Cash, Bank, Stock, Receivables & Loans',
        summaryCards: [
          { label: 'Total Assets', value: fmt(assetsTotal) },
          { label: 'Total Liabilities', value: fmt(liabTotal) },
          { label: 'Owner Equity', value: fmt(netEquity) },
        ],
        headers: ['Account Side', 'Account Head', 'Amount'],
        rows: [
          ['Asset', 'Cash in Hand', fmt(dash.cashInHand)],
          ['Asset', 'Bank Accounts Balance', fmt(dash.totalBankBalance)],
          ['Asset', 'Accounts Receivable (To Receive)', fmt(dash.toReceive)],
          ['Asset', 'Closing Inventory Value (Cost)', fmt(dash.stockValueCost)],
          ['Asset', 'TOTAL ASSETS', fmt(assetsTotal)],
          ['Liability', 'Accounts Payable (To Pay)', fmt(dash.toPay)],
          ['Liability', 'Active Loan Principal', fmt(dash.activeLoanBalance)],
          ['Equity', 'Retained Capital / Owner Equity', fmt(netEquity)],
        ],
      };
    }

    case 'cash_flow': {
      const cashInSales = round2(
        sales.reduce((s, x) => s + alloc.getSaleInitialRealization(x).initialReceived, 0) +
          rangeKhataPayments.reduce((s, kp) => s + alloc.getRecoveryRealization(kp).revenue, 0)
      );
      const cashOutPurch = round2(purchaseDocs.filter((p) => p.docType === 'purchase_bill' || p.docType === 'payment_out').reduce((s, p) => s + p.amountPaid, 0));
      const netFlow = round2(cashInSales + dash.otherIncome - cashOutPurch - dash.totalExpenses);
      return {
        key,
        category: 'financial',
        title: 'Cash Flow Statement',
        subtitle: 'Operating cash inflows vs outflows for selected period',
        summaryCards: [
          { label: 'Cash Inflow', value: fmt(cashInSales + dash.otherIncome) },
          { label: 'Cash Outflow', value: fmt(cashOutPurch + dash.totalExpenses) },
          { label: 'Net Cash Flow', value: fmt(netFlow) },
        ],
        headers: ['Flow Direction', 'Activity', 'Amount'],
        rows: [
          ['Inflow', 'Customer Sale & Udhaar Receipts', fmt(cashInSales)],
          ['Inflow', 'Other Non-Sale Income', fmt(dash.otherIncome)],
          ['Outflow', 'Supplier Purchases & Payment-Out', fmt(-cashOutPurch)],
          ['Outflow', 'Operating Expenses', fmt(-dash.totalExpenses)],
          ['Summary', 'Net Cash Flow', fmt(netFlow)],
        ],
      };
    }

    case 'all_transactions': {
      const rows: Array<Array<string | number>> = [
        ...sales.map((s) => [new Date(s.date).toLocaleDateString(), 'Sale Invoice', s.id, s.customerName, s.paymentMethod, fmt(s.grandTotal)]),
        ...billingDocs.map((d) => [new Date(d.date).toLocaleDateString(), d.docType.toUpperCase(), d.docNumber, d.partyName, d.status, fmt(d.grandTotal)]),
        ...purchaseDocs.map((p) => [new Date(p.date).toLocaleDateString(), p.docType.toUpperCase(), p.docNumber, p.supplierName, p.paymentMode, fmt(p.grandTotal)]),
        ...accounting.map((a) => [new Date(a.date).toLocaleDateString(), a.kind.toUpperCase(), a.category, a.title, a.paymentMode, fmt(a.amount)]),
      ];
      return {
        key,
        category: 'financial',
        title: 'All Transactions Log',
        subtitle: 'Unified audit log of sales, billing docs, purchases, and accounting entries',
        summaryCards: [{ label: 'Total Records', value: String(rows.length) }],
        headers: ['Date', 'Type', 'Ref #', 'Party / Title', 'Mode / Status', 'Amount'],
        rows,
      };
    }

    case 'party_statement': {
      const target = groupedParties.find((p) => p.key === params.selectedPartyKey) || groupedParties[0];
      const rows: Array<Array<string | number>> = target
        ? [
            ...target.bills.map((b) => [new Date(b.date).toLocaleDateString(), 'Sale Bill', b.id, fmt(b.grandTotal), fmt(b.amountPaid), fmt(b.pendingBalance)]),
            ...target.manualEntries.map((e) => [
              new Date(e.date).toLocaleDateString(),
              e.entryType === 'gave' ? 'You Gave' : 'You Got',
              e.note || e.method,
              e.entryType === 'gave' ? fmt(e.amount) : '0.00',
              e.entryType === 'got' ? fmt(e.amount) : '0.00',
              '-',
            ]),
          ]
        : [];
      return {
        key,
        category: 'party',
        title: `Party Statement${target ? `: ${target.displayName}` : ''}`,
        subtitle: 'Complete customer/supplier ledger statement',
        summaryCards: [
          { label: 'Receivable', value: fmt(target?.pendingBalance || 0) },
          { label: 'Payable', value: fmt(target?.payableBalance || 0) },
        ],
        headers: ['Date', 'Type', 'Reference', 'Debit / Gave', 'Credit / Got', 'Balance'],
        rows,
      };
    }

    case 'all_parties_dues': {
      const rows = groupedParties.map((p) => [
        p.displayName,
        p.partyType === 'supplier' ? 'Supplier' : 'Customer',
        p.partyGroup || 'General',
        p.phone || '-',
        fmt(p.pendingBalance),
        fmt(p.payableBalance),
        p.dueDate || '-',
      ]);
      return {
        key,
        category: 'party',
        title: 'All Parties Report (Dues & Payables)',
        subtitle: 'Outstanding receivables and payables across every customer and supplier',
        summaryCards: [
          { label: 'Parties', value: String(groupedParties.length) },
          { label: 'Total To Receive', value: fmt(dash.toReceive) },
          { label: 'Total To Pay', value: fmt(dash.toPay) },
        ],
        headers: ['Party Name', 'Type', 'Group', 'Phone', 'To Receive', 'To Pay', 'Due Date'],
        rows,
      };
    }

    case 'party_wise_pl': {
      const map = new Map<string, { name: string; sales: number; cost: number; profit: number; bills: number }>();
      for (const s of sales) {
        const k = s.customerName.trim() || 'Walk-in Customer';
        const cp = getSaleCostAndProfit(s);
        const cur = map.get(k) || { name: k, sales: 0, cost: 0, profit: 0, bills: 0 };
        cur.sales = round2(cur.sales + s.grandTotal);
        cur.cost = round2(cur.cost + cp.cost);
        cur.profit = round2(cur.profit + cp.profit);
        cur.bills += 1;
        map.set(k, cur);
      }
      return {
        key,
        category: 'party',
        title: 'Party-wise Profit & Loss',
        subtitle: 'Revenue, cost, and net profit breakdown per customer',
        summaryCards: [{ label: 'Active Parties', value: String(map.size) }],
        headers: ['Customer Name', 'Bills', 'Total Sales', 'Cost', 'Net Profit'],
        rows: Array.from(map.values())
          .sort((a, b) => b.profit - a.profit)
          .map((x) => [x.name, x.bills, fmt(x.sales), fmt(x.cost), fmt(x.profit)]),
      };
    }

    case 'party_by_items': {
      const map = new Map<string, { party: string; item: string; qty: number; amount: number }>();
      for (const s of sales) {
        for (const it of s.items) {
          const k = `${s.customerName}__${it.name}`;
          const cur = map.get(k) || { party: s.customerName, item: it.name, qty: 0, amount: 0 };
          cur.qty = roundQty(cur.qty + it.qty);
          cur.amount = round2(cur.amount + it.price * it.qty * (1 - (it.discPct || 0) / 100));
          map.set(k, cur);
        }
      }
      return {
        key,
        category: 'party',
        title: 'Party Report by Items',
        subtitle: 'Item-wise quantities and values purchased by each customer',
        summaryCards: [{ label: 'Party-Item Lines', value: String(map.size) }],
        headers: ['Party Name', 'Item Name', 'Qty Sold', 'Amount'],
        rows: Array.from(map.values()).map((x) => [x.party, x.item, x.qty, fmt(x.amount)]),
      };
    }

    case 'sale_purchase_by_group': {
      const partyGroupByKey = new Map<string, string>();
      for (const p of groupedParties) {
        partyGroupByKey.set(p.key, p.partyGroup || 'Retail');
      }
      const groupTotals = new Map<string, { group: string; sales: number; purchases: number }>();
      for (const s of sales) {
        const k = resolveKhataPartyKey(s.customerName, 'customer');
        const grp = partyGroupByKey.get(k) || 'Retail';
        const cur = groupTotals.get(grp) || { group: grp, sales: 0, purchases: 0 };
        cur.sales = round2(cur.sales + s.grandTotal);
        groupTotals.set(grp, cur);
      }
      for (const p of purchaseDocs.filter((x) => x.docType === 'purchase_bill')) {
        const grp = partyGroupByKey.get(p.supplierKey) || 'Distributors';
        const cur = groupTotals.get(grp) || { group: grp, sales: 0, purchases: 0 };
        cur.purchases = round2(cur.purchases + p.grandTotal);
        groupTotals.set(grp, cur);
      }
      return {
        key,
        category: 'party',
        title: 'Sale & Purchase by Party Group',
        subtitle: 'Grouped volume across Retail, Wholesale, Distributors, and Clinics',
        summaryCards: [{ label: 'Party Groups', value: String(groupTotals.size) }],
        headers: ['Party Group', 'Total Sales', 'Total Purchases'],
        rows: Array.from(groupTotals.values()).map((g) => [g.group, fmt(g.sales), fmt(g.purchases)]),
      };
    }

    case 'stock_summary': {
      const meds = state.medicines || [];
      return {
        key,
        category: 'item_stock',
        title: 'Stock Summary (Quantity & Valuation)',
        subtitle: 'Current inventory count with purchase cost valuation and retail sale valuation',
        summaryCards: [
          { label: 'Total SKUs', value: String(meds.length) },
          { label: 'Cost Value', value: fmt(dash.stockValueCost) },
          { label: 'Retail Value', value: fmt(dash.stockValueRetail) },
        ],
        headers: ['Item Name', 'Type', 'Batch', 'Stock Qty', 'Cost Price', 'Sale Price', 'Stock Cost Value'],
        rows: meds.map((m) => [
          m.name,
          m.itemType === 'service' ? 'Service' : 'Product',
          m.batch || '-',
          m.itemType === 'service' ? 'Service' : m.stock,
          fmt(m.cost),
          fmt(m.price),
          m.itemType === 'service' ? '0.00' : fmt(m.stock * m.cost),
        ]),
      };
    }

    case 'low_stock_summary': {
      const lowMeds = (state.medicines || []).filter(
        (m) => m.itemType !== 'service' && m.stock <= (m.lowThreshold || 10)
      );
      return {
        key,
        category: 'item_stock',
        title: 'Low Stock Summary',
        subtitle: 'Items at or below their minimum stock alert threshold',
        summaryCards: [{ label: 'Low Stock Items', value: String(lowMeds.length) }],
        headers: ['Item Name', 'Category', 'Batch', 'Current Stock', 'Min Threshold', 'Purchase Cost'],
        rows: lowMeds.map((m) => [m.name, m.category, m.batch || '-', m.stock, m.lowThreshold || 10, fmt(m.cost)]),
      };
    }

    case 'item_wise_pl': {
      const map = new Map<string, { name: string; qty: number; rev: number; cost: number; profit: number }>();
      for (const s of sales) {
        for (const it of s.items) {
          const cur = map.get(it.name) || { name: it.name, qty: 0, rev: 0, cost: 0, profit: 0 };
          const lineRev = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
          const lineCost = round2(it.cost * it.qty);
          cur.qty = roundQty(cur.qty + it.qty);
          cur.rev = round2(cur.rev + lineRev);
          cur.cost = round2(cur.cost + lineCost);
          cur.profit = round2(cur.profit + (lineRev - lineCost));
          map.set(it.name, cur);
        }
      }
      return {
        key,
        category: 'item_stock',
        title: 'Item-wise Profit & Loss',
        subtitle: 'Unit volume, revenue, COGS, and profit contribution per product/service',
        summaryCards: [{ label: 'Items Sold', value: String(map.size) }],
        headers: ['Item Name', 'Qty Sold', 'Revenue', 'Cost', 'Net Profit'],
        rows: Array.from(map.values())
          .sort((a, b) => b.profit - a.profit)
          .map((x) => [x.name, x.qty, fmt(x.rev), fmt(x.cost), fmt(x.profit)]),
      };
    }

    case 'item_detail_movement': {
      const movements: Array<Array<string | number>> = [
        ...sales.flatMap((s) =>
          s.items.map((it) => [new Date(s.date).toLocaleDateString(), it.name, 'Sale Outward', s.id, -it.qty])
        ),
        ...purchaseDocs
          .filter((p) => p.docType === 'purchase_bill')
          .flatMap((p) =>
            p.items.map((it) => [new Date(p.date).toLocaleDateString(), it.name, 'Purchase Inward', p.docNumber, it.qty])
          ),
        ...(state.stockAdjustments || []).map((a) => [
          new Date(a.date).toLocaleDateString(),
          a.medName,
          `Adj (${a.reason})`,
          a.id,
          a.adjustmentType === 'add' ? a.qty : -a.qty,
        ]),
      ];
      return {
        key,
        category: 'item_stock',
        title: 'Item Detail Report (Inward / Outward Movement)',
        subtitle: 'Full audit trail of stock additions, sales deductions, and adjustments',
        summaryCards: [{ label: 'Movements', value: String(movements.length) }],
        headers: ['Date', 'Item Name', 'Movement Type', 'Ref #', 'Qty Change'],
        rows: movements,
      };
    }

    case 'item_by_party': {
      const map = new Map<string, { item: string; party: string; qty: number; amount: number }>();
      for (const s of sales) {
        for (const it of s.items) {
          const k = `${it.name}__${s.customerName}`;
          const cur = map.get(k) || { item: it.name, party: s.customerName, qty: 0, amount: 0 };
          cur.qty = roundQty(cur.qty + it.qty);
          cur.amount = round2(cur.amount + it.price * it.qty * (1 - (it.discPct || 0) / 100));
          map.set(k, cur);
        }
      }
      return {
        key,
        category: 'item_stock',
        title: 'Item Report by Party',
        subtitle: 'Which customers bought each item and at what volume',
        summaryCards: [{ label: 'Item-Party Rows', value: String(map.size) }],
        headers: ['Item Name', 'Customer Name', 'Qty', 'Total Amount'],
        rows: Array.from(map.values()).map((x) => [x.item, x.party, x.qty, fmt(x.amount)]),
      };
    }

    case 'gstr_1': {
      const outBills = sales.filter((s) => s.invoiceType !== 'non_gst');
      const totalTaxable = round2(outBills.reduce((s, x) => s + Math.max(0, x.subtotal - x.totalDiscount), 0));
      const totalGst = round2(outBills.reduce((s, x) => s + (x.gstAmount || 0), 0));
      return {
        key,
        category: 'tax',
        title: 'GSTR-1 (Outward Supplies Tax Report)',
        subtitle: 'Taxable sales invoices and GST collected',
        summaryCards: [
          { label: 'Taxable Value', value: fmt(totalTaxable) },
          { label: 'Output GST', value: fmt(totalGst) },
        ],
        headers: ['Invoice #', 'Date', 'Customer', 'Taxable Value', 'GST %', 'GST Amount', 'Invoice Total'],
        rows: outBills.map((s) => [
          s.id,
          new Date(s.date).toLocaleDateString(),
          s.customerName,
          fmt(Math.max(0, s.subtotal - s.totalDiscount)),
          `${s.gstRate}%`,
          fmt(s.gstAmount),
          fmt(s.grandTotal),
        ]),
      };
    }

    case 'gstr_2': {
      const inBills = purchaseDocs.filter((p) => p.docType === 'purchase_bill');
      const totalTax = round2(inBills.reduce((s, x) => s + (x.taxAmount || 0), 0));
      return {
        key,
        category: 'tax',
        title: 'GSTR-2 (Inward Purchase Tax Credit)',
        subtitle: 'Supplier purchase bills and input GST credit',
        summaryCards: [
          { label: 'Purchase Bills', value: String(inBills.length) },
          { label: 'Input Tax Credit', value: fmt(totalTax) },
        ],
        headers: ['Bill #', 'Date', 'Supplier', 'Taxable Value', 'Input Tax', 'Bill Total'],
        rows: inBills.map((p) => [
          p.docNumber,
          new Date(p.date).toLocaleDateString(),
          p.supplierName,
          fmt(Math.max(0, p.subtotal - p.discountAmount)),
          fmt(p.taxAmount),
          fmt(p.grandTotal),
        ]),
      };
    }

    case 'gstr_3b':
    case 'gstr_9_annual': {
      const outTax = round2(sales.reduce((s, x) => s + (x.gstAmount || 0), 0));
      const outTaxable = round2(sales.reduce((s, x) => s + Math.max(0, x.subtotal - x.totalDiscount), 0));
      const inBills = purchaseDocs.filter((p) => p.docType === 'purchase_bill');
      const inTax = round2(inBills.reduce((s, x) => s + (x.taxAmount || 0), 0));
      const inTaxable = round2(inBills.reduce((s, x) => s + Math.max(0, x.subtotal - x.discountAmount), 0));
      const netPayable = round2(outTax - inTax);
      return {
        key,
        category: 'tax',
        title: key === 'gstr_9_annual' ? 'GSTR-9 (Annual Tax Summary)' : 'GSTR-3B (Monthly Tax Return Summary)',
        subtitle: 'Output GST liability offset by Input Tax Credit from purchases',
        summaryCards: [
          { label: 'Output GST', value: fmt(outTax) },
          { label: 'Input Credit', value: fmt(inTax) },
          { label: 'Net Tax Payable', value: fmt(netPayable) },
        ],
        headers: ['Tax Section', 'Taxable Value', 'CGST (50%)', 'SGST (50%)', 'Total Tax'],
        rows: [
          ['3.1 Outward Taxable Supplies (Sales)', fmt(outTaxable), fmt(outTax / 2), fmt(outTax / 2), fmt(outTax)],
          ['4. Eligible Input Tax Credit (Purchases)', fmt(inTaxable), fmt(inTax / 2), fmt(inTax / 2), fmt(inTax)],
          ['6.1 Net Tax Payable / (Excess Credit)', '-', fmt(netPayable / 2), fmt(netPayable / 2), fmt(netPayable)],
        ],
      };
    }

    case 'hsn_summary': {
      const hsnMap = new Map<string, { hsn: string; qty: number; value: number; tax: number }>();
      const medHsn = new Map((state.medicines || []).map((m) => [m.id, m.hsnCode || '3004']));
      for (const s of sales) {
        for (const it of s.items) {
          const hsn = it.hsnCode || medHsn.get(it.medId) || '3004';
          const cur = hsnMap.get(hsn) || { hsn, qty: 0, value: 0, tax: 0 };
          const line = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
          const rate = it.taxRate ?? s.gstRate ?? 0;
          cur.qty = roundQty(cur.qty + it.qty);
          cur.value = round2(cur.value + line);
          cur.tax = round2(cur.tax + line * (rate / 100));
          hsnMap.set(hsn, cur);
        }
      }
      return {
        key,
        category: 'tax',
        title: 'HSN / SAC-wise Tax Summary',
        subtitle: 'Aggregated outward quantities and tax split by HSN code',
        summaryCards: [{ label: 'Unique HSN Codes', value: String(hsnMap.size) }],
        headers: ['HSN / SAC', 'Total Qty', 'Taxable Value', 'Estimated Tax'],
        rows: Array.from(hsnMap.values()).map((h) => [h.hsn, h.qty, fmt(h.value), fmt(h.tax)]),
      };
    }

    case 'open_closed_orders': {
      const rows: Array<Array<string | number>> = [
        ...billingDocs
          .filter((d) => d.docType === 'sale_order' || d.docType === 'estimate' || d.docType === 'delivery_challan')
          .map((d) => [d.docNumber, d.docType.replace('_', ' ').toUpperCase(), d.partyName, d.dueDate || '-', d.status.toUpperCase(), fmt(d.grandTotal)]),
        ...purchaseDocs
          .filter((p) => p.docType === 'purchase_order')
          .map((p) => [p.docNumber, 'PURCHASE ORDER', p.supplierName, p.dueDate || '-', p.status.toUpperCase(), fmt(p.grandTotal)]),
      ];
      return {
        key,
        category: 'order_expense',
        title: 'Open / Closed Sale & Purchase Orders',
        subtitle: 'Track estimates, sale orders, delivery challans, and vendor purchase orders',
        summaryCards: [{ label: 'Total Orders', value: String(rows.length) }],
        headers: ['Order #', 'Order Type', 'Party Name', 'Due Date', 'Status', 'Amount'],
        rows,
      };
    }

    case 'expense_by_category': {
      const expMap = new Map<string, { cat: string; count: number; total: number }>();
      for (const e of accounting.filter((a) => a.kind === 'expense')) {
        const cur = expMap.get(e.category) || { cat: e.category, count: 0, total: 0 };
        cur.count += 1;
        cur.total = round2(cur.total + (Number(e.amount) || 0));
        expMap.set(e.category, cur);
      }
      return {
        key,
        category: 'order_expense',
        title: 'Category-wise Expense Summary',
        subtitle: 'Breakdown of operational expenses by expense category',
        summaryCards: [{ label: 'Total Expenses', value: fmt(dash.totalExpenses) }],
        headers: ['Expense Category', 'Entries', 'Total Amount'],
        rows: Array.from(expMap.values())
          .sort((a, b) => b.total - a.total)
          .map((x) => [x.cat, x.count, fmt(x.total)]),
      };
    }
  }
}

// ============================================================================
// 8. Multi-User Role Permissions Helper
// ============================================================================

export type AppPermissionFeature =
  | 'pos'
  | 'inventory'
  | 'sales_dashboard'
  | 'purchases'
  | 'accounting_banking'
  | 'reports'
  | 'online_store'
  | 'udhaar'
  | 'settings_admin';

export function canRoleAccessFeature(role: StaffRole | undefined | null, feature: AppPermissionFeature): boolean {
  if (!role || role === 'Admin') return true;
  switch (role) {
    case 'Salesman':
      return ['pos', 'udhaar', 'online_store', 'inventory'].includes(feature);
    case 'Stock Manager':
      return ['inventory', 'purchases', 'online_store', 'reports'].includes(feature);
    case 'Accountant':
      return ['sales_dashboard', 'purchases', 'accounting_banking', 'reports', 'udhaar'].includes(feature);
    default:
      return true;
  }
}

export function createOnlineOrderRecord(params: {
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: Array<{ medId: string; name: string; price: number; qty: number }>;
  paymentPreference: OnlineStoreOrder['paymentPreference'];
  notes?: string;
  existingOrders?: OnlineStoreOrder[];
}): OnlineStoreOrder {
  const orderNumber = generateDocCode(
    'WEB-',
    (params.existingOrders || []).map((o) => o.orderNumber)
  );
  const totalAmount = round2(
    params.items.reduce((s, it) => s + Math.max(0, it.price) * Math.max(0, it.qty), 0)
  );
  return {
    id: `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    orderNumber,
    date: new Date().toISOString(),
    customerName: params.customerName.trim() || 'Online Customer',
    customerPhone: params.customerPhone.trim(),
    customerAddress: params.customerAddress.trim(),
    items: params.items,
    totalAmount,
    paymentPreference: params.paymentPreference,
    status: 'pending',
    notes: params.notes?.trim() || '',
  };
}
