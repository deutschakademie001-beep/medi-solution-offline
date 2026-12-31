import test from 'node:test';
import assert from 'node:assert/strict';
import type { CartItem, Medicine, PosStateData, Sale } from '../types/pos';
import {
  calculatePharmacyMultiUnitPrices,
  formatPharmacyMultiUnitStock,
  getCartLineKey,
  getRemainingBaseStockForCartLine,
  getTotalStockDeductionForCartItem,
  hasPharmacyMultiUnitConfig,
  resolvePharmacySellingUnitPricing,
  stripSellingUnitSuffix,
} from './businessProfiles';
import {
  applyRestockToMedicine,
  computeCartTotals,
  deleteSaleFromState,
  getDefaultShift,
  getDefaultStore,
  getSaleReturnInventorySummary,
  normalizePosState,
  unvoidSaleInState,
  voidSaleInState,
} from './posLogic';
import {
  applySaleReturnToState,
  getReturnableItemsForSale,
  revertSaleReturnInState,
} from './returnLogic';

const buildSampleMed = (overrides: Partial<Medicine> = {}): Medicine => ({
  id: 'MED-MULTI-1',
  name: 'Augmentin 625mg',
  generic: 'Co-Amoxiclav',
  category: 'Tablet',
  pack: '10x10',
  batch: 'AUG-01',
  expiry: '2028-06-01',
  cost: 8,
  price: 10,
  stock: 200,
  lowThreshold: 20,
  rx: true,
  unitsPerStrip: 10,
  stripsPerBox: 10,
  boxPurchasePrice: 800,
  boxRetailPrice: 1000,
  stripPurchasePrice: 80,
  stripRetailPrice: 100,
  ...overrides,
});

test('calculatePharmacyMultiUnitPrices accurately computes Box -> Strip -> Single Tablet prices', () => {
  const res = calculatePharmacyMultiUnitPrices({
    unitsPerStrip: 10,
    stripsPerBox: 10,
    boxPurchasePrice: 800,
    boxRetailPrice: 1000,
  });
  assert.equal(res.totalUnitsPerBox, 100);
  assert.equal(res.boxPurchasePrice, 800);
  assert.equal(res.boxRetailPrice, 1000);
  assert.equal(res.stripPurchasePrice, 80);
  assert.equal(res.stripRetailPrice, 100);
  assert.equal(res.unitPurchasePrice, 8);
  assert.equal(res.unitRetailPrice, 10);

  // Non-divisible edge case preserves exact Box MRP without drift
  const odd = calculatePharmacyMultiUnitPrices({
    unitsPerStrip: 10,
    stripsPerBox: 3,
    boxPurchasePrice: 75,
    boxRetailPrice: 100,
  });
  assert.equal(odd.totalUnitsPerBox, 30);
  assert.equal(odd.boxRetailPrice, 100);
  assert.equal(odd.stripRetailPrice, 33.33);
  assert.equal(odd.unitRetailPrice, 3.33);

  // Reverse calculation from Single Tablet prices when Box prices omitted
  const fromUnit = calculatePharmacyMultiUnitPrices({
    unitsPerStrip: 10,
    stripsPerBox: 5,
    unitPurchasePrice: 4,
    unitRetailPrice: 5,
  });
  assert.equal(fromUnit.stripPurchasePrice, 40);
  assert.equal(fromUnit.stripRetailPrice, 50);
  assert.equal(fromUnit.boxPurchasePrice, 200);
  assert.equal(fromUnit.boxRetailPrice, 250);
});

test('resolvePharmacySellingUnitPricing & hasPharmacyMultiUnitConfig handle box, strip, loose, and service', () => {
  const med = buildSampleMed();
  assert.equal(hasPharmacyMultiUnitConfig(med), true);
  assert.equal(hasPharmacyMultiUnitConfig({ ...med, itemType: 'service' }), false);
  assert.equal(hasPharmacyMultiUnitConfig({ unitsPerStrip: 1, stripsPerBox: 1 }), false);

  const box = resolvePharmacySellingUnitPricing(med, 'box');
  assert.equal(box.unitMultiplier, 100);
  assert.equal(box.unitPrice, 1000);
  assert.equal(box.unitCost, 800);
  assert.equal(box.displayLabel, 'BOX');

  const strip = resolvePharmacySellingUnitPricing(med, 'strip');
  assert.equal(strip.unitMultiplier, 10);
  assert.equal(strip.unitPrice, 100);
  assert.equal(strip.unitCost, 80);
  assert.equal(strip.displayLabel, 'STRIP');

  const loose = resolvePharmacySellingUnitPricing(med, 'loose');
  assert.equal(loose.unitMultiplier, 1);
  assert.equal(loose.unitPrice, 10);
  assert.equal(loose.unitCost, 8);
  assert.equal(loose.displayLabel, 'LOOSE');
});

test('multi-unit cart keys, remaining cross-line stock, and fractional quantities work accurately', () => {
  const stripItem: CartItem = {
    medId: 'MED-MULTI-1',
    name: 'Augmentin 625mg (STRIP)',
    batch: 'AUG-01',
    cost: 80,
    price: 100,
    qty: 1.5, // 1.5 strips = 15 tablets
    discPct: 0,
    rx: true,
    maxStock: 200,
    sellingUnit: 'strip',
    unitMultiplier: 10,
    unitsPerStrip: 10,
    stripsPerBox: 10,
  };
  const looseItem: CartItem = {
    medId: 'MED-MULTI-1',
    name: 'Augmentin 625mg (LOOSE)',
    batch: 'AUG-01',
    cost: 8,
    price: 10,
    qty: 3, // 3 loose tablets
    discPct: 0,
    rx: true,
    maxStock: 200,
    sellingUnit: 'loose',
    unitMultiplier: 1,
    unitsPerStrip: 10,
    stripsPerBox: 10,
  };

  assert.equal(getCartLineKey(stripItem), 'MED-MULTI-1::strip');
  assert.equal(getCartLineKey(looseItem), 'MED-MULTI-1::loose');
  assert.equal(stripSellingUnitSuffix(stripItem.name), 'Augmentin 625mg');
  assert.equal(getTotalStockDeductionForCartItem(stripItem), 15);
  assert.equal(getTotalStockDeductionForCartItem(looseItem), 3);

  const cart = [stripItem, looseItem];
  // Remaining base stock for stripItem = 200 - 3 = 197
  assert.equal(getRemainingBaseStockForCartLine(cart, stripItem), 197);
  // Remaining base stock for looseItem = 200 - 15 = 185
  assert.equal(getRemainingBaseStockForCartLine(cart, looseItem), 185);

  const totals = computeCartTotals({
    cart,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    roundOffMode: 'exact',
  });
  // 1.5 * 100 + 3 * 10 = 180; cost = 1.5 * 80 + 3 * 8 = 144 -> net profit = 36
  assert.equal(totals.grossSubtotal, 180);
  assert.equal(totals.grandTotal, 180);
  assert.equal(totals.totalCost, 144);
  assert.equal(totals.netProfit, 36);

  assert.equal(formatPharmacyMultiUnitStock(235, 10, 10), '235 (2 Box · 3 Strip · 5 Tab)');
  assert.equal(formatPharmacyMultiUnitStock(182, 10, 10), '182 (1 Box · 8 Strip · 2 Tab)');
});

test('normalizePosState preserves multi-unit fields across medicines, sales, heldBills, and billingDocs', () => {
  const med = buildSampleMed();
  const normalized = normalizePosState({
    store: { ...getDefaultStore(), businessType: 'pharmacy' },
    shift: getDefaultShift(),
    medicines: [med],
    sales: [
      {
        id: 'INV-500',
        date: '2026-12-17T10:00:00.000Z',
        customerName: 'Ali',
        items: [
          {
            medId: med.id,
            name: 'Augmentin 625mg (STRIP)',
            batch: med.batch,
            cost: 80,
            price: 100,
            qty: 2,
            discPct: 0,
            rx: true,
            sellingUnit: 'strip',
            unitMultiplier: 10,
            unitsPerStrip: 10,
            stripsPerBox: 10,
          },
        ],
        grandTotal: 200,
      },
    ],
    heldBills: [
      {
        id: 'HOLD-500',
        heldAt: '2026-12-17T10:00:00.000Z',
        customerName: 'Bilal',
        customerPhone: '',
        doctorName: '',
        items: [
          {
            medId: med.id,
            name: 'Augmentin 625mg (BOX)',
            batch: med.batch,
            cost: 800,
            price: 1000,
            qty: 1,
            discPct: 0,
            rx: true,
            maxStock: 200,
            sellingUnit: 'box',
            unitMultiplier: 100,
            unitsPerStrip: 10,
            stripsPerBox: 10,
          },
        ],
        overallDiscValue: 0,
        overallDiscType: 'rs',
        serviceFee: 0,
        serviceFeeNote: '',
        deliveryFee: 0,
        gstRate: 0,
        roundOffMode: 'exact',
      },
    ],
    billingDocs: [
      {
        id: 'EST-1',
        docType: 'estimate',
        docNumber: 'EST-001',
        date: '2026-12-17T10:00:00.000Z',
        customerName: 'Clinic',
        items: [
          {
            medId: med.id,
            name: 'Augmentin 625mg (STRIP)',
            batch: med.batch,
            cost: 80,
            price: 100,
            qty: 3,
            discPct: 0,
            sellingUnit: 'strip',
            unitMultiplier: 10,
            unitsPerStrip: 10,
            stripsPerBox: 10,
          },
        ],
        subtotal: 300,
        totalDiscount: 0,
        gstRate: 0,
        gstAmount: 0,
        grandTotal: 300,
        status: 'open',
      },
    ],
  });

  const savedMed = normalized.medicines[0];
  assert.equal(savedMed.unitsPerStrip, 10);
  assert.equal(savedMed.stripsPerBox, 10);
  assert.equal(savedMed.boxPurchasePrice, 800);
  assert.equal(savedMed.boxRetailPrice, 1000);
  assert.equal(savedMed.stripPurchasePrice, 80);
  assert.equal(savedMed.stripRetailPrice, 100);

  const savedSaleItem = normalized.sales[0].items[0];
  assert.equal(savedSaleItem.sellingUnit, 'strip');
  assert.equal(savedSaleItem.unitMultiplier, 10);
  assert.equal(savedSaleItem.unitsPerStrip, 10);
  assert.equal(savedSaleItem.stripsPerBox, 10);

  assert.equal(normalized.heldBills[0].items[0].sellingUnit, 'box');
  assert.equal(normalized.heldBills[0].items[0].unitMultiplier, 100);

  assert.equal(normalized.billingDocs?.[0].items[0].sellingUnit, 'strip');
  assert.equal(normalized.billingDocs?.[0].items[0].unitMultiplier, 10);
});

test('void, unvoid, delete, and return restore/deduct exact base-unit stock for multi-unit sales', () => {
  const med = buildSampleMed({ stock: 185 }); // after selling 1.5 strips (15 tablets) from 200
  const sale: Sale = {
    id: 'INV-900',
    date: '2026-12-17T10:00:00.000Z',
    shiftId: 'SHIFT-1',
    pharmacist: 'Pharmacist',
    customerName: 'Walk-in',
    customerPhone: '',
    doctorName: '',
    items: [
      {
        medId: med.id,
        name: 'Augmentin 625mg (STRIP)',
        batch: med.batch,
        cost: 80,
        price: 100,
        qty: 1.5,
        discPct: 0,
        rx: true,
        sellingUnit: 'strip',
        unitMultiplier: 10,
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
    ],
    subtotal: 150,
    totalDiscount: 0,
    serviceFee: 0,
    serviceFeeNote: '',
    deliveryFee: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    roundOffMode: 'exact',
    grandTotal: 150,
    totalCost: 120,
    netProfit: 30,
    paymentMethod: 'Cash',
    amountPaid: 150,
    pendingBalance: 0,
    changeDue: 0,
    status: 'Paid',
  };

  const state: PosStateData = {
    ...normalizePosState({}),
    medicines: [med],
    sales: [sale],
  };

  const voided = voidSaleInState({
    medicines: state.medicines,
    sales: state.sales,
    saleId: 'INV-900',
  });
  assert.equal(voided.medicines[0].stock, 200);

  const unvoided = unvoidSaleInState({
    medicines: voided.medicines,
    sales: voided.sales,
    saleId: 'INV-900',
  });
  assert.equal(unvoided.medicines[0].stock, 185);

  const deleted = deleteSaleFromState({
    medicines: unvoided.medicines,
    sales: unvoided.sales,
    saleId: 'INV-900',
  });
  assert.equal(deleted.medicines[0].stock, 200);

  // Return 0.5 strip (= 5 base tablets)
  const inspection = getReturnableItemsForSale(sale, []);
  assert.equal(inspection.lines.length, 1);
  assert.equal(inspection.lines[0].sellingUnit, 'strip');
  assert.equal(inspection.lines[0].unitMultiplier, 10);

  const retRes = applySaleReturnToState({
    sale,
    quantitiesByLineIndex: { 0: 0.5 },
    restockItems: true,
    refundMethod: 'cash',
    reason: 'Returned half strip',
    shiftId: 'SHIFT-1',
    medicines: state.medicines,
    sales: state.sales,
    khataPayments: [],
    khataEntries: [],
    cashbookEntries: [],
    billingDocs: [],
    bankAccounts: [],
    bankTransactions: [],
    nowIso: '2026-12-17T11:00:00.000Z',
  });
  assert.equal(retRes.medicines[0].stock, 190); // 185 + 5

  const invSummary = getSaleReturnInventorySummary(sale, retRes.billingDocs);
  assert.equal(invSummary.returnedByMedId.get(med.id), 5);
  assert.equal(invSummary.restockedByMedId.get(med.id), 5);
  assert.equal(invSummary.isFullyReturned, false);

  const reverted = revertSaleReturnInState({
    doc: retRes.returnDoc,
    medicines: retRes.medicines,
    sales: retRes.sales,
    khataPayments: [],
    khataEntries: retRes.khataEntries,
    cashbookEntries: retRes.cashbookEntries,
    billingDocs: retRes.billingDocs,
    bankAccounts: [],
    bankTransactions: [],
  });
  assert.equal(reverted.medicines[0].stock, 185);
});

test('applyRestockToMedicine preserves multi-unit pack config and refreshes strip/box pricing', () => {
  const med = buildSampleMed({ stock: 100 });
  const res = applyRestockToMedicine({
    existing: med,
    strategy: 'update_rate',
    addedQty: 100,
    newCost: 9,
    newPrice: 12,
  });
  assert.equal(res.createdBatch, null);
  assert.ok(res.updatedExisting);
  assert.equal(res.updatedExisting.stock, 200);
  assert.equal(res.updatedExisting.unitsPerStrip, 10);
  assert.equal(res.updatedExisting.stripsPerBox, 10);
  assert.equal(res.updatedExisting.stripPurchasePrice, 90);
  assert.equal(res.updatedExisting.stripRetailPrice, 120);
  assert.equal(res.updatedExisting.boxPurchasePrice, 900);
  assert.equal(res.updatedExisting.boxRetailPrice, 1200);
});
