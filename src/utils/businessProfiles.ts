import type {
  BusinessType,
  CartItem,
  Medicine,
  PriceTier,
  StoreSettings,
} from '../types/pos';

export interface BusinessProfileConfig {
  id: BusinessType;
  label: string;
  shortLabel: string;
  subtitle: string;
  defaultStoreName: string;
  defaultTagline: string;
  defaultFooter: string;
  defaultCategories: string[];
  defaultPartyGroups: string[];
  defaultPriceTier: PriceTier;
  // Capability flags (strictly isolate settings & display to active business mode)
  showExpiry: boolean;
  requireExpiryDefault: boolean;
  showBatch: boolean;
  showRx: boolean;
  showDoctorOrRefField: boolean;
  showBulkUnits: boolean;
  showWholesaleToggle: boolean;
  showBonusQty: boolean;
  showRouteSalesman: boolean;
  showCreditLimits: boolean;
  showEwayTransport: boolean;
  showLicenseField: boolean;
  showMfgDate: boolean;
  activeFeaturesSummary: string[];
  // Strictly isolated quick-charge presets & input hints per business mode
  serviceChargePresets: string[];
  serviceChargePlaceholder: string;
  serviceEmptyErrorHint: string;
  billNotePlaceholder: string;
  quickNewItemPlaceholder: string;
  purchaseOcrPlaceholder: string;
  defaultTermsAndConditions: string;
  defaultSignatureTitle: string;
  defaultOnlineStoreTagline: string;
  // Adaptive UI labels
  labels: {
    itemSingular: string;
    itemPlural: string;
    catalogTitle: string;
    inventoryTitle: string;
    nameField: string;
    namePlaceholder: string;
    secondaryField: string;
    secondaryPlaceholder: string;
    categoryField: string;
    packField: string;
    packPlaceholder: string;
    batchField: string;
    batchPlaceholder: string;
    customerField: string;
    customerPlaceholder: string;
    walkInDefault: string;
    staffFallback: string;
    shiftStaffFieldLabel: string;
    licenseField: string;
    licensePlaceholder: string;
    extraPersonField: string;
    extraPersonPlaceholder: string;
    serviceFeeDefaultNote: string;
    searchPlaceholder: string;
    emptyCatalogText: string;
    emptyCartText: string;
    alertsNavLabel: string;
    barcodeLabel: string;
    hsnPlaceholder: string;
    storeNameField: string;
    emailPlaceholder: string;
    salesmanRoleLabel: string;
    defaultJobTitle: string;
    sampleEmail: string;
    sampleWebsite: string;
    sampleAddress: string;
  };
}

export const BUSINESS_TYPE_LIST: BusinessType[] = [
  'pharmacy',
  'retail_shop',
  'distributor',
];

export const BUSINESS_PROFILES: Record<BusinessType, BusinessProfileConfig> = {
  pharmacy: {
    id: 'pharmacy',
    label: 'Pharmacy / Medical Store',
    shortLabel: 'Pharmacy',
    subtitle: 'Batch, Expiry, Generic Formula, Rx & Doctor Billing',
    defaultStoreName: 'My Medical Store',
    defaultTagline: 'Pharmacy & Healthcare Essentials',
    defaultFooter:
      'Thank you for visiting! Please bring original bill for any return or exchange.',
    defaultCategories: [
      'Tablet',
      'Capsule',
      'Syrup',
      'Injection',
      'Drops',
      'Cream / Ointment',
      'Inhaler',
      'OTC / General',
      'Surgical',
      'Other',
    ],
    defaultPartyGroups: ['Walk-in Patients', 'Regular Customers', 'Clinics / Hospitals', 'Medicine Suppliers'],
    defaultPriceTier: 'retail',
    showExpiry: true,
    requireExpiryDefault: true,
    showBatch: true,
    showRx: true,
    showDoctorOrRefField: true,
    showBulkUnits: false,
    showWholesaleToggle: false,
    showBonusQty: false,
    showRouteSalesman: false,
    showCreditLimits: false,
    showEwayTransport: false,
    showLicenseField: true,
    showMfgDate: true,
    activeFeaturesSummary: [
      'Batch & Expiry Blocking',
      'Generic Formula & Rx Badges',
      'Prescribing Doctor Billing',
      'Drug License on Receipts',
    ],
    serviceChargePresets: [
      'Service charges',
      'IV Drip',
      'Injection',
      'Dressing',
      'Home Visit',
    ],
    serviceChargePlaceholder: 'Service / Drip / Custom item...',
    serviceEmptyErrorHint: 'e.g. Service charges, IV Drip',
    billNotePlaceholder: 'e.g. Morning drip visit, next day medicine...',
    quickNewItemPlaceholder: 'Item name (e.g. Panadol Extra)',
    purchaseOcrPlaceholder:
      'Paste supplier invoice lines to parse automatically, e.g.\nPanadol 500mg x 20 @ 25',
    defaultTermsAndConditions:
      'Goods once sold will be exchanged within 7 days with original bill & intact seal. Cold-chain items non-returnable.',
    defaultSignatureTitle: 'Proprietor / Pharmacist',
    defaultOnlineStoreTagline:
      'Order genuine medicines & healthcare essentials online for fast pickup or delivery.',
    labels: {
      itemSingular: 'Medicine',
      itemPlural: 'Medicines',
      catalogTitle: 'Medicine Catalog',
      inventoryTitle: 'Inventory & Batch Control',
      nameField: 'Brand Name',
      namePlaceholder: 'e.g. Panadol 500mg',
      secondaryField: 'Generic / Formula',
      secondaryPlaceholder: 'e.g. Paracetamol',
      categoryField: 'Therapeutic Category',
      packField: 'Pack Size',
      packPlaceholder: 'e.g. 10s / 120ml',
      batchField: 'Batch No.',
      batchPlaceholder: 'Optional',
      customerField: 'Patient / Customer Name',
      customerPlaceholder: 'Walk-in Customer',
      walkInDefault: 'Walk-in Customer',
      staffFallback: 'Duty Pharmacist',
      shiftStaffFieldLabel: 'Pharmacist / Staff',
      licenseField: 'Drug License',
      licensePlaceholder: 'Drug license number',
      extraPersonField: 'Prescribing Doctor',
      extraPersonPlaceholder: 'Optional doctor name',
      serviceFeeDefaultNote: 'Injection / Service Fee',
      searchPlaceholder: 'Search brand, generic, batch, or scan barcode...',
      emptyCatalogText: 'No matching medicines found.',
      emptyCartText: 'Select medicines from the catalog to start billing.',
      alertsNavLabel: 'Expiry & Stock Alerts',
      barcodeLabel: 'Medicine Barcode (EAN / Code128 / QR)',
      hsnPlaceholder: 'HSN 3004',
      storeNameField: 'Pharmacy / Medical Store Name *',
      emailPlaceholder: 'e.g. owner@pharmacy.com',
      salesmanRoleLabel: 'Counter Pharmacist (POS + Khata)',
      defaultJobTitle: 'Chief Pharmacist',
      sampleEmail: 'info@pharmacy.com',
      sampleWebsite: 'www.pharmacy.com',
      sampleAddress: 'Main Road, Medical Market',
    },
  },
  retail_shop: {
    id: 'retail_shop',
    label: 'General / Retail Shop',
    shortLabel: 'Retail Shop',
    subtitle: 'Grocery, Mart, Cosmetics, Electronics & General Store',
    defaultStoreName: 'My General Store',
    defaultTagline: 'Quality Goods & Daily Essentials',
    defaultFooter:
      'Thank you for shopping with us! Please bring original receipt for exchange.',
    defaultCategories: [
      'Grocery',
      'Beverages',
      'Snacks',
      'Dairy',
      'Personal Care',
      'Household',
      'Cosmetics',
      'Stationery',
      'Electronics',
      'Other',
    ],
    defaultPartyGroups: ['Walk-in Retail', 'Regular Customers', 'Monthly Accounts', 'Suppliers'],
    defaultPriceTier: 'retail',
    showExpiry: false,
    requireExpiryDefault: false,
    showBatch: false,
    showRx: false,
    showDoctorOrRefField: false,
    showBulkUnits: false,
    showWholesaleToggle: false,
    showBonusQty: false,
    showRouteSalesman: false,
    showCreditLimits: false,
    showEwayTransport: false,
    showLicenseField: false,
    showMfgDate: false,
    activeFeaturesSummary: [
      'Fast Barcode & Category POS Billing',
      'Stock & Unit Management (Pcs, Box, Kg)',
      'Customer Khata / Udhaar Credit Ledger',
      'Thermal Receipts & WhatsApp Invoices',
    ],
    serviceChargePresets: ['Delivery Fee', 'Bagging', 'Installation', 'Service charge'],
    serviceChargePlaceholder: 'Delivery / Installation fee...',
    serviceEmptyErrorHint: 'e.g. Delivery fee',
    billNotePlaceholder: 'e.g. Home delivery order, paid online...',
    quickNewItemPlaceholder: 'Item name (e.g. Cooking Oil 1L)',
    purchaseOcrPlaceholder:
      'Paste supplier invoice lines to parse automatically, e.g.\nSugar 5kg Bag x 10 @ 1200',
    defaultTermsAndConditions:
      'Goods in original condition can be exchanged within 7 days with bill. Perishable items non-returnable.',
    defaultSignatureTitle: 'Store Manager',
    defaultOnlineStoreTagline:
      'Order daily groceries, household goods & retail items online for fast delivery.',
    labels: {
      itemSingular: 'Product',
      itemPlural: 'Products',
      catalogTitle: 'Product Catalog',
      inventoryTitle: 'Stock & Inventory Control',
      nameField: 'Product Name',
      namePlaceholder: 'e.g. Cooking Oil 1L',
      secondaryField: 'Brand / Variant',
      secondaryPlaceholder: 'e.g. Dalda / Supreme',
      categoryField: 'Product Category',
      packField: 'Unit / Size',
      packPlaceholder: 'e.g. 1L / Pcs / Kg',
      batchField: 'Batch / SKU',
      batchPlaceholder: 'Optional SKU',
      customerField: 'Customer Name',
      customerPlaceholder: 'Walk-in Customer',
      walkInDefault: 'Walk-in Customer',
      staffFallback: 'Store Cashier',
      shiftStaffFieldLabel: 'Cashier / Staff',
      licenseField: 'Business Registration',
      licensePlaceholder: 'Tax ID / NTN',
      extraPersonField: 'Salesman',
      extraPersonPlaceholder: 'Optional salesman name',
      serviceFeeDefaultNote: 'Packing / Service Charge',
      searchPlaceholder: 'Search products by name, category, or barcode...',
      emptyCatalogText: 'No matching products found.',
      emptyCartText: 'Select products from the catalog to start billing.',
      alertsNavLabel: 'Low Stock Alerts',
      barcodeLabel: 'Product Barcode (EAN / UPC)',
      hsnPlaceholder: 'HSN / SAC Code',
      storeNameField: 'Retail Store / Business Name *',
      emailPlaceholder: 'e.g. owner@store.com',
      salesmanRoleLabel: 'Counter Salesman (POS + Khata)',
      defaultJobTitle: 'Store Manager',
      sampleEmail: 'info@store.com',
      sampleWebsite: 'www.store.com',
      sampleAddress: 'Commercial Area, Main Street',
    },
  },
  distributor: {
    id: 'distributor',
    label: 'Supplier / Wholesale Distributor',
    shortLabel: 'Distributor',
    subtitle: 'Wholesale Rates, Cartons/Boxes, Bonus Qty, Routes & Credit Limits',
    defaultStoreName: 'My Distribution House',
    defaultTagline: 'Wholesale Supply & Distribution',
    defaultFooter:
      'Goods once dispatched will be checked at delivery. Please settle credit within due date.',
    defaultCategories: [
      'FMCG',
      'Beverages',
      'Grocery Bulk',
      'Pharma Wholesale',
      'Personal Care',
      'Stationery Bulk',
      'Cosmetics',
      'Hardware',
      'Electronics',
      'Other',
    ],
    defaultPartyGroups: [
      'Retailers',
      'Wholesalers',
      'Sub-Distributors',
    ],
    defaultPriceTier: 'wholesale',
    showExpiry: true,
    requireExpiryDefault: false,
    showBatch: true,
    showRx: false,
    showDoctorOrRefField: false,
    showBulkUnits: true,
    showWholesaleToggle: true,
    showBonusQty: true,
    showRouteSalesman: true,
    showCreditLimits: true,
    showEwayTransport: true,
    showLicenseField: true,
    showMfgDate: false,
    activeFeaturesSummary: [
      'B2B Wholesale & Retail Pricing Tiers',
      'Carton / Bulk Units & Bonus Free Qty',
      'Route Salesman, Area & E-Way Transport',
      'Credit Limits & Party Ledger Statement',
    ],
    serviceChargePresets: ['Loading / Unloading', 'Freight / Transport', 'Packing Charges', 'Urgent Delivery', 'Service charges'],
    serviceChargePlaceholder: 'Freight / Transport fee...',
    serviceEmptyErrorHint: 'e.g. Freight Charges',
    billNotePlaceholder: 'e.g. Route A dispatch, truck #4, credit bill...',
    quickNewItemPlaceholder: 'Product name (e.g. Carton 24x Packs)',
    purchaseOcrPlaceholder:
      'Paste supplier wholesale invoice lines, e.g.\nColgate Carton x 5 @ 12000',
    defaultTermsAndConditions:
      'Payment due within 15 days of invoice date. Claims for shortages must be made within 48 hours of delivery.',
    defaultSignatureTitle: 'Authorized Signatory',
    defaultOnlineStoreTagline:
      'B2B wholesale distribution portal for retail partners and store owners.',
    labels: {
      itemSingular: 'Product / Carton',
      itemPlural: 'Products & Cartons',
      catalogTitle: 'Wholesale Catalog & Stock',
      inventoryTitle: 'Warehouse & Batch Inventory',
      nameField: 'Product / Item Name',
      namePlaceholder: 'e.g. Energy Drink Carton (24s)',
      secondaryField: 'Pack / Carton Specification',
      secondaryPlaceholder: 'e.g. 24 x 250ml',
      categoryField: 'Wholesale Category',
      packField: 'Carton Unit',
      packPlaceholder: 'e.g. Carton / Box / Pcs',
      batchField: 'Batch / Lot No.',
      batchPlaceholder: 'Lot number',
      customerField: 'Retailer / Party Name',
      customerPlaceholder: 'Select Retailer Partner',
      walkInDefault: 'Walk-in Retailer',
      staffFallback: 'Order Booker',
      shiftStaffFieldLabel: 'Dispatcher / Cashier',
      licenseField: 'GSTIN / NTN / Tax ID',
      licensePlaceholder: 'Tax registration number',
      extraPersonField: 'Route Salesman',
      extraPersonPlaceholder: 'Salesman name',
      serviceFeeDefaultNote: 'Loading / Freight Charges',
      searchPlaceholder: 'Search products by name, SKU, or batch...',
      emptyCatalogText: 'No wholesale products found.',
      emptyCartText: 'Order cart is empty. Add items to generate B2B invoice.',
      alertsNavLabel: 'Stock & Expiry Alerts',
      barcodeLabel: 'Product Barcode / SKU',
      hsnPlaceholder: 'HSN Code',
      storeNameField: 'Distribution Company Name *',
      emailPlaceholder: 'e.g. orders@distributor.com',
      salesmanRoleLabel: 'Route Salesman / Billing Officer',
      defaultJobTitle: 'Distribution Manager',
      sampleEmail: 'info@distributor.com',
      sampleWebsite: 'www.distributor.com',
      sampleAddress: 'Industrial Zone, Godown #12',
    },
  },
};

export function normalizeBusinessType(raw: unknown): BusinessType {
  if (
    raw === 'pharmacy' ||
    raw === 'retail_shop' ||
    raw === 'distributor'
  ) {
    return raw;
  }
  return 'pharmacy';
}

export function resolveBusinessType(store?: Partial<StoreSettings> | null): BusinessType {
  if (
    store?.businessType === 'pharmacy' ||
    store?.businessType === 'retail_shop' ||
    store?.businessType === 'distributor'
  ) {
    return store.businessType;
  }
  // If businessType is not explicitly set, detect intelligently from store name, tagline, or details
  const text = `${store?.name || ''} ${store?.tagline || ''} ${store?.footer || ''}`.toLowerCase();
  if (/\b(distribut|wholesal|suppl|agenc|godown|trader|depot|detergent|fmcg)/i.test(text)) {
    return 'distributor';
  }
  if (/\b(mart|grocer|general\s*store|retail|supermarket|bazaar|bazar|cosmetic|electr)/i.test(text)) {
    return 'retail_shop';
  }
  if (/\b(pharmacy|medical|chemist|drug|clinic|health|pharma|hospital|dispens)/i.test(text)) {
    return 'pharmacy';
  }
  return normalizeBusinessType(store?.businessType);
}

export function getBusinessProfile(
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): BusinessProfileConfig {
  const bizType = resolveBusinessType(
    typeof businessTypeOrStore === 'string'
      ? { businessType: businessTypeOrStore }
      : businessTypeOrStore
  );
  return BUSINESS_PROFILES[bizType] || BUSINESS_PROFILES.pharmacy;
}

export function getDefaultCategories(businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null): string[] {
  return getBusinessProfile(businessTypeOrStore).defaultCategories;
}

export function mergeDefaultCategories(
  existingCategories: string[],
  businessType: BusinessType
): string[] {
  const profile = BUSINESS_PROFILES[businessType];
  const merged = [...profile.defaultCategories, ...existingCategories]
    .map((c) => c.trim())
    .filter(Boolean);
  return Array.from(new Set(merged));
}

const LEGACY_DEFAULT_PARTY_GROUPS = ['Retail', 'Wholesale', 'Distributors', 'Hospitals / Clinics'];

function matchesGroupList(a: string[], b: string[]): boolean {
  return (
    a.length === b.length &&
    a.every((g, idx) => g.trim().toLowerCase() === b[idx].trim().toLowerCase())
  );
}

/**
 * Returns the party groups to display for the active business mode.
 * If the user has not customized party groups beyond the legacy mixed default
 * or another business mode's unmodified default group list, automatically adapts
 * to the active business type's tailored party groups so unrelated labels like
 * "Walk-in Patients" or "Hospitals / Clinics" never leak into Distributor,
 * Retail Shop, or Book Shop modes.
 */
export function resolvePartyGroupsForBusiness(
  savedGroups: string[] | undefined,
  businessTypeOrStore?: BusinessType | Pick<StoreSettings, 'businessType'> | null
): string[] {
  const profile = getBusinessProfile(businessTypeOrStore);
  if (!savedGroups || savedGroups.length === 0) {
    return profile.defaultPartyGroups;
  }
  if (matchesGroupList(savedGroups, LEGACY_DEFAULT_PARTY_GROUPS)) {
    return profile.defaultPartyGroups;
  }
  const matchesAnyProfileDefault = BUSINESS_TYPE_LIST.some((id) =>
    matchesGroupList(savedGroups, BUSINESS_PROFILES[id].defaultPartyGroups)
  );
  if (matchesAnyProfileDefault) {
    return profile.defaultPartyGroups;
  }
  return savedGroups;
}

/**
 * Resolves the extra/service fee label so legacy pharmacy defaults
 * ("Injection / Service Fee") do not leak into non-pharmacy business modes.
 */
export function resolveServiceFeeNoteForBusiness(
  note: string | undefined | null,
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): string {
  const profile = getBusinessProfile(businessTypeOrStore);
  const clean = typeof note === 'string' ? note.trim() : '';
  if (!clean) {
    return profile.labels.serviceFeeDefaultNote;
  }
  const isClinicalFee = /\b(injection|drip|dressing|iv\s*fee|iv\s*drip)\b/i.test(clean);
  if (profile.id !== 'pharmacy' && isClinicalFee) {
    return profile.labels.serviceFeeDefaultNote;
  }
  const matchesAnotherModesDefault = BUSINESS_TYPE_LIST.some(
    (id) =>
      id !== profile.id &&
      BUSINESS_PROFILES[id].labels.serviceFeeDefaultNote.toLowerCase() === clean.toLowerCase()
  );
  if (matchesAnotherModesDefault) {
    return profile.labels.serviceFeeDefaultNote;
  }
  return clean;
}

export function resolveStaffDisplayForBusiness(
  staffName: string | undefined | null,
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): string {
  const profile = getBusinessProfile(businessTypeOrStore);
  const clean = typeof staffName === 'string' ? staffName.trim() : '';
  if (!clean) {
    return profile.labels.staffFallback;
  }
  const matchesAnotherModesFallback = BUSINESS_TYPE_LIST.some(
    (id) =>
      id !== profile.id &&
      BUSINESS_PROFILES[id].labels.staffFallback.toLowerCase() === clean.toLowerCase()
  );
  if (matchesAnotherModesFallback) {
    return profile.labels.staffFallback;
  }
  return clean;
}

export function resolveTermsForBusiness(
  rawTerms: unknown,
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): string {
  const profile = getBusinessProfile(businessTypeOrStore);
  const clean = typeof rawTerms === 'string' ? rawTerms.trim() : '';
  if (!clean) {
    return profile.defaultTermsAndConditions;
  }
  const matchesAnotherModesDefault = BUSINESS_TYPE_LIST.some(
    (id) =>
      id !== profile.id &&
      BUSINESS_PROFILES[id].defaultTermsAndConditions.toLowerCase() === clean.toLowerCase()
  );
  return matchesAnotherModesDefault ? profile.defaultTermsAndConditions : clean;
}

export function resolveSignatureTitleForBusiness(
  rawTitle: unknown,
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): string {
  const profile = getBusinessProfile(businessTypeOrStore);
  const clean = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (!clean) {
    return profile.defaultSignatureTitle;
  }
  const matchesAnotherModesDefault = BUSINESS_TYPE_LIST.some(
    (id) =>
      id !== profile.id &&
      BUSINESS_PROFILES[id].defaultSignatureTitle.toLowerCase() === clean.toLowerCase()
  );
  return matchesAnotherModesDefault ? profile.defaultSignatureTitle : clean;
}

const LEGACY_ONLINE_STORE_TAGLINE =
  'Order genuine medicines & essentials online for fast pickup or delivery.';

export function resolveOnlineStoreTaglineForBusiness(
  rawTagline: unknown,
  businessTypeOrStore?: BusinessType | Partial<StoreSettings> | null
): string {
  const profile = getBusinessProfile(businessTypeOrStore);
  const clean = typeof rawTagline === 'string' ? rawTagline.trim() : '';
  if (!clean) {
    return profile.defaultOnlineStoreTagline;
  }
  if (clean.toLowerCase() === LEGACY_ONLINE_STORE_TAGLINE.toLowerCase()) {
    return profile.defaultOnlineStoreTagline;
  }
  const matchesAnotherModesDefault = BUSINESS_TYPE_LIST.some(
    (id) =>
      id !== profile.id &&
      BUSINESS_PROFILES[id].defaultOnlineStoreTagline.toLowerCase() === clean.toLowerCase()
  );
  return matchesAnotherModesDefault ? profile.defaultOnlineStoreTagline : clean;
}

export function convertBulkToBaseUnits(qty: number, packSize?: string | number): number {
  const q = Number(qty) || 0;
  if (!packSize) return q;
  const match = String(packSize).match(/^(\d+(?:\.\d+)?)/);
  const factor = match ? Number(match[1]) || 1 : 1;
  return q * factor;
}

export function getTotalStockDeductionForCartItem(item: { qty: number; bonusQty?: number; pack?: string; unitMultiplier?: number }): number {
  const mult = Number(item.unitMultiplier) || 1;
  const baseQty = (Number(item.qty || 0) + Number(item.bonusQty || 0)) * mult;
  const converted = convertBulkToBaseUnits(baseQty, item.pack);
  return Math.round((converted + Number.EPSILON) * 1000) / 1000;
}

export function mergeCategoriesWithBusinessDefaults(
  existingCategories: string[],
  businessType: BusinessType
): string[] {
  return mergeDefaultCategories(existingCategories, businessType);
}

export function resolveItemEffectivePrice(
  item: { price: number; wholesalePrice?: number },
  priceTier: PriceTier
): number {
  if (priceTier === 'wholesale' && Number(item.wholesalePrice) > 0) {
    return Number(item.wholesalePrice) || 0;
  }
  return Number(item.price) || 0;
}

export function evaluateCreditLimit(
  party: {
    creditLimit?: number;
    currentBalance?: number;
    currentPending?: number;
    additionalPending?: number;
  },
  additionalAmount = 0
) {
  const creditLimit = Number(party.creditLimit) || 0;
  const currentBalance = Number(party.currentPending ?? party.currentBalance ?? 0);
  const addPending = Number(party.additionalPending) || 0;
  const projectedPending = currentBalance + addPending + additionalAmount;
  const hasLimit = creditLimit > 0;
  const exceeded = hasLimit && projectedPending > creditLimit;
  const overBy = exceeded ? projectedPending - creditLimit : 0;
  const utilizationPct = hasLimit ? Math.round((projectedPending / creditLimit) * 100) : 0;
  return {
    hasLimit,
    exceeded,
    creditLimit,
    currentBalance,
    projectedPending,
    overBy,
    utilizationPct,
  };
}

export function formatStockWithBulkUnits(
  stock: number,
  unitLabel = '',
  packSize: string | number = 1
): string {
  const s = Number(stock) || 0;
  const factor = Number(packSize) || 1;
  if (!unitLabel || factor <= 1) {
    return String(s);
  }
  const cartons = Math.floor(s / factor);
  const remainder = Math.round(((s % factor) + Number.EPSILON) * 1000) / 1000;
  if (cartons === 0) {
    return `${s} pcs`;
  }
  if (remainder === 0) {
    return `${s} (${cartons} ${unitLabel})`;
  }
  return `${s} (${cartons} ${unitLabel} + ${remainder})`;
}

export type PharmacySellingUnit = 'box' | 'strip' | 'loose';

function roundCurrency2(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function roundQty3(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function hasPharmacyMultiUnitConfig(
  med: Partial<Pick<Medicine, 'unitsPerStrip' | 'stripsPerBox' | 'itemType'>> | null | undefined
): boolean {
  if (!med || med.itemType === 'service') return false;
  const unitsPerStrip = Number(med.unitsPerStrip) || 0;
  const stripsPerBox = Number(med.stripsPerBox) || 0;
  return unitsPerStrip >= 1 && stripsPerBox >= 1 && unitsPerStrip * stripsPerBox > 1;
}

export function calculatePharmacyMultiUnitPrices(params: {
  unitsPerStrip?: number;
  stripsPerBox?: number;
  boxPurchasePrice?: number;
  boxRetailPrice?: number;
  unitPurchasePrice?: number;
  unitRetailPrice?: number;
}): {
  unitsPerStrip: number;
  stripsPerBox: number;
  totalUnitsPerBox: number;
  boxPurchasePrice: number;
  boxRetailPrice: number;
  stripPurchasePrice: number;
  stripRetailPrice: number;
  unitPurchasePrice: number;
  unitRetailPrice: number;
} {
  const unitsPerStrip = Math.max(1, roundQty3(Number(params.unitsPerStrip) || 1));
  const stripsPerBox = Math.max(1, roundQty3(Number(params.stripsPerBox) || 1));
  const totalUnitsPerBox = roundQty3(unitsPerStrip * stripsPerBox);

  const rawBoxTp = Math.max(0, Number(params.boxPurchasePrice) || 0);
  const rawUnitTp = Math.max(0, Number(params.unitPurchasePrice) || 0);
  const boxPurchasePrice =
    rawBoxTp > 0 ? roundCurrency2(rawBoxTp) : roundCurrency2(rawUnitTp * totalUnitsPerBox);
  const stripPurchasePrice =
    rawBoxTp > 0
      ? roundCurrency2(rawBoxTp / stripsPerBox)
      : roundCurrency2(rawUnitTp * unitsPerStrip);
  const unitPurchasePrice =
    rawBoxTp > 0
      ? roundCurrency2(rawBoxTp / totalUnitsPerBox)
      : roundCurrency2(rawUnitTp);

  const rawBoxMrp = Math.max(0, Number(params.boxRetailPrice) || 0);
  const rawUnitMrp = Math.max(0, Number(params.unitRetailPrice) || 0);
  const boxRetailPrice =
    rawBoxMrp > 0 ? roundCurrency2(rawBoxMrp) : roundCurrency2(rawUnitMrp * totalUnitsPerBox);
  const stripRetailPrice =
    rawBoxMrp > 0
      ? roundCurrency2(rawBoxMrp / stripsPerBox)
      : roundCurrency2(rawUnitMrp * unitsPerStrip);
  const unitRetailPrice =
    rawBoxMrp > 0
      ? roundCurrency2(rawBoxMrp / totalUnitsPerBox)
      : roundCurrency2(rawUnitMrp);

  return {
    unitsPerStrip,
    stripsPerBox,
    totalUnitsPerBox,
    boxPurchasePrice,
    boxRetailPrice,
    stripPurchasePrice,
    stripRetailPrice,
    unitPurchasePrice,
    unitRetailPrice,
  };
}

export function resolvePharmacySellingUnitPricing(
  med: Medicine,
  sellingUnit: PharmacySellingUnit
): {
  sellingUnit: PharmacySellingUnit;
  unitMultiplier: number;
  unitPrice: number;
  unitCost: number;
  displayLabel: string;
} {
  const unitsPerStrip = Math.max(1, Number(med.unitsPerStrip) || 1);
  const stripsPerBox = Math.max(1, Number(med.stripsPerBox) || 1);
  const totalBoxUnits = roundQty3(unitsPerStrip * stripsPerBox);

  const calc = calculatePharmacyMultiUnitPrices({
    unitsPerStrip,
    stripsPerBox,
    boxPurchasePrice: Number(med.boxPurchasePrice) || 0,
    boxRetailPrice: Number(med.boxRetailPrice) || (hasPharmacyMultiUnitConfig(med) ? Number(med.mrp) || 0 : 0),
    unitPurchasePrice: Number(med.cost) || 0,
    unitRetailPrice: Number(med.price) || 0,
  });

  const loosePrice = roundCurrency2(Math.max(0, Number(med.price) || calc.unitRetailPrice));
  const looseCost = roundCurrency2(Math.max(0, Number(med.cost) || calc.unitPurchasePrice));
  const stripPrice = roundCurrency2(
    Number(med.stripRetailPrice) > 0 ? Number(med.stripRetailPrice) : calc.stripRetailPrice
  );
  const stripCost = roundCurrency2(
    Number(med.stripPurchasePrice) > 0 ? Number(med.stripPurchasePrice) : calc.stripPurchasePrice
  );
  const boxPrice = roundCurrency2(
    Number(med.boxRetailPrice) > 0 ? Number(med.boxRetailPrice) : calc.boxRetailPrice
  );
  const boxCost = roundCurrency2(
    Number(med.boxPurchasePrice) > 0 ? Number(med.boxPurchasePrice) : calc.boxPurchasePrice
  );

  if (sellingUnit === 'box') {
    return {
      sellingUnit: 'box',
      unitMultiplier: totalBoxUnits,
      unitPrice: boxPrice,
      unitCost: boxCost,
      displayLabel: 'BOX',
    };
  }
  if (sellingUnit === 'strip') {
    return {
      sellingUnit: 'strip',
      unitMultiplier: unitsPerStrip,
      unitPrice: stripPrice,
      unitCost: stripCost,
      displayLabel: 'STRIP',
    };
  }
  return {
    sellingUnit: 'loose',
    unitMultiplier: 1,
    unitPrice: loosePrice,
    unitCost: looseCost,
    displayLabel: 'LOOSE',
  };
}

export function getCartLineKey(
  item: Pick<CartItem, 'medId' | 'sellingUnit'>
): string {
  return item.sellingUnit ? `${item.medId}::${item.sellingUnit}` : item.medId;
}

export function stripSellingUnitSuffix(name: string): string {
  return String(name || '')
    .replace(/\s*\((BOX|STRIP|LOOSE)\)\s*$/i, '')
    .trim();
}

export function getRemainingBaseStockForCartLine(
  cart: CartItem[],
  targetItem: CartItem
): number {
  if (targetItem.itemType === 'service') return 99999;
  const targetKey = getCartLineKey(targetItem);
  const usedByOtherLines = cart.reduce((sum, c) => {
    if (c.medId !== targetItem.medId || getCartLineKey(c) === targetKey) return sum;
    return sum + getTotalStockDeductionForCartItem(c);
  }, 0);
  return Math.max(0, roundQty3((Number(targetItem.maxStock) || 0) - usedByOtherLines));
}

export function formatPharmacyMultiUnitStock(
  stock: number,
  unitsPerStrip?: number,
  stripsPerBox?: number
): string {
  const s = Math.max(0, roundQty3(Number(stock) || 0));
  const ups = Number(unitsPerStrip) || 0;
  const spb = Number(stripsPerBox) || 0;
  const boxUnits = ups * spb;
  if (ups < 1 || spb < 1 || boxUnits <= 1) {
    return String(s);
  }
  const boxes = Math.floor((s + 1e-9) / boxUnits);
  const remAfterBox = roundQty3(s - boxes * boxUnits);
  const strips = ups > 1 ? Math.floor((remAfterBox + 1e-9) / ups) : 0;
  const loose = roundQty3(remAfterBox - strips * ups);

  const parts: string[] = [];
  if (boxes > 0) parts.push(`${boxes} Box`);
  if (strips > 0) parts.push(`${strips} Strip`);
  if (loose > 0 || parts.length === 0) parts.push(`${loose} Tab`);
  return `${s} (${parts.join(' · ')})`;
}

/**
 * Pre-populated demo seed items per business model so every business type
 * opens up fully functional with instant search, category filtering, checkout,
 * and realistic local items.
 */
export function getDefaultMedicinesForBusiness(type: BusinessType): Medicine[] {
  if (type === 'pharmacy') {
    return [
      {
        id: 'MED-PHARM-1',
        name: 'Panadol 500mg',
        generic: 'Paracetamol',
        category: 'Tablet',
        pack: '200s (20x10)',
        batch: 'PND-882',
        expiry: '2027-12-31',
        cost: 25,
        price: 35,
        stock: 180,
        lowThreshold: 20,
        rx: false,
        barcode: '896400010001',
        unitsPerStrip: 10,
        stripsPerBox: 20,
        boxPurchasePrice: 500,
        boxRetailPrice: 700,
        stripPurchasePrice: 25,
        stripRetailPrice: 35,
      },
      {
        id: 'MED-PHARM-2',
        name: 'Augmentin 625mg',
        generic: 'Co-Amoxiclav',
        category: 'Tablet',
        pack: '14s (2x7)',
        batch: 'AUG-491',
        expiry: '2026-11-30',
        cost: 340,
        price: 420,
        stock: 45,
        lowThreshold: 10,
        rx: true,
        barcode: '896400010002',
        unitsPerStrip: 7,
        stripsPerBox: 2,
        boxPurchasePrice: 340,
        boxRetailPrice: 420,
      },
      {
        id: 'MED-PHARM-3',
        name: 'Brufen 400mg',
        generic: 'Ibuprofen',
        category: 'Tablet',
        pack: '100s',
        batch: 'BRF-102',
        expiry: '2027-08-31',
        cost: 60,
        price: 85,
        stock: 90,
        lowThreshold: 15,
        rx: false,
        barcode: '896400010003',
        unitsPerStrip: 10,
        stripsPerBox: 10,
      },
      {
        id: 'MED-PHARM-4',
        name: 'Arinac Forte',
        generic: 'Ibuprofen + Pseudoephedrine',
        category: 'Tablet',
        pack: '100s',
        batch: 'ARN-332',
        expiry: '2026-09-30',
        cost: 90,
        price: 120,
        stock: 60,
        lowThreshold: 15,
        rx: false,
        barcode: '896400010004',
      },
      {
        id: 'MED-PHARM-5',
        name: 'Risek 20mg Capsule',
        generic: 'Omeprazole',
        category: 'Capsule',
        pack: '14s',
        batch: 'RSK-991',
        expiry: '2027-04-30',
        cost: 210,
        price: 280,
        stock: 50,
        lowThreshold: 10,
        rx: false,
        barcode: '896400010005',
      },
      {
        id: 'MED-PHARM-6',
        name: 'Polyfax Skin Ointment',
        generic: 'Polymyxin B + Bacitracin',
        category: 'Cream / Ointment',
        pack: '20g Tube',
        batch: 'PFX-204',
        expiry: '2026-10-31',
        cost: 75,
        price: 105,
        stock: 35,
        lowThreshold: 8,
        rx: false,
        barcode: '896400010006',
      },
      {
        id: 'MED-PHARM-7',
        name: 'Sancos Expectorant Syrup',
        generic: 'Pholcodine + Pseudoephedrine',
        category: 'Syrup',
        pack: '120ml Bottle',
        batch: 'SNC-512',
        expiry: '2026-07-31',
        cost: 85,
        price: 115,
        stock: 40,
        lowThreshold: 10,
        rx: false,
        barcode: '896400010007',
      },
      {
        id: 'MED-PHARM-8',
        name: 'Disprin 300mg Soluble',
        generic: 'Aspirin',
        category: 'Tablet',
        pack: '100s (25x4)',
        batch: 'DSP-701',
        expiry: '2028-01-31',
        cost: 30,
        price: 45,
        stock: 120,
        lowThreshold: 25,
        rx: false,
        barcode: '896400010008',
      },
    ];
  }

  if (type === 'retail_shop') {
    return [
      {
        id: 'MED-RET-1',
        name: 'Dalda Cooking Oil 1L Pouch',
        generic: 'Dalda / Supreme Quality',
        category: 'Grocery',
        pack: '1 Litre Pouch',
        batch: 'DLD-101',
        expiry: '2026-10-15',
        cost: 480,
        price: 540,
        stock: 60,
        lowThreshold: 12,
        rx: false,
        barcode: '896400020001',
      },
      {
        id: 'MED-RET-2',
        name: "Olper's Milk 1L Tetra",
        generic: "Olper's / Engro Dairy",
        category: 'Dairy',
        pack: '1 Litre Tetra Pack',
        batch: 'OLP-441',
        expiry: '2026-08-20',
        cost: 240,
        price: 270,
        stock: 85,
        lowThreshold: 15,
        rx: false,
        barcode: '896400020002',
      },
      {
        id: 'MED-RET-3',
        name: 'Tapal Danedar Tea 430g',
        generic: 'Tapal Tea Pakistan',
        category: 'Beverages',
        pack: '430g Box',
        batch: 'TPL-892',
        expiry: '2027-05-10',
        cost: 560,
        price: 630,
        stock: 40,
        lowThreshold: 8,
        rx: false,
        barcode: '896400020003',
      },
      {
        id: 'MED-RET-4',
        name: 'National Super Basmati Rice 5kg',
        generic: 'National Foods Super Kernel',
        category: 'Grocery',
        pack: '5kg Bag',
        batch: 'NAT-301',
        expiry: '2027-12-01',
        cost: 1450,
        price: 1650,
        stock: 30,
        lowThreshold: 5,
        rx: false,
        barcode: '896400020004',
      },
      {
        id: 'MED-RET-5',
        name: 'Lays Masala Wave Chips Large',
        generic: 'Lays / PepsiCo Snacks',
        category: 'Snacks',
        pack: '65g Pack',
        batch: 'LAY-112',
        expiry: '2026-06-30',
        cost: 80,
        price: 100,
        stock: 120,
        lowThreshold: 20,
        rx: false,
        barcode: '896400020005',
      },
      {
        id: 'MED-RET-6',
        name: 'Surf Excel Washing Powder 1kg',
        generic: 'Unilever Detergent',
        category: 'Household',
        pack: '1kg Pouch',
        batch: 'SRF-903',
        expiry: '2028-01-01',
        cost: 520,
        price: 610,
        stock: 50,
        lowThreshold: 10,
        rx: false,
        barcode: '896400020006',
      },
      {
        id: 'MED-RET-7',
        name: 'Lux Beauty Soap Rose 140g',
        generic: 'Lux / Unilever Personal Care',
        category: 'Personal Care',
        pack: '140g Bar',
        batch: 'LUX-771',
        expiry: '2027-09-15',
        cost: 120,
        price: 150,
        stock: 90,
        lowThreshold: 15,
        rx: false,
        barcode: '896400020007',
      },
      {
        id: 'MED-RET-8',
        name: 'Coca-Cola 1.5L PET Bottle',
        generic: 'Coca-Cola Beverages',
        category: 'Beverages',
        pack: '1.5 Litre Bottle',
        batch: 'CCL-550',
        expiry: '2026-09-25',
        cost: 160,
        price: 190,
        stock: 75,
        lowThreshold: 12,
        rx: false,
        barcode: '896400020008',
      },
    ];
  }

  if (type === 'distributor') {
    return [
      {
        id: 'MED-DIST-1',
        name: 'Cooking Oil Carton (16x1L)',
        generic: 'Dalda Wholesale Master Carton',
        category: 'FMCG',
        pack: 'Carton (16 Pouches)',
        batch: 'LOT-CKO-991',
        expiry: '2026-11-30',
        cost: 6800,
        price: 7500,
        stock: 120,
        lowThreshold: 20,
        rx: false,
        wholesalePrice: 7200,
        bulkUnitName: 'Carton',
        unitsPerBulk: 16,
        barcode: '896500010001',
      },
      {
        id: 'MED-DIST-2',
        name: 'Tetra Milk Carton (12x1L)',
        generic: 'Olper Milk Bulk Distribution',
        category: 'Beverages',
        pack: 'Carton (12 Packs)',
        batch: 'LOT-MLK-302',
        expiry: '2026-09-30',
        cost: 2600,
        price: 3000,
        stock: 180,
        lowThreshold: 30,
        rx: false,
        wholesalePrice: 2850,
        bulkUnitName: 'Carton',
        unitsPerBulk: 12,
        barcode: '896500020002',
      },
      {
        id: 'MED-DIST-3',
        name: 'Super Basmati Rice Burlap Bag (50kg)',
        generic: 'Super Kernel Rice Mandi Master Sack',
        category: 'Grocery Bulk',
        pack: 'Burlap Sack 50kg',
        batch: 'LOT-RIC-110',
        expiry: '2027-12-31',
        cost: 12500,
        price: 14200,
        stock: 50,
        lowThreshold: 10,
        rx: false,
        wholesalePrice: 13600,
        bulkUnitName: 'Bag (50kg)',
        unitsPerBulk: 1,
        barcode: '896500030003',
      },
      {
        id: 'MED-DIST-4',
        name: 'Black Tea Master Carton (24x430g)',
        generic: 'Tapal Danedar Bulk Distribution',
        category: 'Beverages',
        pack: 'Master Carton (24x430g)',
        batch: 'LOT-TEA-441',
        expiry: '2027-04-30',
        cost: 12200,
        price: 13800,
        stock: 85,
        lowThreshold: 15,
        rx: false,
        wholesalePrice: 13200,
        bulkUnitName: 'Master Carton',
        unitsPerBulk: 24,
        barcode: '896500040004',
      },
      {
        id: 'MED-DIST-5',
        name: 'Laundry Detergent Carton (12x1kg)',
        generic: 'Surf Excel Wholesale Distribution',
        category: 'FMCG',
        pack: 'Carton (12 Packs)',
        batch: 'LOT-SRF-501',
        expiry: '2028-02-28',
        cost: 5400,
        price: 6200,
        stock: 95,
        lowThreshold: 15,
        rx: false,
        wholesalePrice: 5900,
        bulkUnitName: 'Carton',
        unitsPerBulk: 12,
        barcode: '896500050005',
      },
      {
        id: 'MED-DIST-6',
        name: 'Beauty Soap Shrink Bundle (36x140g)',
        generic: 'Lux Wholesale Wholesale Pack',
        category: 'Personal Care',
        pack: 'Shrink Bundle (36 Bars)',
        batch: 'LOT-SOAP-71',
        expiry: '2027-08-31',
        cost: 3800,
        price: 4600,
        stock: 110,
        lowThreshold: 20,
        rx: false,
        wholesalePrice: 4250,
        bulkUnitName: 'Bundle (36s)',
        unitsPerBulk: 36,
        barcode: '896500060006',
      },
      {
        id: 'MED-DIST-7',
        name: 'Soft Drink Crate (24x1.5L)',
        generic: 'Pepsi / Coke Route Crate',
        category: 'Beverages',
        pack: 'Plastic Crate (24 Bottles)',
        batch: 'LOT-BEV-882',
        expiry: '2026-08-31',
        cost: 3400,
        price: 4100,
        stock: 140,
        lowThreshold: 25,
        rx: false,
        wholesalePrice: 3800,
        bulkUnitName: 'Crate (24s)',
        unitsPerBulk: 24,
        barcode: '896500070007',
      },
      {
        id: 'MED-DIST-8',
        name: 'A4 Copier Paper Box (5 Reams)',
        generic: 'Double A 80gsm Wholesale Box',
        category: 'Stationery Bulk',
        pack: 'Box (5 Reams / 2500 Sheets)',
        batch: 'LOT-PPR-192',
        expiry: '',
        cost: 4200,
        price: 4900,
        stock: 90,
        lowThreshold: 15,
        rx: false,
        wholesalePrice: 4650,
        bulkUnitName: 'Box (5 Reams)',
        unitsPerBulk: 5,
        barcode: '896500080008',
      },
    ];
  }

  return [];
}




