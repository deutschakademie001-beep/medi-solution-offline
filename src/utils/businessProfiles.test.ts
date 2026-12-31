import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPE_LIST,
  convertBulkToBaseUnits,
  evaluateCreditLimit,
  formatStockWithBulkUnits,
  getBusinessProfile,
  getDefaultMedicinesForBusiness,
  getTotalStockDeductionForCartItem,
  mergeCategoriesWithBusinessDefaults,
  normalizeBusinessType,
  resolveBusinessType,
  resolveItemEffectivePrice,
  resolvePartyGroupsForBusiness,
  resolveServiceFeeNoteForBusiness,
  resolveSignatureTitleForBusiness,
  resolveStaffDisplayForBusiness,
  resolveTermsForBusiness,
} from './businessProfiles';
import { computeCartTotals, getGroupedKhataAccounts, normalizePosState, upsertKhataPartyRecord } from './posLogic';
import { getDefaultVyaparSettings, normalizeVyaparSettings } from './vyaparLogic';

test('legacy accounts without businessType always default to pharmacy (100% backward compatibility)', () => {
  assert.equal(normalizeBusinessType(undefined), 'pharmacy');
  assert.equal(normalizeBusinessType('unknown_mode'), 'pharmacy');
  assert.equal(resolveBusinessType({ name: 'Al-Shifa Medical Store' }), 'pharmacy');
  const legacyState = normalizePosState({
    store: { name: 'Al-Shifa Pharmacy', tagline: 'Care', address: 'Main Rd', phone: '0300', license: 'DL-1', ntn: '', footer: 'Thanks' },
    medicines: [{ id: 'MED-1', name: 'Panadol', generic: 'Paracetamol', category: 'Tablet', pack: '10', batch: 'B1', expiry: '2027-01-01', cost: 20, price: 30, stock: 50, lowThreshold: 10, rx: false }],
    sales: [],
  });
  assert.equal(legacyState.store.businessType, undefined);
  assert.equal(resolveBusinessType(legacyState.store), 'pharmacy');
  assert.equal(legacyState.medicines.length, 1);
  assert.equal(legacyState.medicines[0].name, 'Panadol');
});

test('all 3 business profiles strictly show only related features and hide unrelated ones', () => {
  const pharma = getBusinessProfile('pharmacy');
  const retail = getBusinessProfile('retail_shop');
  const dist = getBusinessProfile('distributor');

  // Pharmacy: shows Rx, Expiry, Doctor, Drug License; hides Distributor-only features
  assert.equal(pharma.showRx, true);
  assert.equal(pharma.showExpiry, true);
  assert.equal(pharma.showDoctorOrRefField, true);
  assert.equal(pharma.showLicenseField, true);
  assert.equal(pharma.defaultPriceTier, 'retail');
  assert.equal(pharma.showWholesaleToggle, false);
  assert.equal(pharma.showBulkUnits, false);
  assert.equal(pharma.showBonusQty, false);
  assert.equal(pharma.showRouteSalesman, false);
  assert.equal(pharma.showCreditLimits, false);
  assert.equal(pharma.showEwayTransport, false);

  // Retail Shop: hides Pharmacy (Rx/Doctor/Drug License) and Distributor (Wholesale/Carton/Bonus/Route/Credit/E-Way)
  assert.equal(retail.showRx, false);
  assert.equal(retail.showDoctorOrRefField, false);
  assert.equal(retail.showLicenseField, false);
  assert.equal(retail.showBulkUnits, false);
  assert.equal(retail.showWholesaleToggle, false);
  assert.equal(retail.showBonusQty, false);
  assert.equal(retail.showRouteSalesman, false);
  assert.equal(retail.showCreditLimits, false);
  assert.equal(retail.showEwayTransport, false);
  assert.equal(retail.labels.itemSingular, 'Product');

  // Distributor: shows Wholesale, Bulk Cartons, Bonus Free, Route/Salesman, Credit Limits, E-Way, Distribution License; hides Rx/Doctor
  assert.equal(dist.defaultPriceTier, 'wholesale');
  assert.equal(dist.showRx, false);
  assert.equal(dist.showDoctorOrRefField, false);
  assert.equal(dist.showLicenseField, true);
  assert.equal(dist.showWholesaleToggle, true);
  assert.equal(dist.showBulkUnits, true);
  assert.equal(dist.showBonusQty, true);
  assert.equal(dist.showRouteSalesman, true);
  assert.equal(dist.showCreditLimits, true);
  assert.equal(dist.showEwayTransport, true);
  assert.ok(BUSINESS_PROFILES.distributor.defaultCategories.includes('FMCG'));
});

test('resolveItemEffectivePrice picks wholesale rate when available and falls back to retail', () => {
  assert.equal(resolveItemEffectivePrice({ price: 150, wholesalePrice: 120 }, 'wholesale'), 120);
  assert.equal(resolveItemEffectivePrice({ price: 150, wholesalePrice: 120 }, 'retail'), 150);
  assert.equal(resolveItemEffectivePrice({ price: 150 }, 'wholesale'), 150);
});

test('bulk carton conversion and formatting calculate exact base units', () => {
  assert.equal(convertBulkToBaseUnits(3, 24), 72);
  assert.equal(convertBulkToBaseUnits(1.5, 12), 18);
  assert.equal(formatStockWithBulkUnits(72, 'Carton', 24), '72 (3 Carton)');
  assert.equal(formatStockWithBulkUnits(75, 'Carton', 24), '75 (3 Carton + 3)');
  assert.equal(formatStockWithBulkUnits(10, 'Carton', 24), '10 pcs');
  assert.equal(formatStockWithBulkUnits(50), '50');
});

test('bonus/free scheme qty deducts stock & includes cost while billing Rs 0 revenue on free units', () => {
  const item = {
    medId: 'SKU-1',
    name: 'Cooking Oil 1L',
    batch: 'L1',
    cost: 400,
    price: 500,
    qty: 10,
    bonusQty: 2,
    discPct: 0,
    rx: false,
    maxStock: 50,
  };
  assert.equal(getTotalStockDeductionForCartItem(item), 12);

  const totals = computeCartTotals({
    cart: [item],
    overallDiscValue: 0,
    overallDiscType: 'rs',
    gstRate: 0,
    roundOffMode: 'exact',
  });
  // Customer pays for 10 units @ 500 = 5000, but store gave away 12 units @ cost 400 = 4800 -> net profit = 200
  assert.equal(totals.grossSubtotal, 5000);
  assert.equal(totals.grandTotal, 5000);
  assert.equal(totals.totalCost, 4800);
  assert.equal(totals.netProfit, 200);
});

test('evaluateCreditLimit detects exceeded credit limits and utilization percentage accurately', () => {
  const noLimit = evaluateCreditLimit({ creditLimit: 0, currentPending: 25000, additionalPending: 5000 });
  assert.equal(noLimit.hasLimit, false);
  assert.equal(noLimit.exceeded, false);

  const within = evaluateCreditLimit({ creditLimit: 50000, currentPending: 30000, additionalPending: 15000 });
  assert.equal(within.hasLimit, true);
  assert.equal(within.exceeded, false);
  assert.equal(within.projectedPending, 45000);
  assert.equal(within.utilizationPct, 90);

  const over = evaluateCreditLimit({ creditLimit: 50000, currentPending: 40000, additionalPending: 18500 });
  assert.equal(over.exceeded, true);
  assert.equal(over.projectedPending, 58500);
  assert.equal(over.overBy, 8500);
  assert.equal(over.utilizationPct, 117);
});

test('normalizePosState and Khata party helpers preserve distributor fields without dropping existing data', () => {
  const upserted = upsertKhataPartyRecord({
    khataParties: [],
    displayName: 'Bismillah General Store',
    phone: '0300-1112223',
    partyType: 'customer',
    routeArea: 'Model Town Route',
    salesmanName: 'Kamran',
    creditLimit: 50000,
    defaultPriceTier: 'wholesale',
  });
  assert.equal(upserted.party.routeArea, 'Model Town Route');
  assert.equal(upserted.party.salesmanName, 'Kamran');
  assert.equal(upserted.party.creditLimit, 50000);
  assert.equal(upserted.party.defaultPriceTier, 'wholesale');

  const grouped = getGroupedKhataAccounts([], [], undefined, upserted.khataParties, []);
  assert.equal(grouped[0].routeArea, 'Model Town Route');
  assert.equal(grouped[0].salesmanName, 'Kamran');
  assert.equal(grouped[0].creditLimit, 50000);
  assert.equal(grouped[0].defaultPriceTier, 'wholesale');

  const normalized = normalizePosState({
    store: { name: 'Alpha Distributors', businessType: 'distributor' },
    medicines: [
      { id: 'SKU-1', name: 'Tea Pack', price: 200, wholesalePrice: 170, cost: 150, stock: 48, bulkUnitName: 'Carton', unitsPerBulk: 24 },
    ],
    khataParties: upserted.khataParties,
    sales: [
      {
        id: 'INV-101',
        customerName: 'Bismillah General Store',
        priceTier: 'wholesale',
        routeArea: 'Model Town Route',
        salesmanName: 'Kamran',
        items: [{ medId: 'SKU-1', name: 'Tea Pack', qty: 10, bonusQty: 1, price: 170, cost: 150, discPct: 0, rx: false, priceTier: 'wholesale' }],
        grandTotal: 1700,
      },
    ],
  });
  assert.equal(normalized.store.businessType, 'distributor');
  assert.equal(normalized.medicines[0].bulkUnitName, 'Carton');
  assert.equal(normalized.medicines[0].unitsPerBulk, 24);
  assert.equal(normalized.sales[0].priceTier, 'wholesale');
  assert.equal(normalized.sales[0].routeArea, 'Model Town Route');
  assert.equal(normalized.sales[0].salesmanName, 'Kamran');
  assert.equal(normalized.sales[0].items[0].bonusQty, 1);
  assert.equal(normalized.khataParties?.[0].creditLimit, 50000);

  const mergedCats = mergeCategoriesWithBusinessDefaults(['Tablet', 'Custom Item'], 'retail_shop');
  assert.ok(mergedCats.includes('Grocery'));
  assert.ok(mergedCats.includes('Custom Item'));
  assert.ok(mergedCats.includes('Tablet'));
});

test('resolvePartyGroupsForBusiness adapts unmodified legacy and cross-mode default groups while preserving custom groups', () => {
  const legacyDefault = ['Retail', 'Wholesale', 'Distributors', 'Hospitals / Clinics'];
  const retailGroups = resolvePartyGroupsForBusiness(legacyDefault, 'retail_shop');
  assert.deepEqual(retailGroups, BUSINESS_PROFILES.retail_shop.defaultPartyGroups);
  assert.ok(!retailGroups.includes('Hospitals / Clinics'));

  const distGroups = resolvePartyGroupsForBusiness(legacyDefault, 'distributor');
  assert.deepEqual(distGroups, BUSINESS_PROFILES.distributor.defaultPartyGroups);
  assert.ok(!distGroups.includes('Hospitals / Clinics'));

  // Switching from unmodified Pharmacy defaults into Distributor also swaps cleanly
  const pharmacyDefaults = BUSINESS_PROFILES.pharmacy.defaultPartyGroups;
  assert.deepEqual(
    resolvePartyGroupsForBusiness(pharmacyDefaults, 'distributor'),
    BUSINESS_PROFILES.distributor.defaultPartyGroups
  );

  const customGroups = ['VIP Clients', 'Campus Accounts'];
  assert.deepEqual(resolvePartyGroupsForBusiness(customGroups, 'retail_shop'), customGroups);
});

test('pharmacy service-charge presets and placeholders never leak into non-pharmacy business profiles', () => {
  const pharmaOnlyPresets = ['IV Drip', 'Injection', 'Dressing', 'Home Visit'];
  for (const preset of pharmaOnlyPresets) {
    assert.ok(BUSINESS_PROFILES.pharmacy.serviceChargePresets.includes(preset));
  }

  for (const mode of BUSINESS_TYPE_LIST) {
    if (mode === 'pharmacy') continue;
    const prof = BUSINESS_PROFILES[mode];
    for (const preset of pharmaOnlyPresets) {
      assert.equal(
        prof.serviceChargePresets.includes(preset),
        false,
        `Unexpected pharmacy preset "${preset}" found in ${mode}`
      );
    }
    const textCorpus = [
      prof.serviceChargePlaceholder,
      prof.serviceEmptyErrorHint,
      prof.billNotePlaceholder,
      prof.quickNewItemPlaceholder,
      prof.purchaseOcrPlaceholder,
      prof.defaultSignatureTitle,
      prof.labels.serviceFeeDefaultNote,
      prof.labels.staffFallback,
      prof.labels.sampleEmail,
      prof.labels.sampleWebsite,
    ]
      .join(' | ')
      .toLowerCase();

    for (const forbidden of ['drip', 'panadol', 'pharmacist', 'pharmacy.com', 'morning drip']) {
      assert.equal(
        textCorpus.includes(forbidden),
        false,
        `Unexpected pharmacy text "${forbidden}" leaked into ${mode} profile`
      );
    }
  }
});

test('resolveServiceFeeNoteForBusiness, resolveStaffDisplayForBusiness, and normalizePosState isolate defaults per mode', () => {
  assert.equal(
    resolveServiceFeeNoteForBusiness('Injection / Service Fee', 'distributor'),
    'Loading / Freight Charges'
  );
  assert.equal(
    resolveServiceFeeNoteForBusiness('Injection / Service Fee', 'retail_shop'),
    'Packing / Service Charge'
  );
  assert.equal(
    resolveServiceFeeNoteForBusiness('Injection / Service Fee', 'pharmacy'),
    'Injection / Service Fee'
  );
  assert.equal(
    resolveServiceFeeNoteForBusiness('Custom Courier Fee', 'distributor'),
    'Custom Courier Fee'
  );

  assert.equal(resolveStaffDisplayForBusiness('Duty Pharmacist', 'distributor'), 'Order Booker');
  assert.equal(resolveStaffDisplayForBusiness('Duty Pharmacist', 'retail_shop'), 'Store Cashier');
  assert.equal(resolveStaffDisplayForBusiness('Duty Pharmacist', 'pharmacy'), 'Duty Pharmacist');
  assert.equal(resolveStaffDisplayForBusiness('Ali Raza', 'distributor'), 'Ali Raza');

  const distState = normalizePosState({
    store: { name: 'Drop Traders', businessType: 'distributor' },
    vyaparSettings: {
      partyGroups: [...BUSINESS_PROFILES.pharmacy.defaultPartyGroups],
    },
    heldBills: [
      {
        id: 'HOLD-1',
        heldAt: '2026-12-16T00:00:00.000Z',
        customerName: 'Al-Noor Mart',
        customerPhone: '03001234567',
        doctorName: '',
        items: [],
        overallDiscValue: 0,
        overallDiscType: 'rs',
        serviceFee: 200,
        serviceFeeNote: 'Injection / Service Fee',
        deliveryFee: 0,
        gstRate: 0,
        roundOffMode: 'exact',
      },
    ],
  });
  assert.equal(distState.shift.pharmacist, 'Order Booker');
  assert.equal(distState.heldBills[0].serviceFeeNote, 'Loading / Freight Charges');
  assert.deepEqual(
    distState.vyaparSettings?.partyGroups,
    BUSINESS_PROFILES.distributor.defaultPartyGroups
  );
  assert.equal(
    distState.vyaparSettings?.signatureTitle,
    BUSINESS_PROFILES.distributor.defaultSignatureTitle
  );
});

test('normalizeVyaparSettings and resolvers replace unmodified pharmacy defaults for other business modes while preserving custom strings', () => {
  const legacyPharmaSettings = {
    ...getDefaultVyaparSettings('pharmacy'),
    invoiceHeaderStyle: 'grocery_hex_orange' as const,
  };
  const distVyapar = normalizeVyaparSettings(legacyPharmaSettings, 'distributor');
  assert.equal(distVyapar.termsAndConditions, BUSINESS_PROFILES.distributor.defaultTermsAndConditions);
  assert.equal(distVyapar.signatureTitle, BUSINESS_PROFILES.distributor.defaultSignatureTitle);
  assert.equal(distVyapar.onlineStoreTagline, BUSINESS_PROFILES.distributor.defaultOnlineStoreTagline);
  assert.deepEqual(distVyapar.partyGroups, BUSINESS_PROFILES.distributor.defaultPartyGroups);
  assert.equal(distVyapar.invoiceHeaderStyle, 'modern_clean');
  assert.equal(distVyapar.termsAndConditions.toLowerCase().includes('cold-chain'), false);
  assert.equal(distVyapar.signatureTitle.toLowerCase().includes('pharmacist'), false);

  assert.equal(resolveTermsForBusiness('Custom distributor credit policy 15 days.', 'distributor'), 'Custom distributor credit policy 15 days.');
  assert.equal(resolveSignatureTitleForBusiness('Regional Sales Manager', 'distributor'), 'Regional Sales Manager');
});

test('store name Drop Detergents with tagline Distributor automatically resolves to distributor and isolates clinical presets', () => {
  const store = {
    name: 'Drop Detergents',
    tagline: 'Danish Ishaque · Distributor',
    address: 'Shop#04 Cannal fort 2, kherapul, near BRB cannal, Jallo Lahore',
    phone: '03244201147',
  };
  const resolvedType = resolveBusinessType(store);
  assert.equal(resolvedType, 'distributor');

  const profile = getBusinessProfile(resolvedType);
  assert.deepEqual(profile.serviceChargePresets, [
    'Loading / Unloading',
    'Freight / Transport',
    'Packing Charges',
    'Urgent Delivery',
    'Service charges',
  ]);
  assert.equal(profile.serviceChargePresets.some((p) => /drip|injection|dressing/i.test(p)), false);
  assert.equal(profile.billNotePlaceholder.includes('drip'), false);

  // Clinical terms automatically sanitize to distributor default note
  assert.equal(
    resolveServiceFeeNoteForBusiness('Injection / Service Fee', store),
    'Loading / Freight Charges'
  );
  assert.equal(
    resolveServiceFeeNoteForBusiness('IV Drip Visit', store),
    'Loading / Freight Charges'
  );
});

test('getDefaultMedicinesForBusiness returns realistic Pakistani demo items with barcodes and stock', () => {
  const pharmaMeds = getDefaultMedicinesForBusiness('pharmacy');
  assert.equal(pharmaMeds.length, 8);
  assert.ok(pharmaMeds.some((m) => m.name.includes('Panadol') && m.barcode));
  assert.ok(pharmaMeds.some((m) => m.name.includes('Augmentin') && m.rx === true));

  const retailMeds = getDefaultMedicinesForBusiness('retail_shop');
  assert.equal(retailMeds.length, 8);
  assert.ok(retailMeds.some((m) => m.name.includes('Dalda') && m.category === 'Grocery'));
  assert.ok(retailMeds.some((m) => m.name.includes('Olper') && m.category === 'Dairy'));

  const distMeds = getDefaultMedicinesForBusiness('distributor');
  assert.equal(distMeds.length, 8);
  assert.ok(distMeds.some((m) => m.name.includes('Cooking Oil Carton') && Number(m.wholesalePrice) > 0));
  assert.ok(distMeds.some((m) => m.bulkUnitName === 'Carton'));

  assert.equal(normalizeBusinessType('restaurant'), 'pharmacy');
  assert.deepEqual(BUSINESS_TYPE_LIST, ['pharmacy', 'retail_shop', 'distributor']);
});

test('businessDatasets strictly isolates medicines, categories, storeConfig, and vyaparSettings across business models', async () => {
  const { normalizePosState } = await import('./posLogic.ts');
  const { mergeBusinessDatasetsNonDestructive } = await import('./syncProtection.ts');

  const pharmacyCfg = {
    name: 'Shifa Pharmacy',
    license: 'DL-9988',
    tagline: 'Trusted Medicines',
    businessType: 'pharmacy' as const,
  };
  const distributorCfg = {
    name: 'Al-Madina Distributors',
    license: 'REG-1122',
    tagline: 'Wholesale Supply',
    businessType: 'distributor' as const,
  };
  const pharmacyVyapar = {
    ...getDefaultVyaparSettings('pharmacy'),
    invoiceHeaderStyle: 'classic_tax' as const,
  };
  const distributorVyapar = {
    ...getDefaultVyaparSettings('distributor'),
    invoiceHeaderStyle: 'official_seal' as const,
  };

  const normalized = normalizePosState({
    store: pharmacyCfg,
    medicines: [],
    categories: ['Tablets'],
    businessDatasets: {
      pharmacy: {
        medicines: [{ id: 'p1', name: 'Panadol', generic: 'Paracetamol', category: 'Tablets', pack: '10', batch: 'B1', expiry: '2027-01-01', cost: 20, price: 30, stock: 50, lowThreshold: 5, rx: false }],
        categories: ['Tablets'],
        storeConfig: pharmacyCfg,
        vyaparSettings: pharmacyVyapar,
      },
      distributor: {
        medicines: [{ id: 'd1', name: 'Cooking Oil Carton', generic: 'Dalda', category: 'FMCG', pack: '16x1L', batch: '', expiry: '', cost: 7200, price: 7800, stock: 40, lowThreshold: 5, rx: false }],
        categories: ['FMCG'],
        storeConfig: distributorCfg,
        vyaparSettings: distributorVyapar,
      },
    },
  });

  assert.equal(normalized.businessDatasets?.pharmacy?.storeConfig?.name, 'Shifa Pharmacy');
  assert.equal(normalized.businessDatasets?.pharmacy?.storeConfig?.license, 'DL-9988');
  assert.equal(normalized.businessDatasets?.pharmacy?.vyaparSettings?.invoiceHeaderStyle, 'classic_tax');
  assert.equal(normalized.businessDatasets?.distributor?.storeConfig?.name, 'Al-Madina Distributors');
  assert.equal(normalized.businessDatasets?.distributor?.vyaparSettings?.invoiceHeaderStyle, 'official_seal');

  const merged = mergeBusinessDatasetsNonDestructive(
    normalized.businessDatasets,
    {
      retail_shop: {
        medicines: [],
        categories: ['Grocery'],
        storeConfig: { name: 'Al-Noor Mart', businessType: 'retail_shop' },
        vyaparSettings: { ...getDefaultVyaparSettings('retail_shop'), invoiceHeaderStyle: 'grocery_hex_orange' },
      },
    },
    true
  );

  assert.equal(merged?.pharmacy?.storeConfig?.name, 'Shifa Pharmacy');
  assert.equal(merged?.distributor?.storeConfig?.name, 'Al-Madina Distributors');
  assert.equal(merged?.distributor?.vyaparSettings?.invoiceHeaderStyle, 'official_seal');
  assert.equal(merged?.retail_shop?.storeConfig?.name, 'Al-Noor Mart');
  assert.equal(merged?.retail_shop?.vyaparSettings?.invoiceHeaderStyle, 'grocery_hex_orange');
});
