export type CurrencyCode = 'PKR' | 'USD';

export type PaymentMethod = 'Cash' | 'Card' | 'Wallet' | 'Bank' | 'Udhaar';

export type RoundOffMode = 'exact' | 'round5' | 'round10' | 'keep';

export type SaleStatus = 'Paid' | 'Partial' | 'Unpaid' | 'Voided';

export type MainTab = 'pos' | 'inventory' | 'sales' | 'udhaar' | 'alerts';

export type MedicineSortOrder = 'newest' | 'oldest' | 'az' | 'za';

export type ItemType = 'product' | 'service';

export type BusinessType = 'pharmacy' | 'retail_shop' | 'distributor';

export type PriceTier = 'retail' | 'wholesale';

export type B2BMode = 'both' | 'b2b' | 'b2c';

export type SaleChannel = 'b2b' | 'b2c';

export interface SalePaymentLogEntry {
  id: string;
  date: string;
  type: 'got' | 'gave';
  amount: number;
  method?: string;
  bankAccountId?: string;
  bankAccountName?: string;
  note?: string;
}

export interface Medicine {
  id: string;
  name: string;
  generic: string;
  category: string;
  pack: string;
  batch: string;
  expiry: string;
  cost: number;
  price: number;
  stock: number;
  lowThreshold: number;
  rx: boolean;
  barcode?: string;
  createdAt?: number;
  // Extended Vyapar inventory tracking fields
  itemType?: ItemType;
  wholesalePrice?: number;
  taxRate?: number;
  hsnCode?: string;
  mfgDate?: string;
  mrp?: number;
  sizeVariant?: string;
  serialNumber?: string;
  bulkUnitName?: string;
  unitsPerBulk?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
  boxPurchasePrice?: number;
  boxRetailPrice?: number;
  stripPurchasePrice?: number;
  stripRetailPrice?: number;
  customFields?: Record<string, string>;
}

export interface CartItem {
  medId: string;
  name: string;
  batch: string;
  cost: number;
  price: number;
  qty: number;
  discPct: number;
  rx: boolean;
  maxStock: number;
  itemType?: ItemType;
  taxRate?: number;
  hsnCode?: string;
  bonusQty?: number;
  priceTier?: PriceTier;
  bulkUnitName?: string;
  unitsPerBulk?: number;
  sellingUnit?: 'box' | 'strip' | 'loose';
  unitMultiplier?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
}

export interface SaleItem {
  medId: string;
  name: string;
  batch: string;
  cost: number;
  price: number;
  qty: number;
  discPct: number;
  rx: boolean;
  itemType?: ItemType;
  taxRate?: number;
  hsnCode?: string;
  bonusQty?: number;
  priceTier?: PriceTier;
  sellingUnit?: 'box' | 'strip' | 'loose';
  unitMultiplier?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
}

export interface Sale {
  id: string;
  date: string;
  shiftId: string;
  pharmacist: string;
  customerName: string;
  customerPhone: string;
  doctorName: string;
  items: SaleItem[];
  subtotal: number;
  totalDiscount: number;
  serviceFee?: number;
  serviceFeeNote?: string;
  deliveryFee?: number;
  gstRate: number;
  gstAmount: number;
  roundOff: number;
  roundOffMode?: RoundOffMode;
  grandTotal: number;
  totalCost: number;
  netProfit: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankAccountName?: string;
  amountPaid: number;
  pendingBalance: number;
  changeDue: number;
  status: SaleStatus;
  statusUpdatedAt?: number;
  voidMeta?: {
    voidedAt: string;
    previousStatus: Exclude<SaleStatus, 'Voided'>;
    previousPendingBalance: number;
  };
  // Extended Vyapar billing & E-Way / E-Invoice fields
  invoiceType?: 'gst' | 'non_gst';
  ewayBillNo?: string;
  irnNo?: string;
  vehicleNo?: string;
  transporterName?: string;
  placeOfSupply?: string;
  sourceDocId?: string;
  notes?: string;
  priceTier?: PriceTier;
  saleChannel?: SaleChannel;
  routeArea?: string;
  salesmanName?: string;
  changeLeftToGive?: number;
  changeReturnedTotal?: number;
  returnedAmount?: number;
  khataReturnCredit?: number;
  paymentLog?: SalePaymentLogEntry[];
}

export interface KhataPayment {
  id: string;
  date: string;
  shiftId: string;
  customerKey: string;
  customerName: string;
  amount: number;
  method: 'Cash' | 'Card' | 'Wallet' | 'Bank';
  bankAccountId?: string;
  bankAccountName?: string;
  note: string;
}

export interface HeldBill {
  id: string;
  heldAt: string;
  customerName: string;
  customerPhone: string;
  doctorName: string;
  items: CartItem[];
  overallDiscValue: number;
  overallDiscType: 'rs' | 'pct';
  serviceFee?: number;
  serviceFeeNote?: string;
  deliveryFee?: number;
  gstRate: number;
  roundOffMode: RoundOffMode;
}

export interface StoreSettings {
  name: string;
  tagline: string;
  address: string;
  phone: string;
  website?: string;
  email?: string;
  logoImageUrl?: string;
  license: string;
  ntn: string;
  footer: string;
  businessType?: BusinessType;
}

export interface ShiftInfo {
  id: string;
  pharmacist: string;
  shiftName: string;
  openingFloat: number;
  startedAt: string;
}

export interface ShiftHistoryEntry extends ShiftInfo {
  closedAt: string;
  expectedDrawer: number;
  totalSales: number;
}

export type KhataPartyType = 'customer' | 'supplier';

export interface KhataParty {
  id: string;
  key: string;
  displayName: string;
  phone: string;
  partyType: KhataPartyType;
  dueDate?: string;
  address?: string;
  notes?: string;
  updatedAt?: number;
  // Extended Vyapar party directory fields
  taxId?: string;
  partyGroup?: string;
  openingBalance?: number;
  openingType?: 'gave' | 'got';
  routeArea?: string;
  salesmanName?: string;
  creditLimit?: number;
  defaultPriceTier?: PriceTier;
  customFields?: Record<string, string>;
}

export type KhataEntryMethod = 'Cash' | 'Card' | 'Wallet' | 'Bank' | 'Adjustment';

export interface KhataEntry {
  id: string;
  date: string;
  shiftId: string;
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
  linkedSaleReturns?: Array<{ saleId: string; amount: number }>;
  linkedReturnDocId?: string;
}

export interface CashbookEntry {
  id: string;
  date: string;
  shiftId: string;
  entryType: 'in' | 'out';
  amount: number;
  category: string;
  method: 'Cash' | 'Bank' | 'Wallet' | 'Card';
  bankAccountId?: string;
  bankAccountName?: string;
  note: string;
  linkedReturnDocId?: string;
}

// ============================================================================
// Vyapar Business Suite Models
// ============================================================================

export type BillingDocType = 'estimate' | 'proforma' | 'sale_order' | 'delivery_challan' | 'sale_return';
export type BillingDocStatus = 'open' | 'overdue' | 'converted' | 'dispatched' | 'closed' | 'returned';

export interface BillingDocItem {
  medId: string;
  name: string;
  batch?: string;
  hsnCode?: string;
  cost: number;
  price: number;
  qty: number;
  discPct: number;
  taxRate: number;
  itemType?: ItemType;
  sellingUnit?: 'box' | 'strip' | 'loose';
  unitMultiplier?: number;
  unitsPerStrip?: number;
  stripsPerBox?: number;
}

export type SaleReturnRefundMethod = 'khata' | 'cash' | 'bank';

export interface BillingDoc {
  id: string;
  docNumber: string;
  docType: BillingDocType;
  date: string;
  dueDate?: string;
  partyKey: string;
  partyName: string;
  partyPhone: string;
  items: BillingDocItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  status: BillingDocStatus;
  invoiceType: 'gst' | 'non_gst';
  convertedSaleId?: string;
  linkedSaleId?: string;
  stockAdjusted?: boolean;
  refundMethod?: SaleReturnRefundMethod;
  bankAccountId?: string;
  bankAccountName?: string;
  khataCreditedAmount?: number;
  cashRefundAmount?: number;
  bankRefundAmount?: number;
  restockItems?: boolean;
  returnReason?: string;
  sourceSaleLineQuantities?: Record<string, number>;
  ewayBillNo?: string;
  vehicleNo?: string;
  notes: string;
}

export type PurchaseDocType = 'purchase_bill' | 'purchase_order' | 'purchase_return' | 'payment_out';
export type PurchaseDocStatus = 'open' | 'partial' | 'paid' | 'overdue' | 'converted' | 'closed';

export interface PurchaseDocItem {
  medId: string;
  name: string;
  batch?: string;
  expiry?: string;
  hsnCode?: string;
  cost: number;
  price: number;
  qty: number;
  taxRate: number;
}

export type PurchaseReturnSettlement = 'credit' | 'cash' | 'bank';

export interface PurchaseDoc {
  id: string;
  docNumber: string;
  docType: PurchaseDocType;
  date: string;
  dueDate?: string;
  supplierKey: string;
  supplierName: string;
  supplierPhone: string;
  items: PurchaseDocItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentMode: 'Cash' | 'Bank' | 'Wallet' | 'Credit';
  bankAccountId?: string;
  linkedBillId?: string;
  refundSettlement?: PurchaseReturnSettlement;
  attachmentName?: string;
  attachmentDataUrl?: string;
  ocrSummary?: string;
  status: PurchaseDocStatus;
  notes: string;
}

export type AccountingEntryKind = 'expense' | 'other_income' | 'journal';

export interface AccountingEntry {
  id: string;
  kind: AccountingEntryKind;
  date: string;
  category: string;
  title: string;
  amount: number;
  paymentMode: 'Cash' | 'Bank' | 'Wallet' | 'Card';
  bankAccountId?: string;
  partyName?: string;
  debitAccount?: string;
  creditAccount?: string;
  referenceNo?: string;
  note: string;
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountTitle: string;
  accountNumber: string;
  ifscOrIban: string;
  upiOrRaastId: string;
  openingBalance: number;
  currentBalance: number;
  isDefault: boolean;
}

export type BankTxType =
  | 'deposit'
  | 'withdrawal'
  | 'transfer_in'
  | 'transfer_out'
  | 'cheque_clear'
  | 'loan_emi'
  | 'sale_receipt'
  | 'khata_receipt';

export interface BankTransaction {
  id: string;
  bankAccountId: string;
  bankName: string;
  txType: BankTxType;
  date: string;
  amount: number;
  counterparty: string;
  referenceNo?: string;
  note: string;
  paymentMethod?: string;
  sourceSaleId?: string;
  sourceKhataPaymentId?: string;
  sourceKhataEntryId?: string;
  sourceReturnDocId?: string;
}

export type ChequeStatus = 'open' | 'deposited' | 'cleared' | 'bounced';

export interface ChequeRecord {
  id: string;
  chequeNumber: string;
  direction: 'received' | 'issued';
  partyName: string;
  bankAccountId?: string;
  bankName: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  status: ChequeStatus;
  note: string;
}

export interface LoanAccount {
  id: string;
  lenderName: string;
  accountNo: string;
  principalAmount: number;
  interestRateAnnual: number;
  tenureMonths: number;
  emiAmount: number;
  paidEmis: number;
  outstandingPrincipal: number;
  startDate: string;
  nextDueDate: string;
  bankAccountId?: string;
  status: 'active' | 'closed';
  notes: string;
}

export type StockAdjustmentReason = 'damaged' | 'lost' | 'expired' | 'opening' | 'audit_add' | 'audit_reduce';

export interface StockAdjustmentRecord {
  id: string;
  date: string;
  medId: string;
  medName: string;
  batch?: string;
  adjustmentType: 'add' | 'reduce';
  qty: number;
  unitCost: number;
  reason: StockAdjustmentReason;
  note: string;
}

export type OnlineOrderStatus = 'pending' | 'accepted' | 'converted' | 'cancelled';

export interface OnlineStoreOrder {
  id: string;
  orderNumber: string;
  date: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: Array<{
    medId: string;
    name: string;
    price: number;
    qty: number;
  }>;
  totalAmount: number;
  paymentPreference: 'Cash on Delivery' | 'Online QR / Bank';
  status: OnlineOrderStatus;
  convertedSaleId?: string;
  notes: string;
}

export type StaffRole = 'Admin' | 'Salesman' | 'Stock Manager' | 'Accountant';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  phone: string;
  pin: string;
  active: boolean;
}

export type InvoicePrintTheme =
  | 'thermal_80mm'
  | 'thermal_58mm'
  | 'a4_gst'
  | 'a4_landscape'
  | 'a5_compact'
  | 'letter_standard';

export type PrintPaperSetting = 'auto' | InvoicePrintTheme;

export type InvoiceHeaderStyle =
  | 'modern_clean'
  | 'compact_mart'
  | 'classic_tax'
  | 'official_seal'
  | 'grocery_hex_orange'
  | 'bookshop_sale_invoice';

export type InvoiceAccentColor =
  | 'emerald'
  | 'navy'
  | 'slate'
  | 'crimson'
  | 'indigo'
  | 'orange';

export interface VyaparSettings {
  defaultInvoiceType: 'gst' | 'non_gst';
  invoicePrintTheme: InvoicePrintTheme;
  printPaperMode?: PrintPaperSetting;
  khataPrintTheme?: InvoicePrintTheme;
  khataStatementFooterNote?: string;
  invoiceHeaderStyle?: InvoiceHeaderStyle;
  invoiceAccentColor?: InvoiceAccentColor;
  showTaxNumberOnBill?: boolean;
  showLicenseOnBill?: boolean;
  showKhataBalanceOnBill?: boolean;
  showTermsOnBill?: boolean;
  showCashierOnBill?: boolean;
  showPaymentQrOnBill?: boolean;
  showCustomerDetailsOnThermal?: boolean;
  customBillFooterMessage?: string;
  invoiceBankAccount?: string;
  invoiceBankAccountName?: string;
  invoiceBankDetails?: string;
  b2bB2cMode?: B2BMode;
  invoicePrefix: string;
  estimatePrefix: string;
  purchasePrefix: string;
  termsAndConditions: string;
  signatureName: string;
  signatureTitle: string;
  logoText?: string;
  paymentQrLabel: string;
  paymentQrValue: string;
  paymentQrImageUrl?: string;
  paymentLinkBase: string;
  taxSlabs: number[];
  partyGroups: string[];
  expenseCategories: string[];
  otherIncomeCategories: string[];
  reminderTemplate: string;
  transactionSmsTemplate: string;
  customPartyFields: string[];
  customItemFields: string[];
  onlineStoreEnabled: boolean;
  onlineStoreTagline: string;
  activeStaffId?: string;
  activeCompanyId?: string;
}

export interface CompanyBookProfile {
  id: string;
  name: string;
  tagline: string;
  currency: CurrencyCode;
  updatedAt: string;
}

export interface PosStateData {
  medicines: Medicine[];
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  cashbookEntries?: CashbookEntry[];
  heldBills: HeldBill[];
  store: StoreSettings;
  categories: string[];
  shift: ShiftInfo;
  shiftHistory: ShiftHistoryEntry[];
  currency: CurrencyCode;
  hideProfit: boolean;
  // Vyapar Business Suite State (all optional for backward compatibility)
  billingDocs?: BillingDoc[];
  purchaseDocs?: PurchaseDoc[];
  accountingEntries?: AccountingEntry[];
  bankAccounts?: BankAccount[];
  bankTransactions?: BankTransaction[];
  cheques?: ChequeRecord[];
  loans?: LoanAccount[];
  stockAdjustments?: StockAdjustmentRecord[];
  onlineOrders?: OnlineStoreOrder[];
  staffMembers?: StaffMember[];
  vyaparSettings?: VyaparSettings;
  businessDatasets?: Partial<
    Record<
      BusinessType,
      {
        medicines: Medicine[];
        categories: string[];
        storeConfig?: Partial<StoreSettings>;
        vyaparSettings?: VyaparSettings;
      }
    >
  >;
}

export interface BackupAccountCredentials {
  uid?: string;
  email?: string;
  username?: string;
  passwordVerifier?: string;
}

export interface BackupPayload {
  app: 'MediSolutionPOS' | 'AlmadinaMedicalPOS';
  version: string;
  exportedAt: string;
  data: PosStateData;
  accountCredentials?: BackupAccountCredentials;
}

export interface GroupedKhataAccount {
  key: string;
  partyId?: string;
  partyType: KhataPartyType;
  displayName: string;
  phone: string;
  address?: string;
  notes?: string;
  dueDate?: string;
  taxId?: string;
  partyGroup?: string;
  routeArea?: string;
  salesmanName?: string;
  creditLimit?: number;
  defaultPriceTier?: PriceTier;
  bills: Sale[];
  manualEntries: KhataEntry[];
  totalBilled: number;
  totalPaidOnBills: number;
  pendingBalance: number;
  payableBalance: number;
  netBalance: number;
  lastActivityAt: number;
}

export interface KhataStatementRow {
  id: string;
  date: string;
  sortMs: number;
  source: 'bill' | 'fifo_payment' | 'manual_entry';
  title: string;
  subtitle: string;
  gaveAmount: number;
  gotAmount: number;
  runningBalance: number;
  method?: string;
  sale?: Sale;
  manualEntry?: KhataEntry;
  payment?: KhataPayment;
}

export interface CashbookAutoTransaction {
  id: string;
  date: string;
  entryType: 'in' | 'out';
  amount: number;
  title: string;
  subtitle: string;
  method: string;
  source: 'sale' | 'khata_payment' | 'khata_entry' | 'cashbook';
  cashbookEntry?: CashbookEntry;
}

export interface CashbookSummary {
  todayIn: number;
  todayOut: number;
  todayNet: number;
  periodIn: number;
  periodOut: number;
  periodNet: number;
  totalCashInHand: number;
  transactions: CashbookAutoTransaction[];
}

export interface CartTotals {
  grossSubtotal: number;
  itemDiscounts: number;
  extraDiscount: number;
  totalDiscount: number;
  taxable: number;
  gstAmount: number;
  serviceFee: number;
  deliveryFee: number;
  preRoundTotal: number;
  roundOff: number;
  grandTotal: number;
  totalCost: number;
  netProfit: number;
}

export interface ExpiryStatus {
  status: 'ok' | 'near' | 'expired';
  days: number;
}

export interface ShiftStats {
  openingFloat: number;
  cashIn: number;
  digitalIn: number;
  expectedDrawer: number;
  totalSales: number;
  totalCost: number;
  totalProfit: number;
  totalRoundOff: number;
  count: number;
  udhaarPending?: number;
  khataRecoveries?: number;
}

export type SalesPeriod = 'daily' | 'weekly' | 'monthly' | 'all';

export interface SalesSummaryMetrics {
  activeSales: Sale[];
  voidedCount: number;
  grossSubtotal: number;
  totalDiscounts: number;
  totalRoundOff: number;
  totalSales: number;
  totalCost: number;
  totalProfit: number;
  marginPct: number;
  avgProfitPerBill: number;
  cashSales: number;
  cardSales: number;
  walletSales: number;
  bankSales?: number;
  totalCashReceived: number;
  totalBankReceived: number;
  udhaarBilled: number;
  udhaarRecvAtSale: number;
  udhaarPending: number;
  udhaarExcluded?: number;
  khataRecoveries: number;
  periodKhataPayments?: KhataPayment[];
  dayByDay: Array<{
    dateLabel: string;
    sortTime: number;
    count: number;
    sales: number;
    cash: number;
    bank: number;
    profit: number;
    udhaarPending?: number;
    khataRecoveries?: number;
  }>;
}

export interface PrintLine {
  text?: string;
  left?: string;
  right?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  size?: number;
  hr?: boolean;
}

export interface KhataStatementPrintItemDetail {
  name: string;
  qty: number;
  rate: number;
  lineTotal: number;
}

export interface KhataStatementPrintRow {
  date: string;
  particulars: string;
  subItems?: KhataStatementPrintItemDetail[];
  discountAmount?: number;
  gstAmount?: number;
  gstRate?: number;
  extraCharges?: number;
  roundOff?: number;
  subtitle?: string;
  billPlus: number;
  paidMinus: number;
  balance: number;
}

export interface KhataStatementPrintPayload {
  statementTitle: string;
  dateStr: string;
  storeName: string;
  storeSubtitle: string;
  storeWeb?: string;
  storePhone?: string;
  partySectionTitle: string;
  partyName: string;
  partyAttnLine: string;
  partyAddress?: string;
  totalBilled: number;
  totalVasooli: number;
  netPending: number;
  netLabel: string;
  rows: KhataStatementPrintRow[];
  footerThankYou: string;
  footerGeneratedNote: string;
  signatureLabel: string;
}

export interface DistributorBillPrintItem {
  qtyLabel: string;
  description: string;
  rateText: string;
  amountWhole: string;
  amountCents: string;
  amountFormatted: string;
}

export interface DistributorBillPrintPayload {
  invoiceNo: string;
  dateStr: string;
  storeName: string;
  storeAddressLine1: string;
  storeAddressLine2: string;
  storePhone: string;
  storeEmailOrWeb: string;
  storeLogoUrl?: string;
  storeInitials: string;
  channelLabel: string;
  invoiceHeading: string;
  customerOrderNo: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerEmailOrRef: string;
  purposeOptions: Array<{ label: string; checked: boolean }>;
  otherPurposeText: string;
  paymentMethod: PaymentMethod;
  amountDueWhole: string;
  amountDueCents: string;
  thisPaymentWhole: string;
  thisPaymentCents: string;
  balanceLabel: string;
  balanceDueWhole: string;
  balanceDueCents: string;
  isSettled: boolean;
  soldBy: string;
  termsFlags: {
    cash: boolean;
    cod: boolean;
    charge: boolean;
    onAcct: boolean;
  };
  items: DistributorBillPrintItem[];
  adjustmentLines: Array<{ label: string; amountFormatted: string }>;
  totalWhole: string;
  totalCents: string;
  totalFormatted: string;
  currency: CurrencyCode;
  paymentLogLines: Array<{
    dateStr: string;
    verb: 'Gave' | 'Got';
    note: string;
    amountFormatted: string;
  }>;
  termsText: string;
  signatureName: string;
  footerNote: string;
}

export interface GroceryInvoicePrintItem {
  description: string;
  priceFormatted: string;
  qtyText: string;
  totalFormatted: string;
}

export interface GroceryInvoicePrintPayload {
  storeName: string;
  storeFirstPart: string;
  storeSecondPart: string;
  storeTagline: string;
  storeLogoUrl?: string;
  storePhone: string;
  storeEmail: string;
  storeWebsite: string;
  storeAddress: string;
  storeNtn: string;
  storeLicense: string;
  invoiceNo: string;
  dateStr: string;
  customerName: string;
  customerPhone: string;
  invoiceHeading: string;
  items: GroceryInvoicePrintItem[];
  subtotalFormatted: string;
  discountFormatted: string;
  shippingFormatted: string;
  taxLabel: string;
  taxFormatted: string;
  grandTotalFormatted: string;
  paymentMode: string;
  paymentStatus: string;
  paymentAccount: string;
  paymentAccountName: string;
  paymentBankDetails: string;
  signatureName: string;
  signatureTitle: string;
  termsText: string;
  accentHex: string;
  darkHex: string;
}

export interface BookshopInvoicePrintItem {
  srNo: number;
  name: string;
  packing: string;
  rate: number;
  qty: number;
  discPct: number;
  discValue: number;
  bns: number;
  total: number;
}

export interface BookshopInvoicePrintPayload {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  storeEmail: string;
  storeFooter: string;
  invoiceHeading: string;
  customerCode: string;
  customerName: string;
  customerCityOrAddress: string;
  invoiceNo: string;
  invoiceDateStr: string;
  userName: string;
  currency: CurrencyCode;
  items: BookshopInvoicePrintItem[];
  totalItemsCount: number;
  totalAmount: number;
  discPct: number;
  discAmount: number;
  taxOrChargesLabel?: string;
  taxOrChargesAmount: number;
  returnedAmount: number;
  previousBalance: number;
  balance: number;
  cashReceived: number;
  netBalance: number;
}

export interface ActivePrintDocument {
  type:
    | 'receipt'
    | 'sales_report'
    | 'inventory_all'
    | 'inventory_alert'
    | 'khata'
    | 'cashbook'
    | 'business_card'
    | 'vyapar_doc'
    | 'vyapar_report'
    | 'barcode_labels'
    | 'shift';
  title: string;
  filenameBase: string;
  lines: PrintLine[];
  paymentQrValue?: string;
  paymentQrLabel?: string;
  paymentQrImageUrl?: string;
  defaultTheme?: InvoicePrintTheme;
  preferredPrintMode?: PrintPaperSetting;
  khataStatement?: KhataStatementPrintPayload;
  distributorBill?: DistributorBillPrintPayload;
  groceryInvoice?: GroceryInvoicePrintPayload;
  bookshopInvoice?: BookshopInvoicePrintPayload;
}

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}
