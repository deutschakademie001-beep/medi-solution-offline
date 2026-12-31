import type {
  AccountingEntry,
  BackupPayload,
  BankAccount,
  BankTransaction,
  BillingDoc,
  BusinessType,
  CartItem,
  CartTotals,
  CashbookAutoTransaction,
  CashbookEntry,
  CashbookSummary,
  ChequeRecord,
  CurrencyCode,
  ExpiryStatus,
  GroupedKhataAccount,
  InvoicePrintTheme,
  KhataEntry,
  KhataEntryMethod,
  KhataParty,
  KhataPartyType,
  KhataPayment,
  KhataStatementRow,
  LoanAccount,
  Medicine,
  MedicineSortOrder,
  OnlineStoreOrder,
  PosStateData,
  PriceTier,
  PurchaseDoc,
  RoundOffMode,
  Sale,
  SaleChannel,
  SalePaymentLogEntry,
  SaleReturnRefundMethod,
  SalesPeriod,
  SalesSummaryMetrics,
  ShiftHistoryEntry,
  ShiftInfo,
  ShiftStats,
  StaffMember,
  StockAdjustmentRecord,
  StoreSettings,
  VyaparSettings,
} from '../types/pos';
import { sanitizePaymentQrImageUrl } from './qrImageHelper.ts';
import {
  getBusinessProfile,
  normalizeBusinessType,
  resolveBusinessType,
  resolveOnlineStoreTaglineForBusiness,
  resolvePartyGroupsForBusiness,
  resolveServiceFeeNoteForBusiness,
  resolveSignatureTitleForBusiness,
  resolveStaffDisplayForBusiness,
  resolveTermsForBusiness,
} from './businessProfiles.ts';

export function round2(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'PKR'): string {
  const num = round2(Number(amount) || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = currency === 'USD' ? '$' : 'Rs. ';
  return num < 0 ? `-${prefix}${absFormatted}` : `${prefix}${absFormatted}`;
}

export function getDefaultStore(): StoreSettings {
  return {
    name: 'My Medical Store',
    tagline: 'Pharmacy & Healthcare Essentials',
    address: '',
    phone: '',
    license: '',
    ntn: '',
    footer: 'Thank you for visiting! Please bring original bill for any return or exchange.',
  };
}

export function getDefaultCategories(): string[] {
  return [
    'Analgesic / Antipyretic',
    'Antibiotic',
    'Gastro / Antacid',
    'Cardiovascular',
    'Antidiabetic',
    'Respiratory / Allergy',
    'Vitamins & Supplements',
    'Equipment',
    'Otc',
    'Skin',
    'Other',
  ];
}

export function getDefaultShift(): ShiftInfo {
  return {
    id: 'SH-DEFAULT',
    pharmacist: 'Duty Pharmacist',
    shiftName: 'Single Shift',
    openingFloat: 5000,
    startedAt: new Date().toISOString(),
  };
}

export function normalizeBarcodeValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, '')
    .trim()
    .slice(0, 80);
}

export function findAllBatchesByBarcode(
  medicines: Medicine[],
  rawBarcode: string
): Medicine[] {
  const code = normalizeBarcodeValue(rawBarcode).toLowerCase();
  if (!code) return [];
  return medicines.filter(
    (m) => normalizeBarcodeValue(m.barcode).toLowerCase() === code
  );
}

export function findAllSellableBatchesByBarcode(
  medicines: Medicine[],
  rawBarcode: string
): Medicine[] {
  const matches = findAllBatchesByBarcode(medicines, rawBarcode).filter(
    (m) =>
      m.itemType === 'service' ||
      (getExpiryStatus(m.expiry).status !== 'expired' && (Number(m.stock) || 0) > 0)
  );
  // FEFO (First Expired, First Out), then oldest batch first so old-rate stock clears before new-rate stock
  return [...matches].sort((a, b) => {
    const expA = String(a.expiry || '').trim();
    const expB = String(b.expiry || '').trim();
    if (expA && expB && expA !== expB) {
      return expA.localeCompare(expB);
    }
    if (expA && !expB) return -1;
    if (!expA && expB) return 1;
    return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
  });
}

export function findMedicineByBarcode(
  medicines: Medicine[],
  rawBarcode: string
): Medicine | null {
  const sellable = findAllSellableBatchesByBarcode(medicines, rawBarcode);
  if (sellable.length > 0) return sellable[0];
  const matches = findAllBatchesByBarcode(medicines, rawBarcode);
  if (matches.length === 0) return null;
  const inStock = matches.find((m) => m.itemType === 'service' || (Number(m.stock) || 0) > 0);
  return inStock || matches[0];
}

export function shouldChooseBatchOnScan(sellableBatches: Medicine[]): boolean {
  if (sellableBatches.length <= 1) return false;
  const first = sellableBatches[0];
  return sellableBatches.some(
    (m) =>
      round2(m.price) !== round2(first.price) ||
      String(m.batch || '').trim() !== String(first.batch || '').trim() ||
      String(m.expiry || '').trim() !== String(first.expiry || '').trim()
  );
}

export function calculateWeightedAverageCost(
  oldStock: number,
  oldCost: number,
  addedQty: number,
  newCost: number
): number {
  const safeOldStock = Math.max(0, Number(oldStock) || 0);
  const safeAdded = Math.max(0, Number(addedQty) || 0);
  const safeOldCost = Math.max(0, Number(oldCost) || 0);
  const safeNewCost = Math.max(0, Number(newCost) || 0);
  const totalQty = safeOldStock + safeAdded;
  if (safeOldStock <= 0 || totalQty <= 0) {
    return round2(safeNewCost);
  }
  return round2((safeOldStock * safeOldCost + safeAdded * safeNewCost) / totalQty);
}

export type RestockStrategy = 'new_batch' | 'update_rate';
export type RestockCostMode = 'new_cost' | 'weighted_avg';

export interface RestockParams {
  existing: Medicine;
  addedQty: number;
  newCost: number;
  newPrice: number;
  newBatch?: string;
  newExpiry?: string;
  strategy: RestockStrategy;
  costMode?: RestockCostMode;
  nowMs?: number;
}

export interface RestockOutcome {
  strategy: RestockStrategy;
  updatedExisting: Medicine | null;
  createdBatch: Medicine | null;
}

export function applyRestockToMedicine(params: RestockParams): RestockOutcome {
  const addedQty = roundQty(Math.max(0, Number(params.addedQty) || 0));
  const newCost = round2(Math.max(0, Number(params.newCost) || 0));
  const newPrice = round2(Math.max(0.01, Number(params.newPrice) || 0.01));
  const cleanBatch = String(params.newBatch ?? '').trim();
  const cleanExpiry = String(params.newExpiry ?? '').trim();
  const nowMs = params.nowMs ?? Date.now();

  if (addedQty <= 0) {
    throw new Error('Added stock quantity must be greater than zero.');
  }

  if (params.strategy === 'new_batch') {
    const newId =
      params.existing.id === `MED-${nowMs}` ? `MED-${nowMs + 1}` : `MED-${nowMs}`;
    const ups = Number(params.existing.unitsPerStrip) || 0;
    const spb = Number(params.existing.stripsPerBox) || 0;
    const hasMulti = ups >= 1 && spb >= 1 && ups * spb > 1;
    const totalBoxUnits = hasMulti ? ups * spb : 1;
    const createdBatch: Medicine = {
      id: newId,
      name: params.existing.name,
      generic: params.existing.generic,
      category: params.existing.category,
      pack: params.existing.pack || '1',
      batch: cleanBatch || params.existing.batch || '',
      expiry: cleanExpiry || params.existing.expiry || '',
      cost: newCost,
      price: newPrice,
      stock: addedQty,
      lowThreshold: Math.max(1, Math.round(Number(params.existing.lowThreshold) || 10)),
      rx: Boolean(params.existing.rx),
      ...(hasMulti
        ? {
            unitsPerStrip: ups,
            stripsPerBox: spb,
            boxPurchasePrice: round2(newCost * totalBoxUnits),
            boxRetailPrice: round2(newPrice * totalBoxUnits),
            stripPurchasePrice: round2(newCost * ups),
            stripRetailPrice: round2(newPrice * ups),
          }
        : {}),
      ...(normalizeBarcodeValue(params.existing.barcode)
        ? { barcode: normalizeBarcodeValue(params.existing.barcode) }
        : {}),
      createdAt: nowMs,
    };
    return {
      strategy: 'new_batch',
      updatedExisting: null,
      createdBatch,
    };
  }

  const effectiveCost =
    params.costMode === 'weighted_avg'
      ? calculateWeightedAverageCost(params.existing.stock, params.existing.cost, addedQty, newCost)
      : newCost;

  const ups = Number(params.existing.unitsPerStrip) || 0;
  const spb = Number(params.existing.stripsPerBox) || 0;
  const hasMulti = ups >= 1 && spb >= 1 && ups * spb > 1;
  const totalBoxUnits = hasMulti ? ups * spb : 1;

  const updatedExisting: Medicine = {
    ...params.existing,
    stock: roundQty(Math.max(0, Number(params.existing.stock) || 0) + addedQty),
    cost: effectiveCost,
    price: newPrice,
    batch: cleanBatch || params.existing.batch || '',
    expiry: cleanExpiry || params.existing.expiry || '',
    ...(hasMulti
      ? {
          unitsPerStrip: ups,
          stripsPerBox: spb,
          boxPurchasePrice: round2(effectiveCost * totalBoxUnits),
          boxRetailPrice: round2(newPrice * totalBoxUnits),
          stripPurchasePrice: round2(effectiveCost * ups),
          stripRetailPrice: round2(newPrice * ups),
        }
      : {}),
    createdAt: nowMs,
  };

  return {
    strategy: 'update_rate',
    updatedExisting,
    createdBatch: null,
  };
}

export function generateInternalBarcode(
  existingMedicines: Medicine[],
  seedMs: number = Date.now()
): string {
  const used = new Set(
    existingMedicines
      .map((m) => normalizeBarcodeValue(m.barcode).toLowerCase())
      .filter(Boolean)
  );
  let counter = 0;
  while (counter < 1000) {
    const suffix = String((seedMs + counter) % 1_000_000_0000).padStart(10, '0');
    const candidate = `88${suffix}`;
    if (!used.has(candidate)) {
      return candidate;
    }
    counter += 1;
  }
  return `88${String(seedMs).slice(-10).padStart(10, '0')}`;
}

export function getExpiryStatus(expiryStr: string, refDate: Date = new Date()): ExpiryStatus {
  if (!expiryStr) return { status: 'ok', days: 999 };
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const parts = String(expiryStr).split('-');
  if (parts.length !== 3) return { status: 'ok', days: 999 };
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return { status: 'ok', days: 999 };
  }
  const exp = new Date(year, month, day);
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return { status: 'expired', days: diffDays };
  if (diffDays <= 60) return { status: 'near', days: diffDays };
  return { status: 'ok', days: diffDays };
}

export function getSaleCostAndProfit(sale: Sale): { cost: number; profit: number } {
  const hasStoredCost = typeof sale.totalCost === 'number' && !Number.isNaN(sale.totalCost);
  const computedCost = (sale.items || []).reduce(
    (sum, item) => sum + (Number(item.cost) || 0) * (Number(item.qty) || 0),
    0
  );
  const cost = round2(hasStoredCost ? sale.totalCost : computedCost);
  const preTaxRevenue = (Number(sale.grandTotal) || 0) - (Number(sale.gstAmount) || 0);
  const profit = round2(
    typeof sale.netProfit === 'number' && !Number.isNaN(sale.netProfit)
      ? sale.netProfit
      : preTaxRevenue - cost
  );
  return { cost, profit };
}

export function computeRoundOff(preRoundTotal: number, mode: RoundOffMode): number {
  const val = Math.max(0, round2(preRoundTotal));
  if (mode === 'round5') {
    const target = Math.ceil(val / 5) * 5;
    return round2(Math.max(0, target - val));
  }
  if (mode === 'round10') {
    const target = Math.ceil(val / 10) * 10;
    return round2(Math.max(0, target - val));
  }
  if (mode === 'keep') {
    const target = Math.ceil(val);
    return round2(Math.max(0, target - val));
  }
  return 0;
}

export function computeCartTotals(params: {
  cart: CartItem[];
  overallDiscValue: number;
  overallDiscType: 'rs' | 'pct';
  gstRate: number;
  roundOffMode: RoundOffMode;
  serviceFee?: number;
  deliveryFee?: number;
}): CartTotals {
  const { cart, overallDiscValue, overallDiscType, gstRate, roundOffMode } = params;
  const serviceFee = round2(Math.max(0, Number(params.serviceFee) || 0));
  const deliveryFee = round2(Math.max(0, Number(params.deliveryFee) || 0));

  let grossSubtotal = 0;
  let itemDiscounts = 0;
  let totalCost = 0;

  for (const item of cart) {
    const qty = Math.max(0, Number(item.qty) || 0);
    const bonusQty = Math.max(0, Number(item.bonusQty) || 0);
    const price = Math.max(0, Number(item.price) || 0);
    const cost = Math.max(0, Number(item.cost) || 0);
    const discPct = Math.min(100, Math.max(0, Number(item.discPct) || 0));

    const lineGross = price * qty;
    const lineDisc = lineGross * (discPct / 100);
    grossSubtotal += lineGross;
    itemDiscounts += lineDisc;
    totalCost += cost * (qty + bonusQty);
  }

  grossSubtotal = round2(grossSubtotal);
  itemDiscounts = round2(itemDiscounts);
  totalCost = round2(totalCost);

  const afterItemDisc = Math.max(0, round2(grossSubtotal - itemDiscounts));
  const rawOverall = Math.max(0, Number(overallDiscValue) || 0);
  const extraDiscount = round2(
    overallDiscType === 'pct'
      ? Math.min(afterItemDisc, afterItemDisc * (Math.min(100, rawOverall) / 100))
      : Math.min(afterItemDisc, rawOverall)
  );

  const totalDiscount = round2(Math.min(grossSubtotal, itemDiscounts + extraDiscount));
  const taxable = Math.max(0, round2(grossSubtotal - totalDiscount));
  const gstAmount = round2(taxable * (Math.max(0, Number(gstRate) || 0) / 100));
  const preRoundTotal = round2(taxable + gstAmount + serviceFee + deliveryFee);
  const roundOff = computeRoundOff(preRoundTotal, roundOffMode);
  const grandTotal = round2(preRoundTotal + roundOff);
  const netProfit = round2(taxable + serviceFee + deliveryFee + roundOff - totalCost);

  return {
    grossSubtotal,
    itemDiscounts,
    extraDiscount,
    totalDiscount,
    taxable,
    gstAmount,
    serviceFee,
    deliveryFee,
    preRoundTotal,
    roundOff,
    grandTotal,
    totalCost,
    netProfit,
  };
}

export interface KeepChangeAdjustmentResult {
  applied: boolean;
  direction: 'none' | 'keep_change' | 'discount' | 'ceil';
  delta: number;
  nextServiceFee: number;
  nextServiceFeeNote: string;
  nextOverallDiscValue: number;
  nextOverallDiscType: 'rs' | 'pct';
  nextRoundOffMode: RoundOffMode;
  targetTotal: number;
}

export function computeKeepChangeAdjustment(params: {
  cart: CartItem[];
  overallDiscValue: number;
  overallDiscType: 'rs' | 'pct';
  gstRate: number;
  serviceFee: number;
  serviceFeeNote: string;
  deliveryFee: number;
  roundOffMode: RoundOffMode;
  tenderedAmount: number;
  defaultServiceFeeNote?: string;
}): KeepChangeAdjustmentResult {
  const {
    cart,
    overallDiscValue,
    overallDiscType,
    gstRate,
    serviceFee,
    serviceFeeNote,
    deliveryFee,
    roundOffMode,
    tenderedAmount,
    defaultServiceFeeNote = 'Injection / Service Fee',
  } = params;

  const currentTotals = computeCartTotals({
    cart,
    overallDiscValue,
    overallDiscType,
    gstRate,
    serviceFee,
    deliveryFee,
    roundOffMode,
  });

  const cleanServiceFee = round2(Math.max(0, Number(serviceFee) || 0));
  const cleanNote = String(serviceFeeNote || '').trim();
  const cleanTendered = Number.isFinite(tenderedAmount) && tenderedAmount > 0 ? round2(tenderedAmount) : 0;

  const noOp: KeepChangeAdjustmentResult = {
    applied: false,
    direction: 'none',
    delta: 0,
    nextServiceFee: cleanServiceFee,
    nextServiceFeeNote: serviceFeeNote,
    nextOverallDiscValue: overallDiscValue,
    nextOverallDiscType: overallDiscType,
    nextRoundOffMode: roundOffMode,
    targetTotal: currentTotals.grandTotal,
  };

  if (cart.length === 0) return noOp;

  const baseWithoutFee = round2(currentTotals.taxable + currentTotals.gstAmount + currentTotals.deliveryFee);

  // Case 1: Cash tendered is GREATER than current grand total -> keep the change as extra profit charge
  if (cleanTendered > currentTotals.grandTotal + 0.004) {
    const nextServiceFee = round2(Math.max(0, cleanTendered - baseWithoutFee));
    const isDefaultNote =
      !cleanNote ||
      cleanNote === 'Injection / Service Fee' ||
      cleanNote === defaultServiceFeeNote;
    const nextServiceFeeNote =
      cleanServiceFee <= 0.004 && isDefaultNote ? 'Keep Change' : serviceFeeNote || 'Keep Change';
    const delta = round2(cleanTendered - currentTotals.grandTotal);
    return {
      applied: true,
      direction: 'keep_change',
      delta,
      nextServiceFee,
      nextServiceFeeNote,
      nextOverallDiscValue: overallDiscValue,
      nextOverallDiscType: overallDiscType,
      nextRoundOffMode: 'exact',
      targetTotal: cleanTendered,
    };
  }

  // Case 2: Cash tendered is LOWER than current grand total -> adjust fee/discount down to match bill directly
  if (cleanTendered > 0 && cleanTendered < currentTotals.grandTotal - 0.004) {
    // First try trimming serviceFee before applying overall discount
    if (cleanTendered >= baseWithoutFee - 0.004) {
      const nextServiceFee = round2(Math.max(0, cleanTendered - baseWithoutFee));
      const newTotals = computeCartTotals({
        cart,
        overallDiscValue,
        overallDiscType,
        gstRate,
        serviceFee: nextServiceFee,
        deliveryFee,
        roundOffMode: 'exact',
      });
      return {
        applied: true,
        direction: 'discount',
        delta: round2(newTotals.grandTotal - currentTotals.grandTotal),
        nextServiceFee,
        nextServiceFeeNote: nextServiceFee > 0 ? serviceFeeNote : defaultServiceFeeNote,
        nextOverallDiscValue: overallDiscValue,
        nextOverallDiscType: overallDiscType,
        nextRoundOffMode: 'exact',
        targetTotal: newTotals.grandTotal,
      };
    }

    // Otherwise zero out serviceFee and solve exact Rs overall discount so grandTotal hits cleanTendered
    const afterItemDisc = round2(Math.max(0, currentTotals.grossSubtotal - currentTotals.itemDiscounts));
    const safeGstRate = Math.max(0, Number(gstRate) || 0);
    const gstFactor = 1 + safeGstRate / 100;
    const desiredAfterTax = Math.max(0, round2(cleanTendered - currentTotals.deliveryFee));
    const desiredTaxable = round2(desiredAfterTax / gstFactor);
    const rawDisc = round2(Math.min(afterItemDisc, Math.max(0, afterItemDisc - desiredTaxable)));

    // Fine-tune +/-0.01 around GST rounding to match tendered amount as closely as possible
    const candidates = [rawDisc, round2(Math.max(0, rawDisc - 0.01)), round2(Math.min(afterItemDisc, rawDisc + 0.01))];
    let bestDisc = rawDisc;
    let bestErr = Infinity;
    let bestGrandTotal = currentTotals.grandTotal;
    for (const cand of candidates) {
      const check = computeCartTotals({
        cart,
        overallDiscValue: cand,
        overallDiscType: 'rs',
        gstRate,
        serviceFee: 0,
        deliveryFee,
        roundOffMode: 'exact',
      });
      const err = Math.abs(check.grandTotal - cleanTendered);
      if (err < bestErr - 1e-9) {
        bestErr = err;
        bestDisc = cand;
        bestGrandTotal = check.grandTotal;
      }
    }

    return {
      applied: true,
      direction: 'discount',
      delta: round2(bestGrandTotal - currentTotals.grandTotal),
      nextServiceFee: 0,
      nextServiceFeeNote: defaultServiceFeeNote,
      nextOverallDiscValue: bestDisc,
      nextOverallDiscType: 'rs',
      nextRoundOffMode: 'exact',
      targetTotal: bestGrandTotal,
    };
  }

  // Case 3: No distinct tendered amount entered, but bill has loose fractional coins -> round up to next whole unit
  if (cleanTendered === 0 && roundOffMode !== 'keep') {
    const ceilDiff = computeRoundOff(currentTotals.preRoundTotal, 'keep');
    if (ceilDiff > 0.004) {
      return {
        applied: true,
        direction: 'ceil',
        delta: ceilDiff,
        nextServiceFee: cleanServiceFee,
        nextServiceFeeNote: serviceFeeNote,
        nextOverallDiscValue: overallDiscValue,
        nextOverallDiscType: overallDiscType,
        nextRoundOffMode: 'keep',
        targetTotal: round2(currentTotals.preRoundTotal + ceilDiff),
      };
    }
  }

  return noOp;
}

export function isGenericWalkInCustomerName(name: string | null | undefined): boolean {
  const trimmed = String(name || '').trim().toLowerCase();
  return !trimmed || trimmed === 'walk-in customer' || trimmed === 'walk-in';
}

export function getNextKhataActivityTimestamp(
  existing: GroupedKhataAccount[] | Record<string, number>,
  nowMs: number = Date.now()
): number {
  let maxTs = 0;
  if (Array.isArray(existing)) {
    for (const acc of existing) {
      if (typeof acc.lastActivityAt === 'number' && Number.isFinite(acc.lastActivityAt)) {
        if (acc.lastActivityAt > maxTs) maxTs = acc.lastActivityAt;
      }
    }
  } else if (existing && typeof existing === 'object') {
    for (const val of Object.values(existing)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > maxTs) {
        maxTs = val;
      }
    }
  }
  return Math.max(nowMs, maxTs + 1);
}

function parseIsoMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function resolveKhataPartyKey(
  name: string | null | undefined,
  partyType: KhataPartyType = 'customer'
): string {
  const trimmed = String(name || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (partyType === 'supplier') {
    return trimmed.startsWith('sup:') ? trimmed : `sup:${trimmed}`;
  }
  return trimmed.startsWith('sup:') ? trimmed.slice(4) : trimmed;
}

export function resolveKhataKeyFromSale(sale: Pick<Sale, 'id' | 'customerName'>): string {
  const trimmedName = String(sale.customerName || '').trim();
  if (!isGenericWalkInCustomerName(trimmedName)) {
    return trimmedName.toLowerCase();
  }
  return `walk-in udhaar (${String(sale.id || '').trim()})`.toLowerCase();
}

export function isDateOverdue(dueDate?: string | null, refDate: Date = new Date()): boolean {
  const raw = String(dueDate || '').trim();
  if (!raw) return false;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  const due = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return due.getTime() < today.getTime();
}

export function isDateDueToday(dueDate?: string | null, refDate: Date = new Date()): boolean {
  const raw = String(dueDate || '').trim();
  if (!raw) return false;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return false;
  return (
    Number(match[1]) === refDate.getFullYear() &&
    Number(match[2]) - 1 === refDate.getMonth() &&
    Number(match[3]) === refDate.getDate()
  );
}

export function getSaleEffectiveBalanceStatus(sale: Sale): {
  remainingToGet: number;
  leftToGive: number;
  totalGot: number;
  totalChangeGave: number;
  isSettled: boolean;
  paymentLog: SalePaymentLogEntry[];
} {
  const gt = Math.max(0, round2(Number(sale.grandTotal) || 0));
  const rawPaid = Math.max(0, round2(Number(sale.amountPaid) || 0));
  const changeDue = Math.max(0, round2(Number(sale.changeDue) || 0));
  const remainingToGet = Math.max(0, round2(Number(sale.pendingBalance) || 0));
  const origLeft = Math.max(0, round2(Number(sale.changeLeftToGive) || 0));
  const totalChangeGave = Math.min(origLeft, Math.max(0, round2(Number(sale.changeReturnedTotal) || 0)));
  const leftToGive = Math.max(0, round2(origLeft - totalChangeGave));
  const rawNet = Math.max(0, round2(rawPaid - changeDue));
  const totalGot = origLeft > 0.009 ? rawNet : Math.min(gt, rawNet);

  const rawLog = Array.isArray(sale.paymentLog) ? sale.paymentLog : [];
  const paymentLog: SalePaymentLogEntry[] =
    rawLog.length > 0
      ? [...rawLog].sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0))
      : totalGot > 0.009
      ? [
          {
            id: `INIT-${sale.id}`,
            date: sale.date,
            type: 'got',
            amount: totalGot,
            method: sale.paymentMethod,
            note: origLeft > 0.009 ? 'Cash given' : 'Paid at bill',
          },
        ]
      : [];

  return {
    remainingToGet,
    leftToGive,
    totalGot,
    totalChangeGave,
    isSettled: remainingToGet <= 0.009 && leftToGive <= 0.009,
    paymentLog,
  };
}

export interface CustomerBillBreakdown {
  saleId: string;
  grandTotal: number;
  paidAtCheckout: number;
  changeLeftToGive: number;
  billDueAtSale: number;
}

function isKpPaymentLogEntry(
  entry: SalePaymentLogEntry,
  knownKpIds: Set<string>
): boolean {
  const id = String(entry?.id || '').trim();
  return id.startsWith('KP-') || (id.length > 0 && knownKpIds.has(id));
}

export function computeCustomerBillBreakdowns(
  bills: Sale[],
  matchingPayments: KhataPayment[] = []
): {
  byBillId: Map<string, CustomerBillBreakdown>;
  totalBilled: number;
  totalPaidAtCheckout: number;
  totalFifoPayments: number;
} {
  const activeBillsAsc = (bills || [])
    .filter((b) => b && b.status !== 'Voided')
    .slice()
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  const kpIds = new Set(
    (matchingPayments || []).map((p) => String(p?.id || '').trim()).filter(Boolean)
  );
  const totalFifoPayments = round2(
    (matchingPayments || []).reduce((sum, p) => sum + Math.max(0, Number(p?.amount) || 0), 0)
  );

  const byBillId = new Map<string, CustomerBillBreakdown>();
  const unloggedBills: Array<{
    bill: Sale;
    gt: number;
    changeLeft: number;
    currNetPaid: number;
    isCreditBill: boolean;
  }> = [];

  let totalLoggedKp = 0;

  for (const bill of activeBillsAsc) {
    const gt = Math.max(0, round2(Number(bill.grandTotal) || 0));
    const changeLeft = Math.max(0, round2(Number(bill.changeLeftToGive) || 0));
    const hasExplicitLog = Array.isArray(bill.paymentLog) && bill.paymentLog.length > 0;

    if (hasExplicitLog) {
      let checkoutGot = 0;
      let loggedKpGot = 0;
      for (const entry of bill.paymentLog || []) {
        if (!entry || entry.type !== 'got') continue;
        const amt = Math.max(0, Number(entry.amount) || 0);
        if (isKpPaymentLogEntry(entry, kpIds)) {
          loggedKpGot += amt;
        } else {
          checkoutGot += amt;
        }
      }
      const paidAtCheckout =
        changeLeft > 0.009
          ? Math.min(round2(gt + changeLeft), round2(checkoutGot))
          : Math.min(gt, round2(checkoutGot));
      totalLoggedKp = round2(totalLoggedKp + loggedKpGot);
      byBillId.set(bill.id, {
        saleId: bill.id,
        grandTotal: gt,
        paidAtCheckout,
        changeLeftToGive: changeLeft,
        billDueAtSale: round2(gt - paidAtCheckout),
      });
    } else {
      const rawNetPaid = Math.max(
        0,
        round2((Number(bill.amountPaid) || 0) - (Number(bill.changeDue) || 0))
      );
      const currNetPaid =
        changeLeft > 0.009
          ? Math.min(round2(gt + changeLeft), rawNetPaid)
          : Math.min(gt, rawNetPaid);
      const isCreditBill =
        bill.paymentMethod === 'Udhaar' || (Number(bill.pendingBalance) || 0) > 0.009;
      unloggedBills.push({
        bill,
        gt,
        changeLeft,
        currNetPaid,
        isCreditBill,
      });
    }
  }

  let unloggedKpPool = Math.max(0, round2(totalFifoPayments - totalLoggedKp));
  const attributedUnlogged = new Map<string, number>();

  // First pass: attribute unlogged FIFO payments to unlogged Udhaar/credit bills
  for (const item of unloggedBills) {
    if (!item.isCreditBill) continue;
    const fifoTake = Math.min(item.currNetPaid, unloggedKpPool);
    unloggedKpPool = Math.max(0, round2(unloggedKpPool - fifoTake));
    attributedUnlogged.set(item.bill.id, fifoTake);
  }

  // Second pass: if legacy KP payments exceed unlogged Udhaar bills (e.g. legacy Wallet/Cash bill settled via Khata)
  if (unloggedKpPool > 0.009) {
    for (const item of unloggedBills) {
      if (item.isCreditBill) continue;
      const fifoTake = Math.min(item.currNetPaid, unloggedKpPool);
      unloggedKpPool = Math.max(0, round2(unloggedKpPool - fifoTake));
      attributedUnlogged.set(item.bill.id, fifoTake);
    }
  }

  for (const item of unloggedBills) {
    const fifoTake = attributedUnlogged.get(item.bill.id) || 0;
    const paidAtCheckout = Math.max(0, round2(item.currNetPaid - fifoTake));
    byBillId.set(item.bill.id, {
      saleId: item.bill.id,
      grandTotal: item.gt,
      paidAtCheckout,
      changeLeftToGive: item.changeLeft,
      billDueAtSale: round2(item.gt - paidAtCheckout),
    });
  }

  let totalBilled = 0;
  let totalPaidAtCheckout = 0;
  for (const bill of activeBillsAsc) {
    const row = byBillId.get(bill.id);
    if (!row) continue;
    totalBilled = round2(totalBilled + row.grandTotal);
    totalPaidAtCheckout = round2(totalPaidAtCheckout + row.paidAtCheckout);
  }

  return {
    byBillId,
    totalBilled,
    totalPaidAtCheckout,
    totalFifoPayments,
  };
}

export function getSaleCheckoutPaidAmount(
  sale: Sale,
  khataPayments: KhataPayment[] = []
): number {
  if (!sale) return 0;
  const key = resolveKhataKeyFromSale(sale);
  const matchingPayments = (khataPayments || []).filter((kp) => {
    const pKey = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
    const pNameKey = String(kp.customerName || '').trim().toLowerCase();
    return pKey === key || pNameKey === key;
  });
  const bd = computeCustomerBillBreakdowns([sale], matchingPayments);
  return bd.byBillId.get(sale.id)?.paidAtCheckout ?? 0;
}

export function reconcileCustomerFifoAllocations(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  customerKey: string;
}): Sale[] {
  const normalizedKey = String(params.customerKey || '').trim().toLowerCase();
  if (!normalizedKey) return params.sales;

  const customerBillsAsc = params.sales
    .filter((s) => s && s.status !== 'Voided' && resolveKhataKeyFromSale(s) === normalizedKey)
    .slice()
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  if (customerBillsAsc.length === 0) return params.sales;

  const matchingPaymentsAsc = (params.khataPayments || [])
    .filter((kp) => {
      const pKey = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
      const pNameKey = String(kp.customerName || '').trim().toLowerCase();
      return pKey === normalizedKey || pNameKey === normalizedKey;
    })
    .slice()
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  const kpIds = new Set(matchingPaymentsAsc.map((p) => String(p.id || '').trim()).filter(Boolean));
  const bd = computeCustomerBillBreakdowns(customerBillsAsc, matchingPaymentsAsc);

  // Track remaining unpaid due on each bill after checkout payment
  const remainingDueById = new Map<string, number>();
  const kpAppliedById = new Map<string, number>();
  const kpLogEntriesById = new Map<string, SalePaymentLogEntry[]>();

  for (const bill of customerBillsAsc) {
    const row = bd.byBillId.get(bill.id);
    const gt = row ? row.grandTotal : Math.max(0, round2(Number(bill.grandTotal) || 0));
    const paidAtCheckout = row ? row.paidAtCheckout : 0;
    const khataReturnCredit = Math.max(0, round2(Number(bill.khataReturnCredit) || 0));
    const due = Math.max(0, round2(gt - paidAtCheckout - khataReturnCredit));
    remainingDueById.set(bill.id, due);
    kpAppliedById.set(bill.id, 0);
    kpLogEntriesById.set(bill.id, []);
  }

  for (const kp of matchingPaymentsAsc) {
    let rem = Math.max(0, round2(Number(kp.amount) || 0));
    if (rem <= 0.004) continue;
    for (const bill of customerBillsAsc) {
      if (rem <= 0.004) break;
      const due = remainingDueById.get(bill.id) || 0;
      if (due <= 0.004) continue;
      const take = round2(Math.min(due, rem));
      if (take <= 0.004) continue;
      remainingDueById.set(bill.id, Math.max(0, round2(due - take)));
      kpAppliedById.set(bill.id, round2((kpAppliedById.get(bill.id) || 0) + take));
      rem = Math.max(0, round2(rem - take));
      const logList = kpLogEntriesById.get(bill.id)!;
      logList.push({
        id: kp.id,
        date: kp.date,
        type: 'got',
        amount: take,
        method: kp.method,
        ...(kp.bankAccountId ? { bankAccountId: kp.bankAccountId } : {}),
        ...(kp.bankAccountName ? { bankAccountName: kp.bankAccountName } : {}),
        note: (kp.note || '').trim() || 'Khata payment received',
      });
    }
  }

  const updatedById = new Map<string, Sale>();
  for (const bill of customerBillsAsc) {
    const row = bd.byBillId.get(bill.id);
    if (!row) continue;
    const kpApplied = kpAppliedById.get(bill.id) || 0;
    const hadKpLog = Array.isArray(bill.paymentLog)
      ? bill.paymentLog.some((e) => isKpPaymentLogEntry(e, kpIds))
      : false;
    const isCreditBill =
      bill.paymentMethod === 'Udhaar' ||
      (Number(bill.pendingBalance) || 0) > 0.009 ||
      hadKpLog ||
      kpApplied > 0.009;

    // Leave pure Cash/Card/Wallet/Bank counter sales with POS drawer changeDue untouched
    // unless KP recoveries touched them.
    if (!isCreditBill) continue;

    const gt = row.grandTotal;
    const paidAtCheckout = row.paidAtCheckout;
    const changeLeft = row.changeLeftToGive;
    const khataReturnCredit = Math.max(0, round2(Number(bill.khataReturnCredit) || 0));

    const nonKpLogs: SalePaymentLogEntry[] =
      Array.isArray(bill.paymentLog) && bill.paymentLog.length > 0
        ? bill.paymentLog.filter((e) => !isKpPaymentLogEntry(e, kpIds))
        : paidAtCheckout > 0.009
        ? [
            {
              id: `INIT-${bill.id}`,
              date: bill.date,
              type: 'got',
              amount: paidAtCheckout,
              method: bill.paymentMethod === 'Bank' ? 'Bank' : 'Cash',
              ...(bill.bankAccountId ? { bankAccountId: bill.bankAccountId } : {}),
              ...(bill.bankAccountName ? { bankAccountName: bill.bankAccountName } : {}),
              note: changeLeft > 0.009 ? 'Cash paid' : 'Paid at bill',
            },
          ]
        : [];

    const nextLog = [...nonKpLogs, ...(kpLogEntriesById.get(bill.id) || [])].sort(
      (a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0)
    );

    const totalApplied =
      changeLeft > 0.009
        ? round2(paidAtCheckout + kpApplied)
        : Math.min(gt, round2(paidAtCheckout + kpApplied));
    const nextPending =
      changeLeft > 0.009
        ? 0
        : Math.max(0, round2(gt - totalApplied - khataReturnCredit));
    const settled = nextPending <= 0.009;
    const nextStatus: Sale['status'] = settled
      ? 'Paid'
      : totalApplied > 0.009 || khataReturnCredit > 0.009
      ? 'Partial'
      : 'Unpaid';

    updatedById.set(bill.id, {
      ...bill,
      amountPaid: totalApplied,
      pendingBalance: settled ? 0 : nextPending,
      changeDue: bill.paymentMethod === 'Udhaar' ? 0 : bill.changeDue,
      status: nextStatus,
      ...(nextLog.length > 0
        ? { paymentLog: nextLog }
        : bill.paymentLog
        ? { paymentLog: [] }
        : {}),
    });
  }

  return params.sales.map((s) => updatedById.get(s.id) || s);
}

export function reconcileAllKhataFifoAllocations(
  sales: Sale[],
  khataPayments: KhataPayment[] = []
): Sale[] {
  if (!Array.isArray(sales) || sales.length === 0 || !Array.isArray(khataPayments) || khataPayments.length === 0) {
    return sales;
  }

  const kpKeys = new Set<string>();
  for (const kp of khataPayments) {
    const k = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
    if (k) kpKeys.add(k);
  }
  if (kpKeys.size === 0) return sales;

  let nextSales = sales;
  for (const key of kpKeys) {
    const customerBills = nextSales.filter(
      (s) => s && s.status !== 'Voided' && resolveKhataKeyFromSale(s) === key
    );
    if (customerBills.length === 0) continue;

    const matchingPayments = khataPayments.filter((kp) => {
      const pKey = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
      const pNameKey = String(kp.customerName || '').trim().toLowerCase();
      return pKey === key || pNameKey === key;
    });

    const hasUdhaarOrDriftedBill = customerBills.some(
      (b) =>
        b.paymentMethod === 'Udhaar' ||
        (Number(b.pendingBalance) || 0) > 0.009 ||
        (Number(b.khataReturnCredit) || 0) > 0.009 ||
        (Array.isArray(b.paymentLog) && b.paymentLog.some((e) => String(e.id || '').startsWith('KP-')))
    );
    if (!hasUdhaarOrDriftedBill) continue;

    const bd = computeCustomerBillBreakdowns(customerBills, matchingPayments);
    const expectedPendingTotal = Math.max(
      0,
      round2(bd.totalBilled - bd.totalPaidAtCheckout - bd.totalFifoPayments)
    );
    const actualPendingTotal = round2(
      customerBills.reduce((sum, b) => sum + Math.max(0, Number(b.pendingBalance) || 0), 0)
    );
    const hasStaleUdhaarChangeDue = customerBills.some(
      (b) => b.paymentMethod === 'Udhaar' && (Number(b.changeDue) || 0) > 0.009
    );

    if (
      Math.abs(expectedPendingTotal - actualPendingTotal) > 0.01 ||
      hasStaleUdhaarChangeDue
    ) {
      nextSales = reconcileCustomerFifoAllocations({
        sales: nextSales,
        khataPayments,
        customerKey: key,
      });
    }
  }

  return nextSales;
}

export function updateSaleDiscountInState(params: {
  sales: Sale[];
  khataPayments?: KhataPayment[];
  saleId: string;
  newDiscount: number;
}): {
  sales: Sale[];
  updatedSale: Sale | null;
} {
  const target = params.sales.find((s) => s.id === params.saleId) || null;
  if (!target || target.status === 'Voided') {
    return { sales: params.sales, updatedSale: null };
  }

  const khataPayments = params.khataPayments || [];
  const subtotal = Math.max(0, round2(Number(target.subtotal) || Number(target.grandTotal) || 0));
  const clampedDisc = Math.max(0, Math.min(subtotal, round2(params.newDiscount)));
  const taxable = Math.max(0, round2(subtotal - clampedDisc));
  const gstRate = Math.max(0, Number(target.gstRate) || 0);
  const newGst = round2(taxable * (gstRate / 100));
  const svcFee = Math.max(0, Number(target.serviceFee) || 0);
  const delFee = Math.max(0, Number(target.deliveryFee) || 0);
  const preRoundTotal = round2(taxable + newGst + svcFee + delFee);
  const ro = computeRoundOff(preRoundTotal, target.roundOffMode || 'exact');
  const newGrandTotal = round2(preRoundTotal + ro);
  const totalCost =
    typeof target.totalCost === 'number' && Number.isFinite(target.totalCost)
      ? round2(target.totalCost)
      : round2(
          (target.items || []).reduce(
            (sum, it) => sum + (Number(it.cost) || 0) * (Number(it.qty) || 0),
            0
          )
        );
  const netProfit = round2(taxable + svcFee + delFee + ro - totalCost);

  const kpIds = new Set(khataPayments.map((p) => String(p.id || '').trim()).filter(Boolean));
  const hasKpLog = Array.isArray(target.paymentLog)
    ? target.paymentLog.some((e) => isKpPaymentLogEntry(e, kpIds))
    : false;
  const isCreditBill =
    target.paymentMethod === 'Udhaar' ||
    (Number(target.pendingBalance) || 0) > 0.009 ||
    hasKpLog;

  let nextSale: Sale;

  if (isCreditBill) {
    const checkoutPaid = getSaleCheckoutPaidAmount(target, khataPayments);
    const nonKpLogs = Array.isArray(target.paymentLog)
      ? target.paymentLog.filter((e) => !isKpPaymentLogEntry(e, kpIds))
      : checkoutPaid > 0.009
      ? [
          {
            id: `INIT-${target.id}`,
            date: target.date,
            type: 'got' as const,
            amount: checkoutPaid,
            method: target.paymentMethod === 'Bank' ? 'Bank' : 'Cash',
            ...(target.bankAccountId ? { bankAccountId: target.bankAccountId } : {}),
            ...(target.bankAccountName ? { bankAccountName: target.bankAccountName } : {}),
            note: 'Paid at bill',
          },
        ]
      : [];

    const hasOverpayCheckout = checkoutPaid > newGrandTotal + 0.009;
    const effectiveCheckout = hasOverpayCheckout ? checkoutPaid : Math.min(newGrandTotal, checkoutPaid);
    const nextChangeLeft = hasOverpayCheckout ? round2(checkoutPaid - newGrandTotal) : 0;
    const pending = nextChangeLeft > 0.009 ? 0 : Math.max(0, round2(newGrandTotal - effectiveCheckout));
    const status: Sale['status'] =
      pending <= 0.009 ? 'Paid' : effectiveCheckout > 0.009 ? 'Partial' : 'Unpaid';

    const { changeLeftToGive: _oldChangeLeft, ...restTarget } = target;
    nextSale = {
      ...restTarget,
      totalDiscount: clampedDisc,
      gstAmount: newGst,
      roundOff: ro,
      grandTotal: newGrandTotal,
      totalCost,
      netProfit,
      amountPaid: effectiveCheckout,
      pendingBalance: pending,
      changeDue: 0,
      status,
      ...(nextChangeLeft > 0.009 ? { changeLeftToGive: nextChangeLeft } : {}),
      ...(nonKpLogs.length > 0 ? { paymentLog: nonKpLogs } : target.paymentLog ? { paymentLog: [] } : {}),
    };
  } else {
    const prevPaid = Math.max(0, round2(Number(target.amountPaid) || 0));
    const hadHeldChange = (Number(target.changeLeftToGive) || 0) > 0.009;
    if (hadHeldChange) {
      const nextChangeLeft = Math.max(0, round2(prevPaid - newGrandTotal));
      const { changeLeftToGive: _oldCl, ...restTarget } = target;
      nextSale = {
        ...restTarget,
        totalDiscount: clampedDisc,
        gstAmount: newGst,
        roundOff: ro,
        grandTotal: newGrandTotal,
        totalCost,
        netProfit,
        amountPaid: prevPaid,
        pendingBalance: 0,
        changeDue: 0,
        status: 'Paid',
        ...(nextChangeLeft > 0.009 ? { changeLeftToGive: nextChangeLeft } : {}),
      };
    } else {
      const updatedLog =
        Array.isArray(target.paymentLog) && target.paymentLog.length === 1 && target.paymentLog[0].type === 'got'
          ? [{ ...target.paymentLog[0], amount: newGrandTotal }]
          : target.paymentLog;
      nextSale = {
        ...target,
        totalDiscount: clampedDisc,
        gstAmount: newGst,
        roundOff: ro,
        grandTotal: newGrandTotal,
        totalCost,
        netProfit,
        amountPaid: newGrandTotal,
        pendingBalance: 0,
        changeDue: 0,
        status: 'Paid',
        ...(updatedLog ? { paymentLog: updatedLog } : {}),
      };
    }
  }

  let nextSales = params.sales.map((s) => (s.id === params.saleId ? nextSale : s));
  if (isCreditBill && khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments,
      customerKey: resolveKhataKeyFromSale(target),
    });
  }
  const finalUpdated = nextSales.find((s) => s.id === params.saleId) || nextSale;
  return { sales: nextSales, updatedSale: finalUpdated };
}

export function getGroupedKhataAccounts(
  sales: Sale[],
  khataPayments: KhataPayment[] = [],
  recentActivityMap?: Record<string, number>,
  khataParties: KhataParty[] = [],
  khataEntries: KhataEntry[] = []
): GroupedKhataAccount[] {
  const map = new Map<string, GroupedKhataAccount>();
  const manualGaveByKey = new Map<string, number>();
  const manualGotByKey = new Map<string, number>();
  const matchingPaymentsByKey = new Map<string, KhataPayment[]>();

  const khataNamesByKey = new Map<string, string>();
  const latestPaymentTimeByKey = new Map<string, number>();
  for (const kp of khataPayments) {
    const rawKpName = String(kp.customerName || kp.customerKey || '').trim();
    const kpKey = String(kp.customerKey || rawKpName).trim().toLowerCase();
    if (!kpKey) continue;
    if (!khataNamesByKey.has(kpKey)) {
      khataNamesByKey.set(kpKey, rawKpName || kpKey);
    }
    const list = matchingPaymentsByKey.get(kpKey) || [];
    list.push(kp);
    matchingPaymentsByKey.set(kpKey, list);
    const kpTs = parseIsoMs(kp.date);
    if (kpTs > (latestPaymentTimeByKey.get(kpKey) || 0)) {
      latestPaymentTimeByKey.set(kpKey, kpTs);
    }
  }

  // 1. Seed explicitly created Customers & Suppliers from DigiKhata directory
  for (const party of khataParties) {
    const pType: KhataPartyType = party.partyType === 'supplier' ? 'supplier' : 'customer';
    const rawName = String(party.displayName || '').trim();
    const key = resolveKhataPartyKey(party.key || rawName, pType);
    if (!key) continue;
    const existing = map.get(key);
    const partyTs = Number(party.updatedAt) || 0;
    if (!existing) {
      map.set(key, {
        key,
        partyId: party.id,
        partyType: pType,
        displayName: rawName || key.replace(/^sup:/, ''),
        phone: String(party.phone || '').trim(),
        address: party.address || '',
        notes: party.notes || '',
        dueDate: party.dueDate || '',
        ...(party.taxId ? { taxId: party.taxId } : {}),
        ...(party.partyGroup ? { partyGroup: party.partyGroup } : {}),
        ...(party.routeArea ? { routeArea: party.routeArea } : {}),
        ...(party.salesmanName ? { salesmanName: party.salesmanName } : {}),
        ...(typeof party.creditLimit === 'number' && party.creditLimit > 0
          ? { creditLimit: party.creditLimit }
          : {}),
        ...(party.defaultPriceTier ? { defaultPriceTier: party.defaultPriceTier } : {}),
        bills: [],
        manualEntries: [],
        totalBilled: 0,
        totalPaidOnBills: 0,
        pendingBalance: 0,
        payableBalance: 0,
        netBalance: 0,
        lastActivityAt: partyTs,
      });
    } else {
      if (party.id) existing.partyId = party.id;
      if (rawName) existing.displayName = rawName;
      if (party.phone) existing.phone = party.phone;
      if (party.address) existing.address = party.address;
      if (party.notes) existing.notes = party.notes;
      if (party.dueDate) existing.dueDate = party.dueDate;
      if (party.taxId) existing.taxId = party.taxId;
      if (party.partyGroup) existing.partyGroup = party.partyGroup;
      if (party.routeArea) existing.routeArea = party.routeArea;
      if (party.salesmanName) existing.salesmanName = party.salesmanName;
      if (typeof party.creditLimit === 'number' && party.creditLimit > 0) {
        existing.creditLimit = party.creditLimit;
      }
      if (party.defaultPriceTier) existing.defaultPriceTier = party.defaultPriceTier;
      if (partyTs > existing.lastActivityAt) existing.lastActivityAt = partyTs;
    }
  }

  // 2. Fold in POS Sales (Customers)
  for (const s of sales) {
    if (s.status === 'Voided') continue;
    const trimmedName = (s.customerName || '').trim();
    const isNamedCustomer = !isGenericWalkInCustomerName(trimmedName);
    const changeLeft = Math.max(0, round2(Number(s.changeLeftToGive) || 0));
    const hasChangeLeft = changeLeft > 0.009;
    const isUdhaar = s.paymentMethod === 'Udhaar' || (Number(s.pendingBalance) || 0) > 0.009 || hasChangeLeft;
    const candidateKey = (
      isNamedCustomer ? trimmedName : `Walk-in Udhaar (${s.id})`
    ).toLowerCase();
    const hasKhataPaymentHistory = khataNamesByKey.has(candidateKey);
    const hasExplicitPartyOrEntry =
      map.has(candidateKey) ||
      khataEntries.some((e) => resolveKhataPartyKey(e.partyKey || e.partyName, e.partyType) === candidateKey);

    if (!isUdhaar && !isNamedCustomer && !hasKhataPaymentHistory && !hasExplicitPartyOrEntry) {
      continue;
    }

    const rawName = isNamedCustomer
      ? trimmedName
      : khataNamesByKey.get(candidateKey) || `Walk-in Udhaar (${s.id})`;
    const key = rawName.toLowerCase();

    let acc = map.get(key);
    if (!acc) {
      acc = {
        key,
        partyType: 'customer',
        displayName: rawName,
        phone: s.customerPhone || '',
        bills: [],
        manualEntries: [],
        totalBilled: 0,
        totalPaidOnBills: 0,
        pendingBalance: 0,
        payableBalance: 0,
        netBalance: 0,
        lastActivityAt: 0,
      };
      map.set(key, acc);
    }

    if (s.customerPhone && !acc.phone) {
      acc.phone = s.customerPhone;
    }

    acc.bills.push(s);

    const billTs = parseIsoMs(s.date);
    if (billTs > acc.lastActivityAt) {
      acc.lastActivityAt = billTs;
    }
  }

  // 3. Fold in FIFO KhataPayments
  for (const kp of khataPayments) {
    const rawKpName = String(kp.customerName || kp.customerKey || '').trim();
    const key = String(kp.customerKey || rawKpName).trim().toLowerCase();
    if (!key) continue;
    const kpTs = parseIsoMs(kp.date);
    let acc = map.get(key);
    if (!acc) {
      acc = {
        key,
        partyType: 'customer',
        displayName: rawKpName || key,
        phone: '',
        bills: [],
        manualEntries: [],
        totalBilled: 0,
        totalPaidOnBills: 0,
        pendingBalance: 0,
        payableBalance: 0,
        netBalance: 0,
        lastActivityAt: kpTs,
      };
      map.set(key, acc);
    } else {
      if (
        acc.displayName.toLowerCase().startsWith('walk-in') &&
        rawKpName &&
        !rawKpName.toLowerCase().startsWith('walk-in')
      ) {
        acc.displayName = rawKpName;
      }
      if (kpTs > acc.lastActivityAt) {
        acc.lastActivityAt = kpTs;
      }
    }
  }

  // 4. Fold in manual DigiKhata entries (You Gave / You Got for Customers & Suppliers)
  for (const entry of khataEntries) {
    const pType: KhataPartyType = entry.partyType === 'supplier' ? 'supplier' : 'customer';
    const rawName = String(entry.partyName || entry.partyKey || '').trim();
    const key = resolveKhataPartyKey(entry.partyKey || rawName, pType);
    if (!key) continue;

    const amt = Math.max(0, round2(Number(entry.amount) || 0));
    const entryTs = parseIsoMs(entry.date);

    let acc = map.get(key);
    if (!acc) {
      acc = {
        key,
        partyType: pType,
        displayName: rawName || key.replace(/^sup:/, ''),
        phone: '',
        dueDate: entry.dueDate || '',
        bills: [],
        manualEntries: [],
        totalBilled: 0,
        totalPaidOnBills: 0,
        pendingBalance: 0,
        payableBalance: 0,
        netBalance: 0,
        lastActivityAt: entryTs,
      };
      map.set(key, acc);
    }

    acc.manualEntries.push(entry);
    if (entry.entryType === 'gave') {
      manualGaveByKey.set(key, round2((manualGaveByKey.get(key) || 0) + amt));
    } else {
      manualGotByKey.set(key, round2((manualGotByKey.get(key) || 0) + amt));
    }

    if (entry.dueDate && !acc.dueDate) {
      acc.dueDate = entry.dueDate;
    }
    if (entryTs > acc.lastActivityAt) {
      acc.lastActivityAt = entryTs;
    }
  }

  for (const acc of map.values()) {
    acc.bills.sort((a, b) => parseIsoMs(b.date) - parseIsoMs(a.date));
    acc.manualEntries.sort((a, b) => parseIsoMs(b.date) - parseIsoMs(a.date));
    const manualGave = manualGaveByKey.get(acc.key) || 0;
    const manualGot = manualGotByKey.get(acc.key) || 0;
    const matchingPayments =
      acc.partyType === 'supplier' ? [] : matchingPaymentsByKey.get(acc.key) || [];
    const totalFifoPayments = round2(
      matchingPayments.reduce((sum, kp) => sum + Math.max(0, Number(kp.amount) || 0), 0)
    );

    let rawNet = 0;
    if (acc.bills.length > 0) {
      const bd = computeCustomerBillBreakdowns(acc.bills, matchingPayments);
      acc.totalBilled = round2(bd.totalBilled + manualGave);
      acc.totalPaidOnBills = round2(
        bd.totalPaidAtCheckout + bd.totalFifoPayments + manualGot
      );
      rawNet = round2(acc.totalBilled - acc.totalPaidOnBills);
    } else if (totalFifoPayments > 0.009) {
      // Legacy orphan KhataPayments with no matching Sale record
      acc.totalBilled = round2(totalFifoPayments + manualGave);
      acc.totalPaidOnBills = round2(totalFifoPayments + manualGot);
      rawNet = round2(manualGave - manualGot);
    } else {
      acc.totalBilled = round2(manualGave);
      acc.totalPaidOnBills = round2(manualGot);
      rawNet =
        acc.manualEntries.length === 0 ? 0 : round2(manualGave - manualGot);
    }

    acc.netBalance = rawNet;
    acc.pendingBalance = rawNet > 0.009 ? rawNet : 0;
    acc.payableBalance = rawNet < -0.009 ? round2(-rawNet) : 0;

    const paymentTs = latestPaymentTimeByKey.get(acc.key) || 0;
    const recentTs = recentActivityMap?.[acc.key] || 0;
    acc.lastActivityAt = Math.max(acc.lastActivityAt, paymentTs, recentTs);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.lastActivityAt !== a.lastActivityAt) {
      return b.lastActivityAt - a.lastActivityAt;
    }
    const maxBalA = Math.max(a.pendingBalance, a.payableBalance);
    const maxBalB = Math.max(b.pendingBalance, b.payableBalance);
    if (maxBalB !== maxBalA) {
      return maxBalB - maxBalA;
    }
    return a.displayName.localeCompare(b.displayName);
  });
}

export function renameKhataCustomerInState(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  oldKey: string;
  newName: string;
  newPhone?: string;
  partyType?: KhataPartyType;
}): {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
} {
  const normalizedOldKey = String(params.oldKey || '').trim().toLowerCase();
  const cleanName = String(params.newName || '').trim();
  const cleanPhone = typeof params.newPhone === 'string' ? params.newPhone.trim() : undefined;
  const inferredType: KhataPartyType =
    params.partyType || (normalizedOldKey.startsWith('sup:') ? 'supplier' : 'customer');
  if (!normalizedOldKey || !cleanName) {
    return {
      sales: params.sales,
      khataPayments: params.khataPayments,
      khataParties: params.khataParties || [],
      khataEntries: params.khataEntries || [],
    };
  }
  const newKey = resolveKhataPartyKey(cleanName, inferredType);

  const updatedSales =
    inferredType === 'supplier'
      ? params.sales
      : params.sales.map((s) => {
          const rawSaleName = !isGenericWalkInCustomerName(s.customerName)
            ? (s.customerName || '').trim()
            : `Walk-in Udhaar (${s.id})`;
          const saleKey = rawSaleName.toLowerCase();
          const directKey = (s.customerName || '').trim().toLowerCase();
          if (saleKey !== normalizedOldKey && directKey !== normalizedOldKey) {
            return s;
          }
          return {
            ...s,
            customerName: cleanName,
            customerPhone: cleanPhone !== undefined ? cleanPhone : s.customerPhone,
          };
        });

  const updatedPayments =
    inferredType === 'supplier'
      ? params.khataPayments
      : params.khataPayments.map((kp) => {
          const kpKey = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
          const kpNameKey = String(kp.customerName || '').trim().toLowerCase();
          if (kpKey !== normalizedOldKey && kpNameKey !== normalizedOldKey) return kp;
          return {
            ...kp,
            customerKey: newKey,
            customerName: cleanName,
          };
        });

  const updatedParties = (params.khataParties || []).map((p) => {
    const pKey = resolveKhataPartyKey(p.key || p.displayName, p.partyType);
    if (pKey !== normalizedOldKey) return p;
    return {
      ...p,
      key: newKey,
      displayName: cleanName,
      phone: cleanPhone !== undefined ? cleanPhone : p.phone,
      updatedAt: Date.now(),
    };
  });

  const updatedEntries = (params.khataEntries || []).map((e) => {
    const eKey = resolveKhataPartyKey(e.partyKey || e.partyName, e.partyType);
    if (eKey !== normalizedOldKey) return e;
    return {
      ...e,
      partyKey: newKey,
      partyName: cleanName,
    };
  });

  return {
    sales: updatedSales,
    khataPayments: updatedPayments,
    khataParties: updatedParties,
    khataEntries: updatedEntries,
  };
}

export function applyFifoKhataPayment(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  customerKey: string;
  amount: number;
  method: 'Cash' | 'Card' | 'Wallet' | 'Bank';
  bankAccountId?: string;
  bankAccountName?: string;
  note: string;
  shiftId: string;
  nowIso?: string;
}): { sales: Sale[]; khataPayments: KhataPayment[]; applied: number; customerName: string; createdPayment: KhataPayment } {
  const { sales, khataPayments, customerKey, amount, method, note, shiftId, nowIso } = params;
  const normalizedKey = String(customerKey || '').trim().toLowerCase();
  const accounts = getGroupedKhataAccounts(sales, khataPayments);
  const acc = accounts.find((a) => a.key === normalizedKey);
  if (!acc) {
    throw new Error('Customer Khata account not found.');
  }

  const payAmt = round2(amount);
  if (!Number.isFinite(payAmt) || payAmt <= 0) {
    throw new Error('Enter a valid payment amount.');
  }
  if (payAmt > acc.pendingBalance + 0.01) {
    throw new Error('Payment amount exceeds pending Khata balance.');
  }

  const targetBills = acc.bills
    .filter((b) => (Number(b.pendingBalance) || 0) > 0.009)
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  const isFullSettlement = payAmt >= round2(acc.pendingBalance - 0.01);
  let remaining = payAmt;
  const existingIds = new Set(khataPayments.map((p) => p.id));
  let kpSeq = Date.now();
  while (existingIds.has(`KP-${kpSeq}`)) {
    kpSeq += 1;
  }
  const paymentId = `KP-${kpSeq}`;
  const paymentDate = nowIso || new Date().toISOString();
  const billUpdates = new Map<
    string,
    { amountPaid: number; pendingBalance: number; status: Sale['status']; appliedAmt: number }
  >();

  for (let i = 0; i < targetBills.length; i += 1) {
    const orig = targetBills[i];
    if (remaining <= 0.0001 && !isFullSettlement) break;
    const pending = Math.max(0, Number(orig.pendingBalance) || 0);
    const apply = isFullSettlement && i === targetBills.length - 1
      ? Math.min(pending, Math.max(remaining, pending))
      : Math.min(pending, remaining);
    const existingNetPaid = Math.max(
      0,
      round2((Number(orig.amountPaid) || 0) - (Number(orig.changeDue) || 0))
    );
    const rawNextPaid = round2(existingNetPaid + apply);
    const grandTotal = Math.max(0, Number(orig.grandTotal) || rawNextPaid);
    const nextPaid = Math.min(grandTotal, rawNextPaid);
    const nextPending = Math.max(0, round2(pending - apply));
    const settled = nextPending <= 0.01;
    const nextStatus: Sale['status'] = settled ? 'Paid' : 'Partial';
    billUpdates.set(orig.id, {
      amountPaid: settled ? Math.max(nextPaid, round2(grandTotal)) : nextPaid,
      pendingBalance: settled ? 0 : nextPending,
      status: nextStatus,
      appliedAmt: round2(apply),
    });
    remaining = Math.max(0, round2(remaining - apply));
  }

  const updatedSales = sales.map((s) => {
    const upd = billUpdates.get(s.id);
    if (!upd) return s;
    const baseLog =
      Array.isArray(s.paymentLog) && s.paymentLog.length > 0
        ? [...s.paymentLog]
        : (Number(s.amountPaid) || 0) - (Number(s.changeDue) || 0) > 0.009
        ? [
            {
              id: `INIT-${s.id}`,
              date: s.date,
              type: 'got' as const,
              amount: round2(Math.max(0, (Number(s.amountPaid) || 0) - (Number(s.changeDue) || 0))),
              method: s.paymentMethod,
              note: 'Paid at bill',
            },
          ]
        : [];
    const nextLog: SalePaymentLogEntry[] =
      upd.appliedAmt > 0.009
        ? [
            ...baseLog,
            {
              id: paymentId,
              date: paymentDate,
              type: 'got',
              amount: upd.appliedAmt,
              method,
              ...(params.bankAccountId ? { bankAccountId: params.bankAccountId } : {}),
              ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
              note: note.trim() || 'Khata payment received',
            },
          ]
        : baseLog;

    return {
      ...s,
      amountPaid: upd.amountPaid,
      pendingBalance: upd.pendingBalance,
      changeDue: s.paymentMethod === 'Udhaar' ? 0 : s.changeDue,
      status: upd.status,
      paymentLog: nextLog,
    };
  });

  const paymentEntry: KhataPayment = {
    id: paymentId,
    date: paymentDate,
    shiftId: shiftId || 'SH-DEFAULT',
    customerKey: acc.key,
    customerName: acc.displayName,
    amount: payAmt,
    method,
    ...(params.bankAccountId ? { bankAccountId: params.bankAccountId } : {}),
    ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
    note: note.trim(),
  };

  return {
    sales: updatedSales,
    khataPayments: [paymentEntry, ...khataPayments],
    applied: Math.min(payAmt, round2(acc.pendingBalance)),
    customerName: acc.displayName,
    createdPayment: paymentEntry,
  };
}

export function generateSafeUniqueId(prefix: string, existingIds: Set<string>, seedMs: number = Date.now()): string {
  let seq = seedMs;
  while (existingIds.has(`${prefix}-${seq}`)) {
    seq += 1;
  }
  return `${prefix}-${seq}`;
}

export function upsertKhataPartyRecord(params: {
  khataParties: KhataParty[];
  partyId?: string;
  displayName: string;
  phone: string;
  partyType: KhataPartyType;
  dueDate?: string;
  address?: string;
  notes?: string;
  taxId?: string;
  partyGroup?: string;
  routeArea?: string;
  salesmanName?: string;
  creditLimit?: number;
  defaultPriceTier?: PriceTier;
  openingBalance?: number;
  openingType?: 'gave' | 'got';
  customFields?: Record<string, string>;
  nowMs?: number;
}): { khataParties: KhataParty[]; party: KhataParty } {
  const cleanName = String(params.displayName || '').trim();
  if (!cleanName) {
    throw new Error('Please enter party name.');
  }
  const pType: KhataPartyType = params.partyType === 'supplier' ? 'supplier' : 'customer';
  const key = resolveKhataPartyKey(cleanName, pType);
  const nowMs = params.nowMs ?? Date.now();
  const existingIdx = params.khataParties.findIndex(
    (p) => (params.partyId && p.id === params.partyId) || resolveKhataPartyKey(p.key || p.displayName, p.partyType) === key
  );

  const idSet = new Set(params.khataParties.map((p) => p.id));
  const cleanTaxId = String(params.taxId || '').trim();
  const cleanGroup = String(params.partyGroup || '').trim();
  const cleanRoute = String(params.routeArea || '').trim();
  const cleanSalesman = String(params.salesmanName || '').trim();
  const cleanCreditLimit =
    typeof params.creditLimit === 'number' && Number.isFinite(params.creditLimit) && params.creditLimit > 0
      ? round2(params.creditLimit)
      : 0;
  const party: KhataParty = {
    id: existingIdx >= 0 ? params.khataParties[existingIdx].id : generateSafeUniqueId('PARTY', idSet, nowMs),
    key,
    displayName: cleanName,
    phone: String(params.phone || '').trim(),
    partyType: pType,
    dueDate: String(params.dueDate || '').trim(),
    address: String(params.address || '').trim(),
    notes: String(params.notes || '').trim(),
    updatedAt: nowMs,
    ...(cleanTaxId ? { taxId: cleanTaxId } : {}),
    ...(cleanGroup ? { partyGroup: cleanGroup } : {}),
    ...(cleanRoute ? { routeArea: cleanRoute } : {}),
    ...(cleanSalesman ? { salesmanName: cleanSalesman } : {}),
    ...(cleanCreditLimit > 0 ? { creditLimit: cleanCreditLimit } : {}),
    ...(params.defaultPriceTier === 'wholesale' || params.defaultPriceTier === 'retail'
      ? { defaultPriceTier: params.defaultPriceTier }
      : {}),
    ...(typeof params.openingBalance === 'number' && Number.isFinite(params.openingBalance) && params.openingBalance > 0
      ? { openingBalance: round2(params.openingBalance), openingType: params.openingType === 'got' ? 'got' : 'gave' }
      : {}),
    ...(params.customFields && Object.keys(params.customFields).length > 0 ? { customFields: params.customFields } : {}),
  };

  const next =
    existingIdx >= 0
      ? params.khataParties.map((p, idx) => (idx === existingIdx ? party : p))
      : [party, ...params.khataParties];

  return { khataParties: next, party };
}

export function recordDigiKhataEntry(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  partyKey: string;
  partyName: string;
  partyType: KhataPartyType;
  entryType: 'gave' | 'got';
  amount: number;
  method: KhataEntryMethod;
  bankAccountId?: string;
  bankAccountName?: string;
  note: string;
  dueDate?: string;
  shiftId: string;
  settlePosBillsFifo?: boolean;
  nowIso?: string;
}): {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  createdEntry: KhataEntry | null;
  createdPayment: KhataPayment | null;
  fifoSettledAmount: number;
} {
  const amt = round2(params.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error('Enter a valid amount greater than zero.');
  }

  const pType: KhataPartyType = params.partyType === 'supplier' ? 'supplier' : 'customer';
  const cleanName = String(params.partyName || '').trim() || 'Party';
  const normalizedKey = resolveKhataPartyKey(params.partyKey || cleanName, pType);
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = parseIsoMs(nowIso) || Date.now();

  let nextSales = params.sales;
  let nextPayments = params.khataPayments;
  let nextEntries = params.khataEntries;
  let createdEntry: KhataEntry | null = null;
  let createdPayment: KhataPayment | null = null;
  let fifoSettledAmount = 0;

  let nextParties = params.khataParties;
  if (params.dueDate !== undefined) {
    const cleanDue = String(params.dueDate || '').trim();
    const partyIdx = nextParties.findIndex(
      (p) => resolveKhataPartyKey(p.key || p.displayName, p.partyType) === normalizedKey
    );
    if (partyIdx >= 0) {
      nextParties = nextParties.map((p, idx) =>
        idx === partyIdx ? { ...p, dueDate: cleanDue, updatedAt: nowMs } : p
      );
    } else if (cleanDue) {
      const idSet = new Set(nextParties.map((p) => p.id));
      nextParties = [
        {
          id: generateSafeUniqueId('PARTY', idSet, nowMs),
          key: normalizedKey,
          displayName: cleanName,
          phone: '',
          partyType: pType,
          dueDate: cleanDue,
          updatedAt: nowMs,
        },
        ...nextParties,
      ];
    }
  }

  if (pType === 'customer' && params.entryType === 'got' && params.settlePosBillsFifo !== false) {
    const accounts = getGroupedKhataAccounts(nextSales, nextPayments, undefined, nextParties, nextEntries);
    const acc = accounts.find((a) => a.key === normalizedKey);
    const billPending = round2(
      (acc?.bills || []).reduce((sum, b) => sum + Math.max(0, Number(b.pendingBalance) || 0), 0)
    );
    if (billPending > 0.009) {
      const fifoPortion = Math.min(amt, billPending);
      const kpMethod: KhataPayment['method'] =
        params.method === 'Card' || params.method === 'Wallet' || params.method === 'Bank'
          ? params.method
          : 'Cash';
      const fifoRes = applyFifoKhataPayment({
        sales: nextSales,
        khataPayments: nextPayments,
        customerKey: normalizedKey,
        amount: fifoPortion,
        method: kpMethod,
        bankAccountId: kpMethod !== 'Cash' ? params.bankAccountId : undefined,
        bankAccountName: kpMethod !== 'Cash' ? params.bankAccountName : undefined,
        note: params.note,
        shiftId: params.shiftId,
        nowIso,
      });
      nextSales = fifoRes.sales;
      nextPayments = fifoRes.khataPayments;
      createdPayment = fifoRes.createdPayment;
      fifoSettledAmount = fifoRes.applied;
    }
  }

  const remainder = round2(amt - fifoSettledAmount);
  if (remainder > 0.009) {
    const existingEntryIds = new Set(nextEntries.map((e) => e.id));
    const createdEntryId = generateSafeUniqueId('KE', existingEntryIds, nowMs);
    const linkedSaleReturns: Array<{ saleId: string; amount: number }> = [];

    // When returning held change to a customer ("You Gave"), allocate against bills that have unreturned changeLeftToGive
    if (pType === 'customer' && params.entryType === 'gave') {
      let remToAllocate = remainder;
      const billsWithChangeLeft = nextSales
        .filter(
          (s) =>
            s.status !== 'Voided' &&
            resolveKhataKeyFromSale(s) === normalizedKey &&
            (Number(s.changeLeftToGive) || 0) - (Number(s.changeReturnedTotal) || 0) > 0.009
        )
        .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

      if (billsWithChangeLeft.length > 0) {
        const returnMap = new Map<string, number>();
        for (const bill of billsWithChangeLeft) {
          if (remToAllocate <= 0.009) break;
          const availLeft = round2(
            Math.max(0, (Number(bill.changeLeftToGive) || 0) - (Number(bill.changeReturnedTotal) || 0))
          );
          const apply = round2(Math.min(availLeft, remToAllocate));
          if (apply > 0.009) {
            returnMap.set(bill.id, apply);
            linkedSaleReturns.push({ saleId: bill.id, amount: apply });
            remToAllocate = round2(remToAllocate - apply);
          }
        }

        if (returnMap.size > 0) {
          nextSales = nextSales.map((s) => {
            const retAmt = returnMap.get(s.id);
            if (!retAmt) return s;
            const prevReturned = Math.max(0, round2(Number(s.changeReturnedTotal) || 0));
            const nextReturned = round2(prevReturned + retAmt);
            const origLeft = Math.max(0, round2(Number(s.changeLeftToGive) || 0));
            const baseLog = getSaleEffectiveBalanceStatus(s).paymentLog;
            const nextLog: SalePaymentLogEntry[] = [
              ...baseLog,
              {
                id: createdEntryId,
                date: nowIso,
                type: 'gave',
                amount: retAmt,
                method: params.method || 'Cash',
                note: String(params.note || '').trim() || 'Change returned',
              },
            ];
            return {
              ...s,
              changeReturnedTotal: Math.min(origLeft, nextReturned),
              paymentLog: nextLog,
            };
          });
        }
      }
    }

    createdEntry = {
      id: createdEntryId,
      date: nowIso,
      shiftId: params.shiftId || 'SH-DEFAULT',
      partyKey: normalizedKey,
      partyName: cleanName,
      partyType: pType,
      entryType: params.entryType,
      amount: remainder,
      method: params.method || 'Cash',
      ...(params.method !== 'Cash' && params.method !== 'Adjustment' && params.bankAccountId
        ? { bankAccountId: params.bankAccountId }
        : {}),
      ...(params.method !== 'Cash' && params.method !== 'Adjustment' && params.bankAccountName
        ? { bankAccountName: params.bankAccountName }
        : {}),
      note: String(params.note || '').trim(),
      ...(params.dueDate ? { dueDate: String(params.dueDate).trim() } : {}),
      ...(linkedSaleReturns.length > 0 ? { linkedSaleReturns } : {}),
    };
    nextEntries = [createdEntry, ...nextEntries];
  }

  return {
    sales: nextSales,
    khataPayments: nextPayments,
    khataParties: nextParties,
    khataEntries: nextEntries,
    createdEntry,
    createdPayment,
    fifoSettledAmount,
  };
}

export type KhataBillPaymentMode = 'Unpaid' | 'Cash' | 'Online';

export interface DirectKhataBillLineInput {
  medId: string;
  name: string;
  batch: string;
  cost: number;
  price: number;
  qty: number;
  discPct?: number;
  rx?: boolean;
  itemType?: 'product' | 'service';
}

export function createKhataDirectBillInState(params: {
  medicines: Medicine[];
  sales: Sale[];
  shiftId: string;
  pharmacist: string;
  customerName: string;
  customerPhone?: string;
  customBillNumber?: string;
  items: DirectKhataBillLineInput[];
  overallDiscountRs?: number;
  overallDiscountType?: 'rs' | 'pct';
  gstRate?: number;
  billPaymentMode?: KhataBillPaymentMode;
  bankAccountId?: string;
  bankAccountName?: string;
  paidNow?: number;
  note?: string;
  dateIso?: string;
}): {
  medicines: Medicine[];
  sales: Sale[];
  createdSale: Sale;
} {
  const cleanCustomer = String(params.customerName || '').trim();
  if (!cleanCustomer) {
    throw new Error('Customer name is required for a Khata bill.');
  }

  const validItems: CartItem[] = (params.items || [])
    .map((it) => {
      const qty = roundQty(Math.max(0, Number(it.qty) || 0));
      const price = round2(Math.max(0, Number(it.price) || 0));
      const cost = round2(Math.max(0, Number(it.cost) || 0));
      const discPct = Math.min(100, Math.max(0, Number(it.discPct) || 0));
      const isService = it.itemType === 'service';
      const med = !isService ? params.medicines.find((m) => m.id === it.medId) : undefined;
      return {
        medId: it.medId,
        name: String(it.name || '').trim(),
        batch: String(it.batch || (isService ? 'SERVICE' : '')).trim(),
        cost,
        price,
        qty,
        discPct,
        rx: Boolean(it.rx),
        maxStock: med ? med.stock : 999999,
        ...(isService ? { itemType: 'service' as const } : {}),
      };
    })
    .filter((it) => it.name && it.qty > 0);

  if (validItems.length === 0) {
    throw new Error('Add at least one medicine or service charge to save the bill.');
  }

  // Validate stock for physical inventory medicines
  const qtyByMedId = new Map<string, number>();
  for (const it of validItems) {
    if (it.itemType === 'service') continue;
    qtyByMedId.set(it.medId, roundQty((qtyByMedId.get(it.medId) || 0) + it.qty));
  }
  for (const [medId, needed] of qtyByMedId.entries()) {
    const med = params.medicines.find((m) => m.id === medId);
    if (!med) continue;
    if (med.itemType === 'service') continue;
    if (needed > med.stock + 0.0001) {
      throw new Error(`Insufficient stock for ${med.name} (${med.stock} available).`);
    }
  }

  const discVal = round2(Math.max(0, Number(params.overallDiscountRs) || 0));
  const discType: 'rs' | 'pct' = params.overallDiscountType === 'pct' ? 'pct' : 'rs';
  const gstRate = Math.max(0, Math.min(100, round2(Number(params.gstRate) || 0)));

  const totals = computeCartTotals({
    cart: validItems,
    overallDiscValue: discVal,
    overallDiscType: discType,
    gstRate,
    serviceFee: 0,
    deliveryFee: 0,
    roundOffMode: 'exact',
  });

  if (totals.grandTotal <= 0) {
    throw new Error('Bill total must be greater than zero.');
  }

  const mode: KhataBillPaymentMode =
    params.billPaymentMode === 'Cash' || params.billPaymentMode === 'Online'
      ? params.billPaymentMode
      : 'Unpaid';

  const rawPaid =
    params.paidNow !== undefined
      ? Math.max(0, Number(params.paidNow) || 0)
      : mode === 'Cash' || mode === 'Online'
      ? totals.grandTotal
      : 0;
  const paidNow = Math.min(totals.grandTotal, round2(rawPaid));
  const pendingBalance = round2(Math.max(0, totals.grandTotal - paidNow));
  const status: Sale['status'] =
    pendingBalance <= 0.009 ? 'Paid' : paidNow > 0 ? 'Partial' : 'Unpaid';

  const resolvedPaymentMethod: Sale['paymentMethod'] =
    pendingBalance <= 0.009 && mode === 'Cash'
      ? 'Cash'
      : pendingBalance <= 0.009 && mode === 'Online'
      ? 'Bank'
      : 'Udhaar';

  const requestedBillNo = String(params.customBillNumber || '').trim();
  if (
    requestedBillNo &&
    params.sales.some((s) => String(s.id || '').trim().toLowerCase() === requestedBillNo.toLowerCase())
  ) {
    throw new Error(`Bill number "${requestedBillNo}" already exists.`);
  }
  const saleId = requestedBillNo || generateNextInvoiceId(params.sales);
  const parsedDate = params.dateIso ? new Date(params.dateIso) : new Date();
  const saleIso = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();

  const logMethod = mode === 'Online' ? 'Bank' : 'Cash';
  const hasBankLink = mode === 'Online' && paidNow > 0.009 && Boolean(params.bankAccountId);

  const createdSale: Sale = {
    id: saleId,
    date: saleIso,
    shiftId: params.shiftId || 'SH-DEFAULT',
    pharmacist: params.pharmacist || 'Pharmacist',
    customerName: cleanCustomer,
    customerPhone: String(params.customerPhone || '').trim(),
    doctorName: '',
    items: validItems.map((c) => ({
      medId: c.medId,
      name: c.name,
      batch: c.batch,
      cost: c.cost,
      price: c.price,
      qty: c.qty,
      discPct: c.discPct,
      rx: c.rx,
      ...(c.itemType === 'service' ? { itemType: 'service' as const } : {}),
    })),
    subtotal: totals.grossSubtotal,
    totalDiscount: totals.totalDiscount,
    serviceFee: 0,
    serviceFeeNote: '',
    deliveryFee: 0,
    gstRate,
    gstAmount: totals.gstAmount,
    roundOff: 0,
    roundOffMode: 'exact',
    grandTotal: totals.grandTotal,
    totalCost: totals.totalCost,
    netProfit: totals.netProfit,
    paymentMethod: resolvedPaymentMethod,
    ...(hasBankLink
      ? {
          bankAccountId: params.bankAccountId,
          ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
        }
      : {}),
    amountPaid: paidNow,
    pendingBalance,
    changeDue: 0,
    status,
    ...(paidNow > 0.009
      ? {
          paymentLog: [
            {
              id: `INIT-${saleId}`,
              date: saleIso,
              type: 'got' as const,
              amount: paidNow,
              method: logMethod,
              ...(hasBankLink
                ? {
                    bankAccountId: params.bankAccountId,
                    ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
                  }
                : {}),
              note: mode === 'Online' ? 'Paid online at bill' : 'Paid at bill',
            },
          ],
        }
      : {}),
    ...(params.note && params.note.trim() ? { notes: params.note.trim() } : {}),
  };

  const nextMedicines = params.medicines.map((m) => {
    if (m.itemType === 'service') return m;
    const deducted = qtyByMedId.get(m.id);
    if (!deducted) return m;
    return { ...m, stock: Math.max(0, roundQty(m.stock - deducted)) };
  });

  return {
    medicines: nextMedicines,
    sales: [createdSale, ...params.sales],
    createdSale,
  };
}

export function updateKhataDirectBillInState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments?: KhataPayment[];
  saleId: string;
  customBillNumber?: string;
  items: DirectKhataBillLineInput[];
  overallDiscountRs?: number;
  overallDiscountType?: 'rs' | 'pct';
  gstRate?: number;
  billPaymentMode?: KhataBillPaymentMode;
  bankAccountId?: string;
  bankAccountName?: string;
  paidNow?: number;
  note?: string;
  dateIso?: string;
}): {
  medicines: Medicine[];
  sales: Sale[];
  updatedSale: Sale;
  previousSaleId: string;
} {
  const target = params.sales.find((s) => s.id === params.saleId);
  if (!target) {
    throw new Error(`Bill ${params.saleId} was not found.`);
  }
  if (target.status === 'Voided') {
    throw new Error(`Cannot edit voided bill ${params.saleId}.`);
  }

  const requestedBillNo = String(params.customBillNumber || '').trim() || target.id;
  if (
    requestedBillNo !== target.id &&
    params.sales.some(
      (s) => s.id !== target.id && String(s.id || '').trim().toLowerCase() === requestedBillNo.toLowerCase()
    )
  ) {
    throw new Error(`Bill number "${requestedBillNo}" already exists.`);
  }

  const validItems: CartItem[] = (params.items || [])
    .map((it) => {
      const qty = roundQty(Math.max(0, Number(it.qty) || 0));
      const price = round2(Math.max(0, Number(it.price) || 0));
      const cost = round2(Math.max(0, Number(it.cost) || 0));
      const discPct = Math.min(100, Math.max(0, Number(it.discPct) || 0));
      const isService = it.itemType === 'service';
      const med = !isService ? params.medicines.find((m) => m.id === it.medId) : undefined;
      return {
        medId: it.medId,
        name: String(it.name || '').trim(),
        batch: String(it.batch || (isService ? 'SERVICE' : '')).trim(),
        cost,
        price,
        qty,
        discPct,
        rx: Boolean(it.rx),
        maxStock: med ? med.stock : 999999,
        ...(isService ? { itemType: 'service' as const } : {}),
      };
    })
    .filter((it) => it.name && it.qty > 0);

  if (validItems.length === 0) {
    throw new Error('Add at least one medicine or service charge to update the bill.');
  }

  const origQtyByMedId = new Map<string, number>();
  for (const it of target.items || []) {
    if (it.itemType === 'service') continue;
    origQtyByMedId.set(
      it.medId,
      roundQty((origQtyByMedId.get(it.medId) || 0) + (Number(it.qty) || 0) + (Number(it.bonusQty) || 0))
    );
  }

  const newQtyByMedId = new Map<string, number>();
  for (const it of validItems) {
    if (it.itemType === 'service') continue;
    newQtyByMedId.set(it.medId, roundQty((newQtyByMedId.get(it.medId) || 0) + it.qty));
  }

  for (const [medId, needed] of newQtyByMedId.entries()) {
    const med = params.medicines.find((m) => m.id === medId);
    if (!med || med.itemType === 'service') continue;
    const origQty = origQtyByMedId.get(medId) || 0;
    const available = roundQty(med.stock + origQty);
    if (needed > available + 0.0001) {
      throw new Error(`Insufficient stock for ${med.name} (${available} available).`);
    }
  }

  const discVal = round2(Math.max(0, Number(params.overallDiscountRs) || 0));
  const discType: 'rs' | 'pct' = params.overallDiscountType === 'pct' ? 'pct' : 'rs';
  const gstRate = Math.max(0, Math.min(100, round2(Number(params.gstRate) || 0)));

  const totals = computeCartTotals({
    cart: validItems,
    overallDiscValue: discVal,
    overallDiscType: discType,
    gstRate,
    serviceFee: Number(target.serviceFee) || 0,
    deliveryFee: Number(target.deliveryFee) || 0,
    roundOffMode: target.roundOffMode || 'exact',
  });

  if (totals.grandTotal <= 0) {
    throw new Error('Bill total must be greater than zero.');
  }

  const mode: KhataBillPaymentMode =
    params.billPaymentMode === 'Cash' || params.billPaymentMode === 'Online'
      ? params.billPaymentMode
      : 'Unpaid';

  const rawPaid =
    params.paidNow !== undefined
      ? Math.max(0, Number(params.paidNow) || 0)
      : mode === 'Cash' || mode === 'Online'
      ? totals.grandTotal
      : 0;
  const paidNow = Math.min(totals.grandTotal, round2(rawPaid));
  const pendingBalance = round2(Math.max(0, totals.grandTotal - paidNow));
  const status: Sale['status'] =
    pendingBalance <= 0.009 ? 'Paid' : paidNow > 0 ? 'Partial' : 'Unpaid';

  const resolvedPaymentMethod: Sale['paymentMethod'] =
    pendingBalance <= 0.009 && mode === 'Cash'
      ? 'Cash'
      : pendingBalance <= 0.009 && mode === 'Online'
      ? 'Bank'
      : 'Udhaar';

  const parsedDate = params.dateIso ? new Date(params.dateIso) : new Date(target.date);
  const saleIso = Number.isNaN(parsedDate.getTime()) ? target.date : parsedDate.toISOString();

  const logMethod = mode === 'Online' ? 'Bank' : 'Cash';
  const hasBankLink = mode === 'Online' && paidNow > 0.009 && Boolean(params.bankAccountId);

  const paymentLog: SalePaymentLogEntry[] =
    paidNow > 0.009
      ? [
          {
            id: `INIT-${requestedBillNo}`,
            date: saleIso,
            type: 'got',
            amount: paidNow,
            method: logMethod,
            ...(hasBankLink
              ? {
                  bankAccountId: params.bankAccountId,
                  ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
                }
              : {}),
            note: mode === 'Online' ? 'Paid online at bill' : 'Paid at bill',
          },
        ]
      : [];

  const { bankAccountId: _oldBankId, bankAccountName: _oldBankName, ...targetWithoutBank } = target;

  const updatedSale: Sale = {
    ...targetWithoutBank,
    id: requestedBillNo,
    date: saleIso,
    items: validItems.map((c) => ({
      medId: c.medId,
      name: c.name,
      batch: c.batch,
      cost: c.cost,
      price: c.price,
      qty: c.qty,
      discPct: c.discPct,
      rx: c.rx,
      ...(c.itemType === 'service' ? { itemType: 'service' as const } : {}),
    })),
    subtotal: totals.grossSubtotal,
    totalDiscount: totals.totalDiscount,
    gstRate,
    gstAmount: totals.gstAmount,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    totalCost: totals.totalCost,
    netProfit: totals.netProfit,
    paymentMethod: resolvedPaymentMethod,
    ...(hasBankLink
      ? {
          bankAccountId: params.bankAccountId,
          ...(params.bankAccountName ? { bankAccountName: params.bankAccountName } : {}),
        }
      : {}),
    amountPaid: paidNow,
    pendingBalance,
    changeDue: 0,
    status,
    statusUpdatedAt: Date.now(),
    paymentLog,
    notes: params.note !== undefined ? params.note.trim() : target.notes,
  };

  const nextMedicines = params.medicines.map((m) => {
    if (m.itemType === 'service') return m;
    const origQty = origQtyByMedId.get(m.id) || 0;
    const newQty = newQtyByMedId.get(m.id) || 0;
    if (origQty === 0 && newQty === 0) return m;
    return { ...m, stock: Math.max(0, roundQty(m.stock + origQty - newQty)) };
  });

  let nextSales = params.sales.map((s) => (s.id === target.id ? updatedSale : s));
  if (params.khataPayments && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey: resolveKhataKeyFromSale(updatedSale),
    });
  }
  const finalUpdated = nextSales.find((s) => s.id === updatedSale.id) || updatedSale;

  return {
    medicines: nextMedicines,
    sales: nextSales,
    updatedSale: finalUpdated,
    previousSaleId: target.id,
  };
}

export function setKhataPartyDueDateInState(params: {
  khataParties: KhataParty[];
  account: Pick<GroupedKhataAccount, 'key' | 'partyId' | 'displayName' | 'phone' | 'partyType'>;
  dueDate: string;
}): KhataParty[] {
  const cleanDue = String(params.dueDate || '').trim();
  const normalizedKey = resolveKhataPartyKey(params.account.key || params.account.displayName, params.account.partyType);
  const existingIdx = params.khataParties.findIndex(
    (p) =>
      (params.account.partyId && p.id === params.account.partyId) ||
      resolveKhataPartyKey(p.key || p.displayName, p.partyType) === normalizedKey
  );
  if (existingIdx >= 0) {
    return params.khataParties.map((p, idx) =>
      idx === existingIdx ? { ...p, dueDate: cleanDue, updatedAt: Date.now() } : p
    );
  }
  const newParty: KhataParty = {
    id: params.account.partyId || `PARTY-${Date.now()}`,
    key: normalizedKey,
    displayName: params.account.displayName,
    phone: params.account.phone || '',
    partyType: params.account.partyType,
    dueDate: cleanDue,
    updatedAt: Date.now(),
  };
  return [newParty, ...params.khataParties];
}

export function appendItemsToExistingBillInState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments?: KhataPayment[];
  saleId: string;
  items: DirectKhataBillLineInput[];
  extraDiscountRs?: number;
  extraPaidNow?: number;
  appendNote?: string;
}): {
  medicines: Medicine[];
  sales: Sale[];
  updatedSale: Sale;
} {
  const target = params.sales.find((s) => s.id === params.saleId);
  if (!target) {
    throw new Error(`Bill ${params.saleId} was not found.`);
  }
  if (target.status === 'Voided') {
    throw new Error(`Cannot add items to voided bill ${params.saleId}.`);
  }

  const incomingItems: CartItem[] = (params.items || [])
    .map((it) => {
      const qty = roundQty(Math.max(0, Number(it.qty) || 0));
      const price = round2(Math.max(0, Number(it.price) || 0));
      const cost = round2(Math.max(0, Number(it.cost) || 0));
      const discPct = Math.min(100, Math.max(0, Number(it.discPct) || 0));
      const isService = it.itemType === 'service';
      const med = !isService ? params.medicines.find((m) => m.id === it.medId) : undefined;
      return {
        medId: it.medId,
        name: String(it.name || '').trim(),
        batch: String(it.batch || (isService ? 'SERVICE' : '')).trim(),
        cost,
        price,
        qty,
        discPct,
        rx: Boolean(it.rx),
        maxStock: med ? med.stock : 999999,
        ...(isService ? { itemType: 'service' as const } : {}),
      };
    })
    .filter((it) => it.name && it.qty > 0);

  if (incomingItems.length === 0) {
    throw new Error('Add at least one medicine or service charge to update the bill.');
  }

  // Validate stock ONLY for newly added physical inventory quantities
  const addedQtyByMedId = new Map<string, number>();
  for (const it of incomingItems) {
    if (it.itemType === 'service') continue;
    const mult = Number(it.unitMultiplier) || 1;
    addedQtyByMedId.set(it.medId, roundQty((addedQtyByMedId.get(it.medId) || 0) + it.qty * mult));
  }
  for (const [medId, needed] of addedQtyByMedId.entries()) {
    const med = params.medicines.find((m) => m.id === medId);
    if (!med || med.itemType === 'service') continue;
    if (needed > med.stock + 0.0001) {
      throw new Error(`Insufficient stock for ${med.name} (${med.stock} available).`);
    }
  }

  // Compute existing overall discount (separate from per-line discounts) so it is preserved accurately
  const existingItems: CartItem[] = (target.items || []).map((it) => ({
    medId: it.medId,
    name: it.name,
    batch: it.batch || '',
    cost: round2(Number(it.cost) || 0),
    price: round2(Number(it.price) || 0),
    qty: roundQty(Math.max(0, Number(it.qty) || 0)),
    discPct: Math.min(100, Math.max(0, Number(it.discPct) || 0)),
    rx: Boolean(it.rx),
    maxStock: 999999,
    ...(it.itemType === 'service' ? { itemType: 'service' as const } : {}),
    ...(it.taxRate !== undefined ? { taxRate: it.taxRate } : {}),
    ...(it.hsnCode ? { hsnCode: it.hsnCode } : {}),
    ...(it.sellingUnit ? { sellingUnit: it.sellingUnit } : {}),
    ...(it.unitMultiplier ? { unitMultiplier: it.unitMultiplier } : {}),
    ...(it.unitsPerStrip ? { unitsPerStrip: it.unitsPerStrip } : {}),
    ...(it.stripsPerBox ? { stripsPerBox: it.stripsPerBox } : {}),
  }));

  const existingLineDisc = round2(
    existingItems.reduce((sum, it) => sum + it.price * it.qty * (it.discPct / 100), 0)
  );
  const existingOverallDiscRs = Math.max(
    0,
    round2((Number(target.totalDiscount) || 0) - existingLineDisc)
  );

  // Merge matching lines cleanly; append distinct lines
  const mergedItems: CartItem[] = existingItems.map((it) => ({ ...it }));
  for (const inc of incomingItems) {
    const matchIdx = mergedItems.findIndex(
      (m) =>
        m.medId === inc.medId &&
        m.name.trim().toLowerCase() === inc.name.trim().toLowerCase() &&
        round2(m.price) === round2(inc.price) &&
        round2(m.discPct) === round2(inc.discPct) &&
        (m.itemType || 'product') === (inc.itemType || 'product')
    );
    if (matchIdx >= 0) {
      mergedItems[matchIdx] = {
        ...mergedItems[matchIdx],
        qty: roundQty(mergedItems[matchIdx].qty + inc.qty),
      };
    } else {
      mergedItems.push(inc);
    }
  }

  const nextOverallDiscRs = round2(
    existingOverallDiscRs + Math.max(0, Number(params.extraDiscountRs) || 0)
  );
  const totals = computeCartTotals({
    cart: mergedItems,
    overallDiscValue: nextOverallDiscRs,
    overallDiscType: 'rs',
    gstRate: Number(target.gstRate) || 0,
    serviceFee: Number(target.serviceFee) || 0,
    deliveryFee: Number(target.deliveryFee) || 0,
    roundOffMode: target.roundOffMode || 'exact',
  });

  const extraPaid = round2(Math.max(0, Number(params.extraPaidNow) || 0));
  const nextAmountPaid = Math.min(
    totals.grandTotal,
    round2((Number(target.amountPaid) || 0) + extraPaid)
  );
  const actualExtraApplied = Math.max(0, round2(nextAmountPaid - (Number(target.amountPaid) || 0)));
  const nextPendingBalance = round2(Math.max(0, totals.grandTotal - nextAmountPaid));
  const nextStatus: Sale['status'] =
    nextPendingBalance <= 0.009 ? 'Paid' : nextAmountPaid > 0 ? 'Partial' : 'Unpaid';

  const trimmedNote = String(params.appendNote || '').trim();
  const nextNotes = trimmedNote
    ? target.notes && target.notes.trim()
      ? `${target.notes.trim()} · ${trimmedNote}`
      : trimmedNote
    : target.notes;

  const basePaymentLog = getSaleEffectiveBalanceStatus(target).paymentLog;
  const nextPaymentLog: SalePaymentLogEntry[] =
    actualExtraApplied > 0.009
      ? [
          ...basePaymentLog,
          {
            id: `ADD-${Date.now()}`,
            date: new Date().toISOString(),
            type: 'got',
            amount: actualExtraApplied,
            method: 'Cash',
            note: 'Paid on bill update',
          },
        ]
      : basePaymentLog;

  const updatedSale: Sale = {
    ...target,
    items: mergedItems.map((c) => ({
      medId: c.medId,
      name: c.name,
      batch: c.batch,
      cost: c.cost,
      price: c.price,
      qty: c.qty,
      discPct: c.discPct,
      rx: c.rx,
      ...(c.itemType === 'service' ? { itemType: 'service' as const } : {}),
      ...(c.taxRate !== undefined ? { taxRate: c.taxRate } : {}),
      ...(c.hsnCode ? { hsnCode: c.hsnCode } : {}),
      ...(c.sellingUnit ? { sellingUnit: c.sellingUnit } : {}),
      ...(c.unitMultiplier ? { unitMultiplier: c.unitMultiplier } : {}),
      ...(c.unitsPerStrip ? { unitsPerStrip: c.unitsPerStrip } : {}),
      ...(c.stripsPerBox ? { stripsPerBox: c.stripsPerBox } : {}),
    })),
    subtotal: totals.grossSubtotal,
    totalDiscount: totals.totalDiscount,
    gstAmount: totals.gstAmount,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    totalCost: totals.totalCost,
    netProfit: totals.netProfit,
    paymentMethod: nextPendingBalance > 0.009 ? 'Udhaar' : target.paymentMethod,
    amountPaid: nextAmountPaid,
    pendingBalance: nextPendingBalance,
    status: nextStatus,
    ...(nextPaymentLog.length > 0 ? { paymentLog: nextPaymentLog } : {}),
    ...(nextNotes ? { notes: nextNotes } : {}),
  };

  const nextMedicines = params.medicines.map((m) => {
    if (m.itemType === 'service') return m;
    const deducted = addedQtyByMedId.get(m.id);
    if (!deducted) return m;
    return { ...m, stock: Math.max(0, roundQty(m.stock - deducted)) };
  });

  let nextSales = params.sales.map((s) => (s.id === updatedSale.id ? updatedSale : s));
  if (params.khataPayments && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey: resolveKhataKeyFromSale(updatedSale),
    });
  }
  const finalUpdated = nextSales.find((s) => s.id === updatedSale.id) || updatedSale;

  return {
    medicines: nextMedicines,
    sales: nextSales,
    updatedSale: finalUpdated,
  };
}

export function getSaleReturnInventorySummary(
  sale: Sale,
  billingDocs: BillingDoc[] = []
): {
  linkedReturnDocs: BillingDoc[];
  restockedByMedId: Map<string, number>;
  returnedByMedId: Map<string, number>;
  hasActiveReturn: boolean;
  isFullyReturned: boolean;
} {
  const linkedReturnDocs = (billingDocs || []).filter(
    (d) => d && d.docType === 'sale_return' && d.linkedSaleId === sale.id
  );
  const restockedByMedId = new Map<string, number>();
  const returnedByMedId = new Map<string, number>();
  let totalReturnedQty = 0;

  for (const doc of linkedReturnDocs) {
    for (const item of doc.items || []) {
      const mult = Number(item.unitMultiplier) || 1;
      const qty = Math.max(0, roundQty((Number(item.qty) || 0) * mult));
      if (qty <= 0) continue;
      totalReturnedQty = roundQty(totalReturnedQty + qty);
      if (item.itemType === 'service') continue;
      returnedByMedId.set(
        item.medId,
        roundQty((returnedByMedId.get(item.medId) || 0) + qty)
      );
      if (doc.stockAdjusted) {
        restockedByMedId.set(
          item.medId,
          roundQty((restockedByMedId.get(item.medId) || 0) + qty)
        );
      }
    }
  }

  const totalSoldQty = roundQty(
    (sale.items || []).reduce((sum, it) => {
      const mult = Number(it.unitMultiplier) || 1;
      return sum + Math.max(0, Number(it.qty) || 0) * mult;
    }, 0)
  );
  const returnedAmt = round2(Math.max(0, Number(sale.returnedAmount) || 0));
  const gt = round2(Math.max(0, Number(sale.grandTotal) || 0));
  const hasActiveReturn = linkedReturnDocs.length > 0 || returnedAmt > 0.009;
  const isFullyReturned =
    (gt > 0.009 && returnedAmt >= gt - 0.01) ||
    (linkedReturnDocs.length > 0 && totalSoldQty > 0 && totalReturnedQty >= totalSoldQty - 0.0001);

  return {
    linkedReturnDocs,
    restockedByMedId,
    returnedByMedId,
    hasActiveReturn,
    isFullyReturned,
  };
}

export function deleteSaleFromState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments?: KhataPayment[];
  billingDocs?: BillingDoc[];
  saleId: string;
}): {
  medicines: Medicine[];
  sales: Sale[];
  deletedSale: Sale | null;
} {
  const target = params.sales.find((s) => s.id === params.saleId) || null;
  if (!target) {
    return { medicines: params.medicines, sales: params.sales, deletedSale: null };
  }

  const retSummary = getSaleReturnInventorySummary(target, params.billingDocs);
  let nextMedicines = params.medicines;
  if (target.status !== 'Voided' && !retSummary.isFullyReturned) {
    const restoreByMedId = new Map<string, number>();
    for (const item of target.items || []) {
      if (item.itemType === 'service') continue;
      const mult = Number(item.unitMultiplier) || 1;
      const qty = Math.max(0, roundQty(((Number(item.qty) || 0) + (Number(item.bonusQty) || 0)) * mult));
      if (qty > 0) {
        restoreByMedId.set(item.medId, roundQty((restoreByMedId.get(item.medId) || 0) + qty));
      }
    }
    for (const [medId, alreadyRestocked] of retSummary.restockedByMedId.entries()) {
      if (!restoreByMedId.has(medId)) continue;
      const remainingToRestore = Math.max(0, roundQty((restoreByMedId.get(medId) || 0) - alreadyRestocked));
      if (remainingToRestore > 0) {
        restoreByMedId.set(medId, remainingToRestore);
      } else {
        restoreByMedId.delete(medId);
      }
    }
    if (restoreByMedId.size > 0) {
      nextMedicines = params.medicines.map((m) => {
        if (m.itemType === 'service') return m;
        const addBack = restoreByMedId.get(m.id);
        if (!addBack) return m;
        return { ...m, stock: roundQty(m.stock + addBack) };
      });
    }
  }

  let nextSales = params.sales.filter((s) => s.id !== params.saleId);
  if (params.khataPayments && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey: resolveKhataKeyFromSale(target),
    });
  }

  return {
    medicines: nextMedicines,
    sales: nextSales,
    deletedSale: target,
  };
}

export function voidSaleInState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments?: KhataPayment[];
  billingDocs?: BillingDoc[];
  saleId: string;
  nowMs?: number;
}): {
  medicines: Medicine[];
  sales: Sale[];
  voidedSale: Sale | null;
} {
  const target = params.sales.find((s) => s.id === params.saleId) || null;
  if (!target || target.status === 'Voided') {
    return { medicines: params.medicines, sales: params.sales, voidedSale: null };
  }

  const retSummary = getSaleReturnInventorySummary(target, params.billingDocs);
  // Fully returned invoices already refunded payment & restocked items via Credit Note;
  // disallow voiding so stock and financial ledgers are never double-refilled.
  if (retSummary.isFullyReturned) {
    return { medicines: params.medicines, sales: params.sales, voidedSale: null };
  }

  const ts = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const restoreByMedId = new Map<string, number>();
  for (const item of target.items || []) {
    if (item.itemType === 'service') continue;
    const mult = Number(item.unitMultiplier) || 1;
    const qty = Math.max(0, roundQty(((Number(item.qty) || 0) + (Number(item.bonusQty) || 0)) * mult));
    if (qty > 0) {
      restoreByMedId.set(item.medId, roundQty((restoreByMedId.get(item.medId) || 0) + qty));
    }
  }
  for (const [medId, alreadyRestocked] of retSummary.restockedByMedId.entries()) {
    if (!restoreByMedId.has(medId)) continue;
    const remainingToRestore = Math.max(0, roundQty((restoreByMedId.get(medId) || 0) - alreadyRestocked));
    if (remainingToRestore > 0) {
      restoreByMedId.set(medId, remainingToRestore);
    } else {
      restoreByMedId.delete(medId);
    }
  }

  const nextMedicines =
    restoreByMedId.size > 0
      ? params.medicines.map((m) => {
          if (m.itemType === 'service') return m;
          const addBack = restoreByMedId.get(m.id);
          if (!addBack) return m;
          return { ...m, stock: roundQty(m.stock + addBack) };
        })
      : params.medicines;

  const previousStatus: Exclude<Sale['status'], 'Voided'> =
    target.status === 'Partial' || target.status === 'Unpaid' ? target.status : 'Paid';
  const previousPendingBalance = round2(Math.max(0, Number(target.pendingBalance) || 0));

  const updatedSale: Sale = {
    ...target,
    status: 'Voided',
    pendingBalance: 0,
    statusUpdatedAt: ts,
    voidMeta: {
      voidedAt: new Date(ts).toISOString(),
      previousStatus,
      previousPendingBalance,
    },
  };

  let nextSales = params.sales.map((s) => (s.id === updatedSale.id ? updatedSale : s));
  if (params.khataPayments && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey: resolveKhataKeyFromSale(target),
    });
  }

  return {
    medicines: nextMedicines,
    sales: nextSales,
    voidedSale: updatedSale,
  };
}

export function unvoidSaleInState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments?: KhataPayment[];
  billingDocs?: BillingDoc[];
  saleId: string;
  nowMs?: number;
}): {
  medicines: Medicine[];
  sales: Sale[];
  restoredSale: Sale | null;
} {
  const target = params.sales.find((s) => s.id === params.saleId) || null;
  if (!target || target.status !== 'Voided') {
    return { medicines: params.medicines, sales: params.sales, restoredSale: null };
  }

  const retSummary = getSaleReturnInventorySummary(target, params.billingDocs);
  const ts = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const deductByMedId = new Map<string, number>();
  for (const item of target.items || []) {
    if (item.itemType === 'service') continue;
    const mult = Number(item.unitMultiplier) || 1;
    const qty = Math.max(0, roundQty(((Number(item.qty) || 0) + (Number(item.bonusQty) || 0)) * mult));
    if (qty > 0) {
      deductByMedId.set(item.medId, roundQty((deductByMedId.get(item.medId) || 0) + qty));
    }
  }
  for (const [medId, alreadyRestocked] of retSummary.restockedByMedId.entries()) {
    if (!deductByMedId.has(medId)) continue;
    const remainingToDeduct = Math.max(0, roundQty((deductByMedId.get(medId) || 0) - alreadyRestocked));
    if (remainingToDeduct > 0) {
      deductByMedId.set(medId, remainingToDeduct);
    } else {
      deductByMedId.delete(medId);
    }
  }

  const nextMedicines =
    deductByMedId.size > 0
      ? params.medicines.map((m) => {
          if (m.itemType === 'service') return m;
          const deduct = deductByMedId.get(m.id);
          if (!deduct) return m;
          return { ...m, stock: Math.max(0, roundQty(m.stock - deduct)) };
        })
      : params.medicines;

  let restoredStatus: Exclude<Sale['status'], 'Voided'>;
  let restoredPendingBalance: number;

  if (target.voidMeta && target.voidMeta.previousStatus) {
    restoredStatus = target.voidMeta.previousStatus;
    restoredPendingBalance = round2(Math.max(0, Number(target.voidMeta.previousPendingBalance) || 0));
  } else {
    const gt = Math.max(0, round2(Number(target.grandTotal) || 0));
    const netPaid = Math.min(
      gt,
      Math.max(0, round2((Number(target.amountPaid) || 0) - (Number(target.changeDue) || 0)))
    );
    restoredPendingBalance = Math.max(0, round2(gt - netPaid));
    restoredStatus =
      restoredPendingBalance <= 0.009 ? 'Paid' : netPaid > 0.009 ? 'Partial' : 'Unpaid';
  }

  const { voidMeta: _removedVoidMeta, ...restTarget } = target;
  const restoredSale: Sale = {
    ...restTarget,
    status: restoredStatus,
    pendingBalance: restoredPendingBalance,
    statusUpdatedAt: ts,
  };

  let nextSales = params.sales.map((s) => (s.id === restoredSale.id ? restoredSale : s));
  if (params.khataPayments && params.khataPayments.length > 0) {
    nextSales = reconcileCustomerFifoAllocations({
      sales: nextSales,
      khataPayments: params.khataPayments,
      customerKey: resolveKhataKeyFromSale(target),
    });
  }
  const finalRestored = nextSales.find((s) => s.id === restoredSale.id) || restoredSale;

  return {
    medicines: nextMedicines,
    sales: nextSales,
    restoredSale: finalRestored,
  };
}

export function deleteKhataPaymentFromState(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  paymentId: string;
}): {
  sales: Sale[];
  khataPayments: KhataPayment[];
  deletedPayment: KhataPayment | null;
} {
  const target = params.khataPayments.find((p) => p.id === params.paymentId) || null;
  if (!target) {
    return { sales: params.sales, khataPayments: params.khataPayments, deletedPayment: null };
  }

  const targetKey = String(target.customerKey || target.customerName || '').trim().toLowerCase();
  const nextPayments = params.khataPayments.filter((p) => p.id !== params.paymentId);

  // Strip the deleted paymentId from paymentLogs, then reconcile surviving FIFO payments cleanly
  const hasExplicitKpLogs = params.sales.some(
    (s) =>
      s.status !== 'Voided' &&
      resolveKhataKeyFromSale(s) === targetKey &&
      Array.isArray(s.paymentLog) &&
      s.paymentLog.some((e) => e.id === params.paymentId)
  );

  let nextSales: Sale[];
  if (hasExplicitKpLogs) {
    const strippedSales = params.sales.map((s) => {
      if (s.status === 'Voided' || resolveKhataKeyFromSale(s) !== targetKey) return s;
      if (!Array.isArray(s.paymentLog)) return s;
      const hadDeletedEntry = s.paymentLog.some((entry) => entry.id === params.paymentId);
      if (!hadDeletedEntry) return s;
      const nextLog = s.paymentLog.filter((entry) => entry.id !== params.paymentId);
      const remainingPaid = round2(
        nextLog
          .filter((e) => e.type === 'got')
          .reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0)
      );
      const gt = Math.max(0, round2(Number(s.grandTotal) || 0));
      const nextPaid = Math.min(gt, remainingPaid);
      const nextPending = Math.max(0, round2(gt - nextPaid));
      const nextStatus: Sale['status'] =
        nextPending <= 0.009 ? 'Paid' : nextPaid > 0.009 ? 'Partial' : 'Unpaid';
      const { paymentLog: _oldLog, ...restSale } = s;
      return {
        ...restSale,
        amountPaid: nextPaid,
        pendingBalance: nextPending,
        status: nextStatus,
        ...(nextLog.length > 0 ? { paymentLog: nextLog } : {}),
      };
    });
    nextSales = reconcileCustomerFifoAllocations({
      sales: strippedSales,
      khataPayments: nextPayments,
      customerKey: targetKey,
    });
  } else {
    let toReverse = round2(Math.max(0, Number(target.amount) || 0));
    const matchingBillIdsDesc = params.sales
      .filter((s) => s.status !== 'Voided' && resolveKhataKeyFromSale(s) === targetKey)
      .sort((a, b) => parseIsoMs(b.date) - parseIsoMs(a.date))
      .map((s) => s.id);

    const reverseBySaleId = new Map<string, number>();
    for (const id of matchingBillIdsDesc) {
      if (toReverse <= 0.004) break;
      const sale = params.sales.find((s) => s.id === id);
      if (!sale) continue;
      const paid = Math.max(0, round2((Number(sale.amountPaid) || 0) - (Number(sale.changeDue) || 0)));
      if (paid <= 0.004) continue;
      const take = Math.min(paid, toReverse);
      reverseBySaleId.set(id, take);
      toReverse = round2(toReverse - take);
    }

    nextSales = params.sales.map((s) => {
      const rev = reverseBySaleId.get(s.id);
      if (!rev) return s;
      const gt = Math.max(0, round2(Number(s.grandTotal) || 0));
      const nextPaid = Math.max(0, round2((Number(s.amountPaid) || 0) - rev));
      const nextPending = Math.min(gt, round2((Number(s.pendingBalance) || 0) + rev));
      const nextStatus: Sale['status'] =
        nextPending <= 0.009 ? 'Paid' : nextPaid > 0.009 ? 'Partial' : 'Unpaid';
      return {
        ...s,
        amountPaid: nextPaid,
        pendingBalance: nextPending,
        status: nextStatus,
      };
    });
  }

  return {
    sales: nextSales,
    khataPayments: nextPayments,
    deletedPayment: target,
  };
}

export function deleteKhataEntryFromState(params: {
  sales: Sale[];
  khataEntries: KhataEntry[];
  entryId: string;
}): {
  sales: Sale[];
  khataEntries: KhataEntry[];
  deletedEntry: KhataEntry | null;
} {
  const target = params.khataEntries.find((e) => e.id === params.entryId) || null;
  if (!target) {
    return { sales: params.sales, khataEntries: params.khataEntries, deletedEntry: null };
  }

  let nextSales = params.sales;
  const linkedMap = new Map<string, number>();
  for (const link of target.linkedSaleReturns || []) {
    const id = String(link.saleId || '').trim();
    const amt = Math.max(0, round2(Number(link.amount) || 0));
    if (id && amt > 0.009) {
      linkedMap.set(id, round2((linkedMap.get(id) || 0) + amt));
    }
  }

  if (linkedMap.size > 0 || params.sales.some((s) => s.paymentLog?.some((l) => l.id === params.entryId))) {
    nextSales = params.sales.map((s) => {
      const revertAmt = linkedMap.get(s.id) || 0;
      const hasLogMatch = Boolean(s.paymentLog?.some((l) => l.id === params.entryId));
      if (!revertAmt && !hasLogMatch) return s;
      const prevReturned = Math.max(0, round2(Number(s.changeReturnedTotal) || 0));
      const nextReturned = Math.max(0, round2(prevReturned - revertAmt));
      const nextLog = Array.isArray(s.paymentLog)
        ? s.paymentLog.filter((entry) => entry.id !== params.entryId)
        : undefined;
      return {
        ...s,
        ...(s.changeReturnedTotal !== undefined || nextReturned > 0
          ? { changeReturnedTotal: nextReturned }
          : {}),
        ...(nextLog ? { paymentLog: nextLog } : {}),
      };
    });
  }

  return {
    sales: nextSales,
    khataEntries: params.khataEntries.filter((e) => e.id !== params.entryId),
    deletedEntry: target,
  };
}

export function deleteKhataAccountFromState(params: {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  accountKey: string;
  partyType: KhataPartyType;
}): {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties: KhataParty[];
  khataEntries: KhataEntry[];
  deletedPartyIds: string[];
  deletedEntryIds: string[];
  deletedPaymentIds: string[];
  deletedSaleIds: string[];
} {
  const pType: KhataPartyType = params.partyType === 'supplier' ? 'supplier' : 'customer';
  const normalizedKey = resolveKhataPartyKey(params.accountKey, pType);

  const deletedPartyIds: string[] = [];
  const nextParties = params.khataParties.filter((p) => {
    const k = resolveKhataPartyKey(p.key || p.displayName, p.partyType);
    if (k === normalizedKey) {
      deletedPartyIds.push(p.id);
      return false;
    }
    return true;
  });

  const deletedEntryIds: string[] = [];
  const nextEntries = params.khataEntries.filter((e) => {
    const k = resolveKhataPartyKey(e.partyKey || e.partyName, e.partyType);
    if (k === normalizedKey) {
      deletedEntryIds.push(e.id);
      return false;
    }
    return true;
  });

  const deletedPaymentIds: string[] = [];
  const deletedSaleIds: string[] = [];
  let nextPayments = params.khataPayments;
  let nextSales = params.sales;
  let nextMedicines = params.medicines;

  if (pType !== 'supplier') {
    nextPayments = params.khataPayments.filter((kp) => {
      const pKey = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
      const pNameKey = String(kp.customerName || '').trim().toLowerCase();
      if (pKey === normalizedKey || pNameKey === normalizedKey) {
        deletedPaymentIds.push(kp.id);
        return false;
      }
      return true;
    });

    const restoreByMedId = new Map<string, number>();
    nextSales = params.sales.filter((s) => {
      const sKey = resolveKhataKeyFromSale(s);
      if (sKey !== normalizedKey) return true;
      deletedSaleIds.push(s.id);
      if (s.status !== 'Voided') {
        for (const item of s.items || []) {
          if (item.itemType === 'service') continue;
          const qty = Math.max(0, Number(item.qty) || 0);
          if (qty > 0) {
            restoreByMedId.set(item.medId, roundQty((restoreByMedId.get(item.medId) || 0) + qty));
          }
        }
      }
      return false;
    });

    if (restoreByMedId.size > 0) {
      nextMedicines = params.medicines.map((m) => {
        if (m.itemType === 'service') return m;
        const addBack = restoreByMedId.get(m.id);
        if (!addBack) return m;
        return { ...m, stock: roundQty(m.stock + addBack) };
      });
    }
  }

  return {
    medicines: nextMedicines,
    sales: nextSales,
    khataPayments: nextPayments,
    khataParties: nextParties,
    khataEntries: nextEntries,
    deletedPartyIds,
    deletedEntryIds,
    deletedPaymentIds,
    deletedSaleIds,
  };
}

export function buildPartyStatementLedger(
  account: GroupedKhataAccount,
  khataPayments: KhataPayment[],
  sortOrder: 'newest' | 'oldest' = 'newest'
): KhataStatementRow[] {
  const matchingPayments = khataPayments
    .filter((p) => {
      const pKey = String(p.customerKey || p.customerName || '').trim().toLowerCase();
      const pNameKey = String(p.customerName || '').trim().toLowerCase();
      return pKey === account.key || pNameKey === account.key;
    })
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  const sortedBillsAsc = [...account.bills]
    .filter((b) => b && b.status !== 'Voided')
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));
  const bd = computeCustomerBillBreakdowns(sortedBillsAsc, matchingPayments);

  interface RawRow {
    id: string;
    date: string;
    sortMs: number;
    seq: number;
    source: KhataStatementRow['source'];
    title: string;
    subtitle: string;
    gaveAmount: number;
    gotAmount: number;
    delta: number;
    method?: string;
    sale?: Sale;
    manualEntry?: KhataEntry;
    payment?: KhataPayment;
  }

  const rawRows: RawRow[] = [];
  let seqCounter = 0;

  for (const bill of sortedBillsAsc) {
    const info = bd.byBillId.get(bill.id);
    const gt = info ? info.grandTotal : Math.max(0, round2(Number(bill.grandTotal) || 0));
    const changeLeft = info ? info.changeLeftToGive : Math.max(0, round2(Number(bill.changeLeftToGive) || 0));
    const paidAtCheckout = info ? info.paidAtCheckout : 0;
    const billDueAtSale = round2(gt - paidAtCheckout);
    const itemsSummary = (bill.items || [])
      .slice(0, 3)
      .map((it) => `${it.name} ×${it.qty}`)
      .join(', ');
    const retAmt = round2(Math.max(0, Number(bill.returnedAmount) || 0));
    const isFullRet = gt > 0.009 && retAmt >= gt - 0.01;
    const subtitleParts = [
      itemsSummary,
      bill.notes ? bill.notes.trim() : '',
      isFullRet
        ? `Returned in Full (-${retAmt})`
        : retAmt > 0.009
        ? `Returned: -${retAmt}`
        : '',
      changeLeft > 0.009
        ? `Paid: ${paidAtCheckout} (Change Kept: ${changeLeft})`
        : paidAtCheckout > 0.009
        ? `Paid at bill: ${paidAtCheckout}`
        : '',
    ].filter(Boolean);

    rawRows.push({
      id: `BILL-${bill.id}`,
      date: bill.date,
      sortMs: parseIsoMs(bill.date),
      seq: seqCounter++,
      source: 'bill',
      title: `Invoice ${bill.id}`,
      subtitle: subtitleParts.join(' · ') || bill.paymentMethod,
      gaveAmount: gt,
      gotAmount: paidAtCheckout,
      delta: billDueAtSale,
      method: bill.paymentMethod,
      sale: bill,
    });
  }

  for (const kp of matchingPayments) {
    const amt = Math.max(0, round2(Number(kp.amount) || 0));
    rawRows.push({
      id: kp.id,
      date: kp.date,
      sortMs: parseIsoMs(kp.date),
      seq: seqCounter++,
      source: 'fifo_payment',
      title: `Khata Recovery (${kp.method})`,
      subtitle: kp.note || 'FIFO Bill Settlement',
      gaveAmount: 0,
      gotAmount: amt,
      delta: -amt,
      method: kp.method,
      payment: kp,
    });
  }

  const sortedManualAsc = [...account.manualEntries].sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));
  for (const entry of sortedManualAsc) {
    const amt = Math.max(0, round2(Number(entry.amount) || 0));
    const isGave = entry.entryType === 'gave';
    const isLinkedReturn = Boolean(entry.linkedReturnDocId);
    rawRows.push({
      id: entry.id,
      date: entry.date,
      sortMs: parseIsoMs(entry.date),
      seq: seqCounter++,
      source: 'manual_entry',
      title: isLinkedReturn
        ? account.partyType === 'supplier'
          ? 'Purchase Return Debit Note'
          : 'Sale Return Credit'
        : isGave
        ? account.partyType === 'supplier'
          ? `Paid Supplier (${entry.method})`
          : `You Gave / Udhaar (${entry.method})`
        : account.partyType === 'supplier'
        ? `Purchased / Got (${entry.method})`
        : `You Got / Wasool (${entry.method})`,
      subtitle: entry.note || (entry.dueDate ? `Due: ${entry.dueDate}` : ''),
      gaveAmount: isGave ? amt : 0,
      gotAmount: isGave ? 0 : amt,
      delta: isGave ? amt : -amt,
      method: entry.method,
      manualEntry: entry,
    });
  }

  rawRows.sort((a, b) => (a.sortMs !== b.sortMs ? a.sortMs - b.sortMs : a.seq - b.seq));

  let running = 0;
  const computed: KhataStatementRow[] = rawRows.map((r) => {
    running = round2(running + r.delta);
    return {
      id: r.id,
      date: r.date,
      sortMs: r.sortMs,
      source: r.source,
      title: r.title,
      subtitle: r.subtitle,
      gaveAmount: r.gaveAmount,
      gotAmount: r.gotAmount,
      runningBalance: running,
      method: r.method,
      sale: r.sale,
      manualEntry: r.manualEntry,
      payment: r.payment,
    };
  });

  return sortOrder === 'newest' ? [...computed].reverse() : computed;
}

export interface KhataStatementDateGroup {
  dateKey: string;
  dateLabel: string;
  dayGave: number;
  dayGot: number;
  rows: KhataStatementRow[];
}

function toLocalYmdKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function groupStatementRowsByDate(
  rows: KhataStatementRow[],
  referenceNow: Date = new Date()
): KhataStatementDateGroup[] {
  const todayKey = toLocalYmdKey(referenceNow);
  const yesterday = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), referenceNow.getDate() - 1);
  const yesterdayKey = toLocalYmdKey(yesterday);

  const groups: KhataStatementDateGroup[] = [];
  const groupIndex = new Map<string, number>();

  for (const row of rows) {
    const parsed = new Date(row.date);
    const valid = !Number.isNaN(parsed.getTime());
    const dateKey = valid ? toLocalYmdKey(parsed) : 'unknown';

    let idx = groupIndex.get(dateKey);
    if (idx === undefined) {
      const formatted = valid
        ? parsed.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })
        : 'Undated';
      const dateLabel =
        dateKey === todayKey
          ? `Today · ${formatted}`
          : dateKey === yesterdayKey
          ? `Yesterday · ${formatted}`
          : formatted;
      idx = groups.length;
      groupIndex.set(dateKey, idx);
      groups.push({
        dateKey,
        dateLabel,
        dayGave: 0,
        dayGot: 0,
        rows: [],
      });
    }

    const g = groups[idx];
    g.rows.push(row);
    g.dayGave = round2(g.dayGave + (Number(row.gaveAmount) || 0));
    g.dayGot = round2(g.dayGot + (Number(row.gotAmount) || 0));
  }

  return groups;
}

export function normalizePakistaniPhoneForWhatsApp(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092')) {
    return digits.slice(2);
  }
  if (digits.startsWith('92') && digits.length >= 11) {
    return digits;
  }
  if (digits.startsWith('03') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return `92${digits}`;
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

export function buildDigiKhataReminderText(params: {
  account: GroupedKhataAccount;
  store: StoreSettings;
  currency: CurrencyCode;
}): string {
  const { account, store, currency } = params;
  const storeName = store.name || 'My Medical Store';
  const amountText =
    account.payableBalance > 0.009
      ? `${formatMoney(account.payableBalance, currency)} (Payable)`
      : formatMoney(account.pendingBalance, currency);
  const dueLine = account.dueDate ? `\nDue Date: ${account.dueDate}` : '';
  const phoneLine = store.phone ? `\nContact: ${store.phone}` : '';

  if (account.partyType === 'supplier') {
    return (
      `Assalam-o-Alaikum ${account.displayName},\n` +
      `Ledger update from *${storeName}*:\n` +
      `Current Balance: *${amountText}*${dueLine}${phoneLine}\n` +
      `Thank you.`
    );
  }

  return (
    `Assalam-o-Alaikum *${account.displayName}*,\n` +
    `Friendly reminder from *${storeName}*:\n` +
    `Your pending Khata balance is *${amountText}*.${dueLine}\n` +
    `Please clear your payment at your earliest convenience.${phoneLine}\n` +
    `JazakAllah Khair!`
  );
}

export function buildWhatsAppShareUrl(phone: string | null | undefined, message: string): string {
  const waPhone = normalizePakistaniPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  return waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export interface SaleInitialRealization {
  initialReceived: number;
  udhaarDeferred: number;
  cost: number;
  profit: number;
  preTax: number;
  ratio: number;
}

export interface KhataRecoveryRealization {
  revenue: number;
  cost: number;
  profit: number;
  preTax: number;
}

export interface KhataRecoveryAllocationMap {
  getSaleInitialRealization: (sale: Sale) => SaleInitialRealization;
  getRecoveryRealization: (payment: KhataPayment) => KhataRecoveryRealization;
}

/**
 * Separates payment received at the moment of billing (on sale.date) from later
 * Udhaar/Khata recoveries (on khataPayment.date) so unpaid Udhaar is excluded
 * from Sales until received and credited to Sales on the exact day received,
 * with zero double-counting even after FIFO settlement mutates sale.amountPaid.
 */
export function buildKhataRecoveryAllocationMap(
  sales: Sale[],
  khataPayments: KhataPayment[] = []
): KhataRecoveryAllocationMap {
  const kpById = new Map<string, KhataPayment>();
  for (const kp of khataPayments) {
    if (kp && kp.id) kpById.set(kp.id, kp);
  }

  const linkedAppliedByKpId = new Map<string, Array<{ sale: Sale; amount: number }>>();
  const loggedKpTotalBySaleId = new Map<string, number>();

  for (const s of sales) {
    if (!s || s.status === 'Voided') continue;
    if (!Array.isArray(s.paymentLog) || s.paymentLog.length === 0) continue;
    for (const entry of s.paymentLog) {
      if (!entry || entry.type !== 'got') continue;
      const isKpEntry = String(entry.id || '').startsWith('KP-') || kpById.has(entry.id);
      if (!isKpEntry) continue;
      const amt = Math.max(0, round2(Number(entry.amount) || 0));
      if (amt <= 0.0001) continue;
      loggedKpTotalBySaleId.set(s.id, round2((loggedKpTotalBySaleId.get(s.id) || 0) + amt));
      const list = linkedAppliedByKpId.get(entry.id) || [];
      list.push({ sale: s, amount: amt });
      linkedAppliedByKpId.set(entry.id, list);
    }
  }

  // Fallback FIFO matching for legacy KhataPayments whose bills predate paymentLog tracking
  const unloggedUdhaarByKey = new Map<string, Array<{ sale: Sale; remainingNetPaid: number }>>();
  for (const s of sales) {
    if (!s || s.status === 'Voided') continue;
    const isUdhaarBill = s.paymentMethod === 'Udhaar' || (Number(s.pendingBalance) || 0) > 0.009;
    if (!isUdhaarBill) continue;
    if (Array.isArray(s.paymentLog) && s.paymentLog.length > 0) continue;
    const gt = Math.max(0, round2(Number(s.grandTotal) || 0));
    const netPaid = Math.min(gt, Math.max(0, round2((Number(s.amountPaid) || 0) - (Number(s.changeDue) || 0))));
    if (netPaid <= 0.009) continue;
    const key = resolveKhataKeyFromSale(s);
    if (!key) continue;
    const bucket = unloggedUdhaarByKey.get(key) || [];
    bucket.push({ sale: s, remainingNetPaid: netPaid });
    unloggedUdhaarByKey.set(key, bucket);
  }
  for (const bucket of unloggedUdhaarByKey.values()) {
    bucket.sort((a, b) => parseIsoMs(a.sale.date) - parseIsoMs(b.sale.date));
  }

  const unlinkedPayments = khataPayments
    .filter((kp) => kp && kp.id && !linkedAppliedByKpId.has(kp.id))
    .slice()
    .sort((a, b) => parseIsoMs(a.date) - parseIsoMs(b.date));

  for (const kp of unlinkedPayments) {
    const kpAmt = Math.max(0, round2(Number(kp.amount) || 0));
    if (kpAmt <= 0.009) continue;
    const key = String(kp.customerKey || kp.customerName || '').trim().toLowerCase();
    const candidates = key ? unloggedUdhaarByKey.get(key) : undefined;
    if (!candidates || candidates.length === 0) continue;
    let rem = kpAmt;
    const allocs: Array<{ sale: Sale; amount: number }> = [];
    for (const c of candidates) {
      if (rem <= 0.009) break;
      if (c.remainingNetPaid <= 0.009) continue;
      const take = round2(Math.min(c.remainingNetPaid, rem));
      if (take <= 0.009) continue;
      c.remainingNetPaid = round2(c.remainingNetPaid - take);
      rem = round2(rem - take);
      loggedKpTotalBySaleId.set(c.sale.id, round2((loggedKpTotalBySaleId.get(c.sale.id) || 0) + take));
      allocs.push({ sale: c.sale, amount: take });
    }
    if (allocs.length > 0) {
      linkedAppliedByKpId.set(kp.id, allocs);
    }
  }

  const saleCache = new Map<string, SaleInitialRealization>();

  const getSaleInitialRealization = (sale: Sale): SaleInitialRealization => {
    if (!sale || sale.status === 'Voided') {
      return { initialReceived: 0, udhaarDeferred: 0, cost: 0, profit: 0, preTax: 0, ratio: 0 };
    }
    const cached = saleCache.get(sale.id);
    if (cached) return cached;

    const gt = Math.max(0, round2(Number(sale.grandTotal) || 0));
    const cp = getSaleCostAndProfit(sale);
    const preTaxTotal = Math.max(0, round2(gt - (Number(sale.gstAmount) || 0)));

    let initialReceived = gt;
    const isUdhaarBill = sale.paymentMethod === 'Udhaar' || (Number(sale.pendingBalance) || 0) > 0.009;

    if (isUdhaarBill) {
      if (Array.isArray(sale.paymentLog) && sale.paymentLog.length > 0) {
        let nonKpGot = 0;
        for (const entry of sale.paymentLog) {
          if (!entry || entry.type !== 'got') continue;
          const isKpEntry = String(entry.id || '').startsWith('KP-') || kpById.has(entry.id);
          if (isKpEntry) continue;
          nonKpGot += Math.max(0, Number(entry.amount) || 0);
        }
        initialReceived = Math.min(gt, Math.max(0, round2(nonKpGot)));
      } else {
        const netPaid = Math.min(
          gt,
          Math.max(0, round2((Number(sale.amountPaid) || 0) - (Number(sale.changeDue) || 0)))
        );
        const legacyKp = loggedKpTotalBySaleId.get(sale.id) || 0;
        initialReceived = Math.min(gt, Math.max(0, round2(netPaid - legacyKp)));
      }
    }

    const udhaarDeferred = Math.max(0, round2(gt - initialReceived));
    const ratio = gt > 0 ? Math.min(1, Math.max(0, initialReceived / gt)) : 0;
    const res: SaleInitialRealization = {
      initialReceived,
      udhaarDeferred,
      cost: round2(cp.cost * ratio),
      profit: round2(cp.profit * ratio),
      preTax: round2(preTaxTotal * ratio),
      ratio,
    };
    saleCache.set(sale.id, res);
    return res;
  };

  const getRecoveryRealization = (payment: KhataPayment): KhataRecoveryRealization => {
    const revenue = Math.max(0, round2(Number(payment?.amount) || 0));
    if (revenue <= 0.0001) {
      return { revenue: 0, cost: 0, profit: 0, preTax: 0 };
    }
    const allocs = linkedAppliedByKpId.get(payment.id) || [];
    let cost = 0;
    let profit = 0;
    let preTax = 0;
    for (const { sale, amount } of allocs) {
      const gt = Math.max(0, round2(Number(sale.grandTotal) || 0));
      if (gt <= 0) continue;
      const ratio = Math.min(1, Math.max(0, amount / gt));
      const cp = getSaleCostAndProfit(sale);
      const preTaxSale = Math.max(0, round2(gt - (Number(sale.gstAmount) || 0)));
      cost += cp.cost * ratio;
      profit += cp.profit * ratio;
      preTax += preTaxSale * ratio;
    }
    return {
      revenue,
      cost: round2(cost),
      profit: round2(profit),
      preTax: round2(preTax),
    };
  };

  return {
    getSaleInitialRealization,
    getRecoveryRealization,
  };
}

export function computeCashbookSummary(params: {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataEntries: KhataEntry[];
  cashbookEntries: CashbookEntry[];
  period: SalesPeriod;
  includeAutoPosCash?: boolean;
  refDate?: Date;
}): CashbookSummary {
  const refDate = params.refDate || new Date();
  const includeAuto = params.includeAutoPosCash !== false;
  const allTx: CashbookAutoTransaction[] = [];
  const alloc = buildKhataRecoveryAllocationMap(params.sales, params.khataPayments);

  for (const cb of params.cashbookEntries) {
    allTx.push({
      id: cb.id,
      date: cb.date,
      entryType: cb.entryType === 'out' ? 'out' : 'in',
      amount: Math.max(0, round2(Number(cb.amount) || 0)),
      title: cb.category || (cb.entryType === 'in' ? 'Cash In' : 'Cash Out'),
      subtitle: cb.note || cb.method,
      method: cb.method,
      source: 'cashbook',
      cashbookEntry: cb,
    });
  }

  if (includeAuto) {
    for (const s of params.sales) {
      if (s.status === 'Voided') continue;
      let cashReceived = 0;
      if (s.paymentMethod === 'Cash') {
        cashReceived = Math.max(0, round2((Number(s.grandTotal) || 0) + (Number(s.changeLeftToGive) || 0)));
      } else if (s.paymentMethod === 'Udhaar' && !s.bankAccountId) {
        cashReceived = alloc.getSaleInitialRealization(s).initialReceived;
      }
      if (cashReceived > 0.009) {
        allTx.push({
          id: `AUTO-SALE-${s.id}`,
          date: s.date,
          entryType: 'in',
          amount: cashReceived,
          title: `POS Sale (${s.id})`,
          subtitle: s.customerName || 'Walk-in Customer',
          method: 'Cash',
          source: 'sale',
        });
      }
    }

    for (const kp of params.khataPayments) {
      if (kp.method !== 'Cash') continue;
      const amt = Math.max(0, round2(Number(kp.amount) || 0));
      if (amt <= 0) continue;
      allTx.push({
        id: `AUTO-KP-${kp.id}`,
        date: kp.date,
        entryType: 'in',
        amount: amt,
        title: `Khata Recovery: ${kp.customerName}`,
        subtitle: kp.note || 'Cash Wasool',
        method: 'Cash',
        source: 'khata_payment',
      });
    }

    for (const ke of params.khataEntries) {
      if (ke.method !== 'Cash') continue;
      const amt = Math.max(0, round2(Number(ke.amount) || 0));
      if (amt <= 0) continue;
      allTx.push({
        id: `AUTO-KE-${ke.id}`,
        date: ke.date,
        entryType: ke.entryType === 'got' ? 'in' : 'out',
        amount: amt,
        title: `${ke.entryType === 'got' ? 'Khata Got' : 'Khata Gave'}: ${ke.partyName}`,
        subtitle: ke.note || (ke.partyType === 'supplier' ? 'Supplier Khata' : 'Customer Khata'),
        method: 'Cash',
        source: 'khata_entry',
      });
    }
  }

  let todayIn = 0;
  let todayOut = 0;
  let periodIn = 0;
  let periodOut = 0;
  let totalIn = 0;
  let totalOut = 0;

  const periodTx: CashbookAutoTransaction[] = [];

  for (const tx of allTx) {
    if (tx.entryType === 'in') totalIn += tx.amount;
    else totalOut += tx.amount;

    if (isDateInPeriod(tx.date, 'daily', refDate)) {
      if (tx.entryType === 'in') todayIn += tx.amount;
      else todayOut += tx.amount;
    }

    if (isDateInPeriod(tx.date, params.period, refDate)) {
      if (tx.entryType === 'in') periodIn += tx.amount;
      else periodOut += tx.amount;
      periodTx.push(tx);
    }
  }

  periodTx.sort((a, b) => parseIsoMs(b.date) - parseIsoMs(a.date));

  return {
    todayIn: round2(todayIn),
    todayOut: round2(todayOut),
    todayNet: round2(todayIn - todayOut),
    periodIn: round2(periodIn),
    periodOut: round2(periodOut),
    periodNet: round2(periodIn - periodOut),
    totalCashInHand: round2(totalIn - totalOut),
    transactions: periodTx,
  };
}

export function getShiftStats(
  shift: ShiftInfo,
  sales: Sale[],
  khataPayments: KhataPayment[],
  saleReturns: BillingDoc[] = []
): ShiftStats {
  const alloc = buildKhataRecoveryAllocationMap(sales, khataPayments);
  const shiftSales = sales.filter((s) => s.shiftId === shift.id && s.status !== 'Voided');
  let cashIn = 0;
  let digitalIn = 0;
  let totalSales = 0;
  let totalCost = 0;
  let totalProfit = 0;
  let totalRoundOff = 0;
  let udhaarPending = 0;
  let khataRecoveries = 0;

  for (const s of shiftSales) {
    const gt = Number(s.grandTotal) || 0;
    const real = alloc.getSaleInitialRealization(s);
    totalSales += real.initialReceived;
    totalRoundOff += Number(s.roundOff) || 0;
    totalCost += real.cost;
    totalProfit += real.profit;
    if (s.paymentMethod === 'Cash') {
      cashIn += gt + (Number(s.changeLeftToGive) || 0);
    } else if (s.paymentMethod === 'Udhaar') {
      if (s.bankAccountId) {
        digitalIn += real.initialReceived;
      } else {
        cashIn += real.initialReceived;
      }
      udhaarPending += Math.max(0, Number(s.pendingBalance) || 0);
    } else {
      digitalIn += gt;
    }
  }

  for (const p of khataPayments) {
    if (p.shiftId !== shift.id) continue;
    const amt = Math.max(0, Number(p.amount) || 0);
    if (p.method === 'Cash') cashIn += amt;
    else digitalIn += amt;
    const rec = alloc.getRecoveryRealization(p);
    khataRecoveries += rec.revenue;
    totalSales += rec.revenue;
    totalCost += rec.cost;
    totalProfit += rec.profit;
  }

  const voidedSaleIds = new Set(sales.filter((s) => s && s.status === 'Voided').map((s) => s.id));
  const shiftStartMs = parseIsoMs(shift.startedAt);
  for (const ret of saleReturns) {
    if (!ret || ret.docType !== 'sale_return') continue;
    if (ret.linkedSaleId && voidedSaleIds.has(ret.linkedSaleId)) continue;
    const retMs = parseIsoMs(ret.date);
    if (shiftStartMs > 0 && retMs > 0 && retMs < shiftStartMs) continue;
    const cashRef = Math.max(
      0,
      Number(ret.cashRefundAmount) || (ret.refundMethod === 'cash' ? Number(ret.grandTotal) || 0 : 0)
    );
    const bankRef = Math.max(
      0,
      Number(ret.bankRefundAmount) || (ret.refundMethod === 'bank' ? Number(ret.grandTotal) || 0 : 0)
    );
    const paidRef = round2(cashRef + bankRef);
    if (paidRef <= 0.009) continue;
    cashIn -= cashRef;
    digitalIn -= bankRef;
    totalSales -= paidRef;
    const retCost = round2(
      (ret.items || []).reduce(
        (sum, it) => sum + Math.max(0, Number(it.cost) || 0) * Math.max(0, Number(it.qty) || 0),
        0
      )
    );
    const ratio = ret.grandTotal > 0 ? Math.min(1, paidRef / ret.grandTotal) : 0;
    const preTax = Math.max(0, round2((Number(ret.grandTotal) || 0) - (Number(ret.taxAmount) || 0)));
    totalCost -= round2(retCost * ratio);
    totalProfit -= round2((preTax - retCost) * ratio);
  }

  const openingFloat = round2(Number(shift.openingFloat) || 0);
  cashIn = round2(cashIn);
  digitalIn = round2(digitalIn);
  const expectedDrawer = round2(openingFloat + cashIn);

  return {
    openingFloat,
    cashIn,
    digitalIn,
    expectedDrawer,
    totalSales: round2(totalSales),
    totalCost: round2(totalCost),
    totalProfit: round2(totalProfit),
    totalRoundOff: round2(totalRoundOff),
    count: shiftSales.length,
    udhaarPending: round2(udhaarPending),
    khataRecoveries: round2(khataRecoveries),
  };
}

export function isDateInPeriod(dateStr: string, period: SalesPeriod, refDate: Date = new Date()): boolean {
  if (period === 'all') return true;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  if (period === 'daily') {
    return (
      d.getFullYear() === refDate.getFullYear() &&
      d.getMonth() === refDate.getMonth() &&
      d.getDate() === refDate.getDate()
    );
  }
  if (period === 'weekly') {
    const sevenAgo = new Date(refDate);
    sevenAgo.setHours(0, 0, 0, 0);
    sevenAgo.setDate(sevenAgo.getDate() - 7);
    return d >= sevenAgo;
  }
  if (period === 'monthly') {
    return d.getMonth() === refDate.getMonth() && d.getFullYear() === refDate.getFullYear();
  }
  return true;
}

export function isBankOrDigitalMethod(
  method?: string | null,
  bankAccountId?: string | null
): boolean {
  const m = String(method || '').trim().toLowerCase();
  if (m === 'bank' || m === 'wallet' || m === 'card') return true;
  if (m === 'cash') return false;
  return Boolean(bankAccountId && String(bankAccountId).trim());
}

export function computeSalesSummary(
  sales: Sale[],
  khataPayments: KhataPayment[],
  period: SalesPeriod,
  refDate: Date = new Date(),
  saleReturns: BillingDoc[] = []
): SalesSummaryMetrics {
  // Build allocation map against ALL sales & khataPayments so recoveries in this
  // period accurately match their original Udhaar bills from earlier dates.
  const alloc = buildKhataRecoveryAllocationMap(sales, khataPayments);

  const periodSales = sales.filter((s) => isDateInPeriod(s.date, period, refDate));
  const activeSales = periodSales.filter((s) => s.status !== 'Voided');
  const voidedCount = periodSales.length - activeSales.length;
  const periodKhataPayments = khataPayments.filter((kp) => isDateInPeriod(kp.date, period, refDate));

  let grossSubtotal = 0;
  let totalDiscounts = 0;
  let totalRoundOff = 0;
  let totalSales = 0;
  let totalCost = 0;
  let totalProfit = 0;
  let totalPreTax = 0;
  let cashSales = 0;
  let cardSales = 0;
  let walletSales = 0;
  let bankSales = 0;
  let totalCashReceived = 0;
  let totalBankReceived = 0;
  let udhaarBilled = 0;
  let udhaarRecvAtSale = 0;
  let udhaarPending = 0;
  let udhaarExcluded = 0;

  const dayMap = new Map<
    string,
    {
      dateLabel: string;
      sortTime: number;
      count: number;
      sales: number;
      cash: number;
      bank: number;
      profit: number;
      udhaarPending: number;
      khataRecoveries: number;
    }
  >();

  const ensureDayBucket = (dateStr: string) => {
    const d = new Date(dateStr);
    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let existing = dayMap.get(dayKey);
    if (!existing) {
      existing = {
        dateLabel: d.toLocaleDateString('en-US'),
        sortTime: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
        count: 0,
        sales: 0,
        cash: 0,
        bank: 0,
        profit: 0,
        udhaarPending: 0,
        khataRecoveries: 0,
      };
      dayMap.set(dayKey, existing);
    }
    return existing;
  };

  for (const s of activeSales) {
    const gt = Number(s.grandTotal) || 0;
    const sub = Number(s.subtotal) || gt;
    const disc = Number(s.totalDiscount) || 0;
    const ro = Number(s.roundOff) || 0;
    const real = alloc.getSaleInitialRealization(s);

    grossSubtotal += sub;
    totalDiscounts += disc;
    totalRoundOff += ro;
    // Only count received amount at bill time; unpaid Udhaar is excluded until received
    totalSales += real.initialReceived;
    totalCost += real.cost;
    totalProfit += real.profit;
    totalPreTax += real.preTax;

    if (s.paymentMethod === 'Cash') {
      cashSales += gt;
    } else if (s.paymentMethod === 'Card') {
      cardSales += gt;
    } else if (s.paymentMethod === 'Wallet') {
      walletSales += gt;
    } else if (s.paymentMethod === 'Bank') {
      bankSales += gt;
    } else if (s.paymentMethod === 'Udhaar') {
      udhaarBilled += gt;
      udhaarRecvAtSale += real.initialReceived;
      udhaarPending += Math.max(0, Number(s.pendingBalance) || 0);
      udhaarExcluded += real.udhaarDeferred;
    }

    const isBankReceipt = isBankOrDigitalMethod(s.paymentMethod, s.bankAccountId);
    if (isBankReceipt) {
      totalBankReceived += real.initialReceived;
    } else {
      totalCashReceived += real.initialReceived;
    }

    const bucket = ensureDayBucket(s.date);
    bucket.count += 1;
    bucket.sales = round2(bucket.sales + real.initialReceived);
    if (isBankReceipt) {
      bucket.bank = round2(bucket.bank + real.initialReceived);
    } else {
      bucket.cash = round2(bucket.cash + real.initialReceived);
    }
    bucket.profit = round2(bucket.profit + real.profit);
    if (s.paymentMethod === 'Udhaar') {
      bucket.udhaarPending = round2(bucket.udhaarPending + Math.max(0, Number(s.pendingBalance) || 0));
    }
  }

  let khataRecoveries = 0;
  for (const kp of periodKhataPayments) {
    const rec = alloc.getRecoveryRealization(kp);
    if (rec.revenue <= 0.0001) continue;
    khataRecoveries += rec.revenue;
    // Credit recovered Udhaar to the exact day it was received
    totalSales += rec.revenue;
    totalCost += rec.cost;
    totalProfit += rec.profit;
    totalPreTax += rec.preTax;

    const isBankReceipt = isBankOrDigitalMethod(kp.method, kp.bankAccountId);
    if (isBankReceipt) {
      totalBankReceived += rec.revenue;
    } else {
      totalCashReceived += rec.revenue;
    }

    const bucket = ensureDayBucket(kp.date);
    bucket.sales = round2(bucket.sales + rec.revenue);
    if (isBankReceipt) {
      bucket.bank = round2(bucket.bank + rec.revenue);
    } else {
      bucket.cash = round2(bucket.cash + rec.revenue);
    }
    bucket.profit = round2(bucket.profit + rec.profit);
    bucket.khataRecoveries = round2(bucket.khataRecoveries + rec.revenue);
  }

  const voidedSaleIds = new Set(sales.filter((s) => s && s.status === 'Voided').map((s) => s.id));
  for (const ret of saleReturns) {
    if (!ret || ret.docType !== 'sale_return' || !isDateInPeriod(ret.date, period, refDate)) continue;
    if (ret.linkedSaleId && voidedSaleIds.has(ret.linkedSaleId)) continue;
    const cashRef = Math.max(
      0,
      Number(ret.cashRefundAmount) || (ret.refundMethod === 'cash' ? Number(ret.grandTotal) || 0 : 0)
    );
    const bankRef = Math.max(
      0,
      Number(ret.bankRefundAmount) || (ret.refundMethod === 'bank' ? Number(ret.grandTotal) || 0 : 0)
    );
    const paidRef = round2(cashRef + bankRef);
    if (paidRef <= 0.009) continue;

    totalSales -= paidRef;
    if (cashRef > 0) {
      totalCashReceived -= cashRef;
      cashSales -= cashRef;
    }
    if (bankRef > 0) {
      totalBankReceived -= bankRef;
      bankSales -= bankRef;
    }
    const retCost = round2(
      (ret.items || []).reduce(
        (sum, it) => sum + Math.max(0, Number(it.cost) || 0) * Math.max(0, Number(it.qty) || 0),
        0
      )
    );
    const ratio = ret.grandTotal > 0 ? Math.min(1, paidRef / ret.grandTotal) : 0;
    const preTax = Math.max(0, round2((Number(ret.grandTotal) || 0) - (Number(ret.taxAmount) || 0)));
    const adjCost = round2(retCost * ratio);
    const adjPreTax = round2(preTax * ratio);
    const adjProfit = round2(adjPreTax - adjCost);
    totalCost -= adjCost;
    totalPreTax -= adjPreTax;
    totalProfit -= adjProfit;

    const bucket = ensureDayBucket(ret.date);
    bucket.sales = round2(bucket.sales - paidRef);
    if (cashRef > 0) bucket.cash = round2(bucket.cash - cashRef);
    if (bankRef > 0) bucket.bank = round2(bucket.bank - bankRef);
    bucket.profit = round2(bucket.profit - adjProfit);
  }

  totalSales = round2(totalSales);
  totalCost = round2(totalCost);
  totalProfit = round2(totalProfit);
  const marginPct = totalPreTax > 0 ? Math.round(((totalProfit / totalPreTax) * 100 + Number.EPSILON) * 10) / 10 : 0;
  const realizedBillCount =
    activeSales.filter((s) => alloc.getSaleInitialRealization(s).initialReceived > 0.009).length +
    periodKhataPayments.length;
  const avgProfitPerBill = realizedBillCount > 0 ? round2(totalProfit / realizedBillCount) : 0;

  return {
    activeSales,
    voidedCount,
    grossSubtotal: round2(grossSubtotal),
    totalDiscounts: round2(totalDiscounts),
    totalRoundOff: round2(totalRoundOff),
    totalSales,
    totalCost,
    totalProfit,
    marginPct,
    avgProfitPerBill,
    cashSales: round2(cashSales),
    cardSales: round2(cardSales),
    walletSales: round2(walletSales),
    bankSales: round2(bankSales),
    totalCashReceived: round2(totalCashReceived),
    totalBankReceived: round2(totalBankReceived),
    udhaarBilled: round2(udhaarBilled),
    udhaarRecvAtSale: round2(udhaarRecvAtSale),
    udhaarPending: round2(udhaarPending),
    udhaarExcluded: round2(udhaarExcluded),
    khataRecoveries: round2(khataRecoveries),
    periodKhataPayments,
    dayByDay: Array.from(dayMap.values()).sort((a, b) => b.sortTime - a.sortTime),
  };
}

export function generateNextInvoiceId(sales: Sale[], now: Date = new Date()): string {
  const year = now.getFullYear();
  let maxNum = 1000;
  for (const s of sales) {
    const match = String(s.id || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `INV-${year}-${maxNum + 1}`;
}

const MIN_VALID_MEDICINE_EPOCH_MS = 1_500_000_000_000; // ~2017
const MAX_VALID_MEDICINE_EPOCH_MS = 4_102_444_800_000; // ~2100

function isValidMedicineEpochMs(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= MIN_VALID_MEDICINE_EPOCH_MS &&
    value <= MAX_VALID_MEDICINE_EPOCH_MS
  );
}

export function extractMedicineTimestamps(m: {
  id?: unknown;
  createdAt?: unknown;
  createdAtMs?: unknown;
}): { createdTs: number; idTs: number } {
  const rawId = String(m.id || '');
  const idMatch = rawId.match(/^MED-(\d{13})(?:\D|$)/i) || rawId.match(/(\d{13})/);
  const parsedIdTs = idMatch ? parseInt(idMatch[1], 10) : 0;
  const idTs = isValidMedicineEpochMs(parsedIdTs) ? parsedIdTs : 0;

  let createdTs = 0;
  const rawCreatedMs = Number(m.createdAtMs);
  if (isValidMedicineEpochMs(rawCreatedMs)) {
    createdTs = rawCreatedMs;
  }

  const rawCreated = m.createdAt;
  if (typeof rawCreated === 'number' && isValidMedicineEpochMs(rawCreated)) {
    createdTs = Math.max(createdTs, rawCreated);
  } else if (typeof rawCreated === 'string' && rawCreated.trim()) {
    const parsedNum = Number(rawCreated);
    if (isValidMedicineEpochMs(parsedNum)) {
      createdTs = Math.max(createdTs, parsedNum);
    } else {
      const parsedDate = Date.parse(rawCreated);
      if (isValidMedicineEpochMs(parsedDate)) {
        createdTs = Math.max(createdTs, parsedDate);
      }
    }
  } else if (rawCreated && typeof rawCreated === 'object') {
    const obj = rawCreated as {
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
      _seconds?: number;
    };
    let candidate = 0;
    if (typeof obj.toMillis === 'function') {
      candidate = obj.toMillis();
    } else if (typeof obj.seconds === 'number') {
      candidate = obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    } else if (typeof obj._seconds === 'number') {
      candidate = obj._seconds * 1000;
    }
    if (isValidMedicineEpochMs(candidate)) {
      createdTs = Math.max(createdTs, candidate);
    }
  }

  return {
    createdTs,
    idTs,
  };
}

/**
 * Computes a monotonically increasing timestamp strictly greater (+5000ms) than
 * every existing medicine in the store AND the current local clock so a newly added
 * or restocked medicine always appears at the very top of the list (index 0),
 * even if the local device clock is behind Firestore's serverTimestamp() or an earlier device clock.
 */
export function getNextTopMedicineTimestamp(
  existingMedicines: ReadonlyArray<{ id?: unknown; createdAt?: unknown; createdAtMs?: unknown }>,
  nowMs: number = Date.now()
): number {
  let maxExistingTs = 0;
  for (const m of existingMedicines) {
    const ts = extractMedicineTimestamps(m);
    if (ts.createdTs > maxExistingTs) maxExistingTs = ts.createdTs;
    if (ts.idTs > maxExistingTs) maxExistingTs = ts.idTs;
  }
  const safeNow = isValidMedicineEpochMs(nowMs) ? nowMs : Date.now();
  return Math.max(safeNow, maxExistingTs > 0 ? maxExistingTs + 5000 : safeNow);
}

export function sortMedicinesNewestFirst<
  T extends { id?: unknown; createdAt?: unknown; createdAtMs?: unknown }
>(
  meds: T[]
): T[] {
  return meds
    .map((item, index) => {
      const ts = extractMedicineTimestamps(item);
      return {
        item,
        index,
        ts,
        effectiveTs: Math.max(ts.createdTs, ts.idTs),
      };
    })
    .sort((a, b) => {
      // Compare effective creation/bump timestamp (highest of createdAt and MED-<epoch> ID).
      // If they differ by more than 2 seconds (not the same batch write), newest wins.
      if (
        a.effectiveTs > 0 &&
        b.effectiveTs > 0 &&
        Math.abs(b.effectiveTs - a.effectiveTs) > 2000
      ) {
        return b.effectiveTs - a.effectiveTs;
      }
      // Next, if either has a valid epoch timestamp embedded in its MED-<timestamp> ID, newer ID wins
      if (a.ts.idTs !== b.ts.idTs) {
        return b.ts.idTs - a.ts.idTs;
      }
      // Next, if one has an explicit effectiveTs/createdTs and the other doesn't, the one with timestamp wins
      if (a.effectiveTs !== b.effectiveTs) {
        return b.effectiveTs - a.effectiveTs;
      }
      if (a.ts.createdTs !== b.ts.createdTs) {
        return b.ts.createdTs - a.ts.createdTs;
      }
      // Otherwise preserve original relative order
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export const MEDICINE_SORT_STORAGE_KEY = 'medi_solution_med_sort_order_v1';

export function readSavedMedicineSortOrder(): MedicineSortOrder {
  try {
    if (typeof localStorage === 'undefined') return 'newest';
    const raw = localStorage.getItem(MEDICINE_SORT_STORAGE_KEY);
    if (raw === 'newest' || raw === 'oldest' || raw === 'az' || raw === 'za') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'newest';
}

export function writeSavedMedicineSortOrder(order: MedicineSortOrder): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MEDICINE_SORT_STORAGE_KEY, order);
  } catch {
    // ignore storage errors
  }
}

export function sortMedicines<
  T extends { id?: unknown; name?: unknown; createdAt?: unknown; createdAtMs?: unknown }
>(
  meds: T[],
  order: MedicineSortOrder = 'newest'
): T[] {
  const newestOrdered = sortMedicinesNewestFirst(meds);
  if (order === 'newest') {
    return newestOrdered;
  }
  if (order === 'oldest') {
    return [...newestOrdered].reverse();
  }
  return [...newestOrdered].sort((a, b) => {
    const aName = String(a.name || '').trim();
    const bName = String(b.name || '').trim();
    const cmp = aName.localeCompare(bName, undefined, {
      sensitivity: 'base',
      numeric: true,
    });
    if (cmp !== 0) {
      return order === 'az' ? cmp : -cmp;
    }
    return 0;
  });
}

export function parseManualQtyDraft(
  rawInput: string,
  maxStock: number
): { draft: string; numericQty: number | null } {
  const cleaned = rawInput.replace(/[^\d.]/g, '');
  if (cleaned === '' || cleaned === '.') {
    return { draft: cleaned, numericQty: null };
  }
  const parsed = parseFloat(cleaned);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return { draft: cleaned, numericQty: null };
  }
  const effectiveMax = maxStock > 0 ? maxStock : 99999;
  const clamped = Math.max(0.01, Math.min(effectiveMax, roundQty(parsed)));
  return {
    draft: parsed > effectiveMax ? String(clamped) : cleaned,
    numericQty: clamped,
  };
}

export function stepCartQty(currentQty: number, delta: number, maxStock: number): number {
  const effectiveMax = maxStock > 0 ? maxStock : 99999;
  const base = Number.isFinite(currentQty) && currentQty > 0 ? currentQty : 1;
  if (delta < 0 && base < 1) {
    return Math.max(0.01, Math.min(effectiveMax, roundQty(base + delta * 0.1)));
  }
  const next = roundQty(base + delta);
  if (delta < 0) {
    return Math.max(Math.min(1, effectiveMax), Math.min(effectiveMax, next));
  }
  return Math.max(0.01, Math.min(effectiveMax, next));
}

export function computeLineDiscountAmount(price: number, qty: number, discPct: number): number {
  const lineGross = Math.max(0, (Number(price) || 0) * (Number(qty) || 0));
  if (lineGross <= 0) return 0;
  const clampedPct = Math.min(100, Math.max(0, Number(discPct) || 0));
  return round2(lineGross * (clampedPct / 100));
}

export function computeDiscPctFromAmount(price: number, qty: number, discAmount: number): number {
  const lineGross = Math.max(0, (Number(price) || 0) * (Number(qty) || 0));
  if (lineGross <= 0) return 0;
  const clampedAmt = Math.min(lineGross, Math.max(0, Number(discAmount) || 0));
  const rawPct = (clampedAmt / lineGross) * 100;
  return Math.min(100, Math.max(0, Math.round((rawPct + Number.EPSILON) * 10000) / 10000));
}

export function normalizePosState(raw: unknown): PosStateData {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const earlyStoreObj =
    (input.store && typeof input.store === 'object' ? (input.store as Record<string, unknown>) : null) ||
    (input.storeDetails && typeof input.storeDetails === 'object' ? (input.storeDetails as Record<string, unknown>) : null) ||
    (input.storeSettings && typeof input.storeSettings === 'object' ? (input.storeSettings as Record<string, unknown>) : null) ||
    {};
  const resolvedBizType = resolveBusinessType(earlyStoreObj);
  const activeProfile = getBusinessProfile(resolvedBizType);
  const medsRaw = Array.isArray(input.medicines) ? input.medicines : [];
  const salesRaw = Array.isArray(input.sales) ? input.sales : [];
  const khataRaw = Array.isArray(input.khataPayments) ? input.khataPayments : [];
  const heldRaw = Array.isArray(input.heldBills) ? input.heldBills : [];
  const catsRaw = Array.isArray(input.categories) ? input.categories : [];
  const shiftHistRaw = Array.isArray(input.shiftHistory) ? input.shiftHistory : [];

  const cleanStringMap = (v: unknown): Record<string, string> | undefined => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const entries = Object.entries(v as Record<string, unknown>)
      .map(([k, val]) => [String(k).trim(), String(val ?? '').trim()] as const)
      .filter(([k, val]) => Boolean(k && val))
      .slice(0, 10);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  };

  const parsedMedicines: Medicine[] = medsRaw
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m) => {
      const id = String(m.id || `MED-${Date.now()}`);
      const ts = extractMedicineTimestamps({
        id,
        createdAt: m.createdAt,
        createdAtMs: m.createdAtMs,
      });
      const resolvedCreatedAt = Math.max(ts.createdTs, ts.idTs) || undefined;
      const cleanBarcode = normalizeBarcodeValue(m.barcode);
      const itemType = m.itemType === 'service' ? 'service' : 'product';
      const wholesalePrice = round2(Number(m.wholesalePrice) || 0);
      const taxRate = Math.max(0, round2(Number(m.taxRate) || 0));
      const mrp = round2(Number(m.mrp) || 0);
      const customFields = cleanStringMap(m.customFields);
      return {
        id,
        name: String(m.name || 'Unnamed Item'),
        generic: String(m.generic || ''),
        category: String(m.category || 'Other'),
        pack: String(m.pack || '1'),
        batch: String(m.batch || ''),
        expiry: String(m.expiry || ''),
        cost: Math.max(0, round2(Number(m.cost) || 0)),
        price: Math.max(0.01, round2(Number(m.price) || 0.01)),
        stock: itemType === 'service' ? 0 : Math.max(0, roundQty(Number(m.stock) || 0)),
        lowThreshold: Math.max(1, Math.round(Number(m.lowThreshold) || 10)),
        rx: Boolean(m.rx),
        ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
        ...(resolvedCreatedAt ? { createdAt: resolvedCreatedAt } : {}),
        ...(m.itemType === 'service' ? { itemType: 'service' as const } : {}),
        ...(wholesalePrice > 0 ? { wholesalePrice } : {}),
        ...(taxRate > 0 ? { taxRate } : {}),
        ...(typeof m.hsnCode === 'string' && m.hsnCode.trim() ? { hsnCode: m.hsnCode.trim() } : {}),
        ...(typeof m.mfgDate === 'string' && m.mfgDate.trim() ? { mfgDate: m.mfgDate.trim() } : {}),
        ...(mrp > 0 ? { mrp } : {}),
        ...(typeof m.sizeVariant === 'string' && m.sizeVariant.trim() ? { sizeVariant: m.sizeVariant.trim() } : {}),
        ...(typeof m.serialNumber === 'string' && m.serialNumber.trim() ? { serialNumber: m.serialNumber.trim() } : {}),
        ...(typeof m.bulkUnitName === 'string' && m.bulkUnitName.trim() ? { bulkUnitName: m.bulkUnitName.trim() } : {}),
        ...(typeof m.unitsPerBulk === 'number' && Number.isFinite(m.unitsPerBulk) && m.unitsPerBulk > 1
          ? { unitsPerBulk: Math.round(m.unitsPerBulk * 100) / 100 }
          : {}),
        ...(Number(m.unitsPerStrip) >= 1 && Number(m.stripsPerBox) >= 1 && Number(m.unitsPerStrip) * Number(m.stripsPerBox) > 1
          ? {
              unitsPerStrip: roundQty(Number(m.unitsPerStrip)),
              stripsPerBox: roundQty(Number(m.stripsPerBox)),
              ...(Number(m.boxPurchasePrice) > 0 ? { boxPurchasePrice: round2(Number(m.boxPurchasePrice)) } : {}),
              ...(Number(m.boxRetailPrice) > 0 ? { boxRetailPrice: round2(Number(m.boxRetailPrice)) } : {}),
              ...(Number(m.stripPurchasePrice) > 0 ? { stripPurchasePrice: round2(Number(m.stripPurchasePrice)) } : {}),
              ...(Number(m.stripRetailPrice) > 0 ? { stripRetailPrice: round2(Number(m.stripRetailPrice)) } : {}),
            }
          : {}),
        ...(customFields ? { customFields } : {}),
      };
    });

  const medicines: Medicine[] = sortMedicinesNewestFirst(parsedMedicines);

  const sales: Sale[] = salesRaw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => {
      const itemsRaw = Array.isArray(s.items) ? s.items : [];
      const items = itemsRaw
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          medId: String(it.medId || ''),
          name: String(it.name || ''),
          batch: String(it.batch || ''),
          cost: round2(Number(it.cost) || 0),
          price: round2(Number(it.price) || 0),
          qty: roundQty(Number(it.qty) || 0),
          discPct: round2(Number(it.discPct) || 0),
          rx: Boolean(it.rx),
          ...(it.itemType === 'service' ? { itemType: 'service' as const } : {}),
          ...(typeof it.taxRate === 'number' && Number.isFinite(it.taxRate) ? { taxRate: round2(it.taxRate) } : {}),
          ...(typeof it.hsnCode === 'string' && it.hsnCode.trim() ? { hsnCode: it.hsnCode.trim() } : {}),
          ...(typeof it.bonusQty === 'number' && Number.isFinite(it.bonusQty) && it.bonusQty > 0
            ? { bonusQty: roundQty(it.bonusQty) }
            : {}),
          ...(it.priceTier === 'wholesale' || it.priceTier === 'retail'
            ? { priceTier: it.priceTier as PriceTier }
            : {}),
          ...(it.sellingUnit === 'box' || it.sellingUnit === 'strip' || it.sellingUnit === 'loose'
            ? { sellingUnit: it.sellingUnit as 'box' | 'strip' | 'loose' }
            : {}),
          ...(typeof it.unitMultiplier === 'number' && Number.isFinite(it.unitMultiplier) && it.unitMultiplier > 0
            ? { unitMultiplier: roundQty(it.unitMultiplier) }
            : {}),
          ...(typeof it.unitsPerStrip === 'number' && Number.isFinite(it.unitsPerStrip) && it.unitsPerStrip >= 1
            ? { unitsPerStrip: roundQty(it.unitsPerStrip) }
            : {}),
          ...(typeof it.stripsPerBox === 'number' && Number.isFinite(it.stripsPerBox) && it.stripsPerBox >= 1
            ? { stripsPerBox: roundQty(it.stripsPerBox) }
            : {}),
        }));
      const pickSaleStr = (...vals: unknown[]): string => {
        for (const v of vals) {
          if (typeof v === 'string' && v.trim()) return v.trim();
          if (typeof v === 'number' && Number.isFinite(v)) return String(v);
        }
        return '';
      };
      const resolvedSaleId = String(s.id || `INV-${Date.now()}`);
      const resolvedPaymentMethod = (['Cash', 'Card', 'Wallet', 'Bank', 'Udhaar'].includes(
        String(s.paymentMethod)
      )
        ? s.paymentMethod
        : 'Cash') as Sale['paymentMethod'];
      const resolvedPending = round2(Number(s.pendingBalance) || 0);
      const rawCustomerName = pickSaleStr(
        s.customerName,
        s.customer,
        s.patientName,
        s.patient,
        s.clientName,
        s.khataName,
        s.buyerName,
        s.accountName
      );
      const fallbackName =
        resolvedPaymentMethod === 'Udhaar' || resolvedPending > 0.009
          ? `Walk-in Udhaar (${resolvedSaleId})`
          : 'Walk-in Customer';
      const resolvedCustomerName =
        rawCustomerName &&
        !(
          (resolvedPaymentMethod === 'Udhaar' || resolvedPending > 0.009) &&
          rawCustomerName.toLowerCase() === 'walk-in customer'
        )
          ? rawCustomerName
          : fallbackName;
      const resolvedCustomerPhone = pickSaleStr(
        s.customerPhone,
        s.phone,
        s.mobile,
        s.patientPhone,
        s.contact
      );
      return {
        id: resolvedSaleId,
        date: String(s.date || new Date().toISOString()),
        shiftId: String(s.shiftId || 'SH-DEFAULT'),
        pharmacist: String(s.pharmacist || ''),
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        doctorName: String(s.doctorName || ''),
        items,
        subtotal: round2(Number(s.subtotal) || 0),
        totalDiscount: round2(Number(s.totalDiscount) || 0),
        serviceFee: Math.max(0, round2(Number(s.serviceFee) || 0)),
        serviceFeeNote: resolveServiceFeeNoteForBusiness(
          typeof s.serviceFeeNote === 'string' ? s.serviceFeeNote : '',
          resolvedBizType
        ),
        deliveryFee: Math.max(0, round2(Number(s.deliveryFee) || 0)),
        gstRate: round2(Number(s.gstRate) || 0),
        gstAmount: round2(Number(s.gstAmount) || 0),
        roundOff: round2(Number(s.roundOff) || 0),
        roundOffMode: (s.roundOffMode as RoundOffMode) || 'exact',
        grandTotal: round2(Number(s.grandTotal) || 0),
        totalCost: round2(Number(s.totalCost) || 0),
        netProfit: round2(Number(s.netProfit) || 0),
        paymentMethod: resolvedPaymentMethod,
        ...(typeof s.bankAccountId === 'string' && s.bankAccountId.trim()
          ? { bankAccountId: s.bankAccountId.trim() }
          : {}),
        ...(typeof s.bankAccountName === 'string' && s.bankAccountName.trim()
          ? { bankAccountName: s.bankAccountName.trim() }
          : {}),
        amountPaid: round2(Number(s.amountPaid) || 0),
        pendingBalance: resolvedPending,
        changeDue: round2(Number(s.changeDue) || 0),
        status: (['Paid', 'Partial', 'Unpaid', 'Voided'].includes(String(s.status))
          ? s.status
          : 'Paid') as Sale['status'],
        ...(typeof s.statusUpdatedAt === 'number' && Number.isFinite(s.statusUpdatedAt) && s.statusUpdatedAt > 0
          ? { statusUpdatedAt: s.statusUpdatedAt }
          : {}),
        ...(s.voidMeta && typeof s.voidMeta === 'object' && !Array.isArray(s.voidMeta)
          ? {
              voidMeta: {
                voidedAt: String((s.voidMeta as Record<string, unknown>).voidedAt || s.date || new Date().toISOString()),
                previousStatus: (['Paid', 'Partial', 'Unpaid'].includes(
                  String((s.voidMeta as Record<string, unknown>).previousStatus)
                )
                  ? (s.voidMeta as Record<string, unknown>).previousStatus
                  : 'Paid') as 'Paid' | 'Partial' | 'Unpaid',
                previousPendingBalance: Math.max(
                  0,
                  round2(Number((s.voidMeta as Record<string, unknown>).previousPendingBalance) || 0)
                ),
              },
            }
          : {}),
        ...(s.invoiceType === 'gst' || s.invoiceType === 'non_gst' ? { invoiceType: s.invoiceType } : {}),
        ...(typeof s.ewayBillNo === 'string' && s.ewayBillNo.trim() ? { ewayBillNo: s.ewayBillNo.trim() } : {}),
        ...(typeof s.irnNo === 'string' && s.irnNo.trim() ? { irnNo: s.irnNo.trim() } : {}),
        ...(typeof s.vehicleNo === 'string' && s.vehicleNo.trim() ? { vehicleNo: s.vehicleNo.trim() } : {}),
        ...(typeof s.transporterName === 'string' && s.transporterName.trim() ? { transporterName: s.transporterName.trim() } : {}),
        ...(typeof s.placeOfSupply === 'string' && s.placeOfSupply.trim() ? { placeOfSupply: s.placeOfSupply.trim() } : {}),
        ...(typeof s.sourceDocId === 'string' && s.sourceDocId.trim() ? { sourceDocId: s.sourceDocId.trim() } : {}),
        ...(typeof s.notes === 'string' && s.notes.trim() ? { notes: s.notes.trim() } : {}),
        ...(s.priceTier === 'wholesale' || s.priceTier === 'retail' ? { priceTier: s.priceTier } : {}),
        ...(s.saleChannel === 'b2b' || s.saleChannel === 'b2c' ? { saleChannel: s.saleChannel as SaleChannel } : {}),
        ...(typeof s.routeArea === 'string' && s.routeArea.trim() ? { routeArea: s.routeArea.trim() } : {}),
        ...(typeof s.salesmanName === 'string' && s.salesmanName.trim() ? { salesmanName: s.salesmanName.trim() } : {}),
        ...(typeof s.changeLeftToGive === 'number' && Number.isFinite(s.changeLeftToGive) && s.changeLeftToGive > 0
          ? { changeLeftToGive: round2(s.changeLeftToGive) }
          : {}),
        ...(typeof s.changeReturnedTotal === 'number' && Number.isFinite(s.changeReturnedTotal) && s.changeReturnedTotal > 0
          ? { changeReturnedTotal: round2(s.changeReturnedTotal) }
          : {}),
        ...(typeof s.returnedAmount === 'number' && Number.isFinite(s.returnedAmount) && s.returnedAmount > 0
          ? { returnedAmount: round2(s.returnedAmount) }
          : {}),
        ...(typeof s.khataReturnCredit === 'number' && Number.isFinite(s.khataReturnCredit) && s.khataReturnCredit > 0
          ? { khataReturnCredit: round2(s.khataReturnCredit) }
          : {}),
        ...(Array.isArray(s.paymentLog)
          ? {
              paymentLog: s.paymentLog
                .filter((pl): pl is Record<string, unknown> => Boolean(pl && typeof pl === 'object'))
                .map((pl) => ({
                  id: String(pl.id || `PL-${Date.now()}`),
                  date: String(pl.date || s.date || new Date().toISOString()),
                  type: (pl.type === 'gave' ? 'gave' : 'got') as 'got' | 'gave',
                  amount: Math.max(0, round2(Number(pl.amount) || 0)),
                  ...(typeof pl.method === 'string' && pl.method.trim() ? { method: pl.method.trim() } : {}),
                  ...(typeof pl.bankAccountId === 'string' && pl.bankAccountId.trim()
                    ? { bankAccountId: pl.bankAccountId.trim() }
                    : {}),
                  ...(typeof pl.bankAccountName === 'string' && pl.bankAccountName.trim()
                    ? { bankAccountName: pl.bankAccountName.trim() }
                    : {}),
                  ...(typeof pl.note === 'string' && pl.note.trim() ? { note: pl.note.trim() } : {}),
                })),
            }
          : {}),
      };
    });

  const khataPayments: KhataPayment[] = khataRaw
    .filter((k): k is Record<string, unknown> => Boolean(k && typeof k === 'object'))
    .map((k) => {
      const rawName = String(
        k.customerName || k.customer || k.patientName || k.name || k.customerKey || ''
      ).trim();
      const rawKey = String(k.customerKey || rawName || '').trim().toLowerCase();
      return {
        id: String(k.id || `KP-${Date.now()}`),
        date: String(k.date || new Date().toISOString()),
        shiftId: String(k.shiftId || 'SH-DEFAULT'),
        customerKey: rawKey,
        customerName: rawName || rawKey,
        amount: round2(Number(k.amount) || 0),
        method: (['Cash', 'Card', 'Wallet', 'Bank'].includes(String(k.method)) ? k.method : 'Cash') as KhataPayment['method'],
        ...(typeof k.bankAccountId === 'string' && k.bankAccountId.trim()
          ? { bankAccountId: k.bankAccountId.trim() }
          : {}),
        ...(typeof k.bankAccountName === 'string' && k.bankAccountName.trim()
          ? { bankAccountName: k.bankAccountName.trim() }
          : {}),
        note: String(k.note || ''),
      };
    });

  const storeCandidate =
    (input.store && typeof input.store === 'object' ? input.store : null) ||
    (input.storeDetails && typeof input.storeDetails === 'object' ? input.storeDetails : null) ||
    (input.storeSettings && typeof input.storeSettings === 'object' ? input.storeSettings : null) ||
    (input.storeInfo && typeof input.storeInfo === 'object' ? input.storeInfo : null) ||
    (input.settings && typeof input.settings === 'object' ? input.settings : null) ||
    (input.shop && typeof input.shop === 'object' ? input.shop : null) ||
    {};
  const storeInput = storeCandidate as Record<string, unknown>;
  const defStore = getDefaultStore();
  const pickStr = (...vals: unknown[]): string | null => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    }
    return null;
  };
  const store: StoreSettings = {
    name:
      pickStr(
        storeInput.name,
        storeInput.storeName,
        storeInput.shopName,
        storeInput.title,
        input.storeName,
        input.shopName
      ) || defStore.name,
    tagline:
      typeof storeInput.tagline === 'string'
        ? storeInput.tagline
        : pickStr(storeInput.subTitle, storeInput.subtitle, storeInput.slogan, input.tagline) ??
          defStore.tagline,
    address:
      typeof storeInput.address === 'string'
        ? storeInput.address
        : pickStr(
            storeInput.shopAddress,
            storeInput.storeAddress,
            storeInput.location,
            input.address,
            input.storeAddress
          ) ?? defStore.address,
    phone:
      typeof storeInput.phone === 'string'
        ? storeInput.phone
        : pickStr(
            storeInput.phoneNumber,
            storeInput.contact,
            storeInput.mobile,
            storeInput.tel,
            input.phone,
            input.storePhone
          ) ?? defStore.phone,
    ...(typeof storeInput.website === 'string' && storeInput.website.trim()
      ? { website: storeInput.website.trim().slice(0, 160) }
      : typeof input.website === 'string' && input.website.trim()
      ? { website: input.website.trim().slice(0, 160) }
      : {}),
    ...(typeof storeInput.email === 'string' && storeInput.email.trim()
      ? { email: storeInput.email.trim().slice(0, 160) }
      : typeof input.email === 'string' && input.email.trim()
      ? { email: input.email.trim().slice(0, 160) }
      : {}),
    ...(sanitizePaymentQrImageUrl(storeInput.logoImageUrl)
      ? { logoImageUrl: sanitizePaymentQrImageUrl(storeInput.logoImageUrl) }
      : {}),
    license:
      typeof storeInput.license === 'string'
        ? storeInput.license
        : pickStr(
            storeInput.drugLicense,
            storeInput.licenseNo,
            storeInput.licenseNumber,
            storeInput.dlNo,
            input.license,
            input.drugLicense
          ) ?? defStore.license,
    ntn:
      typeof storeInput.ntn === 'string'
        ? storeInput.ntn
        : pickStr(storeInput.ntnNo, storeInput.ntnNumber, storeInput.taxId, input.ntn) ??
          defStore.ntn,
    footer:
      typeof storeInput.footer === 'string'
        ? storeInput.footer
        : pickStr(
            storeInput.receiptFooter,
            storeInput.footerPolicy,
            storeInput.policy,
            input.footer
          ) ?? defStore.footer,
    ...((['pharmacy', 'retail_shop', 'distributor'] as const).includes(
      storeInput.businessType as BusinessType
    )
      ? { businessType: storeInput.businessType as BusinessType }
      : {}),
  };

  const categories =
    catsRaw.length > 0
      ? Array.from(new Set(catsRaw.map((c) => String(c).trim()).filter(Boolean)))
      : [...activeProfile.defaultCategories];

  const shiftInput = (input.shift && typeof input.shift === 'object' ? input.shift : {}) as Record<string, unknown>;
  const defShift = getDefaultShift();
  const shift: ShiftInfo = {
    id: String(shiftInput.id || defShift.id),
    pharmacist: resolveStaffDisplayForBusiness(
      typeof shiftInput.pharmacist === 'string' ? shiftInput.pharmacist : '',
      resolvedBizType
    ),
    shiftName: String(shiftInput.shiftName || defShift.shiftName),
    openingFloat: Math.max(0, round2(Number(shiftInput.openingFloat) || 0)),
    startedAt: String(shiftInput.startedAt || defShift.startedAt),
  };

  const shiftHistory: ShiftHistoryEntry[] = shiftHistRaw
    .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
    .map((h) => ({
      id: String(h.id || ''),
      pharmacist: String(h.pharmacist || ''),
      shiftName: String(h.shiftName || ''),
      openingFloat: round2(Number(h.openingFloat) || 0),
      startedAt: String(h.startedAt || ''),
      closedAt: String(h.closedAt || ''),
      expectedDrawer: round2(Number(h.expectedDrawer) || 0),
      totalSales: round2(Number(h.totalSales) || 0),
    }));

  const heldBills = heldRaw
    .filter((hb): hb is Record<string, unknown> => Boolean(hb && typeof hb === 'object'))
    .map((hb) => ({
      id: String(hb.id || `HOLD-${Date.now()}`),
      heldAt: String(hb.heldAt || new Date().toISOString()),
      customerName: String(hb.customerName || 'Walk-in'),
      customerPhone: String(hb.customerPhone || ''),
      doctorName: String(hb.doctorName || ''),
      items: Array.isArray(hb.items) ? (hb.items as CartItem[]) : [],
      overallDiscValue: round2(Number(hb.overallDiscValue) || 0),
      overallDiscType: (hb.overallDiscType === 'pct' ? 'pct' : 'rs') as 'rs' | 'pct',
      serviceFee: Math.max(0, round2(Number(hb.serviceFee) || 0)),
      serviceFeeNote: resolveServiceFeeNoteForBusiness(
        typeof hb.serviceFeeNote === 'string' ? hb.serviceFeeNote : '',
        resolvedBizType
      ),
      deliveryFee: Math.max(0, round2(Number(hb.deliveryFee) || 0)),
      gstRate: round2(Number(hb.gstRate) || 0),
      roundOffMode: (['exact', 'round5', 'round10', 'keep'].includes(String(hb.roundOffMode))
        ? hb.roundOffMode
        : 'exact') as RoundOffMode,
    }));

  const khataPartiesRaw = Array.isArray(input.khataParties) ? input.khataParties : [];
  const khataEntriesRaw = Array.isArray(input.khataEntries) ? input.khataEntries : [];
  const cashbookRaw = Array.isArray(input.cashbookEntries) ? input.cashbookEntries : [];

  const khataParties: KhataParty[] = khataPartiesRaw
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p) => {
      const pType: KhataPartyType = p.partyType === 'supplier' ? 'supplier' : 'customer';
      const displayName = String(p.displayName || p.name || '').trim() || 'Party';
      const customFields = cleanStringMap(p.customFields);
      const openingBalance = round2(Number(p.openingBalance) || 0);
      return {
        id: String(p.id || `PARTY-${Date.now()}`),
        key: resolveKhataPartyKey(String(p.key || displayName), pType),
        displayName,
        phone: String(p.phone || '').trim(),
        partyType: pType,
        ...(typeof p.dueDate === 'string' && p.dueDate.trim() ? { dueDate: p.dueDate.trim() } : {}),
        ...(typeof p.address === 'string' && p.address.trim() ? { address: p.address.trim() } : {}),
        ...(typeof p.notes === 'string' && p.notes.trim() ? { notes: p.notes.trim() } : {}),
        ...(typeof p.taxId === 'string' && p.taxId.trim() ? { taxId: p.taxId.trim() } : {}),
        ...(typeof p.partyGroup === 'string' && p.partyGroup.trim() ? { partyGroup: p.partyGroup.trim() } : {}),
        ...(typeof p.routeArea === 'string' && p.routeArea.trim() ? { routeArea: p.routeArea.trim() } : {}),
        ...(typeof p.salesmanName === 'string' && p.salesmanName.trim()
          ? { salesmanName: p.salesmanName.trim() }
          : {}),
        ...(typeof p.creditLimit === 'number' && Number.isFinite(p.creditLimit) && p.creditLimit > 0
          ? { creditLimit: round2(p.creditLimit) }
          : {}),
        ...(p.defaultPriceTier === 'wholesale' || p.defaultPriceTier === 'retail'
          ? { defaultPriceTier: p.defaultPriceTier }
          : {}),
        ...(openingBalance > 0
          ? { openingBalance, openingType: (p.openingType === 'got' ? 'got' : 'gave') as 'gave' | 'got' }
          : {}),
        ...(customFields ? { customFields } : {}),
        ...(typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt)
          ? { updatedAt: p.updatedAt }
          : typeof p.updatedAtMs === 'number' && Number.isFinite(p.updatedAtMs)
          ? { updatedAt: p.updatedAtMs }
          : {}),
      };
    });

  const khataEntries: KhataEntry[] = khataEntriesRaw
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
    .map((e) => {
      const pType: KhataPartyType = e.partyType === 'supplier' ? 'supplier' : 'customer';
      const partyName = String(e.partyName || e.customerName || '').trim() || 'Party';
      const validMethods: KhataEntryMethod[] = ['Cash', 'Card', 'Wallet', 'Bank', 'Adjustment'];
      const method = validMethods.includes(String(e.method) as KhataEntryMethod)
        ? (e.method as KhataEntryMethod)
        : 'Cash';
      return {
        id: String(e.id || `KE-${Date.now()}`),
        date: String(e.date || new Date().toISOString()),
        shiftId: String(e.shiftId || 'SH-DEFAULT'),
        partyKey: resolveKhataPartyKey(String(e.partyKey || partyName), pType),
        partyName,
        partyType: pType,
        entryType: e.entryType === 'got' ? 'got' : 'gave',
        amount: Math.max(0, round2(Number(e.amount) || 0)),
        method,
        ...(typeof e.bankAccountId === 'string' && e.bankAccountId.trim()
          ? { bankAccountId: e.bankAccountId.trim() }
          : {}),
        ...(typeof e.bankAccountName === 'string' && e.bankAccountName.trim()
          ? { bankAccountName: e.bankAccountName.trim() }
          : {}),
        note: String(e.note || ''),
        ...(typeof e.dueDate === 'string' && e.dueDate.trim() ? { dueDate: e.dueDate.trim() } : {}),
        ...(Array.isArray(e.linkedSaleReturns)
          ? {
              linkedSaleReturns: e.linkedSaleReturns
                .filter((lr): lr is Record<string, unknown> => Boolean(lr && typeof lr === 'object'))
                .map((lr) => ({
                  saleId: String(lr.saleId || ''),
                  amount: Math.max(0, round2(Number(lr.amount) || 0)),
                }))
                .filter((lr) => lr.saleId && lr.amount > 0),
            }
          : {}),
        ...(typeof e.linkedReturnDocId === 'string' && e.linkedReturnDocId.trim()
          ? { linkedReturnDocId: e.linkedReturnDocId.trim() }
          : {}),
      };
    });

  const cashbookEntries: CashbookEntry[] = cashbookRaw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => {
      const method = ['Cash', 'Bank', 'Wallet', 'Card'].includes(String(c.method))
        ? (c.method as CashbookEntry['method'])
        : 'Cash';
      return {
        id: String(c.id || `CB-${Date.now()}`),
        date: String(c.date || new Date().toISOString()),
        shiftId: String(c.shiftId || 'SH-DEFAULT'),
        entryType: c.entryType === 'out' ? 'out' : 'in',
        amount: Math.max(0, round2(Number(c.amount) || 0)),
        category: String(c.category || 'General'),
        method,
        ...(typeof c.bankAccountId === 'string' && c.bankAccountId.trim()
          ? { bankAccountId: c.bankAccountId.trim() }
          : {}),
        ...(typeof c.bankAccountName === 'string' && c.bankAccountName.trim()
          ? { bankAccountName: c.bankAccountName.trim() }
          : {}),
        note: String(c.note || ''),
        ...(typeof c.linkedReturnDocId === 'string' && c.linkedReturnDocId.trim()
          ? { linkedReturnDocId: c.linkedReturnDocId.trim() }
          : {}),
      };
    });

  const billingDocs: BillingDoc[] = (Array.isArray(input.billingDocs) ? input.billingDocs : [])
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .map((d) => {
      const docType = (
        ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_return'].includes(String(d.docType))
          ? d.docType
          : 'estimate'
      ) as BillingDoc['docType'];
      const status = (
        ['open', 'overdue', 'converted', 'dispatched', 'closed', 'returned'].includes(String(d.status))
          ? d.status
          : 'open'
      ) as BillingDoc['status'];
      const partyName = String(d.partyName || 'Walk-in Customer').trim() || 'Walk-in Customer';
      return {
        id: String(d.id || `BDOC-${Date.now()}`),
        docNumber: String(d.docNumber || 'EST-1001'),
        docType,
        date: String(d.date || new Date().toISOString()),
        dueDate: String(d.dueDate || ''),
        partyKey: resolveKhataPartyKey(String(d.partyKey || partyName), 'customer'),
        partyName,
        partyPhone: String(d.partyPhone || ''),
        items: (Array.isArray(d.items) ? d.items : [])
          .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
          .map((it) => ({
            medId: String(it.medId || ''),
            name: String(it.name || ''),
            batch: String(it.batch || ''),
            hsnCode: String(it.hsnCode || ''),
            cost: round2(Number(it.cost) || 0),
            price: round2(Number(it.price) || 0),
            qty: roundQty(Number(it.qty) || 0),
            discPct: round2(Number(it.discPct) || 0),
            taxRate: round2(Number(it.taxRate) || 0),
            ...(it.itemType === 'service' ? { itemType: 'service' as const } : {}),
            ...(it.sellingUnit === 'box' || it.sellingUnit === 'strip' || it.sellingUnit === 'loose'
              ? { sellingUnit: it.sellingUnit }
              : {}),
            ...(typeof it.unitMultiplier === 'number' && Number.isFinite(it.unitMultiplier) && it.unitMultiplier > 0
              ? { unitMultiplier: roundQty(it.unitMultiplier) }
              : {}),
            ...(typeof it.unitsPerStrip === 'number' && Number.isFinite(it.unitsPerStrip) && it.unitsPerStrip >= 1
              ? { unitsPerStrip: roundQty(it.unitsPerStrip) }
              : {}),
            ...(typeof it.stripsPerBox === 'number' && Number.isFinite(it.stripsPerBox) && it.stripsPerBox >= 1
              ? { stripsPerBox: roundQty(it.stripsPerBox) }
              : {}),
          })),
        subtotal: round2(Number(d.subtotal) || 0),
        discountAmount: round2(Number(d.discountAmount) || 0),
        taxAmount: round2(Number(d.taxAmount) || 0),
        grandTotal: round2(Number(d.grandTotal) || 0),
        status,
        invoiceType: d.invoiceType === 'non_gst' ? 'non_gst' : 'gst',
        ...(typeof d.convertedSaleId === 'string' && d.convertedSaleId.trim() ? { convertedSaleId: d.convertedSaleId.trim() } : {}),
        ...(typeof d.linkedSaleId === 'string' && d.linkedSaleId.trim() ? { linkedSaleId: d.linkedSaleId.trim() } : {}),
        stockAdjusted: Boolean(d.stockAdjusted),
        ...(d.refundMethod === 'khata' || d.refundMethod === 'cash' || d.refundMethod === 'bank'
          ? { refundMethod: d.refundMethod as SaleReturnRefundMethod }
          : {}),
        ...(typeof d.bankAccountId === 'string' && d.bankAccountId.trim() ? { bankAccountId: d.bankAccountId.trim() } : {}),
        ...(typeof d.bankAccountName === 'string' && d.bankAccountName.trim() ? { bankAccountName: d.bankAccountName.trim() } : {}),
        ...(typeof d.khataCreditedAmount === 'number' && Number.isFinite(d.khataCreditedAmount) && d.khataCreditedAmount > 0
          ? { khataCreditedAmount: round2(d.khataCreditedAmount) }
          : {}),
        ...(typeof d.cashRefundAmount === 'number' && Number.isFinite(d.cashRefundAmount) && d.cashRefundAmount > 0
          ? { cashRefundAmount: round2(d.cashRefundAmount) }
          : {}),
        ...(typeof d.bankRefundAmount === 'number' && Number.isFinite(d.bankRefundAmount) && d.bankRefundAmount > 0
          ? { bankRefundAmount: round2(d.bankRefundAmount) }
          : {}),
        ...(typeof d.restockItems === 'boolean' ? { restockItems: d.restockItems } : {}),
        ...(typeof d.returnReason === 'string' && d.returnReason.trim() ? { returnReason: d.returnReason.trim() } : {}),
        ...(d.sourceSaleLineQuantities && typeof d.sourceSaleLineQuantities === 'object' && !Array.isArray(d.sourceSaleLineQuantities)
          ? {
              sourceSaleLineQuantities: Object.fromEntries(
                Object.entries(d.sourceSaleLineQuantities as Record<string, unknown>)
                  .map(([k, v]) => [k, roundQty(Number(v) || 0)] as const)
                  .filter(([, v]) => v > 0)
              ),
            }
          : {}),
        ...(typeof d.ewayBillNo === 'string' && d.ewayBillNo.trim() ? { ewayBillNo: d.ewayBillNo.trim() } : {}),
        ...(typeof d.vehicleNo === 'string' && d.vehicleNo.trim() ? { vehicleNo: d.vehicleNo.trim() } : {}),
        notes: String(d.notes || ''),
      };
    });

  const purchaseDocs: PurchaseDoc[] = (Array.isArray(input.purchaseDocs) ? input.purchaseDocs : [])
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p) => {
      const docType = (
        ['purchase_bill', 'purchase_order', 'purchase_return', 'payment_out'].includes(String(p.docType))
          ? p.docType
          : 'purchase_bill'
      ) as PurchaseDoc['docType'];
      const status = (
        ['open', 'partial', 'paid', 'overdue', 'converted', 'closed'].includes(String(p.status))
          ? p.status
          : 'open'
      ) as PurchaseDoc['status'];
      const paymentMode = (
        ['Cash', 'Bank', 'Wallet', 'Credit'].includes(String(p.paymentMode))
          ? p.paymentMode
          : 'Cash'
      ) as PurchaseDoc['paymentMode'];
      const supplierName = String(p.supplierName || 'Supplier').trim() || 'Supplier';
      return {
        id: String(p.id || `PDOC-${Date.now()}`),
        docNumber: String(p.docNumber || 'PB-1001'),
        docType,
        date: String(p.date || new Date().toISOString()),
        dueDate: String(p.dueDate || ''),
        supplierKey: resolveKhataPartyKey(String(p.supplierKey || supplierName), 'supplier'),
        supplierName,
        supplierPhone: String(p.supplierPhone || ''),
        items: (Array.isArray(p.items) ? p.items : [])
          .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
          .map((it) => ({
            medId: String(it.medId || ''),
            name: String(it.name || ''),
            batch: String(it.batch || ''),
            expiry: String(it.expiry || ''),
            hsnCode: String(it.hsnCode || ''),
            cost: round2(Number(it.cost) || 0),
            price: round2(Number(it.price) || 0),
            qty: roundQty(Number(it.qty) || 0),
            taxRate: round2(Number(it.taxRate) || 0),
          })),
        subtotal: round2(Number(p.subtotal) || 0),
        discountAmount: round2(Number(p.discountAmount) || 0),
        taxAmount: round2(Number(p.taxAmount) || 0),
        grandTotal: round2(Number(p.grandTotal) || 0),
        amountPaid: round2(Number(p.amountPaid) || 0),
        balanceDue: round2(Number(p.balanceDue) || 0),
        paymentMode,
        ...(typeof p.bankAccountId === 'string' && p.bankAccountId.trim() ? { bankAccountId: p.bankAccountId.trim() } : {}),
        ...(typeof p.linkedBillId === 'string' && p.linkedBillId.trim() ? { linkedBillId: p.linkedBillId.trim() } : {}),
        ...(p.refundSettlement === 'credit' || p.refundSettlement === 'cash' || p.refundSettlement === 'bank'
          ? { refundSettlement: p.refundSettlement }
          : {}),
        ...(typeof p.attachmentName === 'string' && p.attachmentName.trim() ? { attachmentName: p.attachmentName.trim() } : {}),
        ...(typeof p.attachmentDataUrl === 'string' && p.attachmentDataUrl.trim() ? { attachmentDataUrl: p.attachmentDataUrl.trim() } : {}),
        ...(typeof p.ocrSummary === 'string' && p.ocrSummary.trim() ? { ocrSummary: p.ocrSummary.trim() } : {}),
        status,
        notes: String(p.notes || ''),
      };
    });

  const accountingEntries: AccountingEntry[] = (Array.isArray(input.accountingEntries) ? input.accountingEntries : [])
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => ({
      id: String(a.id || `ACC-${Date.now()}`),
      kind: (['expense', 'other_income', 'journal'].includes(String(a.kind)) ? a.kind : 'expense') as AccountingEntry['kind'],
      date: String(a.date || new Date().toISOString()),
      category: String(a.category || 'Miscellaneous'),
      title: String(a.title || 'Entry'),
      amount: Math.max(0, round2(Number(a.amount) || 0)),
      paymentMode: (['Cash', 'Bank', 'Wallet', 'Card'].includes(String(a.paymentMode))
        ? a.paymentMode
        : 'Cash') as AccountingEntry['paymentMode'],
      ...(typeof a.bankAccountId === 'string' && a.bankAccountId.trim() ? { bankAccountId: a.bankAccountId.trim() } : {}),
      ...(typeof a.partyName === 'string' && a.partyName.trim() ? { partyName: a.partyName.trim() } : {}),
      ...(typeof a.debitAccount === 'string' && a.debitAccount.trim() ? { debitAccount: a.debitAccount.trim() } : {}),
      ...(typeof a.creditAccount === 'string' && a.creditAccount.trim() ? { creditAccount: a.creditAccount.trim() } : {}),
      ...(typeof a.referenceNo === 'string' && a.referenceNo.trim() ? { referenceNo: a.referenceNo.trim() } : {}),
      note: String(a.note || ''),
    }));

  const bankAccounts: BankAccount[] = (Array.isArray(input.bankAccounts) ? input.bankAccounts : [])
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .map((b) => ({
      id: String(b.id || `BANK-${Date.now()}`),
      bankName: String(b.bankName || 'Bank Account'),
      accountTitle: String(b.accountTitle || ''),
      accountNumber: String(b.accountNumber || ''),
      ifscOrIban: String(b.ifscOrIban || ''),
      upiOrRaastId: String(b.upiOrRaastId || ''),
      openingBalance: round2(Number(b.openingBalance) || 0),
      currentBalance: round2(Number(b.currentBalance) || 0),
      isDefault: Boolean(b.isDefault),
    }));

  const bankTransactions: BankTransaction[] = (Array.isArray(input.bankTransactions) ? input.bankTransactions : [])
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => ({
      id: String(t.id || `BTX-${Date.now()}`),
      bankAccountId: String(t.bankAccountId || ''),
      bankName: String(t.bankName || ''),
      txType: ([
        'deposit',
        'withdrawal',
        'transfer_in',
        'transfer_out',
        'cheque_clear',
        'loan_emi',
        'sale_receipt',
        'khata_receipt',
      ].includes(String(t.txType))
        ? t.txType
        : 'deposit') as BankTransaction['txType'],
      date: String(t.date || new Date().toISOString()),
      amount: Math.max(0, round2(Number(t.amount) || 0)),
      counterparty: String(t.counterparty || ''),
      ...(typeof t.referenceNo === 'string' && t.referenceNo.trim() ? { referenceNo: t.referenceNo.trim() } : {}),
      ...(typeof t.paymentMethod === 'string' && t.paymentMethod.trim()
        ? { paymentMethod: t.paymentMethod.trim() }
        : {}),
      ...(typeof t.sourceSaleId === 'string' && t.sourceSaleId.trim()
        ? { sourceSaleId: t.sourceSaleId.trim() }
        : {}),
      ...(typeof t.sourceKhataPaymentId === 'string' && t.sourceKhataPaymentId.trim()
        ? { sourceKhataPaymentId: t.sourceKhataPaymentId.trim() }
        : {}),
      ...(typeof t.sourceKhataEntryId === 'string' && t.sourceKhataEntryId.trim()
        ? { sourceKhataEntryId: t.sourceKhataEntryId.trim() }
        : {}),
      ...(typeof t.sourceReturnDocId === 'string' && t.sourceReturnDocId.trim()
        ? { sourceReturnDocId: t.sourceReturnDocId.trim() }
        : {}),
      note: String(t.note || ''),
    }));

  const cheques: ChequeRecord[] = (Array.isArray(input.cheques) ? input.cheques : [])
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      id: String(c.id || `CHQ-${Date.now()}`),
      chequeNumber: String(c.chequeNumber || ''),
      direction: c.direction === 'issued' ? 'issued' : 'received',
      partyName: String(c.partyName || 'Party'),
      ...(typeof c.bankAccountId === 'string' && c.bankAccountId.trim() ? { bankAccountId: c.bankAccountId.trim() } : {}),
      bankName: String(c.bankName || ''),
      issueDate: String(c.issueDate || ''),
      dueDate: String(c.dueDate || ''),
      amount: Math.max(0, round2(Number(c.amount) || 0)),
      status: (['open', 'deposited', 'cleared', 'bounced'].includes(String(c.status))
        ? c.status
        : 'open') as ChequeRecord['status'],
      note: String(c.note || ''),
    }));

  const loans: LoanAccount[] = (Array.isArray(input.loans) ? input.loans : [])
    .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
    .map((l) => ({
      id: String(l.id || `LOAN-${Date.now()}`),
      lenderName: String(l.lenderName || 'Bank / Lender'),
      accountNo: String(l.accountNo || ''),
      principalAmount: Math.max(0, round2(Number(l.principalAmount) || 0)),
      interestRateAnnual: Math.max(0, round2(Number(l.interestRateAnnual) || 0)),
      tenureMonths: Math.max(1, Math.round(Number(l.tenureMonths) || 12)),
      emiAmount: Math.max(0, round2(Number(l.emiAmount) || 0)),
      paidEmis: Math.max(0, Math.round(Number(l.paidEmis) || 0)),
      outstandingPrincipal: Math.max(0, round2(Number(l.outstandingPrincipal) || 0)),
      startDate: String(l.startDate || ''),
      nextDueDate: String(l.nextDueDate || ''),
      ...(typeof l.bankAccountId === 'string' && l.bankAccountId.trim() ? { bankAccountId: l.bankAccountId.trim() } : {}),
      status: l.status === 'closed' ? 'closed' : 'active',
      notes: String(l.notes || ''),
    }));

  const stockAdjustments: StockAdjustmentRecord[] = (Array.isArray(input.stockAdjustments) ? input.stockAdjustments : [])
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      id: String(s.id || `SADJ-${Date.now()}`),
      date: String(s.date || new Date().toISOString()),
      medId: String(s.medId || ''),
      medName: String(s.medName || ''),
      batch: String(s.batch || ''),
      adjustmentType: s.adjustmentType === 'add' ? 'add' : 'reduce',
      qty: Math.max(0, roundQty(Number(s.qty) || 0)),
      unitCost: Math.max(0, round2(Number(s.unitCost) || 0)),
      reason: (['damaged', 'lost', 'expired', 'opening', 'audit_add', 'audit_reduce'].includes(String(s.reason))
        ? s.reason
        : 'damaged') as StockAdjustmentRecord['reason'],
      note: String(s.note || ''),
    }));

  const onlineOrders: OnlineStoreOrder[] = (Array.isArray(input.onlineOrders) ? input.onlineOrders : [])
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => ({
      id: String(o.id || `ORD-${Date.now()}`),
      orderNumber: String(o.orderNumber || 'WEB-1001'),
      date: String(o.date || new Date().toISOString()),
      customerName: String(o.customerName || 'Online Customer'),
      customerPhone: String(o.customerPhone || ''),
      customerAddress: String(o.customerAddress || ''),
      items: (Array.isArray(o.items) ? o.items : [])
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          medId: String(it.medId || ''),
          name: String(it.name || ''),
          price: round2(Number(it.price) || 0),
          qty: roundQty(Number(it.qty) || 0),
        })),
      totalAmount: round2(Number(o.totalAmount) || 0),
      paymentPreference: o.paymentPreference === 'Online QR / Bank' ? 'Online QR / Bank' : 'Cash on Delivery',
      status: (['pending', 'accepted', 'converted', 'cancelled'].includes(String(o.status))
        ? o.status
        : 'pending') as OnlineStoreOrder['status'],
      ...(typeof o.convertedSaleId === 'string' && o.convertedSaleId.trim() ? { convertedSaleId: o.convertedSaleId.trim() } : {}),
      notes: String(o.notes || ''),
    }));

  const staffMembers: StaffMember[] = (Array.isArray(input.staffMembers) ? input.staffMembers : [])
    .filter((st): st is Record<string, unknown> => Boolean(st && typeof st === 'object'))
    .map((st) => ({
      id: String(st.id || `STF-${Date.now()}`),
      name: String(st.name || 'Staff'),
      role: (['Admin', 'Salesman', 'Stock Manager', 'Accountant'].includes(String(st.role))
        ? st.role
        : 'Salesman') as StaffMember['role'],
      phone: String(st.phone || ''),
      pin: String(st.pin || '1234').slice(0, 12),
      active: st.active !== false,
    }));

  const rawV =
    (input.vyaparSettings && typeof input.vyaparSettings === 'object' ? input.vyaparSettings : null) ||
    (storeInput.vyaparSettings && typeof storeInput.vyaparSettings === 'object' ? storeInput.vyaparSettings : null);
  const vyaparSettings: VyaparSettings | undefined = rawV
    ? (() => {
        const r = rawV as Record<string, unknown>;
        const cleanArr = (v: unknown, fb: string[]) =>
          Array.isArray(v) && v.length > 0 ? Array.from(new Set(v.map((x) => String(x || '').trim()).filter(Boolean))) : fb;
        const cleanNums = (v: unknown, fb: number[]) =>
          Array.isArray(v) && v.length > 0 ? v.map((x) => round2(Math.max(0, Number(x) || 0))) : fb;
        const validThemes: InvoicePrintTheme[] = [
          'thermal_80mm',
          'thermal_58mm',
          'a4_gst',
          'a4_landscape',
          'a5_compact',
          'letter_standard',
        ];
        const normTheme = (val: unknown, fb: InvoicePrintTheme): InvoicePrintTheme =>
          validThemes.includes(val as InvoicePrintTheme) ? (val as InvoicePrintTheme) : fb;
        const normalizedInvoiceTheme = normTheme(r.invoicePrintTheme, 'thermal_80mm');
        const normalizedPrintPaperMode =
          r.printPaperMode === 'auto'
            ? 'auto'
            : validThemes.includes(r.printPaperMode as InvoicePrintTheme)
            ? (r.printPaperMode as InvoicePrintTheme)
            : normalizedInvoiceTheme !== 'thermal_80mm'
            ? normalizedInvoiceTheme
            : 'auto';
        const validHeaderStyles = [
          'modern_clean',
          'compact_mart',
          'classic_tax',
          'official_seal',
          'grocery_hex_orange',
          'bookshop_sale_invoice',
        ] as const;
        const validAccentColors = ['emerald', 'navy', 'slate', 'crimson', 'indigo', 'orange'] as const;
        return {
          defaultInvoiceType: r.defaultInvoiceType === 'non_gst' ? 'non_gst' : 'gst',
          invoicePrintTheme: normalizedInvoiceTheme,
          printPaperMode: normalizedPrintPaperMode,
          khataPrintTheme: normTheme(r.khataPrintTheme, 'a4_landscape'),
          khataStatementFooterNote: String(r.khataStatementFooterNote ?? '').slice(0, 200),
          invoiceHeaderStyle:
            validHeaderStyles.includes(r.invoiceHeaderStyle as any) &&
            !(resolvedBizType !== 'retail_shop' && r.invoiceHeaderStyle === 'grocery_hex_orange')
              ? (r.invoiceHeaderStyle as any)
              : 'modern_clean',
          invoiceAccentColor: validAccentColors.includes(r.invoiceAccentColor as any)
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
          invoicePrefix: String(r.invoicePrefix || 'INV-').trim() || 'INV-',
          estimatePrefix: String(r.estimatePrefix || 'EST-').trim() || 'EST-',
          purchasePrefix: String(r.purchasePrefix || 'PUR-').trim() || 'PUR-',
          termsAndConditions: resolveTermsForBusiness(r.termsAndConditions, resolvedBizType),
          signatureName: String(r.signatureName ?? 'Authorized Signatory'),
          signatureTitle: resolveSignatureTitleForBusiness(r.signatureTitle, resolvedBizType),
          logoText: String(r.logoText ?? ''),
          paymentQrLabel: String(r.paymentQrLabel ?? 'Scan & Pay (Raast / UPI / Wallet)'),
          paymentQrValue: String(r.paymentQrValue ?? ''),
          paymentQrImageUrl: sanitizePaymentQrImageUrl(r.paymentQrImageUrl),
          paymentLinkBase: String(r.paymentLinkBase ?? ''),
          taxSlabs: cleanNums(r.taxSlabs, [0, 5, 12, 17, 18]),
          partyGroups: resolvePartyGroupsForBusiness(
            cleanArr(r.partyGroups, activeProfile.defaultPartyGroups),
            resolvedBizType
          ),
          expenseCategories: cleanArr(r.expenseCategories, ['Rent', 'Staff Salaries', 'Electricity & Utilities', 'Transport & Delivery', 'Miscellaneous']),
          otherIncomeCategories: cleanArr(r.otherIncomeCategories, ['Commission Received', 'Supplier Rebate / Bonus', 'Interest Income']),
          reminderTemplate: String(r.reminderTemplate ?? ''),
          transactionSmsTemplate: String(r.transactionSmsTemplate ?? ''),
          customPartyFields: cleanArr(r.customPartyFields, ['Area / Route', 'Credit Days']),
          customItemFields: cleanArr(r.customItemFields, ['Rack / Shelf', 'Manufacturer']),
          onlineStoreEnabled: r.onlineStoreEnabled !== false,
          onlineStoreTagline: resolveOnlineStoreTaglineForBusiness(r.onlineStoreTagline, resolvedBizType),
          ...(typeof r.activeStaffId === 'string' && r.activeStaffId.trim() ? { activeStaffId: r.activeStaffId.trim() } : {}),
          ...(typeof r.activeCompanyId === 'string' && r.activeCompanyId.trim() ? { activeCompanyId: r.activeCompanyId.trim() } : {}),
        };
      })()
    : undefined;

  const businessDatasetsRaw =
    input.businessDatasets && typeof input.businessDatasets === 'object'
      ? (input.businessDatasets as Record<string, unknown>)
      : {};
  const businessDatasets: PosStateData['businessDatasets'] = {};
  for (const bType of ['pharmacy', 'retail_shop', 'distributor'] as const) {
    const ds = businessDatasetsRaw[bType];
    if (ds && typeof ds === 'object') {
      const dsObj = ds as Record<string, unknown>;
      const dsMeds = Array.isArray(dsObj.medicines)
        ? (dsObj.medicines as unknown[])
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .map((m) => ({
              id: String(m.id || `MED-${Date.now()}`),
              name: String(m.name || 'Unnamed'),
              generic: String(m.generic || ''),
              category: String(m.category || 'Other'),
              pack: String(m.pack || '1'),
              batch: String(m.batch || ''),
              expiry: String(m.expiry || ''),
              cost: round2(Number(m.cost) || 0),
              price: round2(Number(m.price) || 0),
              stock: roundQty(Number(m.stock) || 0),
              lowThreshold: Math.max(1, Math.round(Number(m.lowThreshold) || 10)),
              rx: Boolean(m.rx),
              ...(typeof m.barcode === 'string' ? { barcode: m.barcode.trim() } : {}),
            } as Medicine))
        : [];
      const dsCats = Array.isArray(dsObj.categories)
        ? (dsObj.categories as unknown[]).map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      const dsStoreConfig =
        dsObj.storeConfig && typeof dsObj.storeConfig === 'object' && !Array.isArray(dsObj.storeConfig)
          ? (dsObj.storeConfig as Partial<StoreSettings>)
          : undefined;
      const dsVyaparSettings =
        dsObj.vyaparSettings &&
        typeof dsObj.vyaparSettings === 'object' &&
        !Array.isArray(dsObj.vyaparSettings)
          ? (dsObj.vyaparSettings as VyaparSettings)
          : undefined;
      businessDatasets[bType] = {
        medicines: dsMeds,
        categories: dsCats,
        ...(dsStoreConfig ? { storeConfig: dsStoreConfig } : {}),
        ...(dsVyaparSettings ? { vyaparSettings: dsVyaparSettings } : {}),
      };
    }
  }

  const reconciledSales = reconcileAllKhataFifoAllocations(sales, khataPayments);

  return {
    medicines,
    sales: reconciledSales,
    khataPayments,
    khataParties,
    khataEntries,
    cashbookEntries,
    heldBills,
    store,
    categories,
    shift,
    shiftHistory,
    currency: input.currency === 'USD' ? 'USD' : 'PKR',
    hideProfit: Boolean(input.hideProfit),
    billingDocs,
    purchaseDocs,
    accountingEntries,
    bankAccounts,
    bankTransactions,
    cheques,
    loans,
    stockAdjustments,
    onlineOrders,
    staffMembers,
    ...(vyaparSettings ? { vyaparSettings } : {}),
    ...(Object.keys(businessDatasets).length > 0 ? { businessDatasets } : {}),
  };
}

export function validateBackupJson(rawText: string | Record<string, unknown>): BackupPayload {
  let parsed: Record<string, unknown>;
  if (typeof rawText === 'string') {
    const trimmed = rawText.trim();
    if (!trimmed) {
      throw new Error('Backup file is empty. Please select a valid Medi Solution POS .json file.');
    }
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid JSON backup file. Please select an uncorrupted Medi Solution POS .json file.');
    }
  } else {
    parsed = rawText;
  }

  // Support direct BackupPayload { app, data }, server wrapper { savedAt, payload: { app, data } },
  // server snapshot { posData: {...} }, or direct state dump { medicines, sales, store }
  const root = (
    parsed && typeof parsed === 'object' && 'payload' in parsed && parsed.payload && typeof parsed.payload === 'object'
      ? parsed.payload
      : parsed
  ) as Record<string, unknown>;

  if (!root || typeof root !== 'object') {
    throw new Error('Invalid backup format. Please select a valid Medi Solution POS .json file.');
  }

  let rawData: Record<string, unknown> | null = null;
  if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
    rawData = { ...(root.data as Record<string, unknown>) };
  } else if (root.posData && typeof root.posData === 'object' && !Array.isArray(root.posData)) {
    rawData = { ...(root.posData as Record<string, unknown>) };
  } else if (Array.isArray(root.medicines) || (root.store && typeof root.store === 'object')) {
    rawData = { ...root };
  }

  if (!rawData || (!Array.isArray(rawData.medicines) && !rawData.store)) {
    throw new Error('Invalid backup format. Please select a valid Medi Solution POS .json file.');
  }

  // Merge top-level store details if present outside `data`
  const topStore =
    (root.store && typeof root.store === 'object' ? root.store : null) ||
    (root.storeDetails && typeof root.storeDetails === 'object' ? root.storeDetails : null) ||
    (root.storeSettings && typeof root.storeSettings === 'object' ? root.storeSettings : null);
  if (topStore) {
    const innerStore =
      rawData.store && typeof rawData.store === 'object'
        ? (rawData.store as Record<string, unknown>)
        : {};
    rawData.store = {
      ...(topStore as Record<string, unknown>),
      ...innerStore,
    };
  }

  const normalized = normalizePosState(rawData);
  const rawCreds =
    root.accountCredentials && typeof root.accountCredentials === 'object'
      ? (root.accountCredentials as Record<string, unknown>)
      : null;
  const accountCredentials =
    rawCreds &&
    (typeof rawCreds.username === 'string' ||
      typeof rawCreds.email === 'string' ||
      typeof rawCreds.passwordVerifier === 'string')
      ? {
          uid: typeof rawCreds.uid === 'string' ? rawCreds.uid.trim() : undefined,
          email: typeof rawCreds.email === 'string' ? rawCreds.email.trim() : undefined,
          username: typeof rawCreds.username === 'string' ? rawCreds.username.trim() : undefined,
          passwordVerifier:
            typeof rawCreds.passwordVerifier === 'string' &&
            rawCreds.passwordVerifier.startsWith('v1:')
              ? rawCreds.passwordVerifier.trim()
              : undefined,
        }
      : undefined;

  return {
    app: 'MediSolutionPOS',
    version: String(root.version || '2.0'),
    exportedAt: String(root.exportedAt || root.savedAt || new Date().toISOString()),
    data: normalized,
    ...(accountCredentials ? { accountCredentials } : {}),
  };
}

export function buildBackupPayload(
  data: PosStateData,
  accountCredentials?: BackupPayload['accountCredentials']
): BackupPayload {
  return {
    app: 'MediSolutionPOS',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    data,
    ...(accountCredentials ? { accountCredentials } : {}),
  };
}

