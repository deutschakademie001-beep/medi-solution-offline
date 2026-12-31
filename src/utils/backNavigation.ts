import type { MainTab } from '../types/pos';

export type PosMobilePane = 'catalog' | 'bill';

export interface BackNavSnapshot {
  isAuthenticated: boolean;
  confirmDialogOpen: boolean;
  barcodeScannerOpen?: boolean;
  batchSelectOpen?: boolean;
  barcodeLabelsOpen?: boolean;
  stockAdjModalOpen?: boolean;
  quickAddStockModalOpen?: boolean;
  restockModalOpen?: boolean;
  calcModalOpen: boolean;
  activePrintDocOpen: boolean;
  editDiscountSaleOpen: boolean;
  saleReturnModalOpen?: boolean;
  medicineModalOpen: boolean;
  qtyModalOpen: boolean;
  khataQuickBillOpen?: boolean;
  inspectedKhataBillOpen?: boolean;
  udhaarPayAccountOpen: boolean;
  addPartyModalOpen?: boolean;
  khataEntryModalOpen?: boolean;
  cashbookEntryModalOpen?: boolean;
  statementAccountOpen: boolean;
  khataBulkRemindersOpen?: boolean;
  heldBillsModalOpen: boolean;
  storeModalOpen: boolean;
  shiftModalOpen: boolean;
  backupModalOpen: boolean;
  mobileMenuOpen: boolean;
  activeTab: MainTab;
  posMobilePane: PosMobilePane;
  khataSection?: PersistedKhataSection;
}

export type BackNavigationAction =
  | 'ignore'
  | 'close_confirm'
  | 'close_barcode_scanner'
  | 'close_batch_select'
  | 'close_barcode_labels'
  | 'close_stock_adj'
  | 'close_quick_add_stock'
  | 'close_restock'
  | 'close_calc'
  | 'close_print'
  | 'close_edit_discount'
  | 'close_sale_return'
  | 'close_medicine'
  | 'close_qty_modal'
  | 'close_khata_quick_bill'
  | 'close_khata_bill_detail'
  | 'close_udhaar_pay'
  | 'close_add_party'
  | 'close_khata_entry'
  | 'close_cashbook_entry'
  | 'close_statement'
  | 'close_khata_bulk_reminders'
  | 'close_held_bills'
  | 'close_store'
  | 'close_shift'
  | 'close_backup'
  | 'close_mobile_menu'
  | 'go_khata_customers'
  | 'go_pos_tab'
  | 'go_pos_catalog'
  | 'at_pos_root';

export const ROOT_BACK_EXIT_WINDOW_MS = 2500;
export const POS_HISTORY_BASE_KEY = 'almadinaPosBase';
export const POS_HISTORY_GUARD_KEY = 'almadinaPosGuard';
export const NAV_STATE_STORAGE_KEY = 'medi_pos_active_nav_v1';

export type PersistedBusinessSubTab =
  | 'dashboard'
  | 'invoices'
  | 'billing'
  | 'purchases'
  | 'accounting'
  | 'reports'
  | 'online_store';

export type PersistedAccountingSubTab =
  | 'expenses'
  | 'banks'
  | 'cheques'
  | 'loans'
  | 'journal';

export type PersistedKhataSection = 'customers' | 'suppliers' | 'cashbook';

export interface PersistedNavigationState {
  activeTab: MainTab;
  businessSubTab: PersistedBusinessSubTab;
  accountingSubTab: PersistedAccountingSubTab;
  khataSection: PersistedKhataSection;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const VALID_MAIN_TABS = new Set<MainTab>(['pos', 'inventory', 'sales', 'udhaar', 'alerts']);
const VALID_BUSINESS_SUB_TABS = new Set<PersistedBusinessSubTab>([
  'dashboard',
  'invoices',
  'billing',
  'purchases',
  'accounting',
  'reports',
  'online_store',
]);
const VALID_ACCOUNTING_SUB_TABS = new Set<PersistedAccountingSubTab>([
  'expenses',
  'banks',
  'cheques',
  'loans',
  'journal',
]);
const VALID_KHATA_SECTIONS = new Set<PersistedKhataSection>([
  'customers',
  'suppliers',
  'cashbook',
]);

export const DEFAULT_NAVIGATION_STATE: PersistedNavigationState = {
  activeTab: 'pos',
  businessSubTab: 'dashboard',
  accountingSubTab: 'expenses',
  khataSection: 'customers',
};

export function normalizeNavigationState(raw: unknown): PersistedNavigationState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_NAVIGATION_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const activeTab = VALID_MAIN_TABS.has(obj.activeTab as MainTab)
    ? (obj.activeTab as MainTab)
    : DEFAULT_NAVIGATION_STATE.activeTab;
  const businessSubTab = VALID_BUSINESS_SUB_TABS.has(
    obj.businessSubTab as PersistedBusinessSubTab
  )
    ? (obj.businessSubTab as PersistedBusinessSubTab)
    : DEFAULT_NAVIGATION_STATE.businessSubTab;
  const accountingSubTab = VALID_ACCOUNTING_SUB_TABS.has(
    obj.accountingSubTab as PersistedAccountingSubTab
  )
    ? (obj.accountingSubTab as PersistedAccountingSubTab)
    : DEFAULT_NAVIGATION_STATE.accountingSubTab;
  const khataSection = VALID_KHATA_SECTIONS.has(
    obj.khataSection as PersistedKhataSection
  )
    ? (obj.khataSection as PersistedKhataSection)
    : DEFAULT_NAVIGATION_STATE.khataSection;

  return {
    activeTab,
    businessSubTab,
    accountingSubTab,
    khataSection,
  };
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage
      ? window.sessionStorage
      : null;
  } catch {
    return null;
  }
}

function getDefaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

export function readPersistedNavigationState(
  sessionStore: StorageLike | null = getDefaultSessionStorage(),
  localStore: StorageLike | null = getDefaultLocalStorage()
): PersistedNavigationState {
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      const raw = store.getItem(NAV_STATE_STORAGE_KEY);
      if (!raw) continue;
      return normalizeNavigationState(JSON.parse(raw));
    } catch {
      // Ignore malformed storage entries and continue fallback chain
    }
  }
  return { ...DEFAULT_NAVIGATION_STATE };
}

export function writePersistedNavigationState(
  patch: Partial<PersistedNavigationState>,
  sessionStore: StorageLike | null = getDefaultSessionStorage(),
  localStore: StorageLike | null = getDefaultLocalStorage()
): PersistedNavigationState {
  const current = readPersistedNavigationState(sessionStore, localStore);
  const next = normalizeNavigationState({ ...current, ...patch });
  const serialized = JSON.stringify(next);
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      store.setItem(NAV_STATE_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage quota / private-browsing failures
    }
  }
  return next;
}

export function clearPersistedNavigationState(
  sessionStore: StorageLike | null = getDefaultSessionStorage(),
  localStore: StorageLike | null = getDefaultLocalStorage()
): void {
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      store.removeItem(NAV_STATE_STORAGE_KEY);
    } catch {}
  }
}

export interface HistoryGuardBootPlan {
  shouldReplaceBase: boolean;
  shouldPushGuard: boolean;
  initialGuardDepth: number;
}

export function resolveHistoryGuardBootPlan(existingState: unknown): HistoryGuardBootPlan {
  const state =
    existingState && typeof existingState === 'object' && !Array.isArray(existingState)
      ? (existingState as Record<string, unknown>)
      : {};
  const existingDepth = Number(state.guardDepth) || 0;

  // On page refresh while already sitting on an active guard entry, keep the
  // existing history stack untouched so pressing Back immediately fires popstate
  // and returns to POS rather than skipping past a clobbered entry.
  if (state[POS_HISTORY_GUARD_KEY] === true && existingDepth >= 1) {
    return {
      shouldReplaceBase: false,
      shouldPushGuard: false,
      initialGuardDepth: existingDepth,
    };
  }

  if (state[POS_HISTORY_BASE_KEY] === true) {
    return {
      shouldReplaceBase: false,
      shouldPushGuard: true,
      initialGuardDepth: 1,
    };
  }

  return {
    shouldReplaceBase: true,
    shouldPushGuard: true,
    initialGuardDepth: 1,
  };
}

export function resolveBackNavigationAction(snapshot: BackNavSnapshot): BackNavigationAction {
  if (!snapshot.isAuthenticated) return 'ignore';

  if (snapshot.confirmDialogOpen) return 'close_confirm';
  if (snapshot.barcodeScannerOpen) return 'close_barcode_scanner';
  if (snapshot.batchSelectOpen) return 'close_batch_select';
  if (snapshot.calcModalOpen) return 'close_calc';
  if (snapshot.restockModalOpen) return 'close_restock';
  if (snapshot.activePrintDocOpen) return 'close_print';
  if (snapshot.editDiscountSaleOpen) return 'close_edit_discount';
  if (snapshot.saleReturnModalOpen) return 'close_sale_return';
  if (snapshot.barcodeLabelsOpen) return 'close_barcode_labels';
  if (snapshot.stockAdjModalOpen) return 'close_stock_adj';
  if (snapshot.quickAddStockModalOpen) return 'close_quick_add_stock';
  if (snapshot.medicineModalOpen) return 'close_medicine';
  if (snapshot.qtyModalOpen) return 'close_qty_modal';
  if (snapshot.khataQuickBillOpen) return 'close_khata_quick_bill';
  if (snapshot.inspectedKhataBillOpen) return 'close_khata_bill_detail';
  if (snapshot.khataEntryModalOpen) return 'close_khata_entry';
  if (snapshot.cashbookEntryModalOpen) return 'close_cashbook_entry';
  if (snapshot.addPartyModalOpen) return 'close_add_party';
  if (snapshot.udhaarPayAccountOpen) return 'close_udhaar_pay';
  if (snapshot.statementAccountOpen) return 'close_statement';
  if (snapshot.khataBulkRemindersOpen) return 'close_khata_bulk_reminders';
  if (snapshot.heldBillsModalOpen) return 'close_held_bills';
  if (snapshot.storeModalOpen) return 'close_store';
  if (snapshot.shiftModalOpen) return 'close_shift';
  if (snapshot.backupModalOpen) return 'close_backup';
  if (snapshot.mobileMenuOpen) return 'close_mobile_menu';

  if (snapshot.activeTab === 'udhaar') {
    if (snapshot.khataSection && snapshot.khataSection !== 'customers') {
      return 'go_khata_customers';
    }
    return 'at_pos_root';
  }
  if (snapshot.activeTab !== 'pos') return 'go_pos_tab';
  if (snapshot.posMobilePane === 'bill') return 'go_pos_catalog';

  return 'at_pos_root';
}

export function computeUiNavigationDepth(snapshot: BackNavSnapshot): number {
  if (!snapshot.isAuthenticated) return 0;
  let depth = 0;
  if (snapshot.activeTab === 'udhaar') {
    if (snapshot.khataSection && snapshot.khataSection !== 'customers') {
      depth += 1;
    }
  } else if (snapshot.activeTab !== 'pos') {
    depth += 1;
  } else if (snapshot.posMobilePane === 'bill') {
    depth += 1;
  }

  const overlays = [
    snapshot.confirmDialogOpen,
    Boolean(snapshot.barcodeScannerOpen),
    Boolean(snapshot.batchSelectOpen),
    Boolean(snapshot.barcodeLabelsOpen),
    Boolean(snapshot.stockAdjModalOpen),
    Boolean(snapshot.quickAddStockModalOpen),
    Boolean(snapshot.restockModalOpen),
    snapshot.calcModalOpen,
    snapshot.activePrintDocOpen,
    snapshot.editDiscountSaleOpen,
    Boolean(snapshot.saleReturnModalOpen),
    snapshot.medicineModalOpen,
    snapshot.qtyModalOpen,
    Boolean(snapshot.khataQuickBillOpen),
    Boolean(snapshot.inspectedKhataBillOpen),
    Boolean(snapshot.khataEntryModalOpen),
    Boolean(snapshot.cashbookEntryModalOpen),
    Boolean(snapshot.addPartyModalOpen),
    snapshot.udhaarPayAccountOpen,
    snapshot.statementAccountOpen,
    Boolean(snapshot.khataBulkRemindersOpen),
    snapshot.heldBillsModalOpen,
    snapshot.storeModalOpen,
    snapshot.shiftModalOpen,
    snapshot.backupModalOpen,
    snapshot.mobileMenuOpen,
  ];
  for (const open of overlays) {
    if (open) depth += 1;
  }
  return depth;
}

export function shouldBlockRootExit(
  lastRootBackAtMs: number | null,
  nowMs: number,
  windowMs: number = ROOT_BACK_EXIT_WINDOW_MS
): boolean {
  if (lastRootBackAtMs === null || lastRootBackAtMs <= 0) return true;
  const elapsed = nowMs - lastRootBackAtMs;
  if (elapsed < 0 || elapsed > windowMs) return true;
  return false;
}
