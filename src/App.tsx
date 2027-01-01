import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { ArrowUp, CheckCircle2, Info, XCircle } from 'lucide-react';
import type {
  AccountingEntry,
  ActivePrintDocument,
  BackupPayload,
  BankAccount,
  BankTransaction,
  BillingDoc,
  BusinessType,
  CartItem,
  CashbookEntry,
  ChequeRecord,
  CompanyBookProfile,
  CurrencyCode,
  GroupedKhataAccount,
  HeldBill,
  KhataEntry,
  KhataPartyType,
  KhataPayment,
  LoanAccount,
  MainTab,
  Medicine,
  OnlineStoreOrder,
  PaymentMethod,
  PosStateData,
  PriceTier,
  PurchaseDoc,
  RoundOffMode,
  Sale,
  SalePaymentLogEntry,
  SalesPeriod,
  StaffMember,
  StaffRole,
  StockAdjustmentReason,
  StoreSettings,
  ToastMessage,
  VyaparSettings,
} from './types/pos';
import {
  BUSINESS_PROFILES,
  convertBulkToBaseUnits,
  getBusinessProfile,
  getCartLineKey,
  getDefaultMedicinesForBusiness,
  getRemainingBaseStockForCartLine,
  getTotalStockDeductionForCartItem,
  hasPharmacyMultiUnitConfig,
  mergeCategoriesWithBusinessDefaults,
  resolveBusinessType,
  resolveItemEffectivePrice,
  resolvePharmacySellingUnitPricing,
  resolveServiceFeeNoteForBusiness,
  stripSellingUnitSuffix,
  type PharmacySellingUnit,
} from './utils/businessProfiles';
import {
  buildBackupPayload,
  computeCartTotals,
  computeCashbookSummary,
  findAllSellableBatchesByBarcode,
  findMedicineByBarcode,
  formatMoney,
  generateNextInvoiceId,
  generateSafeUniqueId,
  appendItemsToExistingBillInState,
  createKhataDirectBillInState,
  deleteKhataAccountFromState,
  deleteKhataEntryFromState,
  deleteKhataPaymentFromState,
  deleteSaleFromState,
  getDefaultCategories,
  getDefaultShift,
  getDefaultStore,
  getExpiryStatus,
  getGroupedKhataAccounts,
  getNextKhataActivityTimestamp,
  getNextTopMedicineTimestamp,
  getSaleCheckoutPaidAmount,
  getSaleReturnInventorySummary,
  getShiftStats,
  isGenericWalkInCustomerName,
  normalizeBarcodeValue,
  normalizePosState,
  validateBackupJson,
  reconcileCustomerFifoAllocations,
  recordDigiKhataEntry,
  renameKhataCustomerInState,
  resolveKhataKeyFromSale,
  resolveKhataPartyKey,
  round2,
  roundQty,
  setKhataPartyDueDateInState,
  shouldChooseBatchOnScan,
  unvoidSaleInState,
  updateKhataDirectBillInState,
  updateSaleDiscountInState,
  upsertKhataPartyRecord,
  voidSaleInState,
  writeSavedMedicineSortOrder,
  type RestockOutcome,
} from './utils/posLogic';
import {
  applyBankAccountTransaction,
  applyBillingDocInventoryEffect,
  applyPurchaseInventoryEffect,
  applyStockAdjustmentRecord,
  applySupplierPaymentOut,
  buildPurchaseDoc,
  canRoleAccessFeature,
  convertBillingDocToSale,
  deleteBankAccountInState,
  deleteBankTransactionInState,
  getDefaultVyaparSettings,
  normalizeVyaparSettings,
  recordCustomerReceiptInBankState,
  recordLoanEmiPayment,
  removeBankTransactionsBySource,
  resolveDefaultBankAccountId,
  syncSaleBankTransactionInState,
  updateBankAccountInState,
  updateBankTransactionInState,
  type VyaparReportTable,
} from './utils/vyaparLogic';
import {
  applyDirectSaleReturnToState,
  applyPurchaseReturnToState,
  applySaleReturnToState,
  revertPurchaseDocInState,
  revertSaleReturnInState,
} from './utils/returnLogic';
import {
  buildBusinessCardPrintDoc,
  buildCashbookPrintDoc,
  buildInventoryAlertsPrintDoc,
  buildInventoryAllPrintDoc,
  buildKhataStatementPrintDoc,
  buildSalePrintDoc,
  buildSalesReportPrintDoc,
  buildShiftZReportPrintDoc,
  buildVyaparDocPrintDoc,
  buildVyaparReportPrintDoc,
} from './utils/pdfGenerator';
import { LoginScreen } from './components/LoginScreen';
import { LegalDocumentPage } from './components/LegalDocumentPage';
import {
  getLegalDocumentTitle,
  getLegalPath,
  parseLegalRouteFromLocation,
  type LegalDocumentType,
} from './utils/legalRoutes';
import { HeaderBar } from './components/HeaderBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PosTerminal } from './components/PosTerminal';
import { usePWAInstall } from './hooks/usePWAInstall';
import type { VyaparSuiteSubTab } from './components/vyapar/VyaparBusinessSuite';
import type { AccountingSubTab } from './components/vyapar/AccountingBankPanel';
import { BusinessModelModal } from './components/modals/BusinessModelModal';
import { UdhaarPaymentModal } from './components/modals/UdhaarPaymentModal';
import { HeldBillsModal } from './components/modals/HeldBillsModal';
import { ShiftModal } from './components/modals/ShiftModal';
import { CalculatorModal } from './components/modals/CalculatorModal';
import { BackupRestoreModal } from './components/modals/BackupRestoreModal';
import { EditDiscountModal } from './components/modals/EditDiscountModal';
import { ConfirmModal } from './components/modals/ConfirmModal';
import { RestockModal } from './components/modals/RestockModal';
import { BatchSelectModal } from './components/modals/BatchSelectModal';
import { AddPartyModal, type SaveKhataPartyParams } from './components/modals/AddPartyModal';
import { KhataEntryModal, type SaveKhataEntryParams } from './components/modals/KhataEntryModal';
import type {
  QuickNewInventoryItemInput,
  SaveKhataQuickBillParams,
} from './components/modals/KhataQuickBillModal';
import { KhataBillDetailModal } from './components/modals/KhataBillDetailModal';
import type {
  ConfirmDirectSaleReturnPayload,
  ConfirmSaleReturnPayload,
} from './components/modals/SaleReturnModal';
import { CashbookEntryModal, type SaveCashbookEntryParams } from './components/modals/CashbookEntryModal';
import { StockAdjustmentCsvModal } from './components/modals/StockAdjustmentCsvModal';
import { QuickAddStockModal } from './components/modals/QuickAddStockModal';
import { BarcodeLabelsModal } from './components/modals/BarcodeLabelsModal';
import { ReconnectSyncModal } from './components/modals/ReconnectSyncModal';
import { SetupLoginCredentialsModal } from './components/modals/SetupLoginCredentialsModal';
import { ForceUpdateOverlay } from './components/modals/ForceUpdateOverlay';
import { LicenseActivationOverlay } from './components/modals/LicenseActivationOverlay';
import {
  checkRemoteRevocation,
  getLicenseStatus,
  type LicenseStatus,
} from './utils/licenseManager';
import {
  checkForMandatoryUpdate,
  checkUpdateDetailed,
  readPersistedRequiredUpdate,
  type RequiredUpdateInfo,
} from './utils/appUpdate';
import {
  getSavedOrCurrentGoogleDriveAccount,
  hasActiveGoogleDriveSession,
  isServerDriveSessionActive,
  loadLatestDriveBackup,
  lockGoogleDriveClientMemorySession,
  markServerDriveSessionActive,
  pullNewerDriveAutoBackup,
  refreshGoogleDriveSessionSilently,
  saveRememberedGoogleDriveAccount,
  setDriveProxyPosToken,
  signInWithGoogleDrive,
  syncAutoBackupToGoogleDrive,
  DriveAuthExpiredError,
  DrivePermissionError,
  type GoogleDriveAccount,
} from './services/googleDrive';
import {
  DRIVE_AUTO_BACKUP_LOCKED_KEY,
  getDriveLastSyncStorageKey,
  getDrivePendingBackupStorageKey,
  isTransientDriveError,
  resolveDriveAutoBackupRetryDelayMs,
  resolveGoogleDrivePosUid,
  shouldAutoRefreshDriveOnBoot,
  shouldFlushDriveOnReconnect,
} from './utils/googleDriveHelpers';

const BarcodeScannerModal = lazyWithRetry(() =>
  import('./components/modals/BarcodeScannerModal').then((m) => ({
    default: m.BarcodeScannerModal,
  }))
);
const InventoryView = lazyWithRetry(() =>
  import('./components/InventoryView').then((m) => ({
    default: m.InventoryView,
  }))
);
const VyaparBusinessSuite = lazyWithRetry(() =>
  import('./components/vyapar/VyaparBusinessSuite').then((m) => ({
    default: m.VyaparBusinessSuite,
  }))
);
const UdhaarLedgerView = lazyWithRetry(() =>
  import('./components/UdhaarLedgerView').then((m) => ({
    default: m.UdhaarLedgerView,
  }))
);
const AlertsView = lazyWithRetry(() =>
  import('./components/AlertsView').then((m) => ({
    default: m.AlertsView,
  }))
);
const MedicineModal = lazyWithRetry(() =>
  import('./components/modals/MedicineModal').then((m) => ({
    default: m.MedicineModal,
  }))
);
const ReceiptPrintModal = lazyWithRetry(() =>
  import('./components/modals/ReceiptPrintModal').then((m) => ({
    default: m.ReceiptPrintModal,
  }))
);
const KhataStatementModal = lazyWithRetry(() =>
  import('./components/modals/KhataStatementModal').then((m) => ({
    default: m.KhataStatementModal,
  }))
);
const StoreSettingsModal = lazyWithRetry(() =>
  import('./components/modals/StoreSettingsModal').then((m) => ({
    default: m.StoreSettingsModal,
  }))
);
const KhataQuickBillModal = lazyWithRetry(() =>
  import('./components/modals/KhataQuickBillModal').then((m) => ({
    default: m.KhataQuickBillModal,
  }))
);
const SaleReturnModal = lazyWithRetry(() =>
  import('./components/modals/SaleReturnModal').then((m) => ({
    default: m.SaleReturnModal,
  }))
);

function LazyViewFallback({ label }: { label?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center">
      <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
        <span className="h-3.5 w-3.5 rounded-full border-2 border-slate-300 dark:border-slate-600 border-t-sky-600 animate-spin" />
        <span>{label || 'Loading...'}</span>
      </div>
    </div>
  );
}
import {
  playBarcodeScanBeep,
  playMedicineBarcodeRing,
  primeAudioContext,
} from './utils/soundEffects';
import {
  applyThemeToDocument,
  getNextTheme,
  readSavedTheme,
  saveThemePreference,
  type AppTheme,
} from './utils/theme';
import {
  AUTO_HOLD_BILL_ID,
  buildAutoHeldBillFromDraft,
  clearPosSessionToken,
  computeSyncStatus,
  findLocalCredentialAccount,
  findLocalCredentialAccountByUid,
  getUserStorageKeys,
  hasMeaningfulWorkingDraft,
  OFFLINE_STORAGE_KEYS,
  purgeLegacyCredentialStorage,
  readPendingDeletes,
  readPosSessionToken,
  readRememberedAccount,
  readSavedStoreDetails,
  readSessionLockedFlag,
  readStoreConfiguredFlag,
  readWorkingDraft,
  removeAutoHeldBill,
  saveLocalCredentialAccount,
  savePosSessionToken,
  shouldPreferLocalCache,
  upsertAutoHeldBill,
  writePendingDeletes,
  writeRememberedAccount,
  writeSavedStoreDetails,
  writeSessionLockedFlag,
  writeStoreConfiguredFlag,
  writeWorkingDraft,
  type PosWorkingDraft,
  type RememberedAccount,
} from './utils/offlineSupport';
import {
  addPendingDeletes,
  classifySyncHttpStatus,
  createEmptyPendingDeletes,
  getSyncFailureToast,
  hasAnyDirtyChanges,
  hasAnyPendingDeletes,
  mergePosStatesNonDestructive,
  resolveDriveVsLocalSyncDirection,
  serializeDirtyIds,
  shouldAcceptRemoteStoreVersion,
  shouldApplyRemoteDriveSnapshot,
  subtractPendingDeletes,
  type DirtyCollectionIds,
  type PendingDeletesMap,
  type SyncCollectionName,
  type SyncFailureReason,
} from './utils/syncProtection';
import {
  APP_BRANDING,
  isStoreDetailsUnconfigured,
  shouldPromptStoreSetup,
} from './utils/googleAuth';
import {
  createPortablePasswordVerifier,
  doesPhoneMatch,
  normalizeLoginIdentifier,
  resolveValidUsernameCandidate,
  verifyPortablePassword,
} from './utils/credentialValidation';
import {
  clearPersistedNavigationState,
  computeUiNavigationDepth,
  POS_HISTORY_BASE_KEY,
  POS_HISTORY_GUARD_KEY,
  readPersistedNavigationState,
  resolveBackNavigationAction,
  resolveHistoryGuardBootPlan,
  shouldBlockRootExit,
  writePersistedNavigationState,
  type BackNavSnapshot,
  type PersistedKhataSection,
  type PosMobilePane,
} from './utils/backNavigation';

interface ActiveOfflineSession {
  uid: string;
  email: string;
  name: string;
}

function readActiveOfflineSession(): ActiveOfflineSession | null {
  try {
    const uid = localStorage.getItem(OFFLINE_STORAGE_KEYS.activeUid) || '';
    if (!uid) return null;
    return {
      uid,
      email: localStorage.getItem(OFFLINE_STORAGE_KEYS.activeEmail) || '',
      name: localStorage.getItem(OFFLINE_STORAGE_KEYS.activeName) || '',
    };
  } catch {
    return null;
  }
}

function saveActiveOfflineSession(uid: string, email: string, name: string): void {
  try {
    localStorage.setItem(OFFLINE_STORAGE_KEYS.activeUid, uid);
    localStorage.setItem(OFFLINE_STORAGE_KEYS.activeEmail, email);
    localStorage.setItem(OFFLINE_STORAGE_KEYS.activeName, name);
  } catch {}
}

function clearActiveOfflineSession(): void {
  try {
    localStorage.removeItem(OFFLINE_STORAGE_KEYS.activeUid);
    localStorage.removeItem(OFFLINE_STORAGE_KEYS.activeEmail);
    localStorage.removeItem(OFFLINE_STORAGE_KEYS.activeName);
  } catch {}
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const COMPANY_BOOKS_STORAGE_KEY = 'medi_solution_company_books_v1';
const COMPANY_ACTIVE_BOOK_KEY = 'medi_solution_active_company_v1';

function readCompanyBooks(): CompanyBookProfile[] {
  try {
    const raw = localStorage.getItem(COMPANY_BOOKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CompanyBookProfile[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return [
    {
      id: 'COMP-MAIN',
      name: 'Main Store Book',
      tagline: '',
      currency: 'PKR',
      updatedAt: new Date().toISOString(),
    },
  ];
}

function writeCompanyBooks(books: CompanyBookProfile[]): void {
  try {
    localStorage.setItem(COMPANY_BOOKS_STORAGE_KEY, JSON.stringify(books));
  } catch {}
}

function readActiveCompanyBookId(books: CompanyBookProfile[]): string {
  try {
    const saved = localStorage.getItem(COMPANY_ACTIVE_BOOK_KEY);
    if (saved && books.some((b) => b.id === saved)) return saved;
  } catch {}
  return books[0]?.id || 'COMP-MAIN';
}

function writeActiveCompanyBookId(id: string): void {
  try {
    localStorage.setItem(COMPANY_ACTIVE_BOOK_KEY, id);
  } catch {}
}

function readCompanyBookData(bookId: string): PosStateData | null {
  try {
    const raw = localStorage.getItem(`medi_solution_company_data_v1_${bookId}`);
    if (!raw) return null;
    return normalizePosState(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCompanyBookData(bookId: string, data: PosStateData): void {
  try {
    localStorage.setItem(`medi_solution_company_data_v1_${bookId}`, JSON.stringify(data));
  } catch {}
}

function getInitialPosData(): PosStateData {
  return {
    medicines: getDefaultMedicinesForBusiness('pharmacy'),
    sales: [],
    khataPayments: [],
    khataParties: [],
    khataEntries: [],
    cashbookEntries: [],
    heldBills: [],
    store: getDefaultStore(),
    categories: getDefaultCategories(),
    shift: getDefaultShift(),
    shiftHistory: [],
    currency: 'PKR',
    hideProfit: false,
    vyaparSettings: getDefaultVyaparSettings(),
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
  };
}

function ensureStoreDetailsPreserved(
  uid: string | null,
  data: PosStateData,
  fallbackStore?: StoreSettings | null
): PosStateData {
  if (!isStoreDetailsUnconfigured(data.store)) {
    writeSavedStoreDetails(uid, data.store);
    if (uid) {
      writeStoreConfiguredFlag(uid, true);
    }
    return data;
  }
  const savedStore = readSavedStoreDetails(uid);
  if (savedStore && !isStoreDetailsUnconfigured(savedStore)) {
    if (uid) {
      writeStoreConfiguredFlag(uid, true);
    }
    return {
      ...data,
      store: savedStore,
    };
  }
  if (fallbackStore && !isStoreDetailsUnconfigured(fallbackStore)) {
    writeSavedStoreDetails(uid, fallbackStore);
    if (uid) {
      writeStoreConfiguredFlag(uid, true);
    }
    return {
      ...data,
      store: fallbackStore,
    };
  }
  return data;
}

function readUserLocalCache(uid: string | null): PosStateData | null {
  if (!uid) return null;
  try {
    const keys = getUserStorageKeys(uid);
    const cachedRaw = localStorage.getItem(keys.cache);
    if (!cachedRaw) return null;
    const normalized = normalizePosState(JSON.parse(cachedRaw));
    return ensureStoreDetailsPreserved(uid, normalized);
  } catch {
    return null;
  }
}

function writeUserLocalCache(uid: string | null, data: PosStateData): void {
  if (!uid) return;
  try {
    const preserved = ensureStoreDetailsPreserved(uid, data);
    const keys = getUserStorageKeys(uid);
    localStorage.setItem(keys.cache, JSON.stringify(preserved));
  } catch {}
}

function readUserPendingState(uid: string | null): {
  pendingSync: boolean;
  pendingCount: number;
  lastBackupAt: string | null;
} {
  if (!uid) {
    return { pendingSync: false, pendingCount: 0, lastBackupAt: null };
  }
  try {
    const keys = getUserStorageKeys(uid);
    const pendingFlag = localStorage.getItem(keys.pendingSync) === 'true';
    const rawCount = Number(localStorage.getItem(keys.pendingCount) || '0');
    const pendingCount =
      Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : pendingFlag ? 1 : 0;
    return {
      pendingSync: pendingFlag || pendingCount > 0,
      pendingCount,
      lastBackupAt: localStorage.getItem(keys.lastBackup),
    };
  } catch {
    return { pendingSync: false, pendingCount: 0, lastBackupAt: null };
  }
}

function clearUserLocalCache(uid: string | null): void {
  if (!uid) return;
  try {
    const keys = getUserStorageKeys(uid);
    localStorage.removeItem(keys.cache);
    localStorage.removeItem(keys.pendingSync);
    localStorage.removeItem(keys.pendingCount);
    localStorage.removeItem(keys.lastBackup);
    localStorage.removeItem(keys.localUpdatedAt);
    localStorage.removeItem(keys.pendingDeletes);
    localStorage.removeItem(`medi_solution_khata_activity_${uid}`);
  } catch {}
}

function readKhataActivityMap(uid: string | null | undefined): Record<string, number> {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`medi_solution_khata_activity_${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k.trim().toLowerCase()] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeKhataActivityMap(uid: string | null | undefined, map: Record<string, number>): void {
  if (!uid) return;
  try {
    localStorage.setItem(`medi_solution_khata_activity_${uid}`, JSON.stringify(map));
  } catch {}
}

export default function App() {
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocumentType | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseLegalRouteFromLocation(
      window.location.pathname,
      window.location.hash,
      window.location.search
    );
  });
  const activeLegalDocRef = useRef<LegalDocumentType | null>(activeLegalDoc);
  activeLegalDocRef.current = activeLegalDoc;

  const openLegalDoc = useCallback((doc: LegalDocumentType) => {
    const targetPath = getLegalPath(doc);
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      try {
        window.history.pushState({ legalDoc: doc }, '', targetPath);
      } catch {
        // Ignore history push errors in restricted frames
      }
    }
    setActiveLegalDoc(doc);
  }, []);

  const closeLegalDoc = useCallback(() => {
    if (typeof window !== 'undefined') {
      const currentLegal = parseLegalRouteFromLocation(
        window.location.pathname,
        window.location.hash,
        window.location.search
      );
      if (currentLegal) {
        try {
          window.history.pushState(null, '', '/');
        } catch {
          // Ignore history push errors in restricted frames
        }
      }
    }
    setActiveLegalDoc(null);
  }, []);

  useEffect(() => {
    const syncRoutesFromUrl = () => {
      setActiveLegalDoc(
        parseLegalRouteFromLocation(
          window.location.pathname,
          window.location.hash,
          window.location.search
        )
      );
    };
    window.addEventListener('popstate', syncRoutesFromUrl);
    window.addEventListener('hashchange', syncRoutesFromUrl);
    return () => {
      window.removeEventListener('popstate', syncRoutesFromUrl);
      window.removeEventListener('hashchange', syncRoutesFromUrl);
    };
  }, []);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [booting, setBooting] = useState<boolean>(true);
  const [activeSessionUid, setActiveSessionUid] = useState<string | null>(() =>
    readActiveOfflineSession()?.uid || null
  );
  const [offlineSessionMeta, setOfflineSessionMeta] = useState<ActiveOfflineSession | null>(() =>
    readActiveOfflineSession()
  );
  const [rememberedAccount, setRememberedAccount] = useState<RememberedAccount | null>(() =>
    readRememberedAccount()
  );
  const [serverHasPasswordCredentials, setServerHasPasswordCredentials] = useState<boolean>(true);
  const [setupCredentialsModalOpen, setSetupCredentialsModalOpen] = useState<boolean>(false);
  const [setupCredentialsDefaultUsername, setSetupCredentialsDefaultUsername] = useState<string>('');
  const [setupCredentialsLinkedEmail, setSetupCredentialsLinkedEmail] = useState<string>('');
  const posSessionTokenRef = useRef<string | null>(readPosSessionToken());
  const [authTokenVersion, setAuthTokenVersion] = useState<number>(0);

  const [posData, setPosData] = useState<PosStateData>(getInitialPosData);
  const [activeTab, setActiveTab] = useState<MainTab>(
    () => readPersistedNavigationState().activeTab
  );
  const [khataSection, setKhataSection] = useState<PersistedKhataSection>(
    () => readPersistedNavigationState().khataSection
  );
  const [khataBulkRemindersOpen, setKhataBulkRemindersOpen] = useState(false);
  const [vyaparSubTabRequest, setVyaparSubTabRequest] = useState<{
    tab: VyaparSuiteSubTab;
    accountingSubTab?: AccountingSubTab;
    seq: number;
  } | null>(null);
  const [posMobilePane, setPosMobilePane] = useState<PosMobilePane>('catalog');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [qtyModalOpen, setQtyModalOpen] = useState(false);

  // POS Terminal Working State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [editingSaleSnapshot, setEditingSaleSnapshot] = useState<Sale | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [billDateInput, setBillDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [linkedKhataKey, setLinkedKhataKey] = useState<string | null>(null);
  const [overallDiscValue, setOverallDiscValue] = useState(0);
  const [overallDiscType, setOverallDiscType] = useState<'rs' | 'pct'>('rs');
  const [serviceFee, setServiceFee] = useState(0);
  const [serviceFeeNote, setServiceFeeNote] = useState(
    () => getBusinessProfile(posData.store).labels.serviceFeeDefaultNote
  );
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [gstRate, setGstRate] = useState(0);
  const [roundOffMode, setRoundOffMode] = useState<RoundOffMode>('exact');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [cashTendered, setCashTendered] = useState('');
  const [invoiceType, setInvoiceType] = useState<'gst' | 'non_gst'>('gst');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [priceTier, setPriceTier] = useState<PriceTier>('retail');
  const [routeArea, setRouteArea] = useState('');
  const [salesmanName, setSalesmanName] = useState('');

  // Standalone Local & Server Sync State
  const [serverSyncing, setServerSyncing] = useState<boolean>(false);
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [syncSessionExpired, setSyncSessionExpired] = useState<boolean>(false);
  const [reconnectSyncModalOpen, setReconnectSyncModalOpen] = useState<boolean>(false);
  const lastServerSyncErrorRef = useRef<SyncFailureReason>(null);

  // Auto-Sync State (permanently locked ON so store changes can never stop saving)
  const [autoSync, setAutoSync] = useState<boolean>(() => {
    try {
      localStorage.setItem(OFFLINE_STORAGE_KEYS.autoSync, 'true');
      localStorage.setItem(DRIVE_AUTO_BACKUP_LOCKED_KEY, 'true');
    } catch {}
    return true;
  });
  const [pendingSync, setPendingSync] = useState<boolean>(false);
  const [pendingChangesCount, setPendingChangesCount] = useState<number>(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [requiredUpdate, setRequiredUpdate] = useState<RequiredUpdateInfo | null>(() =>
    readPersistedRequiredUpdate()
  );

  useEffect(() => {
    let active = true;
    const runCheck = () => {
      void checkForMandatoryUpdate().then((info) => {
        if (active) setRequiredUpdate(info);
      });
    };
    runCheck();
    const handleOnline = () => runCheck();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') runCheck();
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [showActivationModal, setShowActivationModal] = useState(false);

  useEffect(() => {
    let active = true;
    const refreshLicense = async () => {
      const status = await getLicenseStatus();
      if (active) setLicenseStatus(status);
      if (status.status === 'activated' && typeof navigator !== 'undefined' && navigator.onLine) {
        const revoked = await checkRemoteRevocation();
        if (revoked && active) {
          const updated = await getLicenseStatus();
          if (active) setLicenseStatus(updated);
        }
      }
    };
    void refreshLicense();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshLicense();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [driveLastSyncAt, setDriveLastSyncAt] = useState<string | null>(null);
  const [driveSyncing, setDriveSyncing] = useState<boolean>(false);
  const [drivePendingBackup, setDrivePendingBackup] = useState<boolean>(false);
  const [driveNeedsReconnect, setDriveNeedsReconnect] = useState<boolean>(false);
  const [driveSyncError, setDriveSyncError] = useState<string>('');

  // Modals State
  const [appTheme, setAppTheme] = useState<AppTheme>(() => readSavedTheme());
  const [highlightedMedId, setHighlightedMedId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [khataActivityMap, setKhataActivityMap] = useState<Record<string, number>>(() =>
    readKhataActivityMap(readActiveOfflineSession()?.uid || null)
  );
  const khataActivityMapRef = useRef<Record<string, number>>(khataActivityMap);
  const [highlightedKhataKey, setHighlightedKhataKey] = useState<string | null>(null);
  const khataHighlightTimerRef = useRef<number | null>(null);
  const [khataSortResetSeq, setKhataSortResetSeq] = useState<number>(0);
  const [medicineModalOpen, setMedicineModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [restockingMedicine, setRestockingMedicine] = useState<Medicine | null>(null);
  const [batchSelectPrompt, setBatchSelectPrompt] = useState<{
    barcode: string;
    batches: Medicine[];
  } | null>(null);
  const [medicineInitialBarcode, setMedicineInitialBarcode] = useState<string | null>(null);
  const [scannedBarcodeForModal, setScannedBarcodeForModal] = useState<{ code: string; seq: number } | null>(null);
  const [barcodeScannerMode, setBarcodeScannerMode] = useState<'pos' | 'inventory' | 'medicine_field' | null>(null);
  const [lastScannedBanner, setLastScannedBanner] = useState<string | null>(null);
  const [calcInjectedCost, setCalcInjectedCost] = useState<number | null>(null);
  const [calcInjectedRetail, setCalcInjectedRetail] = useState<number | null>(null);
  const [medicineSortResetSeq, setMedicineSortResetSeq] = useState<number>(0);
  const [activePrintDoc, setActivePrintDoc] = useState<ActivePrintDocument | null>(null);
  const [udhaarPayAccountKey, setUdhaarPayAccountKey] = useState<string | null>(null);
  const [statementAccountKey, setStatementAccountKey] = useState<string | null>(null);
  const [inspectedKhataBillId, setInspectedKhataBillId] = useState<string | null>(null);
  const [addPartyState, setAddPartyState] = useState<{
    open: boolean;
    initialType: KhataPartyType;
    editingAccount: GroupedKhataAccount | null;
  }>({ open: false, initialType: 'customer', editingAccount: null });
  const [khataEntryState, setKhataEntryState] = useState<{
    open: boolean;
    accountKey: string | null;
    initialType: 'gave' | 'got';
    editingEntry: KhataEntry | null;
  }>({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
  const [khataQuickBillState, setKhataQuickBillState] = useState<{
    accountKey: string;
    initialMode: 'new' | 'append';
    initialTargetSaleId?: string | null;
    editingSale?: Sale | null;
    autoImportPosCart?: boolean;
  } | null>(null);
  const [cashbookModalState, setCashbookModalState] = useState<{
    open: boolean;
    initialType: 'in' | 'out';
    editingEntry: CashbookEntry | null;
  }>({ open: false, initialType: 'in', editingEntry: null });
  const [heldBillsModalOpen, setHeldBillsModalOpen] = useState(false);
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [businessSwitcherOpen, setBusinessSwitcherOpen] = useState(false);
  const [firstTimeStoreSetup, setFirstTimeStoreSetup] = useState(false);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [calcModalOpen, setCalcModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [stockAdjModalState, setStockAdjModalState] = useState<{
    open: boolean;
    tab: 'adjustment' | 'csv';
  }>({ open: false, tab: 'adjustment' });
  const [quickAddStockOpen, setQuickAddStockOpen] = useState(false);
  const [barcodeLabelsOpen, setBarcodeLabelsOpen] = useState(false);
  const [companyBooks, setCompanyBooks] = useState<CompanyBookProfile[]>(() => readCompanyBooks());
  const [activeCompanyId, setActiveCompanyId] = useState<string>(() =>
    readActiveCompanyBookId(readCompanyBooks())
  );
  const [editDiscountSale, setEditDiscountSale] = useState<Sale | null>(null);
  const [saleReturnModalState, setSaleReturnModalState] = useState<{
    open: boolean;
    sale: Sale | null;
    mode?: 'invoice' | 'direct';
  }>({ open: false, sale: null });
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const clientIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  );
  const serverRevisionRef = useRef<number>(0);
  const lastServerSavedAtRef = useRef<string | null>(null);
  const lastDriveModifiedTimeRef = useRef<string | null>(null);
  const lastDrivePushedTimeRef = useRef<string | null>(null);
  const driveTokenRefreshAttemptAtRef = useRef<number>(0);
  const wsConnectedRef = useRef<boolean>(false);
  const sseConnectedRef = useRef<boolean>(false);
  const reconnectLiveStreamsRef = useRef<(() => void) | null>(null);
  const serverPullInFlightRef = useRef<boolean>(false);
  const drivePullInFlightRef = useRef<boolean>(false);
  const driveUploadInFlightRef = useRef<boolean>(false);
  const driveUploadQueuedRef = useRef<boolean>(false);
  const driveUploadLatestSnapshotRef = useRef<PosStateData | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  // Google Drive automatic sync is permanently locked ON
  const driveAutoBackupRef = useRef<boolean>(true);
  const driveSyncTimerRef = useRef<number | null>(null);
  const driveRetryTimerRef = useRef<number | null>(null);
  const driveRetryAttemptRef = useRef<number>(0);
  const drivePendingBackupRef = useRef<boolean>(false);
  const rateLimitBackoffUntilRef = useRef<number>(0);
  const syncTimerRef = useRef<number | null>(null);
  const serverSyncTimerRef = useRef<number | null>(null);
  const localCacheTimerRef = useRef<number | null>(null);
  const pendingLocalCacheRef = useRef<{ uid: string; data: PosStateData } | null>(null);
  const serverSyncInFlightRef = useRef<boolean>(false);
  const serverSyncNeededAgainRef = useRef<boolean>(false);
  const serverSyncLatestArgsRef = useRef<{
    data: PosStateData;
    storeConfigured: boolean;
    tokenOverride?: string | null;
    forceReset?: boolean;
  } | null>(null);
  const posDataRef = useRef<PosStateData>(posData);
  const activeUidRef = useRef<string | null>(activeSessionUid);
  const autoSyncRef = useRef<boolean>(autoSync);
  const pendingSyncRef = useRef<boolean>(pendingSync);
  const pendingChangesCountRef = useRef<number>(pendingChangesCount);
  const isOnlineRef = useRef<boolean>(isOnline);
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  const pendingDeletesRef = useRef<PendingDeletesMap>(
    readPendingDeletes(readActiveOfflineSession()?.uid || null)
  );
  const dirtyIdsRef = useRef<DirtyCollectionIds>({});
  const [appUpdateReady, setAppUpdateReady] = useState(false);
  const historyGuardReadyRef = useRef<boolean>(false);
  const hasGestureBackedGuardRef = useRef<boolean>(false);
  const allowingExitRef = useRef<boolean>(false);
  const lastRootBackAtRef = useRef<number>(0);

  const backNavSnapshot: BackNavSnapshot = {
    isAuthenticated,
    confirmDialogOpen: Boolean(confirmDialog),
    barcodeScannerOpen: Boolean(barcodeScannerMode),
    batchSelectOpen: Boolean(batchSelectPrompt),
    barcodeLabelsOpen,
    stockAdjModalOpen: stockAdjModalState.open,
    quickAddStockModalOpen: quickAddStockOpen,
    restockModalOpen: Boolean(restockingMedicine),
    calcModalOpen,
    activePrintDocOpen: Boolean(activePrintDoc),
    editDiscountSaleOpen: Boolean(editDiscountSale),
    saleReturnModalOpen: saleReturnModalState.open,
    medicineModalOpen,
    qtyModalOpen,
    khataQuickBillOpen: Boolean(khataQuickBillState),
    inspectedKhataBillOpen: Boolean(inspectedKhataBillId),
    khataEntryModalOpen: khataEntryState.open,
    cashbookEntryModalOpen: cashbookModalState.open,
    addPartyModalOpen: addPartyState.open,
    udhaarPayAccountOpen: Boolean(udhaarPayAccountKey),
    statementAccountOpen: Boolean(statementAccountKey),
    khataBulkRemindersOpen,
    heldBillsModalOpen,
    storeModalOpen,
    shiftModalOpen,
    backupModalOpen,
    mobileMenuOpen,
    activeTab,
    posMobilePane,
    khataSection,
  };
  const backNavSnapshotRef = useRef<BackNavSnapshot>(backNavSnapshot);
  backNavSnapshotRef.current = backNavSnapshot;

  const currentWorkingDraft: PosWorkingDraft = {
    cart,
    customerName,
    customerPhone,
    doctorName,
    billDateInput,
    linkedKhataKey,
    overallDiscValue,
    overallDiscType,
    serviceFee,
    serviceFeeNote,
    deliveryFee,
    gstRate,
    roundOffMode,
    paymentMethod,
    cashTendered,
    activeTab,
    posMobilePane,
    invoiceType,
    ewayBillNo,
    vehicleNo,
    updatedAt: new Date().toISOString(),
  };
  const workingDraftRef = useRef<PosWorkingDraft>(currentWorkingDraft);
  workingDraftRef.current = currentWorkingDraft;
  const editingSaleSnapshotRef = useRef<Sale | null>(editingSaleSnapshot);
  editingSaleSnapshotRef.current = editingSaleSnapshot;
  const restoredWorkingDraftUidRef = useRef<string | null>(null);

  posDataRef.current = posData;
  activeUidRef.current = activeSessionUid;
  autoSyncRef.current = autoSync;
  pendingSyncRef.current = pendingSync;
  isOnlineRef.current = isOnline;
  isAuthenticatedRef.current = isAuthenticated;

  const notify = useCallback(
    (message: string, type: ToastMessage['type'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        if (prev.some((t) => t.message === message && t.type === type)) {
          return prev;
        }
        return [...prev.slice(-3), { id, message, type }];
      });
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const getApiAuthToken = useCallback(async (): Promise<string | null> => {
    return posSessionTokenRef.current;
  }, []);

  const refreshSessionTokenFromServer = useCallback(async (): Promise<string | null> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    try {
      const currentToken = posSessionTokenRef.current;
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(currentToken ? { 'X-Pos-Session-Token': currentToken } : {}),
        },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        authenticated?: boolean;
        uid?: string;
        token?: string;
      };
      if (!json.ok || !json.authenticated || !json.uid || !json.token) {
        return null;
      }
      if (activeUidRef.current && json.uid !== activeUidRef.current) {
        return null;
      }
      posSessionTokenRef.current = json.token;
      savePosSessionToken(json.token);
      setDriveProxyPosToken(json.token);
      setAuthTokenVersion((v) => v + 1);
      setSyncSessionExpired(false);
      lastServerSyncErrorRef.current = null;
      return json.token;
    } catch {
      return null;
    }
  }, []);

  const broadcastToSameOriginTabs = useCallback(
    (data: PosStateData, revision: number, savedAt?: string | null) => {
      const ch = broadcastChannelRef.current;
      if (!ch) return;
      try {
        ch.postMessage({
          type: 'tab:updated',
          clientId: clientIdRef.current,
          revision,
          savedAt: savedAt || new Date().toISOString(),
          posData: data,
        });
      } catch {
        // Ignore BroadcastChannel serialization errors
      }
    },
    []
  );

  const applyRemotePosData = useCallback(
    (
      remoteData: PosStateData,
      meta?: {
        revision?: number;
        savedAt?: string | null;
        storeConfigured?: boolean;
        source?: 'ws' | 'server' | 'drive' | 'tab';
        exactServerReconciled?: boolean;
      }
    ) => {
      const uid = activeUidRef.current;
      const hasLocalUnsynced =
        hasAnyDirtyChanges(dirtyIdsRef.current) ||
        hasAnyPendingDeletes(pendingDeletesRef.current);

      const mergedRaw = meta?.exactServerReconciled
        ? remoteData
        : mergePosStatesNonDestructive({
            local: posDataRef.current,
            remote: remoteData,
            pendingDeletes: pendingDeletesRef.current,
            dirtyIds: dirtyIdsRef.current,
            preferRemoteForClean: true,
            trustRemoteDeletions: false,
          });

      const nextData = uid
        ? ensureStoreDetailsPreserved(uid, mergedRaw, posDataRef.current.store)
        : mergedRaw;

      posDataRef.current = nextData;
      setPosData(nextData);

      if (uid) {
        writeUserLocalCache(uid, nextData);
        if (!isStoreDetailsUnconfigured(nextData.store)) {
          writeSavedStoreDetails(uid, nextData.store);
          writeStoreConfiguredFlag(uid, true);
        } else if (meta?.storeConfigured) {
          writeStoreConfiguredFlag(uid, true);
        }
      }

      if (typeof meta?.revision === 'number' && meta.revision >= 0) {
        const incomingMs = meta?.savedAt ? Date.parse(meta.savedAt) : NaN;
        const currentMs = lastServerSavedAtRef.current
          ? Date.parse(lastServerSavedAtRef.current)
          : NaN;
        if (
          meta.revision > serverRevisionRef.current ||
          (Number.isFinite(incomingMs) && (!Number.isFinite(currentMs) || incomingMs > currentMs))
        ) {
          serverRevisionRef.current = meta.revision;
        }
      }
      if (meta?.savedAt) {
        const incomingMs = Date.parse(meta.savedAt);
        const currentMs = lastServerSavedAtRef.current
          ? Date.parse(lastServerSavedAtRef.current)
          : NaN;
        if (!Number.isFinite(currentMs) || (Number.isFinite(incomingMs) && incomingMs >= currentMs)) {
          lastServerSavedAtRef.current = meta.savedAt;
        }
        setLastBackupAt(meta.savedAt);
        if (uid) {
          try {
            localStorage.setItem(getUserStorageKeys(uid).lastBackup, meta.savedAt);
          } catch {}
        }
      }
      if (!hasLocalUnsynced) {
        setPendingSync(false);
        pendingSyncRef.current = false;
        pendingChangesCountRef.current = 0;
        setPendingChangesCount(0);
        if (uid) {
          try {
            localStorage.removeItem(getUserStorageKeys(uid).pendingSync);
            localStorage.setItem(getUserStorageKeys(uid).pendingCount, '0');
          } catch {}
        }
      }
    },
    []
  );

  const syncStoreToServer = useCallback(
    async (
      data: PosStateData,
      storeConfigured: boolean,
      tokenOverride?: string | null,
      options?: { forceReset?: boolean }
    ): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        lastServerSyncErrorRef.current = 'offline';
        return false;
      }
      if (serverSyncInFlightRef.current) {
        serverSyncNeededAgainRef.current = true;
        serverSyncLatestArgsRef.current = {
          data,
          storeConfigured,
          tokenOverride,
          forceReset: options?.forceReset,
        };
        return true;
      }

      serverSyncInFlightRef.current = true;
      serverSyncNeededAgainRef.current = false;
      setServerSyncing(true);
      const pendingDeletesSnapshot = pendingDeletesRef.current;
      const dirtySnapshot = serializeDirtyIds(dirtyIdsRef.current);
      try {
        let token = tokenOverride || (await getApiAuthToken());
        if (!token) {
          token = await refreshSessionTokenFromServer();
        }
        if (!token) {
          lastServerSyncErrorRef.current = 'network_error';
          return false;
        }
        const postStoreState = async (authToken: string) =>
          fetch('/api/store/state', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              'X-Pos-Session-Token': authToken,
            },
            credentials: 'same-origin',
            cache: 'no-store',
            body: JSON.stringify({
              posData: data,
              storeConfigured,
              baseRevision: serverRevisionRef.current,
              clientId: clientIdRef.current,
              pendingDeletes: pendingDeletesSnapshot,
              dirtyIds: dirtySnapshot,
              forceReset: Boolean(options?.forceReset),
            }),
          });

        let res = await postStoreState(token);
        if (res.status === 401) {
          // Retry once after attempting a silent HttpOnly-cookie session refresh
          const refreshedToken = await refreshSessionTokenFromServer();
          if (refreshedToken && refreshedToken !== token) {
            token = refreshedToken;
            res = await postStoreState(token);
          }
        }
        if (res.status === 401 || res.status === 403) {
          lastServerSyncErrorRef.current = 'network_error';
          return false;
        }
        if (!res.ok) {
          lastServerSyncErrorRef.current = classifySyncHttpStatus(res.status);
          return false;
        }

        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          savedAt?: string;
          revision?: number;
          merged?: boolean;
          blockedEmptyOverwrite?: boolean;
          posData?: unknown;
          storeConfigured?: boolean;
        };

        lastServerSyncErrorRef.current = null;
        setSyncSessionExpired(false);

        if (typeof json.revision === 'number' && json.revision >= 0) {
          serverRevisionRef.current = json.revision;
        }
        if (json.savedAt) {
          lastServerSavedAtRef.current = json.savedAt;
        }

        const uid = activeUidRef.current;
        const remainingDeletes = subtractPendingDeletes(
          pendingDeletesRef.current,
          pendingDeletesSnapshot
        );
        pendingDeletesRef.current = remainingDeletes;
        if (uid) {
          writePendingDeletes(uid, remainingDeletes);
        }

        if (!serverSyncNeededAgainRef.current) {
          dirtyIdsRef.current = {};
        }

        if ((json.merged || json.blockedEmptyOverwrite) && json.posData) {
          const reconciled = normalizePosState(json.posData);
          applyRemotePosData(reconciled, {
            revision: json.revision,
            savedAt: json.savedAt,
            storeConfigured: json.storeConfigured,
            source: 'server',
            exactServerReconciled: !serverSyncNeededAgainRef.current,
          });
          broadcastToSameOriginTabs(reconciled, serverRevisionRef.current, json.savedAt);
        } else {
          broadcastToSameOriginTabs(data, serverRevisionRef.current, json.savedAt);
        }

        return true;
      } catch {
        lastServerSyncErrorRef.current = 'network_error';
        return false;
      } finally {
        serverSyncInFlightRef.current = false;
        setServerSyncing(false);
        if (serverSyncNeededAgainRef.current && navigator.onLine) {
          const queued = serverSyncLatestArgsRef.current;
          serverSyncNeededAgainRef.current = false;
          serverSyncLatestArgsRef.current = null;
          if (queued) {
            void syncStoreToServer(
              queued.data,
              queued.storeConfigured,
              queued.tokenOverride,
              { forceReset: queued.forceReset }
            );
          }
        }
      }
    },
    [applyRemotePosData, broadcastToSameOriginTabs, getApiAuthToken, refreshSessionTokenFromServer]
  );

  const loadStoreFromServer = useCallback(
    async (
      tokenOverride?: string | null
    ): Promise<{
      posData: PosStateData;
      storeConfigured: boolean;
      savedAt: string | null;
      revision: number;
      updatedByClientId: string | null;
    } | null> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
      const token = tokenOverride || (await getApiAuthToken());
      if (!token) return null;
      try {
        const res = await fetch('/api/store/state', {
          method: 'GET',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            'X-Pos-Session-Token': token,
          },
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const mintedToken = res.headers.get('X-Pos-Session-Token');
        if (mintedToken && mintedToken !== posSessionTokenRef.current) {
          posSessionTokenRef.current = mintedToken;
          savePosSessionToken(mintedToken);
          setDriveProxyPosToken(mintedToken);
          setAuthTokenVersion((v) => v + 1);
        }
        if (!res.ok) return null;
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          exists?: boolean;
          posData?: unknown;
          storeConfigured?: boolean;
          savedAt?: string | null;
          revision?: number;
          updatedByClientId?: string | null;
        };
        if (!json.ok || !json.exists || !json.posData) return null;
        const rev =
          typeof json.revision === 'number' && Number.isFinite(json.revision)
            ? json.revision
            : 1;
        return {
          posData: normalizePosState(json.posData),
          storeConfigured: Boolean(json.storeConfigured),
          savedAt: json.savedAt || null,
          revision: rev,
          updatedByClientId: json.updatedByClientId || null,
        };
      } catch {
        return null;
      }
    },
    [getApiAuthToken]
  );

  const pullLatestFromServer = useCallback(
    async (options?: {
      force?: boolean;
      forceVersionCheck?: boolean;
      tokenOverride?: string | null;
    }): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
      if (!isAuthenticatedRef.current && !options?.tokenOverride) return false;
      if (serverPullInFlightRef.current) return false;
      if (serverSyncInFlightRef.current && !options?.force && !options?.forceVersionCheck) {
        return false;
      }

      const token = options?.tokenOverride || (await getApiAuthToken());
      if (!token) return false;

      if (!options?.force && Date.now() < rateLimitBackoffUntilRef.current) {
        return false;
      }

      serverPullInFlightRef.current = true;
      try {
        if (!options?.force) {
          const versionRes = await fetch('/api/store/version', {
            method: 'GET',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              'X-Pos-Session-Token': token,
            },
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (versionRes.status === 429) {
            rateLimitBackoffUntilRef.current = Date.now() + 60_000;
            return false;
          }
          if (!versionRes.ok) return false;
          const versionJson = (await versionRes.json().catch(() => ({}))) as {
            ok?: boolean;
            exists?: boolean;
            revision?: number;
            savedAt?: string | null;
            updatedByClientId?: string | null;
          };
          if (!versionJson.ok || !versionJson.exists) return false;
          const remoteRev = Number(versionJson.revision) || 0;
          if (
            versionJson.updatedByClientId &&
            versionJson.updatedByClientId === clientIdRef.current
          ) {
            serverRevisionRef.current = remoteRev;
            if (versionJson.savedAt) {
              lastServerSavedAtRef.current = versionJson.savedAt;
            }
            return false;
          }
          if (
            !shouldAcceptRemoteStoreVersion({
              remoteRevision: remoteRev,
              remoteSavedAt: versionJson.savedAt || null,
              localRevision: serverRevisionRef.current,
              localSavedAt: lastServerSavedAtRef.current,
              updatedByClientId: versionJson.updatedByClientId || null,
              localClientId: clientIdRef.current,
            })
          ) {
            return false;
          }
        }

        const snapshot = await loadStoreFromServer(token);
        if (!snapshot) return false;
        if (
          !options?.force &&
          !shouldAcceptRemoteStoreVersion({
            remoteRevision: snapshot.revision,
            remoteSavedAt: snapshot.savedAt,
            localRevision: serverRevisionRef.current,
            localSavedAt: lastServerSavedAtRef.current,
            updatedByClientId: snapshot.updatedByClientId,
            localClientId: clientIdRef.current,
          })
        ) {
          return false;
        }
        applyRemotePosData(snapshot.posData, {
          revision: snapshot.revision,
          savedAt: snapshot.savedAt,
          storeConfigured: snapshot.storeConfigured,
          source: 'server',
        });
        return true;
      } catch {
        return false;
      } finally {
        serverPullInFlightRef.current = false;
      }
    },
    [applyRemotePosData, getApiAuthToken, loadStoreFromServer]
  );

  const markBackupCompleteForUid = useCallback((uid: string | null | undefined, savedIso?: string) => {
    const ts = savedIso || new Date().toISOString();
    setLastBackupAt(ts);
    setPendingSync(false);
    pendingSyncRef.current = false;
    setPendingChangesCount(0);
    if (uid) {
      const uKeys = getUserStorageKeys(uid);
      try {
        localStorage.setItem(uKeys.lastBackup, ts);
        localStorage.removeItem(uKeys.pendingSync);
        localStorage.setItem(uKeys.pendingCount, '0');
      } catch {}
    }
  }, []);

  const buildCurrentAccountCredentials = useCallback((): BackupPayload['accountCredentials'] => {
    const currentUid = activeUidRef.current;
    if (!currentUid) return undefined;
    const localAcc = findLocalCredentialAccountByUid(currentUid);
    const rem = readRememberedAccount();
    const matchedRem = rem?.uid === currentUid ? rem : null;
    const activeOffline = readActiveOfflineSession();
    const matchedOffline = activeOffline?.uid === currentUid ? activeOffline : null;
    const email =
      offlineSessionMeta?.email ||
      matchedOffline?.email ||
      localAcc?.email ||
      matchedRem?.email ||
      '';
    const username =
      localAcc?.username ||
      matchedRem?.username ||
      offlineSessionMeta?.name ||
      matchedOffline?.name ||
      '';
    const passwordVerifier = localAcc?.passwordVerifier || matchedRem?.passwordVerifier || '';
    if (!email && !username) return undefined;
    return {
      uid: currentUid,
      email,
      username,
      passwordVerifier: passwordVerifier || undefined,
    };
  }, [offlineSessionMeta?.email, offlineSessionMeta?.name]);

  const setDrivePendingFlag = useCallback((uid: string | null | undefined, pending: boolean) => {
    drivePendingBackupRef.current = pending;
    setDrivePendingBackup(pending);
    if (!uid) return;
    try {
      localStorage.setItem(getDrivePendingBackupStorageKey(uid), pending ? 'true' : 'false');
    } catch {}
  }, []);

  const recordDriveSyncedAt = useCallback(
    (uid: string | null | undefined, syncedIso: string) => {
      setDriveLastSyncAt(syncedIso);
      setDriveNeedsReconnect(false);
      setDriveSyncError('');
      driveRetryAttemptRef.current = 0;
      if (driveRetryTimerRef.current !== null) {
        window.clearTimeout(driveRetryTimerRef.current);
        driveRetryTimerRef.current = null;
      }
      setDrivePendingFlag(uid, false);
      if (uid) {
        try {
          localStorage.setItem(getDriveLastSyncStorageKey(uid), syncedIso);
        } catch {}
      }
    },
    [setDrivePendingFlag]
  );

  const pushAutoBackupToGoogleDrive = useCallback(
    async (snapshot?: PosStateData): Promise<boolean> => {
      const uid = activeUidRef.current;
      if (!isAuthenticatedRef.current) return false;
      const hasDriveLinked =
        hasActiveGoogleDriveSession() || Boolean(getSavedOrCurrentGoogleDriveAccount());
      if (!hasDriveLinked) return false;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setDrivePendingFlag(uid, true);
        return false;
      }

      if (driveUploadInFlightRef.current) {
        driveUploadQueuedRef.current = true;
        driveUploadLatestSnapshotRef.current = snapshot || posDataRef.current;
        setDrivePendingFlag(uid, true);
        return true;
      }

      const scheduleRetry = () => {
        if (driveRetryTimerRef.current !== null) {
          window.clearTimeout(driveRetryTimerRef.current);
        }
        const delayMs = resolveDriveAutoBackupRetryDelayMs(driveRetryAttemptRef.current);
        driveRetryAttemptRef.current = Math.min(driveRetryAttemptRef.current + 1, 8);
        driveRetryTimerRef.current = window.setTimeout(() => {
          driveRetryTimerRef.current = null;
          if (
            isAuthenticatedRef.current &&
            navigator.onLine &&
            drivePendingBackupRef.current &&
            (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount())
          ) {
            void pushAutoBackupToGoogleDrive(posDataRef.current);
          }
        }, delayMs);
      };

      driveUploadInFlightRef.current = true;
      driveUploadQueuedRef.current = false;
      let uploadSucceeded = false;
      setDriveSyncing(true);
      setDriveSyncError('');
      try {
        let ready = hasActiveGoogleDriveSession();
        if (!ready && getSavedOrCurrentGoogleDriveAccount()) {
          const refreshed = await refreshGoogleDriveSessionSilently({ force: true }).catch(() => null);
          ready = Boolean(refreshed);
        }
        if (!ready) {
          setDrivePendingFlag(uid, true);
          setDriveNeedsReconnect(true);
          return false;
        }

        const targetData = snapshot || posDataRef.current;
        const creds = buildCurrentAccountCredentials();
        const payload = buildBackupPayload(targetData, creds);
        const file = await syncAutoBackupToGoogleDrive(payload);
        const syncedAt = file?.modifiedTime || new Date().toISOString();
        lastDrivePushedTimeRef.current = syncedAt;
        lastDriveModifiedTimeRef.current = syncedAt;
        recordDriveSyncedAt(uid, syncedAt);
        if (!driveUploadQueuedRef.current) {
          markBackupCompleteForUid(uid, syncedAt);
        }
        uploadSucceeded = true;
        return true;
      } catch (err) {
        if (
          err instanceof DriveAuthExpiredError ||
          String((err as Error)?.message || '').toLowerCase().includes('session expired')
        ) {
          const refreshed = await refreshGoogleDriveSessionSilently({ force: true }).catch(() => null);
          if (refreshed) {
            try {
              const targetData = snapshot || posDataRef.current;
              const creds = buildCurrentAccountCredentials();
              const payload = buildBackupPayload(targetData, creds);
              const file = await syncAutoBackupToGoogleDrive(payload);
              const syncedAt = file?.modifiedTime || new Date().toISOString();
              lastDrivePushedTimeRef.current = syncedAt;
              lastDriveModifiedTimeRef.current = syncedAt;
              recordDriveSyncedAt(uid, syncedAt);
              if (!driveUploadQueuedRef.current) {
                markBackupCompleteForUid(uid, syncedAt);
              }
              return true;
            } catch (retryErr) {
              setDrivePendingFlag(uid, true);
              if (retryErr instanceof DriveAuthExpiredError || retryErr instanceof DrivePermissionError) {
                setDriveNeedsReconnect(true);
                setDriveSyncError(retryErr.message);
              } else if (isTransientDriveError(retryErr)) {
                scheduleRetry();
              }
              return false;
            }
          }
          setDrivePendingFlag(uid, true);
          setDriveNeedsReconnect(true);
          return false;
        }
        if (err instanceof DrivePermissionError) {
          setDrivePendingFlag(uid, true);
          setDriveNeedsReconnect(true);
          setDriveSyncError(err.message);
          return false;
        }
        setDrivePendingFlag(uid, true);
        setDriveSyncError(
          err instanceof Error ? err.message : 'Google Drive auto-backup failed; retrying automatically.'
        );
        if (isTransientDriveError(err)) {
          scheduleRetry();
        }
        return false;
      } finally {
        driveUploadInFlightRef.current = false;
        setDriveSyncing(false);
        if (driveUploadQueuedRef.current && navigator.onLine && isAuthenticatedRef.current) {
          const queuedSnap = driveUploadLatestSnapshotRef.current || posDataRef.current;
          driveUploadQueuedRef.current = false;
          driveUploadLatestSnapshotRef.current = null;
          if (uploadSucceeded) {
            void pushAutoBackupToGoogleDrive(queuedSnap);
          } else {
            driveUploadLatestSnapshotRef.current = queuedSnap;
            setDrivePendingFlag(uid, true);
            scheduleRetry();
          }
        }
      }
    },
    [buildCurrentAccountCredentials, markBackupCompleteForUid, recordDriveSyncedAt, setDrivePendingFlag]
  );

  const pullLatestFromDrive = useCallback(
    async (options?: { force?: boolean; hasLocalSnapshot?: boolean }): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
      if (!isAuthenticatedRef.current || !driveAutoBackupRef.current) return false;
      if (drivePullInFlightRef.current) return false;

      let ready = hasActiveGoogleDriveSession();
      if (!ready && getSavedOrCurrentGoogleDriveAccount()) {
        const now = Date.now();
        if (options?.force || now - driveTokenRefreshAttemptAtRef.current > 30000) {
          driveTokenRefreshAttemptAtRef.current = now;
          const restored = await refreshGoogleDriveSessionSilently().catch(() => null);
          ready = Boolean(restored);
        }
      }
      if (!ready) return false;

      drivePullInFlightRef.current = true;
      try {
        const activeStoreForPull = posDataRef.current.store;
        const result = await pullNewerDriveAutoBackup(
          options?.force ? null : lastDriveModifiedTimeRef.current,
          activeStoreForPull.name,
          resolveBusinessType(activeStoreForPull)
        );
        if (!result.exists || !result.file) return false;

        const remoteModifiedTime = result.file.modifiedTime || null;
        if (!lastDriveModifiedTimeRef.current && !options?.force && lastServerSavedAtRef.current) {
          const direction = resolveDriveVsLocalSyncDirection({
            driveModifiedTime: remoteModifiedTime,
            localSavedAt: lastServerSavedAtRef.current,
            hasLocalSnapshot: options?.hasLocalSnapshot ?? Boolean(lastServerSavedAtRef.current),
          });
          if (direction === 'push_drive') {
            if (remoteModifiedTime) {
              lastDriveModifiedTimeRef.current = remoteModifiedTime;
            }
            void pushAutoBackupToGoogleDrive(posDataRef.current);
            return false;
          }
          if (direction === 'in_sync') {
            if (remoteModifiedTime) {
              lastDriveModifiedTimeRef.current = remoteModifiedTime;
            }
            return false;
          }
        }

        if (!result.changed || !result.rawJson) {
          if (remoteModifiedTime && !lastDriveModifiedTimeRef.current) {
            lastDriveModifiedTimeRef.current = remoteModifiedTime;
          }
          return false;
        }

        if (
          !shouldApplyRemoteDriveSnapshot({
            remoteModifiedTime,
            lastAppliedModifiedTime: lastDriveModifiedTimeRef.current,
            lastPushedModifiedTime: lastDrivePushedTimeRef.current,
            force: options?.force,
          })
        ) {
          if (remoteModifiedTime) {
            lastDriveModifiedTimeRef.current = remoteModifiedTime;
          }
          return false;
        }

        const validated = validateBackupJson(result.rawJson);
        if (remoteModifiedTime) {
          lastDriveModifiedTimeRef.current = remoteModifiedTime;
        }

        const driveConfigured = !isStoreDetailsUnconfigured(validated.data.store);
        applyRemotePosData(validated.data, {
          savedAt: remoteModifiedTime || new Date().toISOString(),
          storeConfigured: driveConfigured,
          source: 'drive',
        });

        // Warm the current server instance (helps when Cloud Run switches instances or cold-starts)
        if (posSessionTokenRef.current && autoSyncRef.current) {
          void syncStoreToServer(posDataRef.current, driveConfigured || readStoreConfiguredFlag(activeUidRef.current));
        }

        return true;
      } catch {
        return false;
      } finally {
        drivePullInFlightRef.current = false;
      }
    },
    [applyRemotePosData, pushAutoBackupToGoogleDrive, syncStoreToServer]
  );

  const syncRememberedAccountInfo = useCallback(
    (params: {
      uid: string;
      email?: string;
      username?: string;
      phone?: string;
      storeName?: string;
      hasPassword?: boolean;
      passwordVerifier?: string;
    }) => {
      setRememberedAccount((prev) => {
        const localCred = findLocalCredentialAccountByUid(params.uid);
        const nextEmail = params.email || localCred?.email || prev?.email || '';
        const nextPhone =
          String(params.phone || localCred?.phone || (prev?.uid === params.uid ? prev?.phone : '') || '').trim();
        const emailPrefix = nextEmail
          ? nextEmail
              .split('@')[0]
              .replace(/[^a-zA-Z0-9_.-]/g, '_')
              .slice(0, 32)
          : '';
        const resolvedUsername = resolveValidUsernameCandidate(
          params.username,
          localCred?.username,
          prev?.uid === params.uid ? prev?.username : undefined,
          emailPrefix
        );
        const resolvedVerifier =
          params.passwordVerifier ||
          localCred?.passwordVerifier ||
          (prev?.uid === params.uid ? prev?.passwordVerifier : undefined);
        const storeName =
          params.storeName && params.storeName !== 'My Medical Store'
            ? params.storeName
            : prev?.uid === params.uid && prev?.storeName
            ? prev.storeName
            : localCred?.storeName || params.storeName || 'My Medical Store';

        if (resolvedUsername && resolvedVerifier) {
          saveLocalCredentialAccount({
            uid: params.uid,
            email: nextEmail,
            username: resolvedUsername,
            phone: nextPhone || undefined,
            passwordVerifier: resolvedVerifier,
            storeName,
          });
        }

        const next: RememberedAccount = {
          uid: params.uid,
          email: nextEmail,
          username: resolvedUsername,
          ...(nextPhone ? { phone: nextPhone } : {}),
          storeName,
          hasPassword: Boolean(params.hasPassword || resolvedVerifier || prev?.hasPassword),
          ...(resolvedVerifier ? { passwordVerifier: resolvedVerifier } : {}),
        };
        writeRememberedAccount(next);
        return next;
      });
    },
    []
  );

  const queueExplicitDeletes = useCallback(
    (col: SyncCollectionName, ids: string[]) => {
      const uid = activeUidRef.current;
      const next = addPendingDeletes(pendingDeletesRef.current, col, ids);
      pendingDeletesRef.current = next;
      if (uid) {
        writePendingDeletes(uid, next);
      }
    },
    []
  );

  const trackDirtyChanges = useCallback((prev: PosStateData, next: PosStateData) => {
    const dirty = dirtyIdsRef.current;
    if (
      prev.store !== next.store ||
      prev.categories !== next.categories ||
      prev.shift !== next.shift ||
      prev.currency !== next.currency ||
      prev.hideProfit !== next.hideProfit ||
      prev.vyaparSettings !== next.vyaparSettings
    ) {
      dirty.store = true;
    }

    const markDiff = <T extends { id: string }>(
      col: SyncCollectionName,
      prevArr: T[],
      nextArr: T[]
    ) => {
      if (prevArr === nextArr) return;
      const prevMap = new Map<string, T>();
      for (const p of prevArr) prevMap.set(p.id, p);
      let set = dirty[col];
      for (const n of nextArr) {
        if (prevMap.get(n.id) !== n) {
          if (!set) {
            set = new Set<string>();
            dirty[col] = set;
          }
          set.add(n.id);
        }
      }
    };

    markDiff('medicines', prev.medicines, next.medicines);
    markDiff('sales', prev.sales, next.sales);
    markDiff('khataPayments', prev.khataPayments, next.khataPayments);
    markDiff('khataParties', prev.khataParties || [], next.khataParties || []);
    markDiff('khataEntries', prev.khataEntries || [], next.khataEntries || []);
    markDiff('cashbookEntries', prev.cashbookEntries || [], next.cashbookEntries || []);
    markDiff('heldBills', prev.heldBills, next.heldBills);
    markDiff('shiftHistory', prev.shiftHistory, next.shiftHistory);
    markDiff('billingDocs', prev.billingDocs || [], next.billingDocs || []);
    markDiff('purchaseDocs', prev.purchaseDocs || [], next.purchaseDocs || []);
    markDiff('accountingEntries', prev.accountingEntries || [], next.accountingEntries || []);
    markDiff('bankAccounts', prev.bankAccounts || [], next.bankAccounts || []);
    markDiff('bankTransactions', prev.bankTransactions || [], next.bankTransactions || []);
    markDiff('cheques', prev.cheques || [], next.cheques || []);
    markDiff('loans', prev.loans || [], next.loans || []);
    markDiff('stockAdjustments', prev.stockAdjustments || [], next.stockAdjustments || []);
    markDiff('onlineOrders', prev.onlineOrders || [], next.onlineOrders || []);
    markDiff('staffMembers', prev.staffMembers || [], next.staffMembers || []);
  }, []);

  useEffect(() => {
    pendingChangesCountRef.current = pendingChangesCount;
  }, [pendingChangesCount]);

  const flushLocalCacheNow = useCallback(() => {
    if (localCacheTimerRef.current !== null) {
      window.clearTimeout(localCacheTimerRef.current);
      localCacheTimerRef.current = null;
    }
    const pending = pendingLocalCacheRef.current;
    pendingLocalCacheRef.current = null;
    if (!pending) return;
    writeUserLocalCache(pending.uid, pending.data);
  }, []);

  const scheduleLocalCacheWrite = useCallback((uid: string, data: PosStateData) => {
    pendingLocalCacheRef.current = { uid, data };
    if (localCacheTimerRef.current !== null) {
      window.clearTimeout(localCacheTimerRef.current);
    }
    localCacheTimerRef.current = window.setTimeout(() => {
      localCacheTimerRef.current = null;
      const pending = pendingLocalCacheRef.current;
      pendingLocalCacheRef.current = null;
      if (!pending) return;
      writeUserLocalCache(pending.uid, pending.data);
    }, 250);
  }, []);

  const commitPosData = useCallback(
    (updater: PosStateData | ((prev: PosStateData) => PosStateData)) => {
      const prev = posDataRef.current;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return;

      trackDirtyChanges(prev, next);
      posDataRef.current = next;
      setPosData(next);

      const uid = activeUidRef.current;
      const nowIso = new Date().toISOString();
      const nextPendingCount = pendingChangesCountRef.current + 1;
      pendingChangesCountRef.current = nextPendingCount;

      if (uid) {
        const uKeys = getUserStorageKeys(uid);
        scheduleLocalCacheWrite(uid, next);
        try {
          localStorage.setItem(uKeys.localUpdatedAt, nowIso);
          localStorage.setItem(uKeys.pendingSync, 'true');
          localStorage.setItem(uKeys.pendingCount, String(nextPendingCount));
        } catch {}
      }

      setPendingChangesCount(nextPendingCount);
      if (!pendingSyncRef.current) {
        pendingSyncRef.current = true;
        setPendingSync(true);
      }

      if (!navigator.onLine && isOnlineRef.current) {
        isOnlineRef.current = false;
        setIsOnline(false);
      }

      if (navigator.onLine && autoSyncRef.current) {
        if (serverSyncTimerRef.current) window.clearTimeout(serverSyncTimerRef.current);
        serverSyncTimerRef.current = window.setTimeout(() => {
          serverSyncTimerRef.current = null;
          const currentUid = activeUidRef.current;
          const configuredNow =
            readStoreConfiguredFlag(currentUid || null) ||
            !isStoreDetailsUnconfigured(posDataRef.current.store);
          void syncStoreToServer(posDataRef.current, configuredNow).then((ok) => {
            if (ok) {
              markBackupCompleteForUid(currentUid);
            }
          });
        }, 120);
      }

      if (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount()) {
        setDrivePendingFlag(activeUidRef.current, true);
        if (navigator.onLine) {
          if (driveSyncTimerRef.current) window.clearTimeout(driveSyncTimerRef.current);
          driveSyncTimerRef.current = window.setTimeout(() => {
            driveSyncTimerRef.current = null;
            void pushAutoBackupToGoogleDrive(posDataRef.current);
          }, 400);
        }
      }

      broadcastToSameOriginTabs(next, serverRevisionRef.current, nowIso);
    },
    [
      broadcastToSameOriginTabs,
      markBackupCompleteForUid,
      pushAutoBackupToGoogleDrive,
      scheduleLocalCacheWrite,
      setDrivePendingFlag,
      syncStoreToServer,
      trackDirtyChanges,
    ]
  );

  // Initial Boot Check: keep logged-in account open across refreshes/restarts until self-locked
  useEffect(() => {
    purgeLegacyCredentialStorage();
    let active = true;

    const enterCachedSession = (
      markOffline: boolean,
      allowEmptyFallbackForGoogle = false
    ): boolean => {
      const saved = readActiveOfflineSession();
      if (!saved) return false;
      const cached = readUserLocalCache(saved.uid);
      if (!cached && !(allowEmptyFallbackForGoogle && saved.uid.startsWith('gdrive_'))) {
        return false;
      }
      const preserved = ensureStoreDetailsPreserved(
        saved.uid,
        cached || getInitialPosData()
      );
      const pendingState = readUserPendingState(saved.uid);

      if (saved.uid.startsWith('gdrive_') && !getSavedOrCurrentGoogleDriveAccount()) {
        saveRememberedGoogleDriveAccount({
          uid: saved.uid.replace(/^gdrive_/, '') || saved.email || 'google_drive_user',
          email: saved.email || '',
          displayName: saved.name || saved.email || 'Google Drive Account',
          photoURL: '',
        });
      }

      const storedTokenForCache = readPosSessionToken();
      if (storedTokenForCache) {
        posSessionTokenRef.current = storedTokenForCache;
        setDriveProxyPosToken(storedTokenForCache);
      }

      setActiveSessionUid(saved.uid);
      activeUidRef.current = saved.uid;
      setOfflineSessionMeta(saved);
      setPosData(preserved);
      posDataRef.current = preserved;
      setPendingSync(pendingState.pendingSync);
      pendingSyncRef.current = pendingState.pendingSync;
      setPendingChangesCount(pendingState.pendingCount);
      setLastBackupAt(pendingState.lastBackupAt);
      if (markOffline) {
        setIsOnline(false);
        isOnlineRef.current = false;
      }
      setIsAuthenticated(true);
      isAuthenticatedRef.current = true;
      return true;
    };

    const boot = async () => {
      const isLocked = readSessionLockedFlag();
      const savedSession = readActiveOfflineSession();
      const storedPosToken = readPosSessionToken();
      if (storedPosToken) {
        posSessionTokenRef.current = storedPosToken;
        setDriveProxyPosToken(storedPosToken);
      }

      // If locked, render Login screen immediately in 0ms
      if (isLocked) {
        setIsAuthenticated(false);
        isAuthenticatedRef.current = false;
        if (active) setBooting(false);
        return;
      }

      // If the user has NOT clicked Lock and has a saved session, open immediately
      if (savedSession) {
        const openedFromCache = enterCachedSession(
          typeof navigator !== 'undefined' ? !navigator.onLine : false
        );
        if (openedFromCache && active) {
          setBooting(false);
        }
      }

      const isNativeOfflineApp =
        typeof window !== 'undefined' &&
        Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

      if (isNativeOfflineApp || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        enterCachedSession(true, true);
        if (active) setBooting(false);
        return;
      }

      try {
        // Check active server session via HttpOnly cookie or saved device token
        const sessionRes = await fetch('/api/auth/session', {
          method: 'POST',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(storedPosToken ? { 'X-Pos-Session-Token': storedPosToken } : {}),
          },
          credentials: 'same-origin',
          cache: 'no-store',
        }).catch(() => null);
        if (!active) return;

        const sessionJson = sessionRes
          ? ((await sessionRes.json().catch(() => ({}))) as {
              ok?: boolean;
              uid?: string;
              email?: string;
              username?: string;
              phone?: string;
              token?: string;
              hasCredentials?: boolean;
              passwordVerifier?: string;
              driveConnected?: boolean;
              driveAccount?: GoogleDriveAccount | null;
              driveExpiresAt?: number | null;
              error?: string;
            })
          : {};

        if (sessionJson.ok && sessionJson.uid) {
          const effectiveToken = sessionJson.token || storedPosToken || null;
          posSessionTokenRef.current = effectiveToken;
          savePosSessionToken(effectiveToken);
          setDriveProxyPosToken(effectiveToken);
          setAuthTokenVersion((v) => v + 1);
          setSyncSessionExpired(false);
          lastServerSyncErrorRef.current = null;
          if (
            sessionJson.driveConnected &&
            sessionJson.driveAccount &&
            typeof sessionJson.driveExpiresAt === 'number'
          ) {
            markServerDriveSessionActive(sessionJson.driveAccount, sessionJson.driveExpiresAt);
          }
          setServerHasPasswordCredentials(Boolean(sessionJson.hasCredentials));
          const uid = sessionJson.uid;
          const email = sessionJson.email || savedSession?.email || '';
          const name =
            sessionJson.username ||
            savedSession?.name ||
            getBusinessProfile(posDataRef.current.store).labels.staffFallback;
          const localCache = readUserLocalCache(uid);
          const pendingState = readUserPendingState(uid);
          const serverSnapshot = await loadStoreFromServer(effectiveToken);
          serverRevisionRef.current = serverSnapshot?.revision || 0;
          lastServerSavedAtRef.current = serverSnapshot?.savedAt || null;
          const useLocalUnsynced =
            shouldPreferLocalCache({
              pendingSync: pendingState.pendingSync,
              pendingCount: pendingState.pendingCount,
              hasLocalCache: Boolean(localCache),
            }) && Boolean(localCache);

          let baseData: PosStateData;
          if (serverSnapshot?.posData && localCache) {
            baseData = mergePosStatesNonDestructive({
              local: localCache,
              remote: serverSnapshot.posData,
              pendingDeletes: readPendingDeletes(uid),
              dirtyIds: dirtyIdsRef.current,
              preferRemoteForClean: !useLocalUnsynced,
              trustRemoteDeletions: false,
            });
          } else {
            baseData = serverSnapshot?.posData || localCache || getInitialPosData();
          }

          const nextData = ensureStoreDetailsPreserved(uid, baseData, localCache?.store);
          writeUserLocalCache(uid, nextData);
          saveActiveOfflineSession(uid, email, name);
          if (uid.startsWith('gdrive_') && !getSavedOrCurrentGoogleDriveAccount()) {
            saveRememberedGoogleDriveAccount({
              uid: uid.replace(/^gdrive_/, '') || email || 'google_drive_user',
              email,
              displayName: name || email || 'Google Drive Account',
              photoURL: '',
            });
          }
          setActiveSessionUid(uid);
          activeUidRef.current = uid;
          setOfflineSessionMeta({ uid, email, name });
          setPosData(nextData);
          posDataRef.current = nextData;
          setIsAuthenticated(true);
          isAuthenticatedRef.current = true;
          syncRememberedAccountInfo({
            uid,
            email,
            username: sessionJson.username,
            phone: sessionJson.phone,
            storeName: nextData.store.name,
            hasPassword: Boolean(sessionJson.hasCredentials || sessionJson.passwordVerifier),
            passwordVerifier: sessionJson.passwordVerifier,
          });
          if (pendingState.pendingSync && navigator.onLine && autoSyncRef.current) {
            const configuredNow =
              readStoreConfiguredFlag(uid) || !isStoreDetailsUnconfigured(nextData.store);
            void syncStoreToServer(nextData, configuredNow, effectiveToken).then((ok) => {
              if (ok) {
                markBackupCompleteForUid(uid);
              }
            });
            if (sessionJson.driveConnected && driveAutoBackupRef.current) {
              void pullLatestFromDrive({
                force: !serverSnapshot,
                hasLocalSnapshot: Boolean(serverSnapshot),
              }).then(() => pushAutoBackupToGoogleDrive(posDataRef.current));
            }
          } else if (sessionJson.driveConnected && driveAutoBackupRef.current && navigator.onLine) {
            // Pull latest from Google Drive on boot (or push newer local changes up)
            void pullLatestFromDrive({
              force: !serverSnapshot,
              hasLocalSnapshot: Boolean(serverSnapshot),
            });
          }
          return;
        }

        // Keep cached session active cleanly; never force offline UI when browser is online
        const browserOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        if (!isAuthenticatedRef.current) {
          enterCachedSession(browserOffline, true);
        }
        if (!browserOffline && savedSession) {
          setSyncSessionExpired(true);
        }
      } catch (err) {
        console.error('Boot auth error:', err);
        if (!active) return;
        enterCachedSession(!navigator.onLine, true);
      } finally {
        if (active) setBooting(false);
      }
    };

    void boot();
    return () => {
      active = false;
    };
  }, [
    loadStoreFromServer,
    markBackupCompleteForUid,
    pullLatestFromDrive,
    pushAutoBackupToGoogleDrive,
    syncRememberedAccountInfo,
    syncStoreToServer,
  ]);

  // Restore persisted Drive last-sync & pending state per user, then silently restore Drive session on boot
  useEffect(() => {
    if (!activeSessionUid) {
      setDriveLastSyncAt(null);
      setDrivePendingFlag(null, false);
      return;
    }
    try {
      const savedTs = localStorage.getItem(getDriveLastSyncStorageKey(activeSessionUid));
      setDriveLastSyncAt(savedTs || null);
      const savedPending =
        localStorage.getItem(getDrivePendingBackupStorageKey(activeSessionUid)) === 'true';
      setDrivePendingFlag(activeSessionUid, savedPending);
    } catch {}
  }, [activeSessionUid, setDrivePendingFlag]);

  // Restore Google Drive OAuth token silently on refresh when a Drive account is remembered
  useEffect(() => {
    if (booting) return;
    const rememberedDrive = getSavedOrCurrentGoogleDriveAccount();
    if (
      !shouldAutoRefreshDriveOnBoot({
        isAuthenticated,
        activeUid: activeSessionUid,
        rememberedDriveAccount: rememberedDrive,
        hasLiveToken: hasActiveGoogleDriveSession(),
        isOnline,
      })
    ) {
      return;
    }

    const emailHint = rememberedDrive?.email || offlineSessionMeta?.email || '';
    void refreshGoogleDriveSessionSilently({ emailHint }).then((res) => {
      if (!res || !navigator.onLine) {
        if (rememberedDrive && isOnline) {
          setDriveNeedsReconnect(true);
        }
        return;
      }
      setDriveNeedsReconnect(false);
      if (pendingSyncRef.current || drivePendingBackupRef.current) {
        void pullLatestFromDrive({ hasLocalSnapshot: true }).then(() =>
          pushAutoBackupToGoogleDrive(posDataRef.current)
        );
      } else {
        void pullLatestFromDrive({ hasLocalSnapshot: Boolean(lastServerSavedAtRef.current) });
      }
    });
  }, [
    activeSessionUid,
    booting,
    isAuthenticated,
    isOnline,
    offlineSessionMeta?.email,
    pullLatestFromDrive,
    pushAutoBackupToGoogleDrive,
  ]);

  // Listen for Service Worker code updates after web republishes so active bills/data stay 100% safe
  useEffect(() => {
    const onAppUpdateReady = () => {
      const uid = activeUidRef.current;
      if (isAuthenticatedRef.current && uid) {
        writeUserLocalCache(uid, posDataRef.current);
        if (hasMeaningfulWorkingDraft(workingDraftRef.current)) {
          writeWorkingDraft(uid, { ...workingDraftRef.current, parkedByBack: false });
        }
        setAppUpdateReady(true);
      } else {
        window.location.reload();
      }
    };
    window.addEventListener('pos-app-update-ready', onAppUpdateReady);
    return () => {
      window.removeEventListener('pos-app-update-ready', onAppUpdateReady);
    };
  }, []);

  // Real-Time Cross-Device Sync (WebSocket + SSE stream + BroadcastChannel + adaptive polling + two-way Google Drive sync)
  useEffect(() => {
    if (!isAuthenticated || !activeSessionUid) {
      wsConnectedRef.current = false;
      sseConnectedRef.current = false;
      reconnectLiveStreamsRef.current = null;
      setRealtimeConnected(false);
      if (broadcastChannelRef.current) {
        broadcastChannelRef.current.close();
        broadcastChannelRef.current = null;
      }
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let sse: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let sseReconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;
    let sseAttempt = 0;
    let lastVersionCheckAt = 0;

    const updateRealtimeStatus = () => {
      if (disposed) return;
      setRealtimeConnected(wsConnectedRef.current || sseConnectedRef.current);
    };

    const handleRealtimePayload = (rawJson: string, transport: 'ws' | 'server') => {
      if (disposed) return;
      let msg: {
        type?: string;
        revision?: number;
        savedAt?: string | null;
        updatedByClientId?: string | null;
        storeConfigured?: boolean;
        posData?: unknown;
      };
      try {
        msg = JSON.parse(rawJson);
      } catch {
        return;
      }

      if (msg.type === 'auth:ok') {
        if (transport === 'ws') {
          wsConnectedRef.current = true;
        } else {
          sseConnectedRef.current = true;
        }
        updateRealtimeStatus();
        if (
          shouldAcceptRemoteStoreVersion({
            remoteRevision: msg.revision,
            remoteSavedAt: msg.savedAt || null,
            localRevision: serverRevisionRef.current,
            localSavedAt: lastServerSavedAtRef.current,
            updatedByClientId: msg.updatedByClientId || null,
            localClientId: clientIdRef.current,
          })
        ) {
          void pullLatestFromServer({ force: true });
        }
        return;
      }

      if (msg.type === 'store:updated' && msg.posData) {
        if (
          !shouldAcceptRemoteStoreVersion({
            remoteRevision: msg.revision,
            remoteSavedAt: msg.savedAt || null,
            localRevision: serverRevisionRef.current,
            localSavedAt: lastServerSavedAtRef.current,
            updatedByClientId: msg.updatedByClientId || null,
            localClientId: clientIdRef.current,
          })
        ) {
          return;
        }
        applyRemotePosData(normalizePosState(msg.posData), {
          revision: typeof msg.revision === 'number' ? msg.revision : undefined,
          savedAt: msg.savedAt || null,
          storeConfigured: msg.storeConfigured,
          source: transport,
        });
        return;
      }

      if (msg.type === 'store:cleared') {
        if (msg.updatedByClientId && msg.updatedByClientId === clientIdRef.current) {
          return;
        }
        serverRevisionRef.current = 0;
        lastServerSavedAtRef.current = msg.savedAt || null;
        const emptyState = getInitialPosData();
        posDataRef.current = emptyState;
        setPosData(emptyState);
        clearUserLocalCache(activeUidRef.current);
      }
    };

    // 1. Instant same-browser multi-tab sync via BroadcastChannel
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(`medi_solution_pos_sync_${activeSessionUid}`);
        broadcastChannelRef.current = channel;
        channel.onmessage = (event) => {
          const msg = event.data as {
            type?: string;
            clientId?: string;
            revision?: number;
            savedAt?: string;
            posData?: unknown;
          } | null;
          if (!msg || msg.clientId === clientIdRef.current) return;
          if (msg.type === 'tab:updated' && msg.posData) {
            applyRemotePosData(normalizePosState(msg.posData), {
              revision: typeof msg.revision === 'number' ? msg.revision : undefined,
              savedAt: msg.savedAt || null,
              source: 'tab',
            });
          }
        };
      } catch {
        broadcastChannelRef.current = null;
      }
    }

    // 2. Real-time WebSocket connection for instant Mobile <-> Computer sync
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      const delayMs = Math.min(60000, 1500 * Math.pow(2, Math.min(attempt, 6)));
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!disposed && isOnlineRef.current) {
          connectWebSocket();
        }
      }, delayMs);
    };

    const connectWebSocket = () => {
      if (disposed || !isOnlineRef.current) return;
      if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/store/ws`;

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (disposed || !ws) return;
        attempt = 0;
        const token = posSessionTokenRef.current;
        try {
          ws.send(
            JSON.stringify({
              type: 'auth',
              token: token || '',
              clientId: clientIdRef.current,
            })
          );
        } catch {
          // Will reconnect on close
        }
        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
            } catch {
              // Ignore
            }
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        handleRealtimePayload(String(event.data || '{}'), 'ws');
      };

      ws.onclose = () => {
        wsConnectedRef.current = false;
        updateRealtimeStatus();
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!disposed && isOnlineRef.current) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        wsConnectedRef.current = false;
        updateRealtimeStatus();
      };
    };

    // 3. Proxy-proof Server-Sent Events (SSE) stream alongside WebSocket
    const scheduleSseReconnect = () => {
      if (disposed || sseReconnectTimer !== null) return;
      const delayMs = Math.min(60000, 2000 * Math.pow(2, Math.min(sseAttempt, 5)));
      sseAttempt += 1;
      sseReconnectTimer = window.setTimeout(() => {
        sseReconnectTimer = null;
        if (!disposed && isOnlineRef.current) {
          connectSse();
        }
      }, delayMs);
    };

    const connectSse = () => {
      if (disposed || !isOnlineRef.current) return;
      if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
      if (sse && sse.readyState !== EventSource.CLOSED) return;
      const token = posSessionTokenRef.current;
      if (!token) return;

      const sseUrl = `/api/store/events?clientId=${encodeURIComponent(clientIdRef.current)}&token=${encodeURIComponent(token)}`;
      try {
        sse = new EventSource(sseUrl);
      } catch {
        scheduleSseReconnect();
        return;
      }

      sse.onopen = () => {
        if (disposed) return;
        sseAttempt = 0;
        sseConnectedRef.current = true;
        updateRealtimeStatus();
      };

      sse.addEventListener('store', (event) => {
        sseAttempt = 0;
        sseConnectedRef.current = true;
        updateRealtimeStatus();
        handleRealtimePayload(String((event as MessageEvent).data || '{}'), 'server');
      });

      sse.onerror = () => {
        sseConnectedRef.current = false;
        updateRealtimeStatus();
        if (sse && sse.readyState === EventSource.CLOSED && !disposed && isOnlineRef.current) {
          sse = null;
          scheduleSseReconnect();
        }
      };
    };

    reconnectLiveStreamsRef.current = () => {
      if (disposed || !isOnlineRef.current) return;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        ws = null;
        attempt = 0;
        connectWebSocket();
      }
      if (!sse || sse.readyState === EventSource.CLOSED) {
        sse = null;
        sseAttempt = 0;
        connectSse();
      }
    };

    if (isOnline) {
      connectWebSocket();
      connectSse();
    }

    // 4. Adaptive server version safety-net poll: 30s when WS/SSE live stream is connected, 15s fallback when disconnected
    const fallbackServerPoll = window.setInterval(() => {
      if (disposed || !isOnlineRef.current || document.visibilityState !== 'visible') {
        return;
      }
      if (Date.now() < rateLimitBackoffUntilRef.current) {
        return;
      }
      const minGapMs = wsConnectedRef.current || sseConnectedRef.current ? 30000 : 15000;
      const now = Date.now();
      if (now - lastVersionCheckAt < minGapMs) {
        return;
      }
      lastVersionCheckAt = now;
      void pullLatestFromServer();
    }, 15000);

    // 5. Relaxed Google Drive sync check (60s while visible & linked) to prevent API rate-limiting while edits/focus/reconnect push immediately
    const drivePoll = window.setInterval(() => {
      if (
        disposed ||
        !isOnlineRef.current ||
        document.visibilityState !== 'visible' ||
        !driveAutoBackupRef.current ||
        Date.now() < rateLimitBackoffUntilRef.current ||
        (!hasActiveGoogleDriveSession() && !getSavedOrCurrentGoogleDriveAccount())
      ) {
        return;
      }
      void pullLatestFromDrive();
    }, 60000);

    return () => {
      disposed = true;
      wsConnectedRef.current = false;
      sseConnectedRef.current = false;
      reconnectLiveStreamsRef.current = null;
      setRealtimeConnected(false);
      window.clearInterval(fallbackServerPoll);
      window.clearInterval(drivePoll);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (sseReconnectTimer !== null) window.clearTimeout(sseReconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore close errors
        }
      }
      if (sse) {
        try {
          sse.close();
        } catch {
          // Ignore close errors
        }
      }
      if (broadcastChannelRef.current) {
        broadcastChannelRef.current.close();
        broadcastChannelRef.current = null;
      }
    };
  }, [
    activeSessionUid,
    applyRemotePosData,
    authTokenVersion,
    isAuthenticated,
    isOnline,
    pullLatestFromDrive,
    pullLatestFromServer,
  ]);

  // Network Reconnect & Live Bi-Directional Sync Listeners (push pending + keepalive flush on background + pull latest)
  useEffect(() => {
    const flushPendingSyncKeepalive = () => {
      const uid = activeUidRef.current;
      const token = posSessionTokenRef.current;
      if (!isAuthenticatedRef.current || !uid || !navigator.onLine) {
        return;
      }
      const hasPendingServerTimer = serverSyncTimerRef.current !== null;
      const hasPendingDriveTimer = driveSyncTimerRef.current !== null;

      if (autoSyncRef.current && (hasPendingServerTimer || pendingSyncRef.current)) {
        if (serverSyncTimerRef.current !== null) {
          window.clearTimeout(serverSyncTimerRef.current);
          serverSyncTimerRef.current = null;
        }
        const configuredNow =
          readStoreConfiguredFlag(uid) || !isStoreDetailsUnconfigured(posDataRef.current.store);
        const bodyStr = JSON.stringify({
          posData: posDataRef.current,
          storeConfigured: configuredNow,
          baseRevision: serverRevisionRef.current,
          clientId: clientIdRef.current,
          pendingDeletes: pendingDeletesRef.current,
          dirtyIds: serializeDirtyIds(dirtyIdsRef.current),
        });
        if (bodyStr.length < 60 * 1024 && token) {
          try {
            void fetch('/api/store/state', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-Pos-Session-Token': token,
              },
              credentials: 'same-origin',
              keepalive: true,
              body: bodyStr,
            });
          } catch {
            void syncStoreToServer(posDataRef.current, configuredNow, token);
          }
        } else {
          void syncStoreToServer(posDataRef.current, configuredNow, token);
        }
      }

      if (
        (hasPendingDriveTimer || pendingSyncRef.current || drivePendingBackupRef.current) &&
        (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount())
      ) {
        if (driveSyncTimerRef.current !== null) {
          window.clearTimeout(driveSyncTimerRef.current);
          driveSyncTimerRef.current = null;
        }
        setDrivePendingFlag(uid, true);
        const payload = buildBackupPayload(posDataRef.current, buildCurrentAccountCredentials());
        const driveBodyStr = JSON.stringify({ payload });
        if (isServerDriveSessionActive() && driveBodyStr.length < 60 * 1024 && token) {
          try {
            void fetch('/api/drive/auto-backup', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-Pos-Session-Token': token,
              },
              credentials: 'same-origin',
              keepalive: true,
              body: driveBodyStr,
            });
            return;
          } catch {
            // Fall back to regular push below
          }
        }
        void pushAutoBackupToGoogleDrive(posDataRef.current);
      }
    };

    const triggerReconnectSync = () => {
      if (!navigator.onLine) return;
      setIsOnline(true);
      isOnlineRef.current = true;

      if (!isAuthenticatedRef.current) return;
      reconnectLiveStreamsRef.current?.();

      const pushPendingAndPull = async () => {
        const uid = activeUidRef.current;
        if (pendingSyncRef.current) {
          const configuredNow =
            readStoreConfiguredFlag(uid || null) ||
            !isStoreDetailsUnconfigured(posDataRef.current.store);
          const ok = await syncStoreToServer(posDataRef.current, configuredNow);
          if (ok) {
            markBackupCompleteForUid(uid);
          }
        }

        const hasDriveLinked =
          hasActiveGoogleDriveSession() || Boolean(getSavedOrCurrentGoogleDriveAccount());
        if (
          shouldFlushDriveOnReconnect({
            isOnline: true,
            isAuthenticated: isAuthenticatedRef.current,
            hasDriveLinked,
            hasPendingLocalChanges: pendingSyncRef.current,
            hasPendingDriveBackup: drivePendingBackupRef.current,
          })
        ) {
          await pushAutoBackupToGoogleDrive(posDataRef.current);
        }

        // Always pull latest changes from other devices when returning to tab / mobile app / online
        await pullLatestFromServer({ forceVersionCheck: true });
        if (hasDriveLinked) {
          await pullLatestFromDrive();
        }
      };

      void pushPendingAndPull();
    };

    const onOnline = () => {
      triggerReconnectSync();
    };

    const onOffline = () => {
      setIsOnline(false);
      isOnlineRef.current = false;
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') {
        if (isAuthenticatedRef.current && !editingSaleSnapshotRef.current) {
          const uid = activeUidRef.current;
          const draft = workingDraftRef.current;
          const activeBizType = resolveBusinessType(posDataRef.current.store);
          const existingDraft = readWorkingDraft(uid, activeBizType);
          if (hasMeaningfulWorkingDraft(draft)) {
            writeWorkingDraft(uid, { ...draft, parkedByBack: false });
          }
          const autoHeld = buildAutoHeldBillFromDraft(draft, undefined, activeBizType);
          if (autoHeld) {
            const nextHeldBills = upsertAutoHeldBill(posDataRef.current.heldBills, autoHeld);
            const nextPosData = { ...posDataRef.current, heldBills: nextHeldBills };
            posDataRef.current = nextPosData;
            setPosData(nextPosData);
            writeUserLocalCache(uid, nextPosData);
          } else if (existingDraft?.parkedByBack) {
            writeWorkingDraft(uid, existingDraft);
          }
        }
        flushLocalCacheNow();
        flushPendingSyncKeepalive();
      } else if (document.visibilityState === 'visible' && navigator.onLine) {
        triggerReconnectSync();
      }
    };

    const onPageHideOrBeforeUnload = () => {
      if (!isAuthenticatedRef.current || editingSaleSnapshotRef.current) return;
      const uid = activeUidRef.current;
      const draft = workingDraftRef.current;
      if (hasMeaningfulWorkingDraft(draft)) {
        writeWorkingDraft(uid, { ...draft, parkedByBack: false });
      }
      const autoHeld = buildAutoHeldBillFromDraft(
        draft,
        undefined,
        resolveBusinessType(posDataRef.current.store)
      );
      if (autoHeld) {
        const nextHeldBills = upsertAutoHeldBill(posDataRef.current.heldBills, autoHeld);
        const nextPosData = { ...posDataRef.current, heldBills: nextHeldBills };
        posDataRef.current = nextPosData;
        writeUserLocalCache(uid, nextPosData);
        pendingLocalCacheRef.current = null;
      } else {
        flushLocalCacheNow();
      }
      flushPendingSyncKeepalive();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('pagehide', onPageHideOrBeforeUnload);
    window.addEventListener('beforeunload', onPageHideOrBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      flushLocalCacheNow();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('pagehide', onPageHideOrBeforeUnload);
      window.removeEventListener('beforeunload', onPageHideOrBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [
    buildCurrentAccountCredentials,
    flushLocalCacheNow,
    markBackupCompleteForUid,
    notify,
    pullLatestFromDrive,
    pullLatestFromServer,
    syncStoreToServer,
  ]);

  // Continuously save POS working draft to localStorage & auto-restore on session open
  useEffect(() => {
    if (!isAuthenticated) {
      restoredWorkingDraftUidRef.current = null;
      return;
    }
    const uid = activeSessionUid || 'guest';
    if (restoredWorkingDraftUidRef.current !== uid) {
      restoredWorkingDraftUidRef.current = uid;
      const activeBizType = resolveBusinessType(posDataRef.current.store);
      const savedDraft = readWorkingDraft(uid, activeBizType);
      if (savedDraft && hasMeaningfulWorkingDraft(savedDraft)) {
        const autoHeld = buildAutoHeldBillFromDraft(savedDraft, undefined, activeBizType);
        if (autoHeld) {
          setPosData((prev) => {
            const next = {
              ...prev,
              heldBills: upsertAutoHeldBill(prev.heldBills, autoHeld),
            };
            posDataRef.current = next;
            writeUserLocalCache(uid, next);
            return next;
          });
        }
        if (!savedDraft.parkedByBack) {
          setCart(savedDraft.cart || []);
          setCustomerName(savedDraft.customerName || '');
          setCustomerPhone(savedDraft.customerPhone || '');
          setDoctorName(savedDraft.doctorName || '');
          if (savedDraft.billDateInput) {
            setBillDateInput(savedDraft.billDateInput);
          }
          setLinkedKhataKey(savedDraft.linkedKhataKey || null);
          setOverallDiscValue(Number(savedDraft.overallDiscValue) || 0);
          setOverallDiscType(savedDraft.overallDiscType === 'pct' ? 'pct' : 'rs');
          setServiceFee(Number(savedDraft.serviceFee) || 0);
          setServiceFeeNote(
            resolveServiceFeeNoteForBusiness(savedDraft.serviceFeeNote, activeBizType)
          );
          setDeliveryFee(Number(savedDraft.deliveryFee) || 0);
          setGstRate(Number(savedDraft.gstRate) || 0);
          setRoundOffMode(savedDraft.roundOffMode || 'exact');
          setPaymentMethod(savedDraft.paymentMethod || 'Cash');
          setCashTendered(savedDraft.cashTendered || '');
          setInvoiceType(savedDraft.invoiceType === 'non_gst' ? 'non_gst' : 'gst');
          setEwayBillNo(savedDraft.ewayBillNo || '');
          setVehicleNo(savedDraft.vehicleNo || '');
        }
      }
      return;
    }

    if (editingSaleSnapshot) return;

    const draft: PosWorkingDraft = {
      cart,
      customerName,
      customerPhone,
      doctorName,
      billDateInput,
      linkedKhataKey,
      overallDiscValue,
      overallDiscType,
      serviceFee,
      serviceFeeNote,
      deliveryFee,
      gstRate,
      roundOffMode,
      paymentMethod,
      cashTendered,
      activeTab,
      posMobilePane,
      invoiceType,
      ewayBillNo,
      vehicleNo,
      parkedByBack: false,
      updatedAt: new Date().toISOString(),
    };

    if (hasMeaningfulWorkingDraft(draft)) {
      writeWorkingDraft(uid, draft);
    } else {
      const existing = readWorkingDraft(uid);
      if (!existing?.parkedByBack) {
        writeWorkingDraft(uid, null);
      }
    }
  }, [
    activeSessionUid,
    activeTab,
    billDateInput,
    cart,
    cashTendered,
    customerName,
    customerPhone,
    deliveryFee,
    doctorName,
    editingSaleSnapshot,
    ewayBillNo,
    gstRate,
    invoiceType,
    isAuthenticated,
    linkedKhataKey,
    overallDiscType,
    overallDiscValue,
    paymentMethod,
    posMobilePane,
    roundOffMode,
    serviceFee,
    serviceFeeNote,
    vehicleNo,
  ]);

  // Update document title dynamically
  useEffect(() => {
    if (activeLegalDoc) {
      document.title = getLegalDocumentTitle(activeLegalDoc, APP_BRANDING.appName);
      return;
    }
    const storeLabel = posData.store.name?.trim();
    document.title =
      storeLabel && storeLabel !== 'My Medical Store'
        ? `${storeLabel} — ${APP_BRANDING.shortName}`
        : APP_BRANDING.appName;
  }, [activeLegalDoc, posData.store.name]);

  // Escape key closes topmost modal or mobile menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmDialog) return setConfirmDialog(null);
      if (barcodeScannerMode) return setBarcodeScannerMode(null);
      if (batchSelectPrompt) return setBatchSelectPrompt(null);
      if (barcodeLabelsOpen) return setBarcodeLabelsOpen(false);
      if (stockAdjModalState.open) return setStockAdjModalState((s) => ({ ...s, open: false }));
      if (quickAddStockOpen) return setQuickAddStockOpen(false);
      if (calcModalOpen) return setCalcModalOpen(false);
      if (restockingMedicine) return setRestockingMedicine(null);
      if (activePrintDoc) return setActivePrintDoc(null);
      if (editDiscountSale) return setEditDiscountSale(null);
      if (saleReturnModalState.open) return setSaleReturnModalState({ open: false, sale: null });
      if (medicineModalOpen) return setMedicineModalOpen(false);
      if (qtyModalOpen) return setQtyModalOpen(false);
      if (khataQuickBillState) return setKhataQuickBillState(null);
      if (inspectedKhataBillId) return setInspectedKhataBillId(null);
      if (khataEntryState.open) {
        return setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
      }
      if (cashbookModalState.open) {
        return setCashbookModalState({ open: false, initialType: 'in', editingEntry: null });
      }
      if (addPartyState.open) {
        return setAddPartyState({ open: false, initialType: 'customer', editingAccount: null });
      }
      if (udhaarPayAccountKey) return setUdhaarPayAccountKey(null);
      if (statementAccountKey) return setStatementAccountKey(null);
      if (khataBulkRemindersOpen) return setKhataBulkRemindersOpen(false);
      if (heldBillsModalOpen) return setHeldBillsModalOpen(false);
      if (storeModalOpen) return setStoreModalOpen(false);
      if (shiftModalOpen) return setShiftModalOpen(false);
      if (backupModalOpen) return setBackupModalOpen(false);
      if (mobileMenuOpen) return setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePrintDoc,
    addPartyState.open,
    backupModalOpen,
    barcodeLabelsOpen,
    barcodeScannerMode,
    batchSelectPrompt,
    calcModalOpen,
    cashbookModalState.open,
    confirmDialog,
    editDiscountSale,
    heldBillsModalOpen,
    inspectedKhataBillId,
    khataBulkRemindersOpen,
    khataEntryState.open,
    khataQuickBillState,
    medicineModalOpen,
    mobileMenuOpen,
    qtyModalOpen,
    quickAddStockOpen,
    restockingMedicine,
    saleReturnModalState.open,
    shiftModalOpen,
    statementAccountKey,
    stockAdjModalState.open,
    storeModalOpen,
    udhaarPayAccountKey,
  ]);

  // Mobile hardware / browser Back button navigation guard:
  // Closes topmost modal/menu -> returns from any view back to POS -> guards POS root exit
  const pushGuardEntry = useCallback((nextDepth: number) => {
    try {
      window.history.pushState(
        {
          [POS_HISTORY_GUARD_KEY]: true,
          guardDepth: nextDepth,
        },
        ''
      );
    } catch {}
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      historyGuardReadyRef.current = false;
      hasGestureBackedGuardRef.current = false;
      allowingExitRef.current = false;
      lastRootBackAtRef.current = 0;
      return;
    }

    if (!historyGuardReadyRef.current) {
      try {
        const existingState =
          window.history.state && typeof window.history.state === 'object'
            ? (window.history.state as Record<string, unknown>)
            : {};
        const bootPlan = resolveHistoryGuardBootPlan(existingState);
        if (bootPlan.shouldReplaceBase) {
          window.history.replaceState(
            {
              ...existingState,
              [POS_HISTORY_BASE_KEY]: true,
              [POS_HISTORY_GUARD_KEY]: false,
              guardDepth: 0,
            },
            ''
          );
        }
        if (bootPlan.shouldPushGuard) {
          pushGuardEntry(bootPlan.initialGuardDepth);
        }
        historyGuardReadyRef.current = true;
        const userActivation = (
          navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }
        ).userActivation;
        hasGestureBackedGuardRef.current = Boolean(userActivation?.hasBeenActive);
      } catch {}
    }

    const ensureGestureBackedGuard = () => {
      if (!isAuthenticatedRef.current) return;
      if (activeLegalDocRef.current) return;
      const curState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      const curDepth = Number(curState.guardDepth) || 0;
      if (!hasGestureBackedGuardRef.current || curDepth === 0) {
        hasGestureBackedGuardRef.current = true;
        if (curDepth < 2) {
          pushGuardEntry(curDepth + 1);
        }
      }
    };

    const onPopState = (event: PopStateEvent) => {
      if (allowingExitRef.current) return;
      if (!isAuthenticatedRef.current) return;
      const nextLegal = parseLegalRouteFromLocation(
        window.location.pathname,
        window.location.hash,
        window.location.search
      );
      if (activeLegalDocRef.current || nextLegal) return;

      const landedState =
        event.state && typeof event.state === 'object'
          ? (event.state as Record<string, unknown>)
          : {};
      const landedDepth = Number(landedState.guardDepth) || 0;
      const action = resolveBackNavigationAction(backNavSnapshotRef.current);

      if (action === 'ignore') return;

      if (action !== 'at_pos_root') {
        lastRootBackAtRef.current = 0;
        switch (action) {
          case 'close_confirm':
            setConfirmDialog(null);
            break;
          case 'close_barcode_scanner':
            setBarcodeScannerMode(null);
            break;
          case 'close_batch_select':
            setBatchSelectPrompt(null);
            break;
          case 'close_calc':
            setCalcModalOpen(false);
            break;
          case 'close_restock':
            setRestockingMedicine(null);
            setCalcInjectedCost(null);
            setCalcInjectedRetail(null);
            break;
          case 'close_print':
            setActivePrintDoc(null);
            break;
          case 'close_edit_discount':
            setEditDiscountSale(null);
            break;
          case 'close_sale_return':
            setSaleReturnModalState({ open: false, sale: null });
            break;
          case 'close_barcode_labels':
            setBarcodeLabelsOpen(false);
            break;
          case 'close_stock_adj':
            setStockAdjModalState((prev) => ({ ...prev, open: false }));
            break;
          case 'close_quick_add_stock':
            setQuickAddStockOpen(false);
            break;
          case 'close_medicine':
            setMedicineModalOpen(false);
            setEditingMedicine(null);
            setCalcInjectedCost(null);
            setCalcInjectedRetail(null);
            break;
          case 'close_qty_modal':
            setQtyModalOpen(false);
            break;
          case 'close_khata_quick_bill':
            setKhataQuickBillState(null);
            break;
          case 'close_khata_bill_detail':
            setInspectedKhataBillId(null);
            break;
          case 'close_khata_entry':
            setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
            break;
          case 'close_cashbook_entry':
            setCashbookModalState({ open: false, initialType: 'in', editingEntry: null });
            break;
          case 'close_add_party':
            setAddPartyState({ open: false, initialType: 'customer', editingAccount: null });
            break;
          case 'close_udhaar_pay':
            setUdhaarPayAccountKey(null);
            break;
          case 'close_statement':
            setStatementAccountKey(null);
            break;
          case 'close_khata_bulk_reminders':
            setKhataBulkRemindersOpen(false);
            break;
          case 'close_held_bills':
            setHeldBillsModalOpen(false);
            break;
          case 'close_store':
            setStoreModalOpen(false);
            break;
          case 'close_shift':
            setShiftModalOpen(false);
            break;
          case 'close_backup':
            setBackupModalOpen(false);
            break;
          case 'close_mobile_menu':
            setMobileMenuOpen(false);
            break;
          case 'go_khata_customers':
            setKhataSection('customers');
            break;
          case 'go_pos_tab':
            setActiveTab('pos');
            setPosMobilePane('catalog');
            break;
          case 'go_pos_catalog': {
            if (!editingSaleSnapshotRef.current && workingDraftRef.current.cart.length > 0) {
              const uid = activeUidRef.current;
              const autoHeld = buildAutoHeldBillFromDraft(
                workingDraftRef.current,
                undefined,
                resolveBusinessType(posDataRef.current.store)
              );
              if (autoHeld) {
                commitPosData((prev) => ({
                  ...prev,
                  heldBills: upsertAutoHeldBill(prev.heldBills, autoHeld),
                }));
                writeWorkingDraft(uid, { ...workingDraftRef.current, parkedByBack: false });
              }
            }
            setPosMobilePane('catalog');
            break;
          }
        }
        if (landedDepth === 0) {
          pushGuardEntry(1);
        }
        return;
      }

      // Already on POS root (catalog, no modals open):
      // If there are items in the Cart, pressing Back parks the Cart into Hold so data is never lost!
      if (!editingSaleSnapshotRef.current && workingDraftRef.current.cart.length > 0) {
        lastRootBackAtRef.current = 0;
        const uid = activeUidRef.current;
        const draftSnapshot = workingDraftRef.current;
        const activeBizType = resolveBusinessType(posDataRef.current.store);
        const autoHeld = buildAutoHeldBillFromDraft(draftSnapshot, undefined, activeBizType);
        if (autoHeld) {
          commitPosData((prev) => ({
            ...prev,
            heldBills: upsertAutoHeldBill(prev.heldBills, autoHeld),
          }));
          writeWorkingDraft(uid, { ...draftSnapshot, parkedByBack: true });
          setCart([]);
          setCustomerName('');
          setCustomerPhone('');
          setDoctorName('');
          setLinkedKhataKey(null);
          setOverallDiscValue(0);
          setOverallDiscType('rs');
          setServiceFee(0);
          setServiceFeeNote(getBusinessProfile(activeBizType).labels.serviceFeeDefaultNote);
          setDeliveryFee(0);
          setGstRate(0);
          setRoundOffMode('exact');
          setPaymentMethod('Cash');
          setCashTendered('');
          notify(
            'Current bill moved to Hold! Tap "Continue Held Bill" anytime to resume where you left off.',
            'info'
          );
        }
        if (landedDepth === 0) {
          pushGuardEntry(1);
        }
        return;
      }

      const now = Date.now();
      if (shouldBlockRootExit(lastRootBackAtRef.current, now)) {
        lastRootBackAtRef.current = now;
        notify('On POS page — press Back again to exit.', 'info');
        if (landedDepth === 0) {
          pushGuardEntry(1);
        }
        return;
      }

      allowingExitRef.current = true;
      window.history.go(-(landedDepth + 1));
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('pointerdown', ensureGestureBackedGuard, { capture: true, passive: true });
    window.addEventListener('touchstart', ensureGestureBackedGuard, { capture: true, passive: true });
    window.addEventListener('keydown', ensureGestureBackedGuard, { capture: true, passive: true });
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pointerdown', ensureGestureBackedGuard, true);
      window.removeEventListener('touchstart', ensureGestureBackedGuard, true);
      window.removeEventListener('keydown', ensureGestureBackedGuard, true);
    };
  }, [commitPosData, isAuthenticated, notify, pushGuardEntry]);

  // Ensure deeper navigation states (non-POS tabs, mobile Current Bill pane, modals)
  // push a user-gesture-backed history guard only when navigation depth increases.
  const prevUiDepthRef = useRef<number>(0);
  const currentUiDepth = computeUiNavigationDepth(backNavSnapshot);
  useEffect(() => {
    if (!isAuthenticated || !historyGuardReadyRef.current) {
      prevUiDepthRef.current = 0;
      return;
    }
    const prevDepth = prevUiDepthRef.current;
    prevUiDepthRef.current = currentUiDepth;
    if (currentUiDepth <= prevDepth || currentUiDepth === 0) return;

    const userActivation = (
      navigator as Navigator & { userActivation?: { isActive?: boolean; hasBeenActive?: boolean } }
    ).userActivation;
    if (userActivation && !userActivation.isActive && !userActivation.hasBeenActive) {
      return;
    }
    const curState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const curDepth = Number(curState.guardDepth) || 0;
    if (curDepth < 8) {
      hasGestureBackedGuardRef.current = true;
      pushGuardEntry(curDepth + 1);
    }
  }, [currentUiDepth, isAuthenticated, pushGuardEntry]);

  const openStandaloneAccountSession = async (params: {
    uid: string;
    email: string;
    username: string;
    phone?: string;
    passwordVerifier: string;
    token: string | null;
    overrideStoreName?: string;
    forceFreshStore?: boolean;
    inlineServerSnapshot?: {
      posData?: unknown;
      storeConfigured?: boolean;
      savedAt?: string | null;
      revision?: number;
    } | null;
    welcomeMessage?: string;
  }) => {
    const hasPasswordCredentials = Boolean(
      params.passwordVerifier && params.passwordVerifier.startsWith('v1:')
    );
    posSessionTokenRef.current = params.token;
    savePosSessionToken(params.token);
    setDriveProxyPosToken(params.token);
    setAuthTokenVersion((v) => v + 1);
    setSyncSessionExpired(!params.token);
    lastServerSyncErrorRef.current = params.token ? null : 'auth_expired';
    setServerHasPasswordCredentials(hasPasswordCredentials);
    try {
      localStorage.setItem('medi_solution_has_account', 'true');
    } catch {}

    const overrideStoreName = params.overrideStoreName?.trim() || '';
    const forceFreshStore = Boolean(params.forceFreshStore);

    let chosenData: PosStateData;
    let configuredKnown = false;
    let useLocalUnsynced = false;
    let pendingCountToSet = 0;
    let lastSavedAt: string | null = null;
    serverRevisionRef.current = 0;

    const localCache = readUserLocalCache(params.uid);
    const pendingState = readUserPendingState(params.uid);
    const storeConfiguredLocal = readStoreConfiguredFlag(params.uid);

    if (forceFreshStore) {
      clearUserLocalCache(params.uid);
      pendingDeletesRef.current = createEmptyPendingDeletes();
      writePendingDeletes(params.uid, createEmptyPendingDeletes());
      dirtyIdsRef.current = {};
      chosenData = getInitialPosData();
      if (overrideStoreName) {
        const detectedType = resolveBusinessType({
          name: overrideStoreName,
          businessType: undefined,
          tagline: '',
          footer: '',
        });
        const detectedProfile = getBusinessProfile(detectedType);
        const initialMeds = getDefaultMedicinesForBusiness(detectedType);
        const initialCats = [...detectedProfile.defaultCategories];
        const initialVyapar = getDefaultVyaparSettings(detectedType);
        const initialStore: StoreSettings = {
          ...chosenData.store,
          name: overrideStoreName,
          businessType: detectedType,
          tagline: detectedProfile.defaultTagline,
          footer: detectedProfile.defaultFooter,
        };
        chosenData = {
          ...chosenData,
          store: initialStore,
          medicines: initialMeds,
          categories: initialCats,
          vyaparSettings: initialVyapar,
          businessDatasets: {
            [detectedType]: {
              medicines: initialMeds,
              categories: initialCats,
              storeConfig: initialStore,
              vyaparSettings: initialVyapar,
            },
          },
        };
        configuredKnown = true;
      }
      chosenData.shift.pharmacist = params.username;
    } else {
      let serverSnapshot: {
        posData: PosStateData;
        storeConfigured: boolean;
        savedAt: string | null;
        revision: number;
      } | null = null;

      if (params.inlineServerSnapshot && params.inlineServerSnapshot.posData) {
        serverSnapshot = {
          posData: normalizePosState(params.inlineServerSnapshot.posData),
          storeConfigured: Boolean(params.inlineServerSnapshot.storeConfigured),
          savedAt: params.inlineServerSnapshot.savedAt || null,
          revision:
            typeof params.inlineServerSnapshot.revision === 'number'
              ? params.inlineServerSnapshot.revision
              : 1,
        };
      } else if (params.inlineServerSnapshot === undefined && params.token && navigator.onLine) {
        const loaded = await loadStoreFromServer(params.token);
        if (loaded) {
          serverSnapshot = {
            posData: loaded.posData,
            storeConfigured: loaded.storeConfigured,
            savedAt: loaded.savedAt,
            revision: loaded.revision,
          };
        }
      }

      if (serverSnapshot) {
        serverRevisionRef.current = serverSnapshot.revision;
        lastServerSavedAtRef.current = serverSnapshot.savedAt || null;
      }

      useLocalUnsynced =
        shouldPreferLocalCache({
          pendingSync: pendingState.pendingSync,
          pendingCount: pendingState.pendingCount,
          hasLocalCache: Boolean(localCache),
        }) && Boolean(localCache);

      configuredKnown = storeConfiguredLocal;
      pendingCountToSet = useLocalUnsynced ? Math.max(1, pendingState.pendingCount) : 0;
      lastSavedAt = serverSnapshot?.savedAt || pendingState.lastBackupAt;

      if (serverSnapshot && localCache) {
        chosenData = mergePosStatesNonDestructive({
          local: localCache,
          remote: serverSnapshot.posData,
          pendingDeletes: readPendingDeletes(params.uid),
          dirtyIds: dirtyIdsRef.current,
          preferRemoteForClean: !useLocalUnsynced,
          trustRemoteDeletions: false,
        });
        configuredKnown =
          configuredKnown ||
          serverSnapshot.storeConfigured ||
          !isStoreDetailsUnconfigured(chosenData.store);
      } else if (serverSnapshot) {
        chosenData = serverSnapshot.posData;
        configuredKnown =
          configuredKnown ||
          serverSnapshot.storeConfigured ||
          !isStoreDetailsUnconfigured(chosenData.store);
      } else if (localCache) {
        chosenData = localCache;
        configuredKnown =
          configuredKnown || !isStoreDetailsUnconfigured(localCache.store);
      } else {
        chosenData = getInitialPosData();
        chosenData.shift.pharmacist = params.username;
      }

      if (overrideStoreName && chosenData.store.name !== overrideStoreName) {
        chosenData = {
          ...chosenData,
          store: { ...chosenData.store, name: overrideStoreName },
        };
        configuredKnown = true;
      }

      chosenData = ensureStoreDetailsPreserved(params.uid, chosenData, localCache?.store);
    }

    if (chosenData.medicines.length === 0) {
      chosenData.medicines = getDefaultMedicinesForBusiness(resolveBusinessType(chosenData.store));
    }

    if (configuredKnown || !isStoreDetailsUnconfigured(chosenData.store)) {
      configuredKnown = true;
      writeStoreConfiguredFlag(params.uid, true);
    }

    writeUserLocalCache(params.uid, chosenData);
    if (params.token && navigator.onLine && (forceFreshStore || useLocalUnsynced || Boolean(localCache) || !lastSavedAt)) {
      void syncStoreToServer(chosenData, configuredKnown, params.token, {
        forceReset: forceFreshStore,
      }).then((ok) => {
        if (ok) {
          markBackupCompleteForUid(params.uid);
        }
      });
    }

    const displayUsername = params.username;
    const sessionMeta: ActiveOfflineSession = {
      uid: params.uid,
      email: params.email,
      name: displayUsername,
    };
    pendingDeletesRef.current = readPendingDeletes(params.uid);
    setActiveSessionUid(params.uid);
    activeUidRef.current = params.uid;
    setOfflineSessionMeta(sessionMeta);
    saveActiveOfflineSession(params.uid, params.email, displayUsername);
    writeSessionLockedFlag(false);
    saveLocalCredentialAccount({
      uid: params.uid,
      email: params.email,
      username: displayUsername,
      phone: params.phone,
      passwordVerifier: params.passwordVerifier,
      storeName: chosenData.store.name,
    });
    syncRememberedAccountInfo({
      uid: params.uid,
      email: params.email,
      username: displayUsername,
      phone: params.phone,
      storeName: chosenData.store.name,
      hasPassword: Boolean(params.passwordVerifier && params.passwordVerifier.startsWith('v1:')),
      passwordVerifier: params.passwordVerifier,
    });

    setPosData(chosenData);
    posDataRef.current = chosenData;
    setPendingSync(Boolean(useLocalUnsynced));
    pendingSyncRef.current = Boolean(useLocalUnsynced);
    setPendingChangesCount(pendingCountToSet);
    setLastBackupAt(lastSavedAt);
    setIsAuthenticated(true);
    isAuthenticatedRef.current = true;

    const needsSetup = shouldPromptStoreSetup({
      store: chosenData.store,
      storeConfiguredFlag: configuredKnown || !isStoreDetailsUnconfigured(chosenData.store),
      overrideStoreName,
      hasExistingData: chosenData.medicines.length > 0 || chosenData.sales.length > 0,
    });
    setFirstTimeStoreSetup(needsSetup);
    setBusinessSwitcherOpen(needsSetup);
    setStoreModalOpen(false);

    notify(
      params.welcomeMessage || `Logged in as @${displayUsername} — store loaded.`,
      'success'
    );
  };

  const handleCreateAccountWithCredentials = async (params: {
    username: string;
    password: string;
    storeName?: string;
    phone?: string;
    recoveryEmail?: string;
  }) => {
    const cleanUsername = params.username.trim();
    const cleanEmail = (params.recoveryEmail || '').trim();
    const cleanPhone = (params.phone || '').trim();
    const passwordVerifier = createPortablePasswordVerifier(params.password);

    const existingByUsername = findLocalCredentialAccount(cleanUsername);
    const existingByEmail = cleanEmail ? findLocalCredentialAccount(cleanEmail) : null;
    const existing = existingByUsername || existingByEmail;

    if (existing) {
      if (verifyPortablePassword(params.password, existing.passwordVerifier)) {
        await openStandaloneAccountSession({
          uid: existing.uid,
          email: existing.email || cleanEmail,
          username: existing.username || cleanUsername,
          phone: existing.phone || cleanPhone,
          passwordVerifier: existing.passwordVerifier,
          token: null,
          inlineServerSnapshot: null,
          forceFreshStore: false,
          welcomeMessage: `Signed into existing account "@${existing.username || cleanUsername}" on this device!`,
        });
        return;
      }
      throw new Error('An account with this username or email already exists. Please sign in.');
    }

    const localUid = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    saveLocalCredentialAccount({
      uid: localUid,
      email: cleanEmail,
      username: cleanUsername,
      phone: cleanPhone,
      passwordVerifier,
      storeName: params.storeName?.trim() || '',
    });

    await openStandaloneAccountSession({
      uid: localUid,
      email: cleanEmail,
      username: cleanUsername,
      phone: cleanPhone,
      passwordVerifier,
      token: null,
      overrideStoreName: params.storeName,
      forceFreshStore: true,
      welcomeMessage: `Offline store account "@${cleanUsername}" created!`,
    });
  };

  const handleLoginWithCredentials = async (identifier: string, password: string) => {
    const normalizedId = normalizeLoginIdentifier(identifier);
    const localAcc = findLocalCredentialAccount(identifier);
    const remembered = rememberedAccount || readRememberedAccount();
    const clientCredentialBackup = localAcc
      ? {
          uid: localAcc.uid,
          email: localAcc.email,
          username: localAcc.username,
          phone: localAcc.phone || '',
          passwordVerifier: localAcc.passwordVerifier,
        }
      : remembered &&
        remembered.passwordVerifier &&
        remembered.username &&
        (normalizeLoginIdentifier(remembered.username) === normalizedId ||
          (remembered.email && remembered.email.trim().toLowerCase() === normalizedId) ||
          (remembered.phone && doesPhoneMatch(remembered.phone, identifier)))
      ? {
          uid: remembered.uid,
          email: remembered.email,
          username: remembered.username,
          phone: remembered.phone || '',
          passwordVerifier: remembered.passwordVerifier,
        }
      : undefined;

    if (!clientCredentialBackup) {
      throw new Error('No local account found for this username, email, or phone. Please create an account.');
    }

    if (!verifyPortablePassword(password, clientCredentialBackup.passwordVerifier)) {
      throw new Error('Invalid username or password.');
    }

    await openStandaloneAccountSession({
      uid: clientCredentialBackup.uid,
      email: clientCredentialBackup.email,
      username: clientCredentialBackup.username,
      phone: clientCredentialBackup.phone,
      passwordVerifier: clientCredentialBackup.passwordVerifier,
      token: null,
      inlineServerSnapshot: null,
    });
  };

  const handleResetLocalPassword = async (params: {
    username: string;
    recoveryEmail: string;
    newPassword: string;
  }) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connect to the server to reset your password.');
    }
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        username: params.username.trim(),
        recoveryEmail: params.recoveryEmail.trim(),
        newPassword: params.newPassword,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      uid?: string;
      username?: string;
      email?: string;
      phone?: string;
      token?: string;
      passwordVerifier?: string;
      storeSnapshot?: {
        posData?: unknown;
        storeConfigured?: boolean;
        savedAt?: string | null;
      } | null;
    };

    if (!res.ok || !data.ok || !data.uid) {
      throw new Error(data.error || 'Could not reset password.');
    }

    await openStandaloneAccountSession({
      uid: data.uid,
      email: data.email || params.recoveryEmail.trim(),
      username: data.username || params.username.trim(),
      phone: data.phone || '',
      passwordVerifier: data.passwordVerifier || createPortablePasswordVerifier(params.newPassword),
      token: data.token || null,
      inlineServerSnapshot: data.storeSnapshot,
      welcomeMessage: `Password updated for "@${data.username || params.username.trim()}"!`,
    });
  };

  const handleLoginWithGoogleDrive = async () => {
    const { account, accessToken, expiresIn } = await signInWithGoogleDrive(false, undefined, {
      syncToServer: false,
    });
    let uid = resolveGoogleDrivePosUid(account);
    let baseName =
      account.email?.split('@')[0]?.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 28) ||
      account.displayName?.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 28) ||
      'google_user';
    let sessionToken: string | null = null;
    let serverStoreSnapshot: {
      posData?: unknown;
      storeConfigured?: boolean;
      savedAt?: string | null;
    } | null = null;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      lockGoogleDriveClientMemorySession();
      throw new Error('Connect to the internet to verify your Google account access.');
    }

    const authRes = await fetch('/api/auth/google-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Google-Access-Token': accessToken,
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        accessToken,
        expiresIn,
        profileHint: account,
      }),
    }).catch(() => null);

    if (!authRes) {
      lockGoogleDriveClientMemorySession();
      throw new Error('Could not reach the server to verify your account access.');
    }

    const authJson = (await authRes.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      uid?: string;
      username?: string;
      token?: string;
      hasCredentials?: boolean;
      driveConnected?: boolean;
      driveAccount?: GoogleDriveAccount | null;
      driveExpiresAt?: number | null;
      storeSnapshot?: {
        posData?: unknown;
        storeConfigured?: boolean;
        savedAt?: string | null;
      } | null;
    };

    if (!authRes.ok || !authJson.ok || !authJson.uid) {
      lockGoogleDriveClientMemorySession();
      throw new Error(authJson.error || 'Could not verify your Google account with the server.');
    }

    uid = authJson.uid;
    if (authJson.username) baseName = authJson.username;
    if (authJson.token) {
      sessionToken = authJson.token;
      savePosSessionToken(authJson.token);
      setDriveProxyPosToken(authJson.token);
    }
    if (
      authJson.driveConnected &&
      authJson.driveAccount &&
      typeof authJson.driveExpiresAt === 'number'
    ) {
      markServerDriveSessionActive(authJson.driveAccount, authJson.driveExpiresAt);
    }
    if (authJson.storeSnapshot?.posData) {
      serverStoreSnapshot = authJson.storeSnapshot;
    }

    let inlineDriveSnapshot: {
      posData?: unknown;
      storeConfigured?: boolean;
      savedAt?: string | null;
      revision?: number;
    } | null = null;
    let restoredFileName = '';
    let driveWarning = '';

    try {
      const latest = await loadLatestDriveBackup(posDataRef.current.store.name);
      if (latest?.rawJson) {
        const validated = validateBackupJson(latest.rawJson);
        inlineDriveSnapshot = {
          posData: validated.data,
          storeConfigured: !isStoreDetailsUnconfigured(validated.data.store),
          savedAt: latest.file.modifiedTime || new Date().toISOString(),
          revision: 0,
        };
        restoredFileName = latest.file.name;
        if (latest.file.modifiedTime) {
          lastDriveModifiedTimeRef.current = latest.file.modifiedTime;
        }
      }
    } catch (err) {
      driveWarning =
        err instanceof Error
          ? err.message
          : 'Connected Google account, but could not check Drive backups yet.';
    }

    driveAutoBackupRef.current = true;
    try {
      localStorage.setItem('medi_solution_drive_auto_backup_v1', 'true');
    } catch {}

    // Choose the newest non-empty snapshot across Server and Google Drive
    const candidates: Array<{
      snap: {
        posData?: unknown;
        storeConfigured?: boolean;
        savedAt?: string | null;
        revision?: number;
      };
      ms: number;
      source: 'server' | 'drive';
    }> = [];
    if (serverStoreSnapshot?.posData) {
      candidates.push({
        snap: serverStoreSnapshot,
        ms: serverStoreSnapshot.savedAt ? Date.parse(serverStoreSnapshot.savedAt) || 0 : 0,
        source: 'server',
      });
    }
    if (inlineDriveSnapshot?.posData) {
      candidates.push({
        snap: inlineDriveSnapshot,
        ms: inlineDriveSnapshot.savedAt ? Date.parse(inlineDriveSnapshot.savedAt) || 0 : 0,
        source: 'drive',
      });
    }
    candidates.sort((a, b) => b.ms - a.ms);
    const serverRevision =
      typeof (serverStoreSnapshot as { revision?: number } | null)?.revision === 'number'
        ? (serverStoreSnapshot as { revision?: number }).revision!
        : 0;
    const bestCandidate = candidates[0] || null;
    const pickedSnapshot = bestCandidate
      ? bestCandidate.source === 'server'
        ? bestCandidate.snap
        : { ...bestCandidate.snap, revision: serverRevision }
      : null;

    await openStandaloneAccountSession({
      uid,
      email: account.email || '',
      username: baseName,
      passwordVerifier: '',
      token: sessionToken,
      inlineServerSnapshot: pickedSnapshot,
      welcomeMessage: restoredFileName
        ? `Signed in with Google & restored "${restoredFileName}"!`
        : `Signed in with Google (${account.email || account.displayName})!`,
    });

    if (navigator.onLine) {
      const serverMs = serverStoreSnapshot?.savedAt ? Date.parse(serverStoreSnapshot.savedAt) || 0 : 0;
      const bestMs = bestCandidate?.ms || 0;
      if (sessionToken && bestCandidate && bestCandidate.source !== 'server' && bestMs >= serverMs) {
        const configuredNow =
          readStoreConfiguredFlag(uid) || !isStoreDetailsUnconfigured(posDataRef.current.store);
        void syncStoreToServer(posDataRef.current, configuredNow, sessionToken);
      }
      if (!driveWarning && (!inlineDriveSnapshot || bestCandidate?.source !== 'drive')) {
        void pushAutoBackupToGoogleDrive(posDataRef.current);
      }
    }

    setServerHasPasswordCredentials(Boolean(authJson.hasCredentials));
    if (authJson.hasCredentials === false) {
      setSetupCredentialsDefaultUsername(baseName);
      setSetupCredentialsLinkedEmail(account.email || '');
      setSetupCredentialsModalOpen(true);
    }

    if (driveWarning) {
      notify(driveWarning, 'warning');
    }
  };

  const handleUpdateAccountCredentials = async (params: {
    username: string;
    password: string;
    email?: string;
  }) => {
    const uid = activeUidRef.current;
    if (!uid) {
      throw new Error('Please log in first to update your credentials.');
    }
    const cleanUsername = params.username.trim();
    const cleanEmail = (params.email ?? offlineSessionMeta?.email ?? '').trim();
    const passwordVerifier = createPortablePasswordVerifier(params.password);

    setServerHasPasswordCredentials(true);
    saveLocalCredentialAccount({
      uid,
      email: cleanEmail,
      username: cleanUsername,
      passwordVerifier,
      storeName: posDataRef.current.store.name,
    });

    const nextMeta: ActiveOfflineSession = {
      uid,
      email: cleanEmail,
      name: cleanUsername,
    };
    setOfflineSessionMeta(nextMeta);
    saveActiveOfflineSession(uid, cleanEmail, cleanUsername);
    syncRememberedAccountInfo({
      uid,
      email: cleanEmail,
      username: cleanUsername,
      storeName: posDataRef.current.store.name,
      hasPassword: true,
      passwordVerifier,
    });
    notify(`Username "@${cleanUsername}" & password saved!`, 'success');
  };

  const handleResumeOffline = () => {
    const saved = readActiveOfflineSession();
    if (!saved) {
      notify('No offline cached store found on this device.', 'warning');
      return;
    }
    const cached = readUserLocalCache(saved.uid);
    if (!cached) {
      notify('Offline cache is empty for this account.', 'warning');
      return;
    }
    const preserved = ensureStoreDetailsPreserved(saved.uid, cached);
    const pendingState = readUserPendingState(saved.uid);
    writeSessionLockedFlag(false);
    setActiveSessionUid(saved.uid);
    activeUidRef.current = saved.uid;
    setOfflineSessionMeta(saved);
    setPosData(preserved);
    posDataRef.current = preserved;
    setPendingSync(pendingState.pendingSync);
    pendingSyncRef.current = pendingState.pendingSync;
    setPendingChangesCount(pendingState.pendingCount);
    setLastBackupAt(pendingState.lastBackupAt);
    setIsAuthenticated(true);
    isAuthenticatedRef.current = true;
    notify(`Resumed store for ${saved.name || saved.email || 'your account'}.`, 'info');
  };

  // Explicit account switch from the Login screen
  const handleSwitchAccount = async () => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (serverSyncTimerRef.current) {
      window.clearTimeout(serverSyncTimerRef.current);
      serverSyncTimerRef.current = null;
    }
    if (driveSyncTimerRef.current) {
      window.clearTimeout(driveSyncTimerRef.current);
      driveSyncTimerRef.current = null;
    }
    if (driveRetryTimerRef.current) {
      window.clearTimeout(driveRetryTimerRef.current);
      driveRetryTimerRef.current = null;
    }
    driveRetryAttemptRef.current = 0;
    if (localCacheTimerRef.current !== null) {
      window.clearTimeout(localCacheTimerRef.current);
      localCacheTimerRef.current = null;
    }
    pendingLocalCacheRef.current = null;
    const activeToken = posSessionTokenRef.current;
    writeRememberedAccount(null);
    setRememberedAccount(null);
    clearActiveOfflineSession();
    setOfflineSessionMeta(null);
    setActiveSessionUid(null);
    activeUidRef.current = null;
    posSessionTokenRef.current = null;
    serverRevisionRef.current = 0;
    lastDriveModifiedTimeRef.current = null;
    lastDrivePushedTimeRef.current = null;
    setSyncSessionExpired(false);
    clearPosSessionToken();
    setDriveProxyPosToken(null);
    writeSessionLockedFlag(true);
    lockGoogleDriveClientMemorySession();
    const isNativeOfflineApp =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    if (!isNativeOfflineApp) {
      try {
        await Promise.race([
          fetch('/api/auth/logout-device', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              ...(activeToken ? { 'X-Pos-Session-Token': activeToken } : {}),
            },
            body: JSON.stringify({ revokeDrive: false }),
            credentials: 'same-origin',
            keepalive: true,
          }),
          new Promise((resolve) => window.setTimeout(resolve, 1500)),
        ]);
      } catch {}
    }
    notify('Saved login cleared. You can now sign in with another account.', 'info');
  };

  // Self-Lock POS: saves & syncs all store data, then locks session until Username & Password entered
  const handleSignOutPos = async () => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (serverSyncTimerRef.current) {
      window.clearTimeout(serverSyncTimerRef.current);
      serverSyncTimerRef.current = null;
    }
    if (driveSyncTimerRef.current) {
      window.clearTimeout(driveSyncTimerRef.current);
      driveSyncTimerRef.current = null;
    }
    if (driveRetryTimerRef.current) {
      window.clearTimeout(driveRetryTimerRef.current);
      driveRetryTimerRef.current = null;
    }
    driveRetryAttemptRef.current = 0;
    const uid = activeUidRef.current;
    if (!editingSaleSnapshotRef.current && workingDraftRef.current.cart.length > 0) {
      const draft = workingDraftRef.current;
      writeWorkingDraft(uid, { ...draft, parkedByBack: false });
      const autoHeld = buildAutoHeldBillFromDraft(
        draft,
        undefined,
        resolveBusinessType(posDataRef.current.store)
      );
      if (autoHeld) {
        const nextPosData = {
          ...posDataRef.current,
          heldBills: upsertAutoHeldBill(posDataRef.current.heldBills, autoHeld),
        };
        posDataRef.current = nextPosData;
        setPosData(nextPosData);
      }
    }
    if (uid) {
      if (localCacheTimerRef.current !== null) {
        window.clearTimeout(localCacheTimerRef.current);
        localCacheTimerRef.current = null;
      }
      pendingLocalCacheRef.current = null;
      writeUserLocalCache(uid, posDataRef.current);
      if (!isStoreDetailsUnconfigured(posDataRef.current.store)) {
        writeSavedStoreDetails(uid, posDataRef.current.store);
        writeStoreConfiguredFlag(uid, true);
      }
      const emailForHint = offlineSessionMeta?.email || '';
      const validUsernameHint = resolveValidUsernameCandidate(
        rememberedAccount?.uid === uid ? rememberedAccount?.username : undefined,
        offlineSessionMeta?.uid === uid ? offlineSessionMeta?.name : undefined
      );
      syncRememberedAccountInfo({
        uid,
        email: emailForHint,
        username: validUsernameHint || undefined,
        phone: rememberedAccount?.uid === uid ? rememberedAccount?.phone : undefined,
        storeName: posDataRef.current.store.name,
      });
    }

    const isNativeOfflineApp =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    const activeTokenBeforeLock = posSessionTokenRef.current;
    if (!isNativeOfflineApp && navigator.onLine) {
      const configuredNow =
        readStoreConfiguredFlag(uid || null) ||
        !isStoreDetailsUnconfigured(posDataRef.current.store);
      const flushTasks: Array<Promise<unknown>> = [
        syncStoreToServer(posDataRef.current, configuredNow, activeTokenBeforeLock).catch(() => false),
      ];
      if (driveAutoBackupRef.current && (hasActiveGoogleDriveSession() || isServerDriveSessionActive())) {
        flushTasks.push(pushAutoBackupToGoogleDrive(posDataRef.current).catch(() => false));
      }
      await Promise.race([
        Promise.allSettled(flushTasks),
        new Promise((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    }

    lockGoogleDriveClientMemorySession();

    posSessionTokenRef.current = null;
    serverRevisionRef.current = 0;
    lastDriveModifiedTimeRef.current = null;
    lastDrivePushedTimeRef.current = null;
    setSyncSessionExpired(false);
    clearPosSessionToken();
    setDriveProxyPosToken(null);
    writeSessionLockedFlag(true);
    setFirstTimeStoreSetup(false);
    setStoreModalOpen(false);
    setBackupModalOpen(false);
    setMobileMenuOpen(false);
    setQtyModalOpen(false);
    setKhataBulkRemindersOpen(false);
    setKhataSection('customers');
    setPosMobilePane('catalog');
    clearPersistedNavigationState();
    setActiveTab('pos');
    resetPosForm();
    setIsAuthenticated(false);
    isAuthenticatedRef.current = false;

    try {
      await Promise.race([
        fetch('/api/auth/logout-device', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(activeTokenBeforeLock ? { 'X-Pos-Session-Token': activeTokenBeforeLock } : {}),
          },
          body: JSON.stringify({ revokeDrive: false }),
          credentials: 'same-origin',
          keepalive: true,
        }),
        new Promise((resolve) => window.setTimeout(resolve, 1500)),
      ]);
    } catch {}

    notify('POS locked. Sign in with Google or Username & Password to unlock.', 'info');
  };

  // Derived Values
  const cartTotals = useMemo(
    () =>
      computeCartTotals({
        cart,
        overallDiscValue,
        overallDiscType,
        serviceFee,
        deliveryFee,
        gstRate,
        roundOffMode,
      }),
    [cart, overallDiscValue, overallDiscType, serviceFee, deliveryFee, gstRate, roundOffMode]
  );

  const groupedAccounts = useMemo(
    () =>
      getGroupedKhataAccounts(
        posData.sales,
        posData.khataPayments,
        khataActivityMap,
        posData.khataParties || [],
        posData.khataEntries || []
      ),
    [posData.sales, posData.khataPayments, khataActivityMap, posData.khataParties, posData.khataEntries]
  );

  const pendingUdhaarCount = useMemo(
    () =>
      groupedAccounts.filter((a) => a.pendingBalance > 0.009 || a.payableBalance > 0.009).length,
    [groupedAccounts]
  );

  const businessType = resolveBusinessType(posData.store);
  const businessProfile = getBusinessProfile(businessType);
  const prevBusinessTypeRef = useRef(businessType);

  const vyaparSettings = useMemo(
    () =>
      normalizeVyaparSettings(
        posData.vyaparSettings || getDefaultVyaparSettings(businessType),
        businessType
      ),
    [posData.vyaparSettings, businessType]
  );

  const activeStaffMember = useMemo(
    () =>
      (posData.staffMembers || []).find((s) => s.id === vyaparSettings.activeStaffId && s.active) ||
      null,
    [posData.staffMembers, vyaparSettings.activeStaffId]
  );

  const activeRole: StaffRole = activeStaffMember?.role || 'Admin';

  const activeCompanyBook = useMemo(
    () => companyBooks.find((b) => b.id === activeCompanyId) || companyBooks[0],
    [companyBooks, activeCompanyId]
  );

  useEffect(() => {
    if (prevBusinessTypeRef.current !== businessType) {
      const prevProfile = getBusinessProfile(prevBusinessTypeRef.current);
      prevBusinessTypeRef.current = businessType;
      const nextProfile = getBusinessProfile(businessType);
      setPriceTier(nextProfile.defaultPriceTier);
      if (!nextProfile.showRouteSalesman) {
        setRouteArea('');
        setSalesmanName('');
      }
      if (!nextProfile.showEwayTransport) {
        setEwayBillNo('');
        setVehicleNo('');
      }
      if (!nextProfile.showDoctorOrRefField) {
        setDoctorName('');
      }
      setServiceFeeNote((curr) =>
        resolveServiceFeeNoteForBusiness(curr, nextProfile.id)
      );
    }
  }, [businessType]);

  const alertCount = useMemo(() => {
    const medAlerts = posData.medicines.filter((m) => {
      if (m.itemType === 'service') return false;
      const exp = businessProfile.showExpiry
        ? getExpiryStatus(m.expiry)
        : { status: 'ok' as const, days: 9999 };
      return (
        (businessProfile.showExpiry && (exp.status === 'expired' || exp.status === 'near')) ||
        m.stock <= (m.lowThreshold || 10)
      );
    }).length;
    const creditLimitAlerts = businessProfile.showCreditLimits
      ? groupedAccounts.filter((acc) => {
          const limit = Number(acc.creditLimit) || 0;
          return limit > 0 && acc.pendingBalance > limit + 0.009;
        }).length
      : 0;
    return medAlerts + creditLimitAlerts;
  }, [posData.medicines, businessProfile.showExpiry, businessProfile.showCreditLimits, groupedAccounts]);

  const customerNames = useMemo(() => {
    const set = new Set<string>();
    (posData.khataParties || []).forEach((p) => {
      if (p.partyType === 'customer' && p.displayName.trim()) {
        set.add(p.displayName.trim());
      }
    });
    posData.sales.forEach((s) => {
      if (s.customerName && !s.customerName.startsWith('Walk-in')) {
        set.add(s.customerName.trim());
      }
    });
    posData.khataPayments.forEach((p) => {
      if (p.customerName && !p.customerName.startsWith('Walk-in')) {
        set.add(p.customerName.trim());
      }
    });
    return Array.from(set);
  }, [posData.khataParties, posData.sales, posData.khataPayments]);

  const activeUdhaarAccount = useMemo(
    () => groupedAccounts.find((a) => a.key === udhaarPayAccountKey) || null,
    [groupedAccounts, udhaarPayAccountKey]
  );

  const activeStatementAccount = useMemo(
    () => groupedAccounts.find((a) => a.key === statementAccountKey) || null,
    [groupedAccounts, statementAccountKey]
  );

  const activeKhataEntryAccount = useMemo(
    () => groupedAccounts.find((a) => a.key === khataEntryState.accountKey) || null,
    [groupedAccounts, khataEntryState.accountKey]
  );

  const activeKhataQuickBillAccount = useMemo(
    () =>
      khataQuickBillState
        ? groupedAccounts.find((a) => a.key === khataQuickBillState.accountKey) || null
        : null,
    [groupedAccounts, khataQuickBillState]
  );

  const activeInspectedKhataBill = useMemo(
    () =>
      inspectedKhataBillId
        ? posData.sales.find((s) => s.id === inspectedKhataBillId) || null
        : null,
    [posData.sales, inspectedKhataBillId]
  );

  const shiftStats = useMemo(
    () => getShiftStats(posData.shift, posData.sales, posData.khataPayments, posData.billingDocs || []),
    [posData.shift, posData.sales, posData.khataPayments, posData.billingDocs]
  );

  // Cart Handlers
  const handleChangePriceTier = useCallback((nextTier: PriceTier) => {
    setPriceTier(nextTier);
    setCart((prev) =>
      prev.map((item) => {
        const med = posDataRef.current.medicines.find((m) => m.id === item.medId);
        if (!med) return { ...item, priceTier: nextTier };
        const nextPrice = resolveItemEffectivePrice(med, nextTier);
        return {
          ...item,
          price: nextPrice,
          priceTier: nextTier,
        };
      })
    );
  }, []);

  useEffect(() => {
    if (businessType === 'distributor') {
      if (vyaparSettings.b2bB2cMode === 'b2b' && priceTier !== 'wholesale') {
        handleChangePriceTier('wholesale');
      } else if (vyaparSettings.b2bB2cMode === 'b2c' && priceTier !== 'retail') {
        handleChangePriceTier('retail');
      }
    }
  }, [businessType, vyaparSettings.b2bB2cMode, priceTier, handleChangePriceTier]);

  const handleAddToCart = (med: Medicine, qtyToAdd = 1) => {
    const isService = med.itemType === 'service';
    const currentProfile = getBusinessProfile(posDataRef.current.store);
    if (!isService && currentProfile.showExpiry) {
      const exp = getExpiryStatus(med.expiry);
      if (exp.status === 'expired') {
        notify(`${med.name} is EXPIRED and blocked from sale.`, 'error');
        return;
      }
    }
    const origQtyForMed = editingSaleSnapshot
      ? editingSaleSnapshot.items
          .filter((it) => it.medId === med.id)
          .reduce(
            (sum, it) =>
              sum + ((Number(it.qty) || 0) + (Number(it.bonusQty) || 0)) * (Number(it.unitMultiplier) || 1),
            0
          )
      : 0;
    const effectiveMaxStock = isService ? 99999 : roundQty((Number(med.stock) || 0) + origQtyForMed);
    if (!isService && effectiveMaxStock <= 0) {
      notify(`${med.name} is out of stock.`, 'warning');
      return;
    }
    const safeAdd = Math.max(0.01, roundQty(qtyToAdd));
    const hasPharmacyUnits = currentProfile.id === 'pharmacy' && hasPharmacyMultiUnitConfig(med);
    const unitPrice = resolveItemEffectivePrice(med, priceTier);
    setCart((prev) => {
      const existing = prev.find((c) => c.medId === med.id && (!c.sellingUnit || c.sellingUnit === 'loose'));
      const usedByOtherLines = prev.reduce((sum, c) => {
        if (c.medId !== med.id || c === existing) return sum;
        return sum + getTotalStockDeductionForCartItem(c);
      }, 0);
      const availableBaseForThisLine = isService
        ? 99999
        : Math.max(0, roundQty(effectiveMaxStock - usedByOtherLines));

      if (existing) {
        const currentBonus = Math.max(0, Number(existing.bonusQty) || 0);
        if (!isService && existing.qty + safeAdd + currentBonus > availableBaseForThisLine + 0.001) {
          notify(`Only ${availableBaseForThisLine} base units remaining for ${med.name}.`, 'warning');
          return prev;
        }
        return prev.map((c) =>
          c === existing
            ? {
                ...c,
                qty: roundQty(c.qty + safeAdd),
                price: unitPrice,
                priceTier,
                maxStock: effectiveMaxStock,
              }
            : c
        );
      }
      if (!isService && safeAdd > availableBaseForThisLine + 0.001) {
        notify(`Only ${availableBaseForThisLine} base units remaining for ${med.name}.`, 'warning');
        return prev;
      }
      return [
        ...prev,
        {
          medId: med.id,
          name: hasPharmacyUnits ? `${stripSellingUnitSuffix(med.name)} (LOOSE)` : med.name,
          batch: med.batch,
          cost: med.cost,
          price: unitPrice,
          qty: safeAdd,
          discPct: 0,
          rx: med.rx,
          maxStock: effectiveMaxStock,
          priceTier,
          ...(hasPharmacyUnits
            ? {
                sellingUnit: 'loose' as const,
                unitMultiplier: 1,
                unitsPerStrip: med.unitsPerStrip,
                stripsPerBox: med.stripsPerBox,
              }
            : {}),
          ...(med.bulkUnitName ? { bulkUnitName: med.bulkUnitName } : {}),
          ...(med.unitsPerBulk && med.unitsPerBulk > 1 ? { unitsPerBulk: med.unitsPerBulk } : {}),
          ...(isService ? { itemType: 'service' as const } : {}),
          ...(med.taxRate ? { taxRate: med.taxRate } : {}),
          ...(med.hsnCode ? { hsnCode: med.hsnCode } : {}),
        },
      ];
    });
  };

  const handleAddToCartWithUnit = (
    med: Medicine,
    sellingUnit: PharmacySellingUnit,
    qty: number,
    unitPrice: number,
    unitCost: number,
    unitMultiplier: number
  ) => {
    const isService = med.itemType === 'service';
    const currentProfile = getBusinessProfile(posDataRef.current.store);
    if (!isService && currentProfile.showExpiry) {
      const exp = getExpiryStatus(med.expiry);
      if (exp.status === 'expired') {
        notify(`${med.name} is EXPIRED and blocked from sale.`, 'error');
        return;
      }
    }
    const origQtyForMed = editingSaleSnapshot
      ? editingSaleSnapshot.items
          .filter((it) => it.medId === med.id)
          .reduce(
            (sum, it) =>
              sum + ((Number(it.qty) || 0) + (Number(it.bonusQty) || 0)) * (Number(it.unitMultiplier) || 1),
            0
          )
      : 0;
    const effectiveMaxStock = isService ? 99999 : roundQty((Number(med.stock) || 0) + origQtyForMed);
    const safeAdd = Math.max(0.01, roundQty(qty));
    const safeMultiplier = Math.max(0.01, Number(unitMultiplier) || 1);
    const totalDeduct = roundQty(safeAdd * safeMultiplier);

    setCart((prev) => {
      const existing = prev.find((c) => c.medId === med.id && c.sellingUnit === sellingUnit);
      const usedByOtherLines = prev.reduce((sum, c) => {
        if (c.medId !== med.id || c === existing) return sum;
        return sum + getTotalStockDeductionForCartItem(c);
      }, 0);
      const availableBaseForThisLine = isService
        ? 99999
        : Math.max(0, roundQty(effectiveMaxStock - usedByOtherLines));

      if (existing) {
        const currentBonus = Math.max(0, Number(existing.bonusQty) || 0);
        const neededBase = roundQty((existing.qty + safeAdd + currentBonus) * safeMultiplier);
        if (!isService && neededBase > availableBaseForThisLine + 0.001) {
          notify(
            `Only ${availableBaseForThisLine} base units remaining for ${med.name}.`,
            'warning'
          );
          return prev;
        }
        return prev.map((c) =>
          c === existing
            ? {
                ...c,
                qty: roundQty(c.qty + safeAdd),
                price: unitPrice,
                cost: unitCost,
                unitMultiplier: safeMultiplier,
                sellingUnit,
                unitsPerStrip: med.unitsPerStrip,
                stripsPerBox: med.stripsPerBox,
                maxStock: effectiveMaxStock,
              }
            : c
        );
      }
      if (!isService && totalDeduct > availableBaseForThisLine + 0.001) {
        notify(`Only ${availableBaseForThisLine} base units remaining for ${med.name}.`, 'warning');
        return prev;
      }
      return [
        ...prev,
        {
          medId: med.id,
          name: `${stripSellingUnitSuffix(med.name)} (${sellingUnit.toUpperCase()})`,
          batch: med.batch,
          cost: unitCost,
          price: unitPrice,
          qty: safeAdd,
          discPct: 0,
          rx: med.rx,
          maxStock: effectiveMaxStock,
          priceTier,
          sellingUnit,
          unitMultiplier: safeMultiplier,
          ...(med.unitsPerStrip ? { unitsPerStrip: med.unitsPerStrip } : {}),
          ...(med.stripsPerBox ? { stripsPerBox: med.stripsPerBox } : {}),
          ...(isService ? { itemType: 'service' as const } : {}),
          ...(med.taxRate ? { taxRate: med.taxRate } : {}),
          ...(med.hsnCode ? { hsnCode: med.hsnCode } : {}),
        },
      ];
    });
  };

  const handleAddToCartBulk = (med: Medicine, bulkUnits: number) => {
    const unitsPerBulk = Number(med.unitsPerBulk) || 1;
    const baseUnits = convertBulkToBaseUnits(bulkUnits, unitsPerBulk);
    if (baseUnits <= 0) return;
    handleAddToCart(med, baseUnits);
  };

  const handleBarcodeSell = (rawBarcode: string) => {
    const clean = normalizeBarcodeValue(rawBarcode);
    if (!clean) return;
    const currentProfile = getBusinessProfile(posDataRef.current.store);
    const sellableBatches = findAllSellableBatchesByBarcode(posDataRef.current.medicines, clean);
    if (shouldChooseBatchOnScan(sellableBatches)) {
      playBarcodeScanBeep();
      setBatchSelectPrompt({ barcode: clean, batches: sellableBatches });
      setLastScannedBanner(`Select batch for ${sellableBatches[0].name}`);
      return;
    }
    const med = sellableBatches[0] || findMedicineByBarcode(posDataRef.current.medicines, clean);
    if (!med) {
      setLastScannedBanner(`Not found: ${clean}`);
      notify(`No item found with barcode ${clean}.`, 'warning');
      return;
    }
    if (med.itemType !== 'service') {
      if (currentProfile.showExpiry) {
        const exp = getExpiryStatus(med.expiry);
        if (exp.status === 'expired') {
          setLastScannedBanner(`Expired: ${med.name}`);
          notify(`${med.name} is EXPIRED and blocked from sale.`, 'error');
          return;
        }
      }
      if (med.stock <= 0) {
        setLastScannedBanner(`Out of stock: ${med.name}`);
        notify(`${med.name} is out of stock.`, 'warning');
        return;
      }
    }
    playBarcodeScanBeep();
    handleAddToCart(med);
    const effectivePrice = resolveItemEffectivePrice(med, priceTier);
    setLastScannedBanner(`Added: ${med.name} (${formatMoney(effectivePrice, posDataRef.current.currency)})`);
    notify(`Added ${med.name} via barcode`, 'success');
  };

  useEffect(() => {
    applyThemeToDocument(appTheme);
  }, [appTheme]);

  useEffect(() => {
    const uid = activeSessionUid;
    const loaded = readKhataActivityMap(uid);
    khataActivityMapRef.current = loaded;
    setKhataActivityMap(loaded);
  }, [activeSessionUid]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (khataHighlightTimerRef.current !== null) {
        window.clearTimeout(khataHighlightTimerRef.current);
      }
    };
  }, []);

  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    writePersistedNavigationState({ activeTab });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || activeTab !== 'pos') return;
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [posMobilePane, activeTab, isAuthenticated]);

  const toggleAppTheme = useCallback(() => {
    setAppTheme((prev) => {
      const next = getNextTheme(prev);
      saveThemePreference(next);
      return next;
    });
  }, []);

  const triggerMedicineHighlightRing = useCallback((medId: string) => {
    setHighlightedMedId(medId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMedId((curr) => (curr === medId ? null : curr));
      highlightTimerRef.current = null;
    }, 2800);
  }, []);

  const triggerKhataHighlightRing = useCallback((khataKey: string) => {
    const cleanKey = khataKey.trim().toLowerCase();
    if (!cleanKey) return;
    setHighlightedKhataKey(cleanKey);
    if (khataHighlightTimerRef.current !== null) {
      window.clearTimeout(khataHighlightTimerRef.current);
    }
    khataHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightedKhataKey((curr) => (curr === cleanKey ? null : curr));
      khataHighlightTimerRef.current = null;
    }, 3200);
  }, []);

  const bumpKhataActivity = useCallback(
    (khataKey: string, removeKey?: string) => {
      const cleanKey = khataKey.trim().toLowerCase();
      if (!cleanKey) return;
      const uid = activeUidRef.current;
      const existingAccounts = getGroupedKhataAccounts(
        posDataRef.current.sales,
        posDataRef.current.khataPayments,
        khataActivityMapRef.current,
        posDataRef.current.khataParties || [],
        posDataRef.current.khataEntries || []
      );
      const nextTs = Math.max(
        getNextKhataActivityTimestamp(existingAccounts),
        getNextKhataActivityTimestamp(khataActivityMapRef.current)
      );
      const nextMap: Record<string, number> = { ...khataActivityMapRef.current };
      if (removeKey) {
        const cleanOld = removeKey.trim().toLowerCase();
        if (cleanOld && cleanOld !== cleanKey) {
          delete nextMap[cleanOld];
        }
      }
      nextMap[cleanKey] = nextTs;
      khataActivityMapRef.current = nextMap;
      setKhataActivityMap(nextMap);
      writeKhataActivityMap(uid, nextMap);
      setKhataSortResetSeq((s) => s + 1);
      triggerKhataHighlightRing(cleanKey);
    },
    [triggerKhataHighlightRing]
  );

  const handleInventoryBarcodeScan = (
    rawBarcode: string,
    options?: { playSound?: boolean }
  ) => {
    const clean = normalizeBarcodeValue(rawBarcode);
    if (!clean) return;
    if (options?.playSound !== false) {
      playMedicineBarcodeRing();
    }
    const existing = findMedicineByBarcode(posDataRef.current.medicines, clean);
    setBarcodeScannerMode(null);
    if (existing) {
      triggerMedicineHighlightRing(existing.id);
      setMedicineModalOpen(false);
      setEditingMedicine(null);
      setRestockingMedicine(existing);
      notify(`Found ${existing.name} (${clean}) — add stock or update rate.`, 'success');
    } else {
      setRestockingMedicine(null);
      setEditingMedicine(null);
      setMedicineInitialBarcode(clean);
      setScannedBarcodeForModal(null);
      setMedicineModalOpen(true);
      notify(`Barcode ${clean} scanned — enter details to add medicine.`, 'info');
    }
  };

  const handleSwitchCartItemUnit = (lineKey: string, nextUnit: PharmacySellingUnit) => {
    setCart((prev) => {
      const target = prev.find(
        (item) => getCartLineKey(item) === lineKey || item.medId === lineKey
      );
      if (!target) return prev;
      if ((target.sellingUnit || 'loose') === nextUnit) return prev;

      const med =
        posDataRef.current.medicines.find((m) => m.id === target.medId) ||
        ({
          id: target.medId,
          name: stripSellingUnitSuffix(target.name),
          cost: target.cost,
          price: target.price,
          unitsPerStrip: target.unitsPerStrip,
          stripsPerBox: target.stripsPerBox,
          stock: target.maxStock,
        } as Medicine);

      const resolved = resolvePharmacySellingUnitPricing(med, nextUnit);
      const nextKey = `${target.medId}::${nextUnit}`;
      const existingSameUnit = prev.find(
        (item) => item !== target && getCartLineKey(item) === nextKey
      );
      const currentBonus = Math.max(0, Number(target.bonusQty) || 0);

      if (existingSameUnit) {
        const usedByOthers = prev.reduce((sum, c) => {
          if (c.medId !== target.medId || c === target || c === existingSameUnit) return sum;
          return sum + getTotalStockDeductionForCartItem(c);
        }, 0);
        const availBase =
          target.itemType === 'service'
            ? 99999
            : Math.max(0, roundQty((target.maxStock || 0) - usedByOthers));
        const mergedBonus = Math.max(0, Number(existingSameUnit.bonusQty) || 0) + currentBonus;
        const maxQty = Math.max(
          0.01,
          roundQty(availBase / resolved.unitMultiplier - mergedBonus)
        );
        const nextQty = Math.max(0.01, Math.min(maxQty, roundQty(existingSameUnit.qty + target.qty)));
        if (target.itemType !== 'service' && (existingSameUnit.qty + target.qty + mergedBonus) * resolved.unitMultiplier > availBase + 0.001) {
          notify(`Adjusted ${med.name} (${resolved.displayLabel}) to available stock.`, 'warning');
        }
        return prev
          .filter((item) => item !== target)
          .map((item) =>
            item === existingSameUnit
              ? {
                  ...item,
                  name: `${stripSellingUnitSuffix(med.name)} (${resolved.displayLabel})`,
                  sellingUnit: nextUnit,
                  unitMultiplier: resolved.unitMultiplier,
                  price: resolved.unitPrice,
                  cost: resolved.unitCost,
                  qty: nextQty,
                  ...(mergedBonus > 0 ? { bonusQty: roundQty(mergedBonus) } : {}),
                  ...(med.unitsPerStrip ? { unitsPerStrip: med.unitsPerStrip } : {}),
                  ...(med.stripsPerBox ? { stripsPerBox: med.stripsPerBox } : {}),
                }
              : item
          );
      }

      const availBase = getRemainingBaseStockForCartLine(prev, target);
      const maxInNextUnit =
        target.itemType === 'service'
          ? 99999
          : Math.max(0.01, roundQty(availBase / resolved.unitMultiplier - currentBonus));
      const clampedQty =
        target.itemType === 'service'
          ? target.qty
          : Math.max(0.01, Math.min(maxInNextUnit, target.qty));

      if (target.itemType !== 'service' && (target.qty + currentBonus) * resolved.unitMultiplier > availBase + 0.001) {
        notify(
          `Adjusted ${stripSellingUnitSuffix(target.name)} to max ${clampedQty} ${resolved.displayLabel.toLowerCase()} based on available stock.`,
          'warning'
        );
      }

      return prev.map((item) =>
        item === target
          ? {
              ...item,
              name: `${stripSellingUnitSuffix(med.name)} (${resolved.displayLabel})`,
              sellingUnit: nextUnit,
              unitMultiplier: resolved.unitMultiplier,
              price: resolved.unitPrice,
              cost: resolved.unitCost,
              qty: clampedQty,
              ...(med.unitsPerStrip ? { unitsPerStrip: med.unitsPerStrip } : {}),
              ...(med.stripsPerBox ? { stripsPerBox: med.stripsPerBox } : {}),
            }
          : item
      );
    });
  };

  const handleUpdateCartQty = (targetKey: string, qty: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (getCartLineKey(item) !== targetKey && item.medId !== targetKey) return item;
        if (item.itemType === 'service') {
          return { ...item, qty: Math.max(0.01, roundQty(qty)) };
        }
        const mult = Math.max(0.01, Number(item.unitMultiplier) || 1);
        const currentBonus = Math.max(0, Number(item.bonusQty) || 0);
        const availBase = getRemainingBaseStockForCartLine(prev, item);
        const maxBillable = Math.max(0.01, roundQty(availBase / mult - currentBonus));
        const clamped = Math.max(0.01, Math.min(maxBillable, roundQty(qty)));
        if ((qty + currentBonus) * mult > availBase + 0.001) {
          notify(`Max stock (${availBase} base units) reached for ${item.name}.`, 'warning');
        }
        return { ...item, qty: clamped };
      })
    );
  };

  const handleUpdateCartBonusQty = (targetKey: string, bonusQty: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (getCartLineKey(item) !== targetKey && item.medId !== targetKey) return item;
        if (item.itemType === 'service') return item;
        const mult = Math.max(0.01, Number(item.unitMultiplier) || 1);
        const availBase = getRemainingBaseStockForCartLine(prev, item);
        const maxBonus = Math.max(0, roundQty(availBase / mult - item.qty));
        const clamped = Math.max(0, Math.min(maxBonus, roundQty(bonusQty)));
        if (bonusQty > maxBonus + 0.001) {
          notify(`Max available free bonus for ${item.name} is ${maxBonus}.`, 'warning');
        }
        return { ...item, bonusQty: clamped };
      })
    );
  };

  const handleUpdateCartDisc = (targetKey: string, discPct: number) => {
    const clamped = Math.max(0, Math.min(100, round2(discPct)));
    setCart((prev) =>
      prev.map((item) =>
        getCartLineKey(item) === targetKey || item.medId === targetKey
          ? { ...item, discPct: clamped }
          : item
      )
    );
  };

  const handleRemoveFromCart = (targetKey: string) => {
    setCart((prev) =>
      prev.filter((item) => getCartLineKey(item) !== targetKey && item.medId !== targetKey)
    );
  };

  const resetPosForm = useCallback(() => {
    setCart([]);
    setEditingSaleSnapshot(null);
    setCustomerName('');
    setCustomerPhone('');
    setDoctorName('');
    setBillDateInput(toLocalDateTimeInput(new Date()));
    setLinkedKhataKey(null);
    setOverallDiscValue(0);
    setOverallDiscType('rs');
    setServiceFee(0);
    setServiceFeeNote(
      getBusinessProfile(posDataRef.current.store).labels.serviceFeeDefaultNote
    );
    setDeliveryFee(0);
    setGstRate(0);
    setRoundOffMode('exact');
    setPaymentMethod('Cash');
    setSelectedBankAccountId('');
    setCashTendered('');
    setInvoiceType(posDataRef.current.vyaparSettings?.defaultInvoiceType === 'non_gst' ? 'non_gst' : 'gst');
    setEwayBillNo('');
    setVehicleNo('');
    setRouteArea('');
    setSalesmanName('');
    setPriceTier(getBusinessProfile(posDataRef.current.store).defaultPriceTier);
  }, []);

  const handleChangePaymentMethod = useCallback((nextMethod: PaymentMethod) => {
    setPaymentMethod(nextMethod);
    if (nextMethod === 'Wallet' || nextMethod === 'Bank' || nextMethod === 'Card') {
      setSelectedBankAccountId(
        resolveDefaultBankAccountId(posDataRef.current.bankAccounts || [], nextMethod)
      );
    } else {
      setSelectedBankAccountId('');
    }
  }, []);

  const handleCancelEditSale = () => {
    if (!editingSaleSnapshot) return;
    const editedId = editingSaleSnapshot.id;
    resetPosForm();
    notify(`Cancelled editing ${editedId}.`, 'info');
  };

  const handleLoadSaleForEdit = (sale: Sale) => {
    if (editingSaleSnapshot) {
      notify('Finish or cancel the current invoice edit first.', 'warning');
      return;
    }

    const nextCart: CartItem[] = sale.items.map((it) => {
      const med = posData.medicines.find((m) => m.id === it.medId);
      const isService = it.itemType === 'service' || med?.itemType === 'service';
      const totalOrigForMed = sale.items
        .filter((sIt) => sIt.medId === it.medId)
        .reduce(
          (sum, sIt) =>
            sum + ((Number(sIt.qty) || 0) + (Number(sIt.bonusQty) || 0)) * (Number(sIt.unitMultiplier) || 1),
          0
        );
      return {
        medId: it.medId,
        name: it.name,
        batch: it.batch,
        cost: it.cost,
        price: it.price,
        qty: it.qty,
        discPct: it.discPct || 0,
        rx: it.rx,
        maxStock: isService ? 99999 : roundQty((med ? med.stock : 0) + totalOrigForMed),
        ...(it.bonusQty && it.bonusQty > 0 ? { bonusQty: it.bonusQty } : {}),
        ...(it.priceTier ? { priceTier: it.priceTier } : {}),
        ...(it.sellingUnit ? { sellingUnit: it.sellingUnit } : {}),
        ...(it.unitMultiplier ? { unitMultiplier: it.unitMultiplier } : {}),
        ...(it.unitsPerStrip || med?.unitsPerStrip ? { unitsPerStrip: it.unitsPerStrip || med?.unitsPerStrip } : {}),
        ...(it.stripsPerBox || med?.stripsPerBox ? { stripsPerBox: it.stripsPerBox || med?.stripsPerBox } : {}),
        ...(med?.bulkUnitName ? { bulkUnitName: med.bulkUnitName } : {}),
        ...(med?.unitsPerBulk && med.unitsPerBulk > 1 ? { unitsPerBulk: med.unitsPerBulk } : {}),
        ...(isService ? { itemType: 'service' as const } : {}),
        ...(it.taxRate !== undefined ? { taxRate: it.taxRate } : {}),
        ...(it.hsnCode ? { hsnCode: it.hsnCode } : {}),
      };
    });

    setLinkedKhataKey(null);
    setEditingSaleSnapshot(sale);
    setCart(nextCart);
    setCustomerName(sale.customerName);
    setCustomerPhone(sale.customerPhone || '');
    setDoctorName(sale.doctorName || '');
    setBillDateInput(toLocalDateTimeInput(new Date(sale.date)));
    setServiceFee(sale.serviceFee || 0);
    setServiceFeeNote(
      resolveServiceFeeNoteForBusiness(sale.serviceFeeNote, posDataRef.current.store)
    );
    setDeliveryFee(sale.deliveryFee || 0);
    setGstRate(sale.gstRate || 0);
    setRoundOffMode(sale.roundOffMode || 'exact');
    setPaymentMethod(sale.paymentMethod);
    setSelectedBankAccountId(sale.bankAccountId || '');
    const hasKpLog = Array.isArray(sale.paymentLog)
      ? sale.paymentLog.some((l) => String(l.id || '').startsWith('KP-'))
      : false;
    const initialTendered =
      sale.paymentMethod === 'Udhaar' || hasKpLog
        ? getSaleCheckoutPaidAmount(sale, posDataRef.current.khataPayments)
        : sale.amountPaid;
    setCashTendered(initialTendered > 0.009 ? String(initialTendered) : '');
    setInvoiceType(sale.invoiceType === 'non_gst' ? 'non_gst' : 'gst');
    setEwayBillNo(sale.ewayBillNo || '');
    setVehicleNo(sale.vehicleNo || '');
    setPriceTier(sale.priceTier || getBusinessProfile(posData.store).defaultPriceTier);
    setRouteArea(sale.routeArea || '');
    setSalesmanName(sale.salesmanName || '');
    const itemDiscSum = nextCart.reduce(
      (sum, it) => sum + it.price * it.qty * ((it.discPct || 0) / 100),
      0
    );
    setOverallDiscType('rs');
    setOverallDiscValue(Math.max(0, round2((sale.totalDiscount || 0) - itemDiscSum)));
    setActiveTab('pos');
    setPosMobilePane('bill');
    notify(`Loaded ${sale.id} into POS for editing.`, 'info');
  };

  const handleHoldBill = () => {
    if (cart.length === 0) return;
    const uid = activeUidRef.current;
    const held: HeldBill = {
      id: `HOLD-${Date.now()}`,
      heldAt: new Date().toISOString(),
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      doctorName: doctorName.trim(),
      items: cart,
      overallDiscValue,
      overallDiscType,
      serviceFee: round2(serviceFee),
      serviceFeeNote: resolveServiceFeeNoteForBusiness(
        serviceFeeNote,
        posDataRef.current.store
      ),
      deliveryFee: round2(deliveryFee),
      gstRate,
      roundOffMode,
    };
    if (posDataRef.current.heldBills.some((h) => h.id === AUTO_HOLD_BILL_ID)) {
      queueExplicitDeletes('heldBills', [AUTO_HOLD_BILL_ID]);
    }
    commitPosData((prev) => ({
      ...prev,
      heldBills: [held, ...removeAutoHeldBill(prev.heldBills)],
    }));
    writeWorkingDraft(uid, null);
    resetPosForm();
    notify('Current bill parked in Held Bills.', 'info');
  };

  const handleResumeHeldBill = (id: string) => {
    const target = posData.heldBills.find((h) => h.id === id);
    if (!target) return;
    const uid = activeUidRef.current;
    const cleanedCustomerName =
      target.customerName === 'Walk-in Customer (Auto-Hold)' ||
      target.customerName === 'Walk-in Customer'
        ? ''
        : target.customerName.replace(/\s*\(Auto-Hold\)\s*$/i, '').trim();

    let stockAdjustedCount = 0;
    const allocatedBaseByMedId = new Map<string, number>();
    const refreshedItems: CartItem[] = [];
    for (const item of target.items) {
      const med = posData.medicines.find((m) => m.id === item.medId);
      if (!med) {
        refreshedItems.push(item);
        continue;
      }
      if (med.itemType === 'service') {
        refreshedItems.push({
          ...item,
          price: med.price,
          cost: med.cost,
          maxStock: 99999,
          itemType: 'service',
        });
        continue;
      }
      if (med.stock <= 0) {
        stockAdjustedCount += 1;
        continue;
      }
      const alreadyAllocated = allocatedBaseByMedId.get(med.id) || 0;
      const remainingBase = Math.max(0, roundQty(med.stock - alreadyAllocated));
      if (remainingBase <= 0) {
        stockAdjustedCount += 1;
        continue;
      }

      if (item.sellingUnit) {
        const resolved = resolvePharmacySellingUnitPricing(med, item.sellingUnit);
        const mult = Math.max(0.01, resolved.unitMultiplier);
        const maxInUnit = Math.max(0, roundQty(remainingBase / mult));
        const nextQty = Math.min(item.qty, maxInUnit);
        if (nextQty <= 0) {
          stockAdjustedCount += 1;
          continue;
        }
        if (nextQty < item.qty) stockAdjustedCount += 1;
        allocatedBaseByMedId.set(med.id, roundQty(alreadyAllocated + nextQty * mult));
        refreshedItems.push({
          ...item,
          name: `${stripSellingUnitSuffix(med.name)} (${resolved.displayLabel})`,
          qty: roundQty(nextQty),
          price: resolved.unitPrice,
          cost: resolved.unitCost,
          unitMultiplier: mult,
          unitsPerStrip: med.unitsPerStrip,
          stripsPerBox: med.stripsPerBox,
          batch: med.batch,
          maxStock: med.stock,
        });
        continue;
      }

      const nextQty = Math.min(item.qty, remainingBase);
      if (nextQty < item.qty) stockAdjustedCount += 1;
      allocatedBaseByMedId.set(med.id, roundQty(alreadyAllocated + nextQty));
      refreshedItems.push({
        ...item,
        qty: roundQty(nextQty),
        price: med.price,
        cost: med.cost,
        batch: med.batch,
        maxStock: med.stock,
      });
    }

    const activeBizType = resolveBusinessType(posDataRef.current.store);
    const resolvedFeeNote = resolveServiceFeeNoteForBusiness(target.serviceFeeNote, activeBizType);
    setCart(refreshedItems);
    setCustomerName(cleanedCustomerName);
    setCustomerPhone(target.customerPhone);
    setDoctorName(target.doctorName);
    setOverallDiscValue(target.overallDiscValue);
    setOverallDiscType(target.overallDiscType);
    setServiceFee(target.serviceFee || 0);
    setServiceFeeNote(resolvedFeeNote);
    setDeliveryFee(target.deliveryFee || 0);
    setGstRate(target.gstRate);
    setRoundOffMode(target.roundOffMode);
    queueExplicitDeletes('heldBills', [id, AUTO_HOLD_BILL_ID]);
    commitPosData((prev) => ({
      ...prev,
      heldBills: prev.heldBills.filter((h) => h.id !== id && h.id !== AUTO_HOLD_BILL_ID),
    }));
    writeWorkingDraft(uid, {
      cart: refreshedItems,
      customerName: cleanedCustomerName,
      customerPhone: target.customerPhone,
      doctorName: target.doctorName,
      billDateInput: toLocalDateTimeInput(new Date()),
      linkedKhataKey: null,
      overallDiscValue: target.overallDiscValue,
      overallDiscType: target.overallDiscType,
      serviceFee: target.serviceFee || 0,
      serviceFeeNote: resolvedFeeNote,
      deliveryFee: target.deliveryFee || 0,
      gstRate: target.gstRate,
      roundOffMode: target.roundOffMode,
      paymentMethod: 'Cash',
      cashTendered: '',
      activeTab: 'pos',
      posMobilePane: 'bill',
      parkedByBack: false,
      updatedAt: new Date().toISOString(),
    });
    setHeldBillsModalOpen(false);
    setActiveTab('pos');
    notify(
      stockAdjustedCount > 0
        ? `Resumed bill for ${cleanedCustomerName || 'Walk-in Customer'} (adjusted ${stockAdjustedCount} item(s) to current stock).`
        : `Resumed bill for ${cleanedCustomerName || 'Walk-in Customer'}!`,
      stockAdjustedCount > 0 ? 'warning' : 'success'
    );
  };

  // Global POS Workflow Hotkeys: F1-F5 (Tabs), F9 (Park/Resume Bill)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      // Don't intercept if any modal or overlay is open
      const isAnyModalActive =
        Boolean(confirmDialog) ||
        Boolean(barcodeScannerMode) ||
        Boolean(batchSelectPrompt) ||
        barcodeLabelsOpen ||
        stockAdjModalState.open ||
        quickAddStockOpen ||
        calcModalOpen ||
        Boolean(restockingMedicine) ||
        Boolean(activePrintDoc) ||
        Boolean(editDiscountSale) ||
        saleReturnModalState.open ||
        medicineModalOpen ||
        qtyModalOpen ||
        Boolean(khataQuickBillState) ||
        Boolean(inspectedKhataBillId) ||
        khataEntryState.open ||
        cashbookModalState.open ||
        addPartyState.open ||
        Boolean(udhaarPayAccountKey) ||
        Boolean(statementAccountKey) ||
        heldBillsModalOpen ||
        storeModalOpen ||
        shiftModalOpen ||
        backupModalOpen;

      if (isAnyModalActive) return;

      if (e.key === 'F1') {
        e.preventDefault();
        setActiveTab('pos');
      } else if (e.key === 'F2') {
        e.preventDefault();
        setActiveTab('inventory');
      } else if (e.key === 'F3') {
        e.preventDefault();
        setActiveTab('sales');
      } else if (e.key === 'F4') {
        e.preventDefault();
        setActiveTab('udhaar');
      } else if (e.key === 'F5' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setActiveTab('alerts');
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0) {
          handleHoldBill();
        } else {
          setHeldBillsModalOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [
    confirmDialog,
    barcodeScannerMode,
    batchSelectPrompt,
    barcodeLabelsOpen,
    stockAdjModalState.open,
    quickAddStockOpen,
    calcModalOpen,
    restockingMedicine,
    activePrintDoc,
    editDiscountSale,
    saleReturnModalState.open,
    medicineModalOpen,
    qtyModalOpen,
    khataQuickBillState,
    inspectedKhataBillId,
    khataEntryState.open,
    cashbookModalState.open,
    addPartyState.open,
    udhaarPayAccountKey,
    statementAccountKey,
    heldBillsModalOpen,
    storeModalOpen,
    shiftModalOpen,
    backupModalOpen,
    cart,
    customerName,
    customerPhone,
    doctorName,
    overallDiscValue,
    overallDiscType,
    serviceFee,
    serviceFeeNote,
    deliveryFee,
    gstRate,
    roundOffMode,
  ]);

  const handleCompleteSale = (openPrint: boolean, opts?: { holdChangeAsCredit?: boolean }) => {
    if (cart.length === 0) {
      notify(`Add at least one ${businessProfile.labels.itemSingular.toLowerCase()} to the bill.`, 'warning');
      return;
    }

    // Validate aggregated stock per medicine across all lines (e.g. Box + Strip + Loose of same item)
    const neededByMedId = new Map<string, number>();
    for (const item of cart) {
      if (item.itemType === 'service') continue;
      const med = posData.medicines.find((m) => m.id === item.medId);
      if (!med || med.itemType === 'service') continue;
      neededByMedId.set(
        item.medId,
        roundQty((neededByMedId.get(item.medId) || 0) + getTotalStockDeductionForCartItem(item))
      );
    }
    for (const [medId, totalNeeded] of neededByMedId.entries()) {
      const med = posData.medicines.find((m) => m.id === medId);
      if (!med || med.itemType === 'service') continue;
      const origQty = editingSaleSnapshot
        ? editingSaleSnapshot.items
            .filter((it) => it.medId === medId)
            .reduce(
              (sum, it) =>
                sum + ((Number(it.qty) || 0) + (Number(it.bonusQty) || 0)) * (Number(it.unitMultiplier) || 1),
              0
            )
        : 0;
      const available = roundQty(med.stock + origQty);
      if (totalNeeded > available + 0.001) {
        notify(`Insufficient stock for ${med.name} (${available} available, ${totalNeeded} needed).`, 'error');
        return;
      }
    }

    const saleId = editingSaleSnapshot
      ? editingSaleSnapshot.id
      : generateNextInvoiceId(posData.sales);
    const parsedDate = billDateInput ? new Date(billDateInput) : new Date();
    const saleIso = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    let resolvedCustomer = customerName.trim() || 'Walk-in Customer';
    const tendered = parseFloat(cashTendered);
    let amountPaid = cartTotals.grandTotal;
    let pendingBalance = 0;
    let changeDue = 0;
    let changeLeftToGive = 0;
    let status: Sale['status'] = 'Paid';

    if (paymentMethod === 'Cash') {
      const cashGiven = Number.isFinite(tendered) && tendered > 0 ? round2(tendered) : cartTotals.grandTotal;
      if (cashGiven < cartTotals.grandTotal - 0.01) {
        notify(
          `Cash tendered (${formatMoney(cashGiven, posData.currency)}) is less than Grand Total (${formatMoney(cartTotals.grandTotal, posData.currency)}). Use Udhaar for partial payment.`,
          'warning'
        );
        return;
      }
      amountPaid = cashGiven;
      const excess = round2(Math.max(0, cashGiven - cartTotals.grandTotal));
      if (opts?.holdChangeAsCredit && excess > 0.009) {
        changeLeftToGive = excess;
        changeDue = 0;
        if (resolvedCustomer === 'Walk-in Customer') {
          resolvedCustomer = `Walk-in Udhaar (${saleId})`;
        }
      } else {
        changeDue = excess;
      }
    } else if (paymentMethod === 'Udhaar') {
      if (resolvedCustomer === 'Walk-in Customer') {
        resolvedCustomer = `Walk-in Udhaar (${saleId})`;
      }
      const paidNow = Number.isFinite(tendered) && tendered > 0 ? Math.min(cartTotals.grandTotal, round2(tendered)) : 0;
      amountPaid = paidNow;
      pendingBalance = round2(Math.max(0, cartTotals.grandTotal - paidNow));
      status = pendingBalance <= 0.009 ? 'Paid' : paidNow > 0 ? 'Partial' : 'Unpaid';
    }

    const shouldLinkBank =
      Boolean(selectedBankAccountId) &&
      paymentMethod !== 'Cash' &&
      (paymentMethod !== 'Udhaar' || amountPaid > 0.009);
    const selectedBank = shouldLinkBank
      ? (posData.bankAccounts || []).find((b) => b.id === selectedBankAccountId)
      : undefined;

    const paymentLog: SalePaymentLogEntry[] =
      amountPaid > 0.009
        ? [
            {
              id: `LOG-${saleId}-INIT`,
              date: saleIso,
              type: 'got',
              amount: amountPaid,
              method: paymentMethod,
              ...(selectedBank
                ? { bankAccountId: selectedBank.id, bankAccountName: selectedBank.bankName }
                : {}),
              note:
                changeLeftToGive > 0.009
                  ? `Cash paid (${formatMoney(changeLeftToGive, posData.currency)} change left to give)`
                  : 'Paid at bill',
            },
          ]
        : [];

    const effectiveSaleChannel =
      businessType === 'distributor' || priceTier === 'wholesale'
        ? priceTier === 'wholesale'
          ? ('b2b' as const)
          : ('b2c' as const)
        : undefined;

    const newSale: Sale = {
      id: saleId,
      date: saleIso,
      shiftId: editingSaleSnapshot?.shiftId || posData.shift.id,
      pharmacist: editingSaleSnapshot?.pharmacist || posData.shift.pharmacist,
      customerName: resolvedCustomer,
      customerPhone: customerPhone.trim(),
      doctorName: doctorName.trim(),
      items: cart.map((c) => ({
        medId: c.medId,
        name: c.name,
        batch: c.batch,
        cost: c.cost,
        price: c.price,
        qty: c.qty,
        discPct: c.discPct,
        rx: c.rx,
        ...(c.bonusQty && c.bonusQty > 0 ? { bonusQty: roundQty(c.bonusQty) } : {}),
        ...(c.priceTier ? { priceTier: c.priceTier } : {}),
        ...(c.sellingUnit ? { sellingUnit: c.sellingUnit } : {}),
        ...(c.unitMultiplier ? { unitMultiplier: c.unitMultiplier } : {}),
        ...(c.unitsPerStrip ? { unitsPerStrip: c.unitsPerStrip } : {}),
        ...(c.stripsPerBox ? { stripsPerBox: c.stripsPerBox } : {}),
        ...(c.itemType === 'service' ? { itemType: 'service' as const } : {}),
        ...(c.taxRate !== undefined ? { taxRate: c.taxRate } : {}),
        ...(c.hsnCode ? { hsnCode: c.hsnCode } : {}),
      })),
      subtotal: cartTotals.grossSubtotal,
      totalDiscount: cartTotals.totalDiscount,
      serviceFee: cartTotals.serviceFee,
      serviceFeeNote:
        cartTotals.serviceFee > 0
          ? resolveServiceFeeNoteForBusiness(
              serviceFeeNote,
              posDataRef.current.store
            )
          : '',
      deliveryFee: cartTotals.deliveryFee,
      gstRate: invoiceType === 'non_gst' ? 0 : gstRate,
      gstAmount: invoiceType === 'non_gst' ? 0 : cartTotals.gstAmount,
      roundOff: cartTotals.roundOff,
      roundOffMode,
      grandTotal: cartTotals.grandTotal,
      totalCost: cartTotals.totalCost,
      netProfit: cartTotals.netProfit,
      paymentMethod,
      ...(selectedBank
        ? { bankAccountId: selectedBank.id, bankAccountName: selectedBank.bankName }
        : {}),
      amountPaid,
      pendingBalance,
      changeDue,
      ...(changeLeftToGive > 0.009 ? { changeLeftToGive } : {}),
      ...(editingSaleSnapshot?.changeReturnedTotal
        ? { changeReturnedTotal: editingSaleSnapshot.changeReturnedTotal }
        : {}),
      ...(paymentLog.length > 0 ? { paymentLog } : {}),
      status,
      invoiceType,
      priceTier,
      ...(effectiveSaleChannel ? { saleChannel: effectiveSaleChannel } : {}),
      ...(routeArea.trim() ? { routeArea: routeArea.trim() } : {}),
      ...(salesmanName.trim() ? { salesmanName: salesmanName.trim() } : {}),
      ...(ewayBillNo.trim() ? { ewayBillNo: ewayBillNo.trim() } : {}),
      ...(vehicleNo.trim() ? { vehicleNo: vehicleNo.trim() } : {}),
    };

    const nextMedicines = posData.medicines.map((m) => {
      if (m.itemType === 'service') return m;
      const origQty = editingSaleSnapshot
        ? editingSaleSnapshot.items
            .filter((it) => it.medId === m.id)
            .reduce(
              (sum, it) =>
                sum + ((Number(it.qty) || 0) + (Number(it.bonusQty) || 0)) * (Number(it.unitMultiplier) || 1),
              0
            )
        : 0;
      const matchingLines = cart.filter((c) => c.medId === m.id);
      const newQty = roundQty(
        matchingLines.reduce((sum, c) => sum + getTotalStockDeductionForCartItem(c), 0)
      );
      if (origQty === 0 && matchingLines.length === 0) return m;
      return { ...m, stock: Math.max(0, roundQty(m.stock + origQty - newQty)) };
    });

    const nextSales = editingSaleSnapshot
      ? posData.sales.map((s) => (s.id === editingSaleSnapshot.id ? newSale : s))
      : [newSale, ...posData.sales];

    const uid = activeUidRef.current;
    if (posDataRef.current.heldBills.some((h) => h.id === AUTO_HOLD_BILL_ID)) {
      queueExplicitDeletes('heldBills', [AUTO_HOLD_BILL_ID]);
    }
    const existingSaleBankTxIds = (posDataRef.current.bankTransactions || [])
      .filter((t) => t.sourceSaleId === newSale.id)
      .map((t) => t.id);
    if (existingSaleBankTxIds.length > 0) {
      queueExplicitDeletes('bankTransactions', existingSaleBankTxIds);
    }
    commitPosData((prev) => {
      let reconciledSales = nextSales;
      if ((prev.khataPayments || []).length > 0) {
        const newKey = resolveKhataKeyFromSale(newSale);
        reconciledSales = reconcileCustomerFifoAllocations({
          sales: reconciledSales,
          khataPayments: prev.khataPayments,
          customerKey: newKey,
        });
        if (editingSaleSnapshot) {
          const oldKey = resolveKhataKeyFromSale(editingSaleSnapshot);
          if (oldKey && oldKey !== newKey) {
            reconciledSales = reconcileCustomerFifoAllocations({
              sales: reconciledSales,
              khataPayments: prev.khataPayments,
              customerKey: oldKey,
            });
          }
        }
      }
      const finalSale = reconciledSales.find((s) => s.id === newSale.id) || newSale;
      const bankSync = syncSaleBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        sale: finalSale,
      });
      return {
        ...prev,
        medicines: nextMedicines,
        sales: reconciledSales,
        heldBills: removeAutoHeldBill(prev.heldBills),
        bankAccounts: bankSync.bankAccounts,
        bankTransactions: bankSync.bankTransactions,
      };
    });
    writeWorkingDraft(uid, null);

    if (
      newSale.paymentMethod === 'Udhaar' ||
      newSale.pendingBalance > 0.009 ||
      (newSale.changeLeftToGive || 0) > 0.009 ||
      !isGenericWalkInCustomerName(newSale.customerName)
    ) {
      bumpKhataActivity(resolveKhataKeyFromSale(newSale));
    }

    resetPosForm();
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    notify(
      editingSaleSnapshot
        ? `Invoice ${newSale.id} updated!`
        : `Sale ${newSale.id} completed (${formatMoney(newSale.grandTotal, posData.currency)})!`,
      'success'
    );

    if (openPrint) {
      setActivePrintDoc(
        buildSalePrintDoc(
          newSale,
          posData.store,
          nextSales,
          posData.currency,
          posDataRef.current.vyaparSettings
        )
      );
    }
  };

  // Inventory Handlers
  const handleSaveMedicine = (med: Medicine, newCategory?: string) => {
    const prevMatch = posDataRef.current.medicines.find((m) => m.id === med.id);
    const isEdit = Boolean(prevMatch);
    const topTs = getNextTopMedicineTimestamp(posDataRef.current.medicines);
    const stampedMed: Medicine = isEdit
      ? {
          ...med,
          createdAt: med.createdAt ?? prevMatch?.createdAt,
        }
      : {
          ...med,
          id: med.id.startsWith('MED-') ? `MED-${topTs}` : med.id,
          createdAt: topTs,
        };
    commitPosData((prev) => ({
      ...prev,
      categories: newCategory ? [...prev.categories, newCategory] : prev.categories,
      medicines: isEdit
        ? prev.medicines.map((m) => (m.id === stampedMed.id ? stampedMed : m))
        : [stampedMed, ...prev.medicines],
    }));

    setCart((prev) =>
      prev.map((c) =>
        c.medId === stampedMed.id
          ? {
              ...c,
              name: stampedMed.name,
              batch: stampedMed.batch,
              cost: stampedMed.cost,
              price: stampedMed.price,
              rx: stampedMed.rx,
              maxStock: stampedMed.itemType === 'service' ? 99999 : stampedMed.stock,
              ...(stampedMed.itemType === 'service' ? { itemType: 'service' as const } : {}),
              ...(stampedMed.taxRate !== undefined ? { taxRate: stampedMed.taxRate } : {}),
              ...(stampedMed.hsnCode ? { hsnCode: stampedMed.hsnCode } : {}),
            }
          : c
      )
    );

    if (!isEdit) {
      writeSavedMedicineSortOrder('newest');
      setMedicineSortResetSeq((s) => s + 1);
    }

    const hasBarcode = Boolean(normalizeBarcodeValue(stampedMed.barcode));
    if (!isEdit || hasBarcode) {
      triggerMedicineHighlightRing(stampedMed.id);
    }
    if (hasBarcode && (!isEdit || !normalizeBarcodeValue(prevMatch?.barcode))) {
      playMedicineBarcodeRing();
    }

    setMedicineModalOpen(false);
    setEditingMedicine(null);
    setMedicineInitialBarcode(null);
    setScannedBarcodeForModal(null);
    notify(isEdit ? `${med.name} updated!` : `${med.name} added to inventory!`, 'success');
  };

  const handleConfirmRestock = (outcome: RestockOutcome, existing: Medicine) => {
    if (outcome.strategy === 'new_batch' && outcome.createdBatch) {
      const topTs = getNextTopMedicineTimestamp(posDataRef.current.medicines);
      const created: Medicine = {
        ...outcome.createdBatch,
        id: `MED-${topTs}`,
        createdAt: topTs,
      };
      commitPosData((prev) => ({
        ...prev,
        medicines: [created, ...prev.medicines],
      }));
      writeSavedMedicineSortOrder('newest');
      setMedicineSortResetSeq((s) => s + 1);
      triggerMedicineHighlightRing(created.id);
      if (normalizeBarcodeValue(created.barcode)) {
        playMedicineBarcodeRing();
      }
      setRestockingMedicine(null);
      setCalcInjectedCost(null);
      setCalcInjectedRetail(null);
      notify(
        `Added new batch for ${created.name} (+${created.stock} qty @ ${formatMoney(created.price, posData.currency)}).`,
        'success'
      );
      return;
    }

    if (outcome.strategy === 'update_rate' && outcome.updatedExisting) {
      const topTs = getNextTopMedicineTimestamp(posDataRef.current.medicines);
      const updated: Medicine = {
        ...outcome.updatedExisting,
        createdAt: topTs,
      };
      commitPosData((prev) => ({
        ...prev,
        medicines: [updated, ...prev.medicines.filter((m) => m.id !== existing.id)],
      }));
      setCart((prev) =>
        prev.map((c) =>
          c.medId === existing.id
            ? {
                ...c,
                batch: updated.batch,
                cost: updated.cost,
                price: updated.price,
                maxStock: updated.stock,
              }
            : c
        )
      );
      writeSavedMedicineSortOrder('newest');
      setMedicineSortResetSeq((s) => s + 1);
      triggerMedicineHighlightRing(updated.id);
      setRestockingMedicine(null);
      setCalcInjectedCost(null);
      setCalcInjectedRetail(null);
      notify(
        `${updated.name} restocked (${updated.stock} qty @ ${formatMoney(updated.price, posData.currency)}).`,
        'success'
      );
    }
  };

  const handleAdjustStock = (medId: string, delta: number) => {
    commitPosData((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m) =>
        m.id === medId ? { ...m, stock: Math.max(0, roundQty(m.stock + delta)) } : m
      ),
    }));
  };

  const handleDeleteMedicine = (med: Medicine) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Medicine',
      message: `Remove "${med.name}" from store inventory? Existing invoice history will be preserved.`,
      confirmLabel: 'Delete Medicine',
      onConfirm: () => {
        queueExplicitDeletes('medicines', [med.id]);
        commitPosData((prev) => ({
          ...prev,
          medicines: prev.medicines.filter((m) => m.id !== med.id),
        }));
        setConfirmDialog(null);
        notify(`${med.name} deleted.`, 'info');
      },
    });
  };

  // Sales Actions
  const handleVoidSale = (sale: Sale) => {
    const retSummary = getSaleReturnInventorySummary(sale, posDataRef.current.billingDocs);
    if (retSummary.hasActiveReturn) {
      const docNums = retSummary.linkedReturnDocs.map((d) => d.docNumber).filter(Boolean).join(', ');
      notify(
        retSummary.isFullyReturned
          ? `Invoice ${sale.id} is already fully returned${docNums ? ` (${docNums})` : ''} & stock was already refilled. Cannot void twice.`
          : `Invoice ${sale.id} has an active Sale Return${docNums ? ` (${docNums})` : ''}. Return the remaining items or delete the Credit Note in Billing → Sale Returns first.`,
        'error'
      );
      return;
    }

    setConfirmDialog({
      open: true,
      title: `Void Invoice ${sale.id}?`,
      message: `Voiding ${sale.id} (${formatMoney(sale.grandTotal, posData.currency)}) will restore all billed quantities back to inventory stock and exclude it from profit & Khata totals. You can Unvoid it later anytime.`,
      confirmLabel: 'Void & Restore Stock',
      onConfirm: () => {
        const existingSaleBankTxIds = (posDataRef.current.bankTransactions || [])
          .filter((t) => t.sourceSaleId === sale.id)
          .map((t) => t.id);
        if (existingSaleBankTxIds.length > 0) {
          queueExplicitDeletes('bankTransactions', existingSaleBankTxIds);
        }
        commitPosData((prev) => {
          const res = voidSaleInState({
            medicines: prev.medicines,
            sales: prev.sales,
            khataPayments: prev.khataPayments,
            billingDocs: prev.billingDocs,
            saleId: sale.id,
          });
          if (!res.voidedSale) return prev;
          const bankSync = syncSaleBankTransactionInState({
            bankAccounts: prev.bankAccounts || [],
            bankTransactions: prev.bankTransactions || [],
            sale: res.voidedSale,
          });
          return {
            ...prev,
            medicines: res.medicines,
            sales: res.sales,
            bankAccounts: bankSync.bankAccounts,
            bankTransactions: bankSync.bankTransactions,
          };
        });
        if (
          sale.paymentMethod === 'Udhaar' ||
          (Number(sale.pendingBalance) || 0) > 0.009 ||
          !isGenericWalkInCustomerName(sale.customerName)
        ) {
          bumpKhataActivity(resolveKhataKeyFromSale(sale));
        }
        setConfirmDialog(null);
        notify(`Invoice ${sale.id} voided & stock restored.`, 'info');
      },
    });
  };

  const handleUnvoidSale = (sale: Sale) => {
    setConfirmDialog({
      open: true,
      title: `Unvoid Invoice ${sale.id}?`,
      message: `Restoring ${sale.id} (${formatMoney(sale.grandTotal, posData.currency)}) will make this invoice active again and deduct its billed quantities from inventory stock.`,
      confirmLabel: 'Unvoid & Deduct Stock',
      onConfirm: () => {
        commitPosData((prev) => {
          const res = unvoidSaleInState({
            medicines: prev.medicines,
            sales: prev.sales,
            khataPayments: prev.khataPayments,
            billingDocs: prev.billingDocs,
            saleId: sale.id,
          });
          if (!res.restoredSale) return prev;
          const bankSync = syncSaleBankTransactionInState({
            bankAccounts: prev.bankAccounts || [],
            bankTransactions: prev.bankTransactions || [],
            sale: res.restoredSale,
          });
          return {
            ...prev,
            medicines: res.medicines,
            sales: res.sales,
            bankAccounts: bankSync.bankAccounts,
            bankTransactions: bankSync.bankTransactions,
          };
        });
        if (
          sale.paymentMethod === 'Udhaar' ||
          Boolean(sale.voidMeta?.previousPendingBalance) ||
          !isGenericWalkInCustomerName(sale.customerName)
        ) {
          bumpKhataActivity(resolveKhataKeyFromSale(sale));
        }
        setConfirmDialog(null);
        notify(`Invoice ${sale.id} restored to active & stock deducted.`, 'success');
      },
    });
  };

  const handleSaveBillDiscount = (saleId: string, newDisc: number) => {
    const targetSale = posDataRef.current.sales.find((s) => s.id === saleId);
    const existingSaleBankTxIds = (posDataRef.current.bankTransactions || [])
      .filter((t) => t.sourceSaleId === saleId)
      .map((t) => t.id);
    if (existingSaleBankTxIds.length > 0) {
      queueExplicitDeletes('bankTransactions', existingSaleBankTxIds);
    }
    commitPosData((prev) => {
      const res = updateSaleDiscountInState({
        sales: prev.sales,
        khataPayments: prev.khataPayments,
        saleId,
        newDiscount: newDisc,
      });
      if (!res.updatedSale) {
        return { ...prev, sales: res.sales };
      }
      const bankSync = syncSaleBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        sale: res.updatedSale,
      });
      return {
        ...prev,
        sales: res.sales,
        bankAccounts: bankSync.bankAccounts,
        bankTransactions: bankSync.bankTransactions,
      };
    });
    if (
      targetSale &&
      (targetSale.paymentMethod === 'Udhaar' ||
        (Number(targetSale.pendingBalance) || 0) > 0.009 ||
        !isGenericWalkInCustomerName(targetSale.customerName))
    ) {
      bumpKhataActivity(resolveKhataKeyFromSale(targetSale));
    }
    notify(`Discount updated on ${saleId}!`, 'success');
  };

  // Udhaar & DigiKhata Handlers
  const handleConfirmUdhaarPayment = (params: {
    customerKey: string;
    amount: number;
    method: 'Cash' | 'Card' | 'Wallet' | 'Bank';
    bankAccountId?: string;
    bankAccountName?: string;
    note: string;
  }) => {
    try {
      const acc = groupedAccounts.find((a) => a.key === params.customerKey);
      const selectedBank = params.bankAccountId
        ? (posDataRef.current.bankAccounts || []).find((b) => b.id === params.bankAccountId)
        : undefined;
      const result = recordDigiKhataEntry({
        sales: posDataRef.current.sales,
        khataPayments: posDataRef.current.khataPayments,
        khataParties: posDataRef.current.khataParties || [],
        khataEntries: posDataRef.current.khataEntries || [],
        partyKey: params.customerKey,
        partyName: acc?.displayName || params.customerKey,
        partyType: acc?.partyType || 'customer',
        entryType: 'got',
        amount: params.amount,
        method: params.method,
        bankAccountId: selectedBank?.id,
        bankAccountName: selectedBank?.bankName,
        note: params.note,
        shiftId: posDataRef.current.shift.id,
        settlePosBillsFifo: true,
      });
      commitPosData((prev) => {
        let nextBanks = prev.bankAccounts || [];
        let nextBankTxs = prev.bankTransactions || [];
        if (result.createdPayment?.bankAccountId) {
          const bRes = recordCustomerReceiptInBankState({
            bankAccounts: nextBanks,
            bankTransactions: nextBankTxs,
            bankAccountId: result.createdPayment.bankAccountId,
            txType: 'khata_receipt',
            amount: result.createdPayment.amount,
            counterparty: acc?.displayName || params.customerKey,
            date: result.createdPayment.date,
            referenceNo: result.createdPayment.id,
            note: params.note || 'Udhaar Recovery',
            paymentMethod: params.method,
            sourceKhataPaymentId: result.createdPayment.id,
          });
          nextBanks = bRes.bankAccounts;
          nextBankTxs = bRes.bankTransactions;
        }
        if (result.createdEntry?.bankAccountId) {
          const bRes = recordCustomerReceiptInBankState({
            bankAccounts: nextBanks,
            bankTransactions: nextBankTxs,
            bankAccountId: result.createdEntry.bankAccountId,
            txType: 'khata_receipt',
            amount: result.createdEntry.amount,
            counterparty: acc?.displayName || params.customerKey,
            date: result.createdEntry.date,
            referenceNo: result.createdEntry.id,
            note: params.note || 'Khata Receipt',
            paymentMethod: params.method,
            sourceKhataEntryId: result.createdEntry.id,
          });
          nextBanks = bRes.bankAccounts;
          nextBankTxs = bRes.bankTransactions;
        }
        return {
          ...prev,
          sales: result.sales,
          khataPayments: result.khataPayments,
          khataParties: result.khataParties,
          khataEntries: result.khataEntries,
          bankAccounts: nextBanks,
          bankTransactions: nextBankTxs,
        };
      });
      bumpKhataActivity(params.customerKey);
      setUdhaarPayAccountKey(null);
      notify(
        `Recorded ${formatMoney(params.amount, posData.currency)} payment for ${acc?.displayName || params.customerKey}${selectedBank ? ` into ${selectedBank.bankName}` : ''}!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Payment error.', 'error');
    }
  };

  const handleSaveKhataParty = (params: SaveKhataPartyParams) => {
    try {
      const targetKey = resolveKhataPartyKey(params.displayName, params.partyType);
      const existingRename = params.oldKey && params.oldKey !== targetKey;
      let nextTimestampKey = targetKey;

      commitPosData((prev) => {
        let nextSales = prev.sales;
        let nextPayments = prev.khataPayments;
        let nextParties = prev.khataParties || [];
        let nextEntries = prev.khataEntries || [];

        if (params.oldKey) {
          const renamed = renameKhataCustomerInState({
            sales: nextSales,
            khataPayments: nextPayments,
            khataParties: nextParties,
            khataEntries: nextEntries,
            oldKey: params.oldKey,
            newName: params.displayName,
            newPhone: params.phone,
            partyType: params.partyType,
          });
          nextSales = renamed.sales;
          nextPayments = renamed.khataPayments;
          nextParties = renamed.khataParties;
          nextEntries = renamed.khataEntries;
        }

        const upserted = upsertKhataPartyRecord({
          khataParties: nextParties,
          partyId: params.partyId,
          displayName: params.displayName,
          phone: params.phone,
          partyType: params.partyType,
          dueDate: params.dueDate,
          address: params.address,
          notes: params.notes,
          taxId: params.taxId,
          partyGroup: params.partyGroup,
          routeArea: params.routeArea,
          salesmanName: params.salesmanName,
          creditLimit: params.creditLimit,
          defaultPriceTier: params.defaultPriceTier,
        });
        nextParties = upserted.khataParties;
        nextTimestampKey = upserted.party.key;

        if (!params.oldKey && params.openingBalance && params.openingBalance > 0) {
          const openRes = recordDigiKhataEntry({
            sales: nextSales,
            khataPayments: nextPayments,
            khataParties: nextParties,
            khataEntries: nextEntries,
            partyKey: upserted.party.key,
            partyName: upserted.party.displayName,
            partyType: upserted.party.partyType,
            entryType: params.openingType || (upserted.party.partyType === 'supplier' ? 'got' : 'gave'),
            amount: params.openingBalance,
            method: 'Adjustment',
            note: 'Opening Balance',
            dueDate: params.dueDate || undefined,
            shiftId: prev.shift.id,
            settlePosBillsFifo: false,
          });
          nextSales = openRes.sales;
          nextPayments = openRes.khataPayments;
          nextParties = openRes.khataParties;
          nextEntries = openRes.khataEntries;
        }

        return {
          ...prev,
          sales: nextSales,
          khataPayments: nextPayments,
          khataParties: nextParties,
          khataEntries: nextEntries,
        };
      });

      bumpKhataActivity(nextTimestampKey, existingRename ? params.oldKey : undefined);
      if (statementAccountKey && existingRename && statementAccountKey === params.oldKey) {
        setStatementAccountKey(nextTimestampKey);
      }
      setAddPartyState({ open: false, initialType: 'customer', editingAccount: null });
      notify(
        params.oldKey
          ? `Updated ${params.partyType} "${params.displayName}".`
          : `Added ${params.partyType} "${params.displayName}" to DigiKhata!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save contact.', 'error');
    }
  };

  const handleSaveKhataEntry = (params: SaveKhataEntryParams) => {
    try {
      const selectedBank =
        params.bankAccountId && params.method !== 'Cash' && params.method !== 'Adjustment'
          ? (posDataRef.current.bankAccounts || []).find((b) => b.id === params.bankAccountId)
          : undefined;
      const shouldRecordBank =
        Boolean(selectedBank) &&
        ((params.partyType === 'customer' && params.entryType === 'got') ||
          params.entryType === 'gave');

      if (params.entryId) {
        const prevEntryBankTxIds = (posDataRef.current.bankTransactions || [])
          .filter((t) => t.sourceKhataEntryId === params.entryId)
          .map((t) => t.id);
        if (prevEntryBankTxIds.length > 0) {
          queueExplicitDeletes('bankTransactions', prevEntryBankTxIds);
        }
        commitPosData((prev) => {
          const nextEntries = (prev.khataEntries || []).map((e) =>
            e.id === params.entryId
              ? {
                  ...e,
                  entryType: params.entryType,
                  amount: params.amount,
                  method: params.method,
                  bankAccountId: selectedBank?.id,
                  bankAccountName: selectedBank?.bankName,
                  note: params.note,
                  date: params.dateIso,
                  ...(params.dueDate ? { dueDate: params.dueDate } : {}),
                }
              : e
          );
          let nextParties = prev.khataParties || [];
          if (params.dueDate !== undefined) {
            nextParties = nextParties.map((p) =>
              resolveKhataPartyKey(p.key || p.displayName, p.partyType) === params.partyKey
                ? { ...p, dueDate: params.dueDate, updatedAt: Date.now() }
                : p
            );
          }
          const cleaned = removeBankTransactionsBySource({
            bankAccounts: prev.bankAccounts || [],
            bankTransactions: prev.bankTransactions || [],
            sourceKhataEntryIds: [params.entryId!],
          });
          let nextBanks = cleaned.bankAccounts;
          let nextBankTxs = cleaned.bankTransactions;
          if (shouldRecordBank && selectedBank) {
            const bRes = recordCustomerReceiptInBankState({
              bankAccounts: nextBanks,
              bankTransactions: nextBankTxs,
              bankAccountId: selectedBank.id,
              txType: params.entryType === 'gave' ? 'withdrawal' : 'khata_receipt',
              amount: params.amount,
              counterparty: params.partyName,
              date: params.dateIso,
              referenceNo: params.entryId,
              note: params.note || (params.entryType === 'gave' ? 'Khata Payout' : 'Khata Receipt'),
              paymentMethod: params.method,
              sourceKhataEntryId: params.entryId,
            });
            nextBanks = bRes.bankAccounts;
            nextBankTxs = bRes.bankTransactions;
          }
          return {
            ...prev,
            khataEntries: nextEntries,
            khataParties: nextParties,
            bankAccounts: nextBanks,
            bankTransactions: nextBankTxs,
          };
        });
        bumpKhataActivity(params.partyKey);
        setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
        notify(`Updated Khata entry for ${params.partyName}!`, 'success');
        return;
      }

      const result = recordDigiKhataEntry({
        sales: posDataRef.current.sales,
        khataPayments: posDataRef.current.khataPayments,
        khataParties: posDataRef.current.khataParties || [],
        khataEntries: posDataRef.current.khataEntries || [],
        partyKey: params.partyKey,
        partyName: params.partyName,
        partyType: params.partyType,
        entryType: params.entryType,
        amount: params.amount,
        method: params.method,
        bankAccountId: selectedBank?.id,
        bankAccountName: selectedBank?.bankName,
        note: params.note,
        dueDate: params.dueDate,
        shiftId: posDataRef.current.shift.id,
        settlePosBillsFifo: params.settlePosBillsFifo,
        nowIso: params.dateIso,
      });

      commitPosData((prev) => {
        let nextBanks = prev.bankAccounts || [];
        let nextBankTxs = prev.bankTransactions || [];
        if (result.createdPayment?.bankAccountId) {
          const bRes = recordCustomerReceiptInBankState({
            bankAccounts: nextBanks,
            bankTransactions: nextBankTxs,
            bankAccountId: result.createdPayment.bankAccountId,
            txType: 'khata_receipt',
            amount: result.createdPayment.amount,
            counterparty: params.partyName,
            date: result.createdPayment.date,
            referenceNo: result.createdPayment.id,
            note: params.note || 'Udhaar Recovery',
            paymentMethod: params.method,
            sourceKhataPaymentId: result.createdPayment.id,
          });
          nextBanks = bRes.bankAccounts;
          nextBankTxs = bRes.bankTransactions;
        }
        if (shouldRecordBank && result.createdEntry?.bankAccountId) {
          const bRes = recordCustomerReceiptInBankState({
            bankAccounts: nextBanks,
            bankTransactions: nextBankTxs,
            bankAccountId: result.createdEntry.bankAccountId,
            txType: params.entryType === 'gave' ? 'withdrawal' : 'khata_receipt',
            amount: result.createdEntry.amount,
            counterparty: params.partyName,
            date: result.createdEntry.date,
            referenceNo: result.createdEntry.id,
            note: params.note || (params.entryType === 'gave' ? 'Khata Payout' : 'Khata Receipt'),
            paymentMethod: params.method,
            sourceKhataEntryId: result.createdEntry.id,
          });
          nextBanks = bRes.bankAccounts;
          nextBankTxs = bRes.bankTransactions;
        }
        return {
          ...prev,
          sales: result.sales,
          khataPayments: result.khataPayments,
          khataParties: result.khataParties,
          khataEntries: result.khataEntries,
          bankAccounts: nextBanks,
          bankTransactions: nextBankTxs,
        };
      });
      bumpKhataActivity(params.partyKey);
      setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
      notify(
        `Saved ${params.entryType === 'gave' ? 'You Gave' : 'You Got'} ${formatMoney(
          params.amount,
          posData.currency
        )} for ${params.partyName}!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save Khata entry.', 'error');
    }
  };

  const handleDeleteKhataEntry = (entry: KhataEntry) => {
    const result = deleteKhataEntryFromState({
      sales: posDataRef.current.sales,
      khataEntries: posDataRef.current.khataEntries || [],
      entryId: entry.id,
    });
    const entryBankTxIds = (posDataRef.current.bankTransactions || [])
      .filter((t) => t.sourceKhataEntryId === entry.id)
      .map((t) => t.id);
    if (entryBankTxIds.length > 0) {
      queueExplicitDeletes('bankTransactions', entryBankTxIds);
    }
    queueExplicitDeletes('khataEntries', [entry.id]);
    commitPosData((prev) => {
      const cleaned = removeBankTransactionsBySource({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        sourceKhataEntryIds: [entry.id],
      });
      return {
        ...prev,
        sales: result.sales,
        khataEntries: result.khataEntries,
        bankAccounts: cleaned.bankAccounts,
        bankTransactions: cleaned.bankTransactions,
      };
    });
    bumpKhataActivity(resolveKhataPartyKey(entry.partyKey || entry.partyName, entry.partyType));
    setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null });
    notify('Khata entry deleted.', 'info');
  };

  const handleConfirmDeleteKhataEntry = (entry: KhataEntry) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Khata Entry?',
      message: `Remove this ${entry.entryType === 'gave' ? 'You Gave' : 'You Got'} entry of ${formatMoney(
        entry.amount,
        posData.currency
      )}${entry.note ? ` ("${entry.note}")` : ''}? The customer balance will recalculate automatically.`,
      confirmLabel: 'Delete Entry',
      onConfirm: () => {
        handleDeleteKhataEntry(entry);
        setConfirmDialog(null);
      },
    });
  };

  const handleDeleteKhataBill = (sale: Sale) => {
    const retSummary = getSaleReturnInventorySummary(sale, posDataRef.current.billingDocs);
    if (retSummary.hasActiveReturn) {
      const docNums = retSummary.linkedReturnDocs.map((d) => d.docNumber).filter(Boolean).join(', ');
      notify(
        `Bill ${sale.id} has an active Sale Return${docNums ? ` (${docNums})` : ''}. Delete the return Credit Note in Billing → Sale Returns first before deleting this bill.`,
        'error'
      );
      return;
    }

    setConfirmDialog({
      open: true,
      title: `Delete Bill ${sale.id}?`,
      message: `Permanently delete invoice ${sale.id} (${formatMoney(
        sale.grandTotal,
        posData.currency
      )}) from ${sale.customerName}'s Khata? Inventory medicine quantities on this bill will be restored to stock.`,
      confirmLabel: 'Delete Bill',
      onConfirm: () => {
        const result = deleteSaleFromState({
          medicines: posDataRef.current.medicines,
          sales: posDataRef.current.sales,
          khataPayments: posDataRef.current.khataPayments,
          billingDocs: posDataRef.current.billingDocs,
          saleId: sale.id,
        });
        if (result.deletedSale) {
          const saleBankTxIds = (posDataRef.current.bankTransactions || [])
            .filter((t) => t.sourceSaleId === sale.id)
            .map((t) => t.id);
          if (saleBankTxIds.length > 0) {
            queueExplicitDeletes('bankTransactions', saleBankTxIds);
          }
          queueExplicitDeletes('sales', [sale.id]);
          commitPosData((prev) => {
            const cleaned = removeBankTransactionsBySource({
              bankAccounts: prev.bankAccounts || [],
              bankTransactions: prev.bankTransactions || [],
              sourceSaleIds: [sale.id],
            });
            return {
              ...prev,
              medicines: result.medicines,
              sales: result.sales,
              bankAccounts: cleaned.bankAccounts,
              bankTransactions: cleaned.bankTransactions,
            };
          });
          if (inspectedKhataBillId === sale.id) {
            setInspectedKhataBillId(null);
          }
          bumpKhataActivity(resolveKhataKeyFromSale(sale));
          notify(`Bill ${sale.id} deleted & stock restored.`, 'info');
        }
        setConfirmDialog(null);
      },
    });
  };

  const handleDeleteKhataPayment = (payment: KhataPayment) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Khata Payment?',
      message: `Remove recovery payment of ${formatMoney(
        payment.amount,
        posData.currency
      )} from ${payment.customerName}? Linked bill balances will be restored accordingly.`,
      confirmLabel: 'Delete Payment',
      onConfirm: () => {
        const result = deleteKhataPaymentFromState({
          sales: posDataRef.current.sales,
          khataPayments: posDataRef.current.khataPayments,
          paymentId: payment.id,
        });
        if (result.deletedPayment) {
          const kpBankTxIds = (posDataRef.current.bankTransactions || [])
            .filter((t) => t.sourceKhataPaymentId === payment.id)
            .map((t) => t.id);
          if (kpBankTxIds.length > 0) {
            queueExplicitDeletes('bankTransactions', kpBankTxIds);
          }
          queueExplicitDeletes('khataPayments', [payment.id]);
          commitPosData((prev) => {
            const cleaned = removeBankTransactionsBySource({
              bankAccounts: prev.bankAccounts || [],
              bankTransactions: prev.bankTransactions || [],
              sourceKhataPaymentIds: [payment.id],
            });
            return {
              ...prev,
              sales: result.sales,
              khataPayments: result.khataPayments,
              bankAccounts: cleaned.bankAccounts,
              bankTransactions: cleaned.bankTransactions,
            };
          });
          bumpKhataActivity(
            String(payment.customerKey || payment.customerName || '').trim().toLowerCase()
          );
          notify('Khata payment deleted & balance updated.', 'info');
        }
        setConfirmDialog(null);
      },
    });
  };

  const handleDeleteKhataAccount = (acc: GroupedKhataAccount) => {
    const billCount = acc.bills.length;
    const entryCount = acc.manualEntries.length;
    const parts: string[] = [];
    if (billCount > 0) parts.push(`${billCount} ${billCount === 1 ? 'bill' : 'bills'} (stock will be restored)`);
    if (entryCount > 0) parts.push(`${entryCount} manual ${entryCount === 1 ? 'entry' : 'entries'}`);
    const detailText =
      parts.length > 0
        ? `This will permanently remove ${parts.join(' and ')} along with any Khata payments for this account.`
        : 'This will permanently remove this contact from your Khata directory.';

    setConfirmDialog({
      open: true,
      title: `Delete "${acc.displayName}" Khata?`,
      message: `${detailText} This action cannot be undone.`,
      confirmLabel: 'Delete Entire Khata',
      onConfirm: () => {
        const result = deleteKhataAccountFromState({
          medicines: posDataRef.current.medicines,
          sales: posDataRef.current.sales,
          khataPayments: posDataRef.current.khataPayments,
          khataParties: posDataRef.current.khataParties || [],
          khataEntries: posDataRef.current.khataEntries || [],
          accountKey: acc.key,
          partyType: acc.partyType,
        });
        const saleIdSet = new Set(result.deletedSaleIds);
        const kpIdSet = new Set(result.deletedPaymentIds);
        const keIdSet = new Set(result.deletedEntryIds);
        const linkedBankTxIds = (posDataRef.current.bankTransactions || [])
          .filter(
            (t) =>
              (t.sourceSaleId && saleIdSet.has(t.sourceSaleId)) ||
              (t.sourceKhataPaymentId && kpIdSet.has(t.sourceKhataPaymentId)) ||
              (t.sourceKhataEntryId && keIdSet.has(t.sourceKhataEntryId))
          )
          .map((t) => t.id);

        if (linkedBankTxIds.length > 0) queueExplicitDeletes('bankTransactions', linkedBankTxIds);
        if (result.deletedPartyIds.length > 0) queueExplicitDeletes('khataParties', result.deletedPartyIds);
        if (result.deletedEntryIds.length > 0) queueExplicitDeletes('khataEntries', result.deletedEntryIds);
        if (result.deletedPaymentIds.length > 0) queueExplicitDeletes('khataPayments', result.deletedPaymentIds);
        if (result.deletedSaleIds.length > 0) queueExplicitDeletes('sales', result.deletedSaleIds);

        commitPosData((prev) => {
          const cleaned = removeBankTransactionsBySource({
            bankAccounts: prev.bankAccounts || [],
            bankTransactions: prev.bankTransactions || [],
            sourceSaleIds: result.deletedSaleIds,
            sourceKhataPaymentIds: result.deletedPaymentIds,
            sourceKhataEntryIds: result.deletedEntryIds,
          });
          return {
            ...prev,
            medicines: result.medicines,
            sales: result.sales,
            khataPayments: result.khataPayments,
            khataParties: result.khataParties,
            khataEntries: result.khataEntries,
            bankAccounts: cleaned.bankAccounts,
            bankTransactions: cleaned.bankTransactions,
          };
        });

        if (statementAccountKey === acc.key) setStatementAccountKey(null);
        if (khataQuickBillState?.accountKey === acc.key) setKhataQuickBillState(null);
        if (udhaarPayAccountKey === acc.key) setUdhaarPayAccountKey(null);
        if (addPartyState.editingAccount?.key === acc.key) {
          setAddPartyState({ open: false, initialType: 'customer', editingAccount: null });
        }
        setConfirmDialog(null);
        notify(`Deleted Khata account "${acc.displayName}".`, 'info');
      },
    });
  };

  const handleAddCustomCategory = (rawCategory: string) => {
    const clean = rawCategory.trim();
    if (!clean) return;
    const exists = posDataRef.current.categories.some(
      (c) => c.trim().toLowerCase() === clean.toLowerCase()
    );
    if (exists) return;
    commitPosData((prev) => ({
      ...prev,
      categories: [...prev.categories, clean],
    }));
    notify(`Added custom medicine type "${clean}".`, 'success');
  };

  const handleQuickSaveKhataDueDate = (acc: GroupedKhataAccount, dueDate: string) => {
    commitPosData((prev) => ({
      ...prev,
      khataParties: setKhataPartyDueDateInState({
        khataParties: prev.khataParties || [],
        account: acc,
        dueDate,
      }),
    }));
    bumpKhataActivity(acc.key);
    notify(
      dueDate ? `Collection reminder date set to ${dueDate}.` : 'Collection reminder date cleared.',
      'success'
    );
  };

  const handleQuickCreateItemFromKhata = (
    input: QuickNewInventoryItemInput
  ): Medicine | null => {
    const cleanName = input.name.trim();
    if (!cleanName || input.price <= 0) return null;
    const topTs = getNextTopMedicineTimestamp(posDataRef.current.medicines);
    const createdMed: Medicine = {
      id: `${input.isService ? 'SVC' : 'MED'}-${topTs}`,
      name: cleanName,
      generic: '',
      category: input.isService
        ? 'Services'
        : posDataRef.current.categories[0] || 'General',
      pack: input.isService ? 'Service' : '1 unit',
      batch: input.isService ? 'SERVICE' : `B-${String(topTs).slice(-4)}`,
      expiry: '2030-12-31',
      stock: input.isService ? 0 : Math.max(1, roundQty(input.stock || 1)),
      cost: 0,
      price: round2(input.price),
      lowThreshold: input.isService ? 0 : 5,
      rx: false,
      ...(input.isService ? { itemType: 'service' as const } : {}),
      createdAt: topTs,
    };
    commitPosData((prev) => ({
      ...prev,
      medicines: [createdMed, ...prev.medicines],
    }));
    notify(`Added "${createdMed.name}" to store catalog.`, 'success');
    return createdMed;
  };

  const handleSaveKhataQuickBill = (params: SaveKhataQuickBillParams) => {
    try {
      const clearPosAfterImport = Boolean(params.importedFromPosCart);
      const uid = activeUidRef.current;

      if (params.editingSaleId) {
        const result = updateKhataDirectBillInState({
          medicines: posDataRef.current.medicines,
          sales: posDataRef.current.sales,
          khataPayments: posDataRef.current.khataPayments,
          saleId: params.editingSaleId,
          customBillNumber: params.customBillNumber,
          items: params.items,
          overallDiscountRs: params.overallDiscountRs,
          overallDiscountType: params.overallDiscountType,
          gstRate: params.gstRate,
          billPaymentMode: params.billPaymentMode,
          bankAccountId: params.bankAccountId,
          bankAccountName: params.bankAccountName,
          paidNow: params.paidNow,
          note: params.note,
          dateIso: params.dateIso,
        });

        const oldBankTxIds = (posDataRef.current.bankTransactions || [])
          .filter(
            (t) =>
              t.sourceSaleId === result.previousSaleId ||
              t.sourceSaleId === result.updatedSale.id
          )
          .map((t) => t.id);
        if (oldBankTxIds.length > 0) {
          queueExplicitDeletes('bankTransactions', oldBankTxIds);
        }
        if (result.updatedSale.id !== result.previousSaleId) {
          queueExplicitDeletes('sales', [result.previousSaleId]);
        }

        commitPosData((prev) => {
          const cleaned =
            result.updatedSale.id !== result.previousSaleId
              ? removeBankTransactionsBySource({
                  bankAccounts: prev.bankAccounts || [],
                  bankTransactions: prev.bankTransactions || [],
                  sourceSaleIds: [result.previousSaleId],
                })
              : {
                  bankAccounts: prev.bankAccounts || [],
                  bankTransactions: prev.bankTransactions || [],
                };
          const bankSync = syncSaleBankTransactionInState({
            bankAccounts: cleaned.bankAccounts,
            bankTransactions: cleaned.bankTransactions,
            sale: result.updatedSale,
          });
          return {
            ...prev,
            medicines: result.medicines,
            sales: result.sales,
            bankAccounts: bankSync.bankAccounts,
            bankTransactions: bankSync.bankTransactions,
          };
        });

        if (inspectedKhataBillId === result.previousSaleId) {
          setInspectedKhataBillId(result.updatedSale.id);
        }
        bumpKhataActivity(params.account.key);
        setKhataQuickBillState(null);
        notify(
          `Updated bill ${result.updatedSale.id} (${formatMoney(
            result.updatedSale.grandTotal,
            posData.currency
          )})!`,
          'success'
        );
        return;
      }

      if (params.targetSaleId) {
        const result = appendItemsToExistingBillInState({
          medicines: posDataRef.current.medicines,
          sales: posDataRef.current.sales,
          khataPayments: posDataRef.current.khataPayments,
          saleId: params.targetSaleId,
          items: params.items,
          extraDiscountRs: params.overallDiscountRs,
          extraPaidNow: params.paidNow,
          appendNote: params.note,
        });

        if (clearPosAfterImport && posDataRef.current.heldBills.some((h) => h.id === AUTO_HOLD_BILL_ID)) {
          queueExplicitDeletes('heldBills', [AUTO_HOLD_BILL_ID]);
        }

        const existingBankTxIds = (posDataRef.current.bankTransactions || [])
          .filter((t) => t.sourceSaleId === result.updatedSale.id)
          .map((t) => t.id);
        if (existingBankTxIds.length > 0) {
          queueExplicitDeletes('bankTransactions', existingBankTxIds);
        }

        commitPosData((prev) => {
          const bankSync = syncSaleBankTransactionInState({
            bankAccounts: prev.bankAccounts || [],
            bankTransactions: prev.bankTransactions || [],
            sale: result.updatedSale,
          });
          return {
            ...prev,
            medicines: result.medicines,
            sales: result.sales,
            bankAccounts: bankSync.bankAccounts,
            bankTransactions: bankSync.bankTransactions,
            ...(clearPosAfterImport ? { heldBills: removeAutoHeldBill(prev.heldBills) } : {}),
          };
        });

        if (clearPosAfterImport) {
          writeWorkingDraft(uid, null);
          resetPosForm();
        }

        bumpKhataActivity(params.account.key);
        setKhataQuickBillState(null);
        notify(
          `Updated bill ${result.updatedSale.id} (New Total: ${formatMoney(
            result.updatedSale.grandTotal,
            posData.currency
          )}) in ${params.account.displayName}'s Khata!`,
          'success'
        );
        return;
      }

      const result = createKhataDirectBillInState({
        medicines: posDataRef.current.medicines,
        sales: posDataRef.current.sales,
        shiftId: posDataRef.current.shift.id,
        pharmacist: posDataRef.current.shift.pharmacist,
        customerName: params.account.displayName,
        customerPhone: params.account.phone,
        customBillNumber: params.customBillNumber,
        items: params.items,
        overallDiscountRs: params.overallDiscountRs,
        overallDiscountType: params.overallDiscountType,
        gstRate: params.gstRate,
        billPaymentMode: params.billPaymentMode,
        bankAccountId: params.bankAccountId,
        bankAccountName: params.bankAccountName,
        paidNow: params.paidNow,
        note: params.note,
        dateIso: params.dateIso,
      });

      if (clearPosAfterImport && posDataRef.current.heldBills.some((h) => h.id === AUTO_HOLD_BILL_ID)) {
        queueExplicitDeletes('heldBills', [AUTO_HOLD_BILL_ID]);
      }

      commitPosData((prev) => {
        const reconciledSales =
          (prev.khataPayments || []).length > 0 && result.createdSale.paymentMethod === 'Udhaar'
            ? reconcileCustomerFifoAllocations({
                sales: result.sales,
                khataPayments: prev.khataPayments,
                customerKey: params.account.key,
              })
            : result.sales;
        const finalCreated =
          reconciledSales.find((s) => s.id === result.createdSale.id) || result.createdSale;
        const bankSync = syncSaleBankTransactionInState({
          bankAccounts: prev.bankAccounts || [],
          bankTransactions: prev.bankTransactions || [],
          sale: finalCreated,
        });
        return {
          ...prev,
          medicines: result.medicines,
          sales: reconciledSales,
          bankAccounts: bankSync.bankAccounts,
          bankTransactions: bankSync.bankTransactions,
          ...(clearPosAfterImport ? { heldBills: removeAutoHeldBill(prev.heldBills) } : {}),
        };
      });

      if (clearPosAfterImport) {
        writeWorkingDraft(uid, null);
        resetPosForm();
      }

      bumpKhataActivity(params.account.key);
      setKhataQuickBillState(null);
      notify(
        `Saved bill ${result.createdSale.id} (${formatMoney(
          result.createdSale.grandTotal,
          posData.currency
        )}) in ${params.account.displayName}'s Khata!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save Khata bill.', 'error');
    }
  };

  const handleSaveCashbookEntry = (params: SaveCashbookEntryParams) => {
    if (params.entryId) {
      commitPosData((prev) => ({
        ...prev,
        cashbookEntries: (prev.cashbookEntries || []).map((c) =>
          c.id === params.entryId
            ? {
                ...c,
                entryType: params.entryType,
                amount: params.amount,
                category: params.category,
                method: params.method,
                note: params.note,
                date: params.dateIso,
              }
            : c
        ),
      }));
      setCashbookModalState({ open: false, initialType: 'in', editingEntry: null });
      notify('Cashbook entry updated!', 'success');
      return;
    }

    const existingIds = new Set((posDataRef.current.cashbookEntries || []).map((c) => c.id));
    const newEntry: CashbookEntry = {
      id: generateSafeUniqueId('CB', existingIds),
      date: params.dateIso,
      shiftId: posDataRef.current.shift.id,
      entryType: params.entryType,
      amount: params.amount,
      category: params.category,
      method: params.method,
      note: params.note,
    };
    commitPosData((prev) => ({
      ...prev,
      cashbookEntries: [newEntry, ...(prev.cashbookEntries || [])],
    }));
    setCashbookModalState({ open: false, initialType: 'in', editingEntry: null });
    notify(
      `Recorded ${params.entryType === 'in' ? 'Cash In' : 'Cash Out'} (${formatMoney(
        params.amount,
        posData.currency
      )}).`,
      'success'
    );
  };

  const handleDeleteCashbookEntry = (entry: CashbookEntry) => {
    queueExplicitDeletes('cashbookEntries', [entry.id]);
    commitPosData((prev) => ({
      ...prev,
      cashbookEntries: (prev.cashbookEntries || []).filter((c) => c.id !== entry.id),
    }));
    setCashbookModalState({ open: false, initialType: 'in', editingEntry: null });
    notify('Cashbook entry deleted.', 'info');
  };

  const handlePrintCashbook = (period: SalesPeriod, includeAutoPos: boolean) => {
    const summary = computeCashbookSummary({
      sales: posDataRef.current.sales,
      khataPayments: posDataRef.current.khataPayments,
      khataEntries: posDataRef.current.khataEntries || [],
      cashbookEntries: posDataRef.current.cashbookEntries || [],
      period,
      includeAutoPosCash: includeAutoPos,
    });
    const labelMap: Record<SalesPeriod, string> = {
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
      all: 'All Time',
    };
    setActivePrintDoc(
      buildCashbookPrintDoc(summary, posDataRef.current.store, posDataRef.current.currency, labelMap[period])
    );
  };

  const handleOpenBusinessCard = (customFields?: {
    storeName?: string;
    tagline?: string;
    personName?: string;
    jobTitle?: string;
    phone?: string;
    email?: string;
    website?: string;
    address?: string;
    license?: string;
    ntn?: string;
  }) => {
    const ownerName =
      resolveValidUsernameCandidate(rememberedAccount?.username, offlineSessionMeta?.name) ||
      posDataRef.current.shift.pharmacist;
    setActivePrintDoc(
      buildBusinessCardPrintDoc(posDataRef.current.store, ownerName, customFields)
    );
  };

  // Store Details Save Handler (saves immediately in 0ms to localStorage and syncs Server + Firestore in background)
  const handleSaveStoreSettings = (
    nextStore: StoreSettings,
    options?: { mergeRecommendedCategories?: boolean }
  ) => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    const nextType = resolveBusinessType(nextStore);
    const prevType = resolveBusinessType(posDataRef.current.store);

    const existingDatasets = posDataRef.current.businessDatasets || {};
    const prevVyapar = normalizeVyaparSettings(
      posDataRef.current.vyaparSettings || getDefaultVyaparSettings(prevType),
      prevType
    );
    const updatedDatasets: NonNullable<PosStateData['businessDatasets']> = {
      ...existingDatasets,
      [prevType]: {
        medicines: posDataRef.current.medicines,
        categories: posDataRef.current.categories,
        storeConfig: { ...posDataRef.current.store, businessType: prevType },
        vyaparSettings: prevVyapar,
      },
    };

    let targetMeds = posDataRef.current.medicines;
    let targetCats = posDataRef.current.categories;
    let targetVyapar = posDataRef.current.vyaparSettings;
    if (nextType !== prevType) {
      const savedTarget = updatedDatasets[nextType];
      if (savedTarget && savedTarget.medicines && savedTarget.medicines.length > 0) {
        targetMeds = savedTarget.medicines;
        targetCats = savedTarget.categories;
      } else {
        targetMeds = getDefaultMedicinesForBusiness(nextType);
        targetCats = getBusinessProfile(nextType).defaultCategories;
      }
      targetVyapar = normalizeVyaparSettings(
        savedTarget?.vyaparSettings || getDefaultVyaparSettings(nextType),
        nextType
      );
    } else if (options?.mergeRecommendedCategories) {
      targetCats = mergeCategoriesWithBusinessDefaults(targetCats, nextType);
    }

    updatedDatasets[nextType] = {
      medicines: targetMeds,
      categories: targetCats,
      storeConfig: { ...nextStore, businessType: nextType },
      ...(targetVyapar ? { vyaparSettings: normalizeVyaparSettings(targetVyapar, nextType) } : {}),
    };

    const nextData: PosStateData = {
      ...posDataRef.current,
      store: nextStore,
      medicines: targetMeds,
      categories: targetCats,
      ...(targetVyapar ? { vyaparSettings: normalizeVyaparSettings(targetVyapar, nextType) } : {}),
      businessDatasets: updatedDatasets,
    };
    posDataRef.current = nextData;
    setPosData(nextData);
    setFirstTimeStoreSetup(false);
    if (nextType !== prevType) {
      const prevProfile = getBusinessProfile(prevType);
      const nextProfile = getBusinessProfile(nextType);
      handleChangePriceTier(nextProfile.defaultPriceTier);
      if (!nextProfile.showRouteSalesman) {
        setRouteArea('');
        setSalesmanName('');
      }
      if (!nextProfile.showEwayTransport) {
        setEwayBillNo('');
        setVehicleNo('');
      }
      if (!nextProfile.showDoctorOrRefField) {
        setDoctorName('');
      }
      setServiceFeeNote((curr) =>
        !curr || curr === prevProfile.labels.serviceFeeDefaultNote
          ? nextProfile.labels.serviceFeeDefaultNote
          : curr
      );
    }

    const uid = activeUidRef.current;
    writeSavedStoreDetails(uid, nextStore);
    if (uid) {
      writeUserLocalCache(uid, nextData);
      writeStoreConfiguredFlag(uid, true);
      syncRememberedAccountInfo({
        uid,
        email: offlineSessionMeta?.email || '',
        username:
          resolveValidUsernameCandidate(
            rememberedAccount?.uid === uid ? rememberedAccount?.username : undefined,
            offlineSessionMeta?.uid === uid ? offlineSessionMeta?.name : undefined
          ) || undefined,
        storeName: nextStore.name,
      });
    }

    if (uid) {
      const keys = getUserStorageKeys(uid);
      try {
        localStorage.setItem(keys.pendingSync, 'true');
        localStorage.setItem(keys.localUpdatedAt, new Date().toISOString());
      } catch {}
    }

    if (navigator.onLine) {
      dirtyIdsRef.current.store = true;
      setPendingSync(true);
      pendingSyncRef.current = true;
      setPendingChangesCount((c) => Math.max(1, c + 1));
      notify('Store details saved permanently!', 'success');
      void syncStoreToServer(nextData, true).then((ok) => {
        if (ok) {
          markBackupCompleteForUid(uid);
        }
      });
      if (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount()) {
        setDrivePendingFlag(uid, true);
        void pushAutoBackupToGoogleDrive(nextData);
      }
      return;
    }

    if (uid) {
      const keys = getUserStorageKeys(uid);
      try {
        localStorage.setItem(keys.pendingSync, 'true');
        localStorage.setItem(keys.localUpdatedAt, new Date().toISOString());
      } catch {}
    }
    setPendingSync(true);
    pendingSyncRef.current = true;
    setPendingChangesCount((c) => Math.max(1, c + 1));
    notify('Store details saved locally (will sync when online).', 'success');
  };

  // Vyapar Business Suite Handlers
  const handleConfirmSaleReturn = (payload: ConfirmSaleReturnPayload) => {
    const nowIso = new Date().toISOString();
    let previewRes: ReturnType<typeof applySaleReturnToState>;
    try {
      const cur = posDataRef.current;
      previewRes = applySaleReturnToState({
        sale: payload.sale,
        quantitiesByLineIndex: payload.quantitiesByLineIndex,
        restockItems: payload.restockItems,
        refundMethod: payload.refundMethod,
        bankAccountId: payload.bankAccountId,
        reason: payload.reason,
        shiftId: cur.shift.id,
        medicines: cur.medicines,
        sales: cur.sales,
        khataPayments: cur.khataPayments,
        khataEntries: cur.khataEntries || [],
        cashbookEntries: cur.cashbookEntries || [],
        billingDocs: cur.billingDocs || [],
        bankAccounts: cur.bankAccounts || [],
        bankTransactions: cur.bankTransactions || [],
        nowIso,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not process sale return.', 'error');
      return;
    }

    commitPosData((prev) => {
      const res = applySaleReturnToState({
        sale: prev.sales.find((s) => s.id === payload.sale.id) || payload.sale,
        quantitiesByLineIndex: payload.quantitiesByLineIndex,
        restockItems: payload.restockItems,
        refundMethod: payload.refundMethod,
        bankAccountId: payload.bankAccountId,
        reason: payload.reason,
        shiftId: prev.shift.id,
        medicines: prev.medicines,
        sales: prev.sales,
        khataPayments: prev.khataPayments,
        khataEntries: prev.khataEntries || [],
        cashbookEntries: prev.cashbookEntries || [],
        billingDocs: prev.billingDocs || [],
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        nowIso,
      });
      return {
        ...prev,
        medicines: res.medicines,
        sales: res.sales,
        khataEntries: res.khataEntries,
        cashbookEntries: res.cashbookEntries,
        billingDocs: res.billingDocs,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });

    const customerKey = resolveKhataKeyFromSale(payload.sale);
    if (customerKey && (payload.refundMethod === 'khata' || !isGenericWalkInCustomerName(payload.sale.customerName))) {
      bumpKhataActivity(customerKey);
    }

    setSaleReturnModalState({ open: false, sale: null });
    notify(
      `${previewRes.returnDoc.docNumber} saved (${formatMoney(previewRes.returnDoc.grandTotal, posDataRef.current.currency)}).`,
      'success'
    );
    if (payload.openPrintAfter) {
      setActivePrintDoc(
        buildVyaparDocPrintDoc(
          previewRes.returnDoc,
          posDataRef.current.store,
          posDataRef.current.currency,
          posDataRef.current.vyaparSettings
        )
      );
    }
  };

  const handleConfirmDirectSaleReturn = (payload: ConfirmDirectSaleReturnPayload) => {
    const nowIso = new Date().toISOString();
    let previewRes: ReturnType<typeof applyDirectSaleReturnToState>;
    try {
      const cur = posDataRef.current;
      previewRes = applyDirectSaleReturnToState({
        lines: payload.lines,
        partyName: payload.partyName,
        partyPhone: payload.partyPhone,
        extraDiscount: payload.extraDiscount,
        invoiceType: 'non_gst',
        restockItems: payload.restockItems,
        refundMethod: payload.refundMethod,
        bankAccountId: payload.bankAccountId,
        reason: payload.reason,
        shiftId: cur.shift.id,
        medicines: cur.medicines,
        khataEntries: cur.khataEntries || [],
        cashbookEntries: cur.cashbookEntries || [],
        billingDocs: cur.billingDocs || [],
        bankAccounts: cur.bankAccounts || [],
        bankTransactions: cur.bankTransactions || [],
        nowIso,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not process direct item return.', 'error');
      return;
    }

    commitPosData((prev) => {
      const res = applyDirectSaleReturnToState({
        lines: payload.lines,
        partyName: payload.partyName,
        partyPhone: payload.partyPhone,
        extraDiscount: payload.extraDiscount,
        invoiceType: 'non_gst',
        restockItems: payload.restockItems,
        refundMethod: payload.refundMethod,
        bankAccountId: payload.bankAccountId,
        reason: payload.reason,
        shiftId: prev.shift.id,
        medicines: prev.medicines,
        khataEntries: prev.khataEntries || [],
        cashbookEntries: prev.cashbookEntries || [],
        billingDocs: prev.billingDocs || [],
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        nowIso,
      });
      return {
        ...prev,
        medicines: res.medicines,
        khataEntries: res.khataEntries,
        cashbookEntries: res.cashbookEntries,
        billingDocs: res.billingDocs,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });

    if (payload.refundMethod === 'khata' && !isGenericWalkInCustomerName(payload.partyName)) {
      bumpKhataActivity(resolveKhataPartyKey(payload.partyName, 'customer'));
    }

    setSaleReturnModalState({ open: false, sale: null });
    notify(
      `${previewRes.returnDoc.docNumber} saved (${formatMoney(previewRes.returnDoc.grandTotal, posDataRef.current.currency)}).`,
      'success'
    );
    if (payload.openPrintAfter) {
      setActivePrintDoc(
        buildVyaparDocPrintDoc(
          previewRes.returnDoc,
          posDataRef.current.store,
          posDataRef.current.currency,
          posDataRef.current.vyaparSettings
        )
      );
    }
  };

  const handleCreateBillingDoc = (doc: BillingDoc) => {
    commitPosData((prev) => {
      let nextMedicines = prev.medicines;
      let nextCashbook = prev.cashbookEntries || [];
      let nextKhata = prev.khataEntries || [];
      let nextBanks = prev.bankAccounts || [];
      let nextBankTxs = prev.bankTransactions || [];

      if (doc.docType === 'delivery_challan') {
        nextMedicines = applyBillingDocInventoryEffect(prev.medicines, doc.items, 'deduct');
      } else if (doc.docType === 'sale_return') {
        if (doc.stockAdjusted !== false) {
          nextMedicines = applyBillingDocInventoryEffect(prev.medicines, doc.items, 'restock');
        }
        const nowIso = doc.date || new Date().toISOString();
        const nowMs = Date.parse(nowIso) || Date.now();
        const method = doc.refundMethod || 'cash';
        if (method === 'cash' && doc.grandTotal > 0.009) {
          const cbId = generateSafeUniqueId('CB', new Set(nextCashbook.map((c) => c.id)), nowMs);
          nextCashbook = [
            {
              id: cbId,
              date: nowIso,
              shiftId: prev.shift.id,
              entryType: 'out',
              amount: doc.grandTotal,
              category: 'Sale Refund',
              method: 'Cash',
              note: `${doc.docNumber} · Cash refund (${doc.partyName})`,
              linkedReturnDocId: doc.id,
            },
            ...nextCashbook,
          ];
        } else if (method === 'bank' && doc.bankAccountId && doc.grandTotal > 0.009) {
          const bRes = applyBankAccountTransaction({
            accounts: nextBanks,
            bankAccountId: doc.bankAccountId,
            txType: 'withdrawal',
            amount: doc.grandTotal,
            counterparty: doc.partyName,
            referenceNo: doc.docNumber,
            note: `Sale Return Refund (${doc.docNumber})`,
            date: nowIso,
            paymentMethod: 'Bank',
            sourceReturnDocId: doc.id,
          });
          nextBanks = bRes.updatedAccounts;
          nextBankTxs = [...bRes.transactions, ...nextBankTxs];
        } else if (method === 'khata' && doc.grandTotal > 0.009) {
          const keId = generateSafeUniqueId('KE', new Set(nextKhata.map((e) => e.id)), nowMs);
          nextKhata = [
            {
              id: keId,
              date: nowIso,
              shiftId: prev.shift.id,
              partyKey: resolveKhataPartyKey(doc.partyName, 'customer'),
              partyName: doc.partyName,
              partyType: 'customer',
              entryType: 'got',
              amount: doc.grandTotal,
              method: 'Adjustment',
              note: `${doc.docNumber} · Sale Return Credit`,
              linkedReturnDocId: doc.id,
            },
            ...nextKhata,
          ];
        }
      }
      return {
        ...prev,
        medicines: nextMedicines,
        cashbookEntries: nextCashbook,
        khataEntries: nextKhata,
        bankAccounts: nextBanks,
        bankTransactions: nextBankTxs,
        billingDocs: [doc, ...(prev.billingDocs || [])],
      };
    });
    if (doc.docType === 'sale_return' && doc.refundMethod === 'khata') {
      bumpKhataActivity(resolveKhataPartyKey(doc.partyName, 'customer'));
    }
    notify(`${doc.docNumber} created!`, 'success');
  };

  const handleConvertBillingDocToSale = (
    doc: BillingDoc,
    method: Sale['paymentMethod'],
    bankAccountId?: string
  ) => {
    const nextInvoiceId = generateNextInvoiceId(posDataRef.current.sales);
    const selectedBank =
      bankAccountId && method !== 'Cash' && method !== 'Udhaar'
        ? (posDataRef.current.bankAccounts || []).find((b) => b.id === bankAccountId)
        : undefined;
    const converted = convertBillingDocToSale({
      doc,
      medicines: posDataRef.current.medicines,
      nextInvoiceId,
      shiftId: posDataRef.current.shift.id,
      pharmacist: posDataRef.current.shift.pharmacist,
      paymentMethod: method,
      bankAccountId: selectedBank?.id,
      bankAccountName: selectedBank?.bankName,
    });
    commitPosData((prev) => {
      const bankSync = syncSaleBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        sale: converted.sale,
      });
      return {
        ...prev,
        medicines: converted.updatedMedicines,
        sales: [converted.sale, ...prev.sales],
        billingDocs: (prev.billingDocs || []).map((d) =>
          d.id === doc.id ? converted.updatedDoc : d
        ),
        bankAccounts: bankSync.bankAccounts,
        bankTransactions: bankSync.bankTransactions,
      };
    });
    notify(`Converted ${doc.docNumber} into Invoice ${converted.sale.id}!`, 'success');
    setActivePrintDoc(
      buildSalePrintDoc(
        converted.sale,
        posDataRef.current.store,
        [converted.sale, ...posDataRef.current.sales],
        posDataRef.current.currency,
        posDataRef.current.vyaparSettings
      )
    );
  };

  const handleDeleteBillingDoc = (doc: BillingDoc) => {
    const cur = posDataRef.current;
    const previewRevert = revertSaleReturnInState({
      doc,
      medicines: cur.medicines,
      sales: cur.sales,
      khataPayments: cur.khataPayments,
      khataEntries: cur.khataEntries || [],
      cashbookEntries: cur.cashbookEntries || [],
      billingDocs: cur.billingDocs || [],
      bankAccounts: cur.bankAccounts || [],
      bankTransactions: cur.bankTransactions || [],
    });
    queueExplicitDeletes('billingDocs', [doc.id]);
    if (previewRevert.removedKhataEntryIds.length > 0) {
      queueExplicitDeletes('khataEntries', previewRevert.removedKhataEntryIds);
    }
    if (previewRevert.removedCashbookIds.length > 0) {
      queueExplicitDeletes('cashbookEntries', previewRevert.removedCashbookIds);
    }
    if (previewRevert.removedBankTxIds.length > 0) {
      queueExplicitDeletes('bankTransactions', previewRevert.removedBankTxIds);
    }
    commitPosData((prev) => {
      const res = revertSaleReturnInState({
        doc,
        medicines: prev.medicines,
        sales: prev.sales,
        khataPayments: prev.khataPayments,
        khataEntries: prev.khataEntries || [],
        cashbookEntries: prev.cashbookEntries || [],
        billingDocs: prev.billingDocs || [],
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
      });
      return {
        ...prev,
        medicines: res.medicines,
        sales: res.sales,
        khataEntries: res.khataEntries,
        cashbookEntries: res.cashbookEntries,
        billingDocs: res.billingDocs,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });
    notify(`${doc.docNumber} removed & effects reverted.`, 'info');
  };

  const handlePrintBillingDoc = (doc: BillingDoc) => {
    setActivePrintDoc(
      buildVyaparDocPrintDoc(
        doc,
        posDataRef.current.store,
        posDataRef.current.currency,
        posDataRef.current.vyaparSettings
      )
    );
  };

  const handleCreatePurchaseDoc = (doc: PurchaseDoc) => {
    if (doc.docType === 'purchase_return') {
      commitPosData((prev) => {
        const res = applyPurchaseReturnToState({
          doc,
          settlement: doc.refundSettlement || 'credit',
          shiftId: prev.shift.id,
          medicines: prev.medicines,
          purchaseDocs: prev.purchaseDocs || [],
          khataEntries: prev.khataEntries || [],
          cashbookEntries: prev.cashbookEntries || [],
          bankAccounts: prev.bankAccounts || [],
          bankTransactions: prev.bankTransactions || [],
        });
        return {
          ...prev,
          medicines: res.medicines,
          purchaseDocs: res.purchaseDocs,
          khataEntries: res.khataEntries,
          cashbookEntries: res.cashbookEntries,
          bankAccounts: res.bankAccounts,
          bankTransactions: res.bankTransactions,
        };
      });
      if ((doc.refundSettlement || 'credit') === 'credit') {
        bumpKhataActivity(resolveKhataPartyKey(doc.supplierKey || doc.supplierName, 'supplier'));
      }
      notify(`${doc.docNumber} saved & stock/ledger updated!`, 'success');
      return;
    }

    commitPosData((prev) => {
      let nextMedicines = prev.medicines;
      if (doc.docType === 'purchase_bill') {
        nextMedicines = applyPurchaseInventoryEffect(prev.medicines, doc.items, 'stock_in');
      }
      let nextBanks = prev.bankAccounts || [];
      let nextBankTxs = prev.bankTransactions || [];
      if (
        (doc.docType === 'purchase_bill' || doc.docType === 'payment_out') &&
        doc.paymentMode === 'Bank' &&
        doc.bankAccountId &&
        doc.amountPaid > 0
      ) {
        const res = applyBankAccountTransaction({
          accounts: nextBanks,
          bankAccountId: doc.bankAccountId,
          txType: 'withdrawal',
          amount: doc.amountPaid,
          counterparty: doc.supplierName,
          referenceNo: doc.docNumber,
          note: `Purchase ${doc.docNumber}`,
        });
        nextBanks = res.updatedAccounts;
        nextBankTxs = [...res.transactions, ...nextBankTxs];
      }
      return {
        ...prev,
        medicines: nextMedicines,
        purchaseDocs: [doc, ...(prev.purchaseDocs || [])],
        bankAccounts: nextBanks,
        bankTransactions: nextBankTxs,
      };
    });
    notify(`${doc.docNumber} saved!`, 'success');
  };

  const handleConvertPoToBill = (po: PurchaseDoc) => {
    commitPosData((prev) => {
      const billDoc = buildPurchaseDoc({
        docType: 'purchase_bill',
        supplierName: po.supplierName,
        supplierPhone: po.supplierPhone,
        items: po.items,
        discountAmount: po.discountAmount,
        amountPaid: 0,
        paymentMode: 'Credit',
        notes: `Converted from ${po.docNumber}`,
        existingDocs: prev.purchaseDocs || [],
      });
      const nextMedicines = applyPurchaseInventoryEffect(prev.medicines, po.items, 'stock_in');
      return {
        ...prev,
        medicines: nextMedicines,
        purchaseDocs: [
          billDoc,
          ...(prev.purchaseDocs || []).map((d) =>
            d.id === po.id ? { ...d, status: 'closed' as const } : d
          ),
        ],
      };
    });
    notify(`Converted ${po.docNumber} into Purchase Bill & stocked in items!`, 'success');
  };

  const handleRecordPaymentOut = (params: {
    supplierName: string;
    supplierPhone: string;
    amount: number;
    paymentMode: PurchaseDoc['paymentMode'];
    bankAccountId?: string;
    linkedBillId?: string;
    note?: string;
  }) => {
    commitPosData((prev) => {
      const res = applySupplierPaymentOut({
        purchaseDocs: prev.purchaseDocs || [],
        supplierName: params.supplierName,
        supplierPhone: params.supplierPhone,
        amount: params.amount,
        paymentMode: params.paymentMode,
        bankAccountId: params.bankAccountId,
        linkedBillId: params.linkedBillId,
        note: params.note,
      });
      let nextBanks = prev.bankAccounts || [];
      let nextBankTxs = prev.bankTransactions || [];
      if (params.paymentMode === 'Bank' && params.bankAccountId && params.amount > 0) {
        const bRes = applyBankAccountTransaction({
          accounts: nextBanks,
          bankAccountId: params.bankAccountId,
          txType: 'withdrawal',
          amount: params.amount,
          counterparty: params.supplierName,
          referenceNo: res.paymentDoc.docNumber,
          note: params.note || 'Supplier Payment-Out',
        });
        nextBanks = bRes.updatedAccounts;
        nextBankTxs = [...bRes.transactions, ...nextBankTxs];
      }
      return {
        ...prev,
        purchaseDocs: res.updatedDocs,
        bankAccounts: nextBanks,
        bankTransactions: nextBankTxs,
      };
    });
    notify(`Payment-Out recorded for ${params.supplierName}!`, 'success');
  };

  const handleDeletePurchaseDoc = (doc: PurchaseDoc) => {
    const cur = posDataRef.current;
    const previewRevert = revertPurchaseDocInState({
      doc,
      medicines: cur.medicines,
      purchaseDocs: cur.purchaseDocs || [],
      khataEntries: cur.khataEntries || [],
      cashbookEntries: cur.cashbookEntries || [],
      bankAccounts: cur.bankAccounts || [],
      bankTransactions: cur.bankTransactions || [],
    });
    queueExplicitDeletes('purchaseDocs', [doc.id]);
    if (previewRevert.removedKhataEntryIds.length > 0) {
      queueExplicitDeletes('khataEntries', previewRevert.removedKhataEntryIds);
    }
    if (previewRevert.removedCashbookIds.length > 0) {
      queueExplicitDeletes('cashbookEntries', previewRevert.removedCashbookIds);
    }
    if (previewRevert.removedBankTxIds.length > 0) {
      queueExplicitDeletes('bankTransactions', previewRevert.removedBankTxIds);
    }
    commitPosData((prev) => {
      const res = revertPurchaseDocInState({
        doc,
        medicines: prev.medicines,
        purchaseDocs: prev.purchaseDocs || [],
        khataEntries: prev.khataEntries || [],
        cashbookEntries: prev.cashbookEntries || [],
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
      });
      return {
        ...prev,
        medicines: res.medicines,
        purchaseDocs: res.purchaseDocs,
        khataEntries: res.khataEntries,
        cashbookEntries: res.cashbookEntries,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });
    notify(`${doc.docNumber} deleted & effects reverted.`, 'info');
  };

  const handlePrintPurchaseDoc = (doc: PurchaseDoc) => {
    setActivePrintDoc(
      buildVyaparDocPrintDoc(
        doc,
        posDataRef.current.store,
        posDataRef.current.currency,
        posDataRef.current.vyaparSettings
      )
    );
  };

  const handleAddAccountingEntry = (entry: AccountingEntry) => {
    commitPosData((prev) => {
      let nextBanks = prev.bankAccounts || [];
      let nextBankTxs = prev.bankTransactions || [];
      if (entry.paymentMode === 'Bank' && entry.bankAccountId && entry.amount > 0) {
        const bRes = applyBankAccountTransaction({
          accounts: nextBanks,
          bankAccountId: entry.bankAccountId,
          txType: entry.kind === 'other_income' ? 'deposit' : 'withdrawal',
          amount: entry.amount,
          counterparty: entry.partyName || entry.category,
          note: entry.note || entry.category,
        });
        nextBanks = bRes.updatedAccounts;
        nextBankTxs = [...bRes.transactions, ...nextBankTxs];
      }
      return {
        ...prev,
        accountingEntries: [entry, ...(prev.accountingEntries || [])],
        bankAccounts: nextBanks,
        bankTransactions: nextBankTxs,
      };
    });
    notify('Accounting entry saved!', 'success');
  };

  const handleDeleteAccountingEntry = (entry: AccountingEntry) => {
    queueExplicitDeletes('accountingEntries', [entry.id]);
    commitPosData((prev) => ({
      ...prev,
      accountingEntries: (prev.accountingEntries || []).filter((e) => e.id !== entry.id),
    }));
    notify('Accounting entry deleted.', 'info');
  };

  const handleAddBankAccount = (acc: BankAccount) => {
    commitPosData((prev) => ({
      ...prev,
      bankAccounts: [acc, ...(prev.bankAccounts || [])],
    }));
    notify(`Added account ${acc.bankName}!`, 'success');
  };

  const handleUpdateBankAccount = (
    bankAccountId: string,
    updates: {
      bankName: string;
      accountTitle: string;
      accountNumber: string;
      ifscOrIban: string;
      upiOrRaastId: string;
      openingBalance: number;
    }
  ) => {
    let updatedName = '';
    commitPosData((prev) => {
      const res = updateBankAccountInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        bankAccountId,
        updates,
      });
      if (!res.updatedAccount) return prev;
      updatedName = res.updatedAccount.bankName;
      return {
        ...prev,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });
    if (updatedName) {
      notify(`Updated account ${updatedName}!`, 'success');
    }
  };

  const handleDeleteBankAccount = (bankAccountId: string) => {
    const existing = (posDataRef.current.bankAccounts || []).find((b) => b.id === bankAccountId);
    if (!existing) return;
    queueExplicitDeletes('bankAccounts', [bankAccountId]);
    commitPosData((prev) => {
      const res = deleteBankAccountInState({
        bankAccounts: prev.bankAccounts || [],
        bankAccountId,
      });
      return {
        ...prev,
        bankAccounts: res.bankAccounts,
      };
    });
    notify(`Deleted account ${existing.bankName}.`, 'info');
  };

  const handleSetDefaultBankAccount = (bankAccountId: string) => {
    commitPosData((prev) => ({
      ...prev,
      bankAccounts: (prev.bankAccounts || []).map((b) => ({
        ...b,
        isDefault: b.id === bankAccountId,
      })),
    }));
    const target = (posDataRef.current.bankAccounts || []).find((b) => b.id === bankAccountId);
    if (target) {
      notify(`${target.bankName} set as default digital account.`, 'info');
    }
  };

  const handleBankTransferOrTx = (params: {
    bankAccountId: string;
    txType: 'deposit' | 'withdrawal' | 'transfer_out';
    amount: number;
    counterparty: string;
    referenceNo?: string;
    note?: string;
    targetBankAccountId?: string;
  }) => {
    commitPosData((prev) => {
      const res = applyBankAccountTransaction({
        accounts: prev.bankAccounts || [],
        bankAccountId: params.bankAccountId,
        txType: params.txType,
        amount: params.amount,
        counterparty: params.counterparty,
        referenceNo: params.referenceNo,
        note: params.note,
        targetBankAccountId: params.targetBankAccountId,
      });
      return {
        ...prev,
        bankAccounts: res.updatedAccounts,
        bankTransactions: [...res.transactions, ...(prev.bankTransactions || [])],
      };
    });
    notify('Bank transaction recorded!', 'success');
  };

  const handleUpdateBankTransaction = (
    txId: string,
    updates: {
      bankAccountId: string;
      txType: BankTransaction['txType'];
      amount: number;
      counterparty: string;
      referenceNo?: string;
      note?: string;
    }
  ) => {
    let didUpdate = false;
    commitPosData((prev) => {
      const res = updateBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        txId,
        updates,
      });
      if (!res.updatedTx) return prev;
      didUpdate = true;
      return {
        ...prev,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });
    if (didUpdate) {
      notify('Bank transaction updated!', 'success');
    }
  };

  const handleDeleteBankTransaction = (tx: BankTransaction) => {
    queueExplicitDeletes('bankTransactions', [tx.id]);
    commitPosData((prev) => {
      const res = deleteBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        txId: tx.id,
      });
      return {
        ...prev,
        bankAccounts: res.bankAccounts,
        bankTransactions: res.bankTransactions,
      };
    });
    notify(`Deleted transaction (${tx.bankName}) and updated balance.`, 'info');
  };

  const handleAddCheque = (cheque: ChequeRecord) => {
    commitPosData((prev) => ({
      ...prev,
      cheques: [cheque, ...(prev.cheques || [])],
    }));
    notify(`Cheque #${cheque.chequeNumber} added!`, 'success');
  };

  const handleUpdateChequeStatus = (cheque: ChequeRecord, status: ChequeRecord['status']) => {
    commitPosData((prev) => {
      let nextBanks = prev.bankAccounts || [];
      let nextBankTxs = prev.bankTransactions || [];
      if (status === 'cleared' && cheque.status !== 'cleared' && cheque.bankAccountId) {
        const bRes = applyBankAccountTransaction({
          accounts: nextBanks,
          bankAccountId: cheque.bankAccountId,
          txType: cheque.direction === 'received' ? 'cheque_clear' : 'withdrawal',
          amount: cheque.amount,
          counterparty: cheque.partyName,
          referenceNo: cheque.chequeNumber,
          note: `Cheque ${cheque.chequeNumber} cleared`,
        });
        nextBanks = bRes.updatedAccounts;
        nextBankTxs = [...bRes.transactions, ...nextBankTxs];
      }
      return {
        ...prev,
        cheques: (prev.cheques || []).map((c) => (c.id === cheque.id ? { ...c, status } : c)),
        bankAccounts: nextBanks,
        bankTransactions: nextBankTxs,
      };
    });
    notify(`Cheque #${cheque.chequeNumber} marked as ${status}.`, 'info');
  };

  const handleDeleteCheque = (cheque: ChequeRecord) => {
    queueExplicitDeletes('cheques', [cheque.id]);
    commitPosData((prev) => ({
      ...prev,
      cheques: (prev.cheques || []).filter((c) => c.id !== cheque.id),
    }));
    notify(`Cheque #${cheque.chequeNumber} deleted.`, 'info');
  };

  const handleAddLoan = (loan: LoanAccount) => {
    commitPosData((prev) => ({
      ...prev,
      loans: [loan, ...(prev.loans || [])],
    }));
    notify(`Loan "${loan.lenderName}" added!`, 'success');
  };

  const handlePayLoanEmi = (loan: LoanAccount) => {
    const res = recordLoanEmiPayment({ loan });
    const emiExpense: AccountingEntry = {
      id: `ACC-EMI-${Date.now()}`,
      date: new Date().toISOString(),
      kind: 'expense',
      category: 'Loan EMI / Interest',
      title: `${loan.lenderName} — EMI #${res.updatedLoan.paidEmis}`,
      amount: loan.emiAmount,
      paymentMode: 'Bank',
      partyName: loan.lenderName,
      note: `EMI #${res.updatedLoan.paidEmis} (Principal ${formatMoney(res.principalPortion, posDataRef.current.currency)}, Interest ${formatMoney(res.interestPortion, posDataRef.current.currency)})`,
    };
    commitPosData((prev) => ({
      ...prev,
      loans: (prev.loans || []).map((l) => (l.id === loan.id ? res.updatedLoan : l)),
      accountingEntries: [emiExpense, ...(prev.accountingEntries || [])],
    }));
    notify(`Paid EMI for ${loan.lenderName}!`, 'success');
  };

  const handleDeleteLoan = (loan: LoanAccount) => {
    queueExplicitDeletes('loans', [loan.id]);
    commitPosData((prev) => ({
      ...prev,
      loans: (prev.loans || []).filter((l) => l.id !== loan.id),
    }));
    notify('Loan account removed.', 'info');
  };

  const handleApplyStockAdjustment = (params: {
    med: Medicine;
    adjustmentType: 'add' | 'reduce';
    qty: number;
    reason: StockAdjustmentReason;
    note: string;
  }) => {
    commitPosData((prev) => {
      const res = applyStockAdjustmentRecord({
        medicines: prev.medicines,
        med: params.med,
        adjustmentType: params.adjustmentType,
        qty: params.qty,
        reason: params.reason,
        note: params.note,
      });
      return {
        ...prev,
        medicines: res.updatedMedicines,
        stockAdjustments: [res.record, ...(prev.stockAdjustments || [])],
      };
    });
    notify(`Stock ${params.adjustmentType === 'add' ? 'increased' : 'reduced'} for ${params.med.name}.`, 'success');
  };

  const handleImportMedicines = (items: Medicine[]) => {
    if (items.length === 0) return;
    commitPosData((prev) => ({
      ...prev,
      medicines: [...items, ...prev.medicines],
    }));
    notify(`Imported ${items.length} item(s) from CSV!`, 'success');
  };

  const handleCreateOnlineOrder = (order: OnlineStoreOrder) => {
    commitPosData((prev) => ({
      ...prev,
      onlineOrders: [order, ...(prev.onlineOrders || [])],
    }));
    notify(`Online order ${order.orderNumber} logged!`, 'success');
  };

  const handleUpdateOrderStatus = (
    order: OnlineStoreOrder,
    status: OnlineStoreOrder['status']
  ) => {
    commitPosData((prev) => ({
      ...prev,
      onlineOrders: (prev.onlineOrders || []).map((o) =>
        o.id === order.id ? { ...o, status } : o
      ),
    }));
    notify(`Order ${order.orderNumber} updated to ${status}.`, 'info');
  };

  const handleConvertOrderToSale = (order: OnlineStoreOrder) => {
    const nextInvoiceId = generateNextInvoiceId(posDataRef.current.sales);
    const items = order.items.map((it) => {
      const med = posDataRef.current.medicines.find((m) => m.id === it.medId);
      return {
        medId: it.medId,
        name: it.name,
        batch: med?.batch || '',
        cost: med?.cost || 0,
        price: it.price,
        qty: it.qty,
        discPct: 0,
        rx: Boolean(med?.rx),
        ...(med?.itemType === 'service' ? { itemType: 'service' as const } : {}),
        ...(med?.taxRate ? { taxRate: med.taxRate } : {}),
        ...(med?.hsnCode ? { hsnCode: med.hsnCode } : {}),
      };
    });
    const subtotal = round2(items.reduce((s, it) => s + it.price * it.qty, 0));
    const totalCost = round2(items.reduce((s, it) => s + it.cost * it.qty, 0));
    const orderMethod: Sale['paymentMethod'] =
      order.paymentPreference === 'Online QR / Bank' ? 'Wallet' : 'Cash';
    const orderBankId =
      orderMethod === 'Wallet'
        ? resolveDefaultBankAccountId(posDataRef.current.bankAccounts || [], 'Wallet')
        : '';
    const orderBank = orderBankId
      ? (posDataRef.current.bankAccounts || []).find((b) => b.id === orderBankId)
      : undefined;

    const sale: Sale = {
      id: nextInvoiceId,
      date: new Date().toISOString(),
      shiftId: posDataRef.current.shift.id,
      pharmacist: posDataRef.current.shift.pharmacist,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      doctorName: '',
      items,
      subtotal,
      totalDiscount: 0,
      serviceFee: 0,
      serviceFeeNote: '',
      deliveryFee: 0,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      roundOffMode: 'exact',
      grandTotal: subtotal,
      totalCost,
      netProfit: round2(subtotal - totalCost),
      paymentMethod: orderMethod,
      ...(orderBank ? { bankAccountId: orderBank.id, bankAccountName: orderBank.bankName } : {}),
      amountPaid: subtotal,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
      invoiceType: posDataRef.current.vyaparSettings?.defaultInvoiceType || 'gst',
      sourceDocId: order.id,
      notes: `Online Order ${order.orderNumber}`,
    };

    commitPosData((prev) => {
      const nextMeds = prev.medicines.map((m) => {
        if (m.itemType === 'service') return m;
        const orderedQty = order.items
          .filter((it) => it.medId === m.id)
          .reduce((s, it) => s + (Number(it.qty) || 0), 0);
        if (!orderedQty) return m;
        return { ...m, stock: Math.max(0, roundQty(m.stock - orderedQty)) };
      });
      const bankSync = syncSaleBankTransactionInState({
        bankAccounts: prev.bankAccounts || [],
        bankTransactions: prev.bankTransactions || [],
        sale,
      });
      return {
        ...prev,
        medicines: nextMeds,
        sales: [sale, ...prev.sales],
        onlineOrders: (prev.onlineOrders || []).map((o) =>
          o.id === order.id ? { ...o, status: 'converted' as const, convertedSaleId: sale.id } : o
        ),
        bankAccounts: bankSync.bankAccounts,
        bankTransactions: bankSync.bankTransactions,
      };
    });
    notify(`Converted Online Order ${order.orderNumber} into Invoice ${sale.id}!`, 'success');
    setActivePrintDoc(
      buildSalePrintDoc(
        sale,
        posDataRef.current.store,
        [sale, ...posDataRef.current.sales],
        posDataRef.current.currency,
        posDataRef.current.vyaparSettings
      )
    );
  };

  const handleDeleteOnlineOrder = (order: OnlineStoreOrder) => {
    queueExplicitDeletes('onlineOrders', [order.id]);
    commitPosData((prev) => ({
      ...prev,
      onlineOrders: (prev.onlineOrders || []).filter((o) => o.id !== order.id),
    }));
    notify(`Online order ${order.orderNumber} deleted.`, 'info');
  };

  const handleSaveVyaparSettings = (nextVyapar: VyaparSettings) => {
    const activeBizType = resolveBusinessType(posDataRef.current.store);
    const clean = normalizeVyaparSettings(nextVyapar, activeBizType);
    commitPosData((prev) => {
      const prevDs = prev.businessDatasets || {};
      const existingEntry = prevDs[activeBizType] || {
        medicines: prev.medicines,
        categories: prev.categories,
      };
      return {
        ...prev,
        vyaparSettings: clean,
        businessDatasets: {
          ...prevDs,
          [activeBizType]: {
            ...existingEntry,
            storeConfig: { ...prev.store, businessType: activeBizType },
            vyaparSettings: clean,
          },
        },
      };
    });
    setInvoiceType(clean.defaultInvoiceType);
    notify('Business settings & invoice preferences saved!', 'success');
  };

  const handleSaveStaffMembers = (staff: StaffMember[], nextActiveStaffId?: string) => {
    commitPosData((prev) => {
      const prevBizType = resolveBusinessType(prev.store);
      return {
        ...prev,
        staffMembers: staff,
        vyaparSettings: {
          ...normalizeVyaparSettings(
            prev.vyaparSettings || getDefaultVyaparSettings(prevBizType),
            prevBizType
          ),
          ...(nextActiveStaffId !== undefined ? { activeStaffId: nextActiveStaffId } : {}),
        },
      };
    });
    notify('Staff roster & active user role updated!', 'success');
  };

  const handleSwitchCompanyBook = (bookId: string) => {
    if (bookId === activeCompanyId) return;
    writeCompanyBookData(activeCompanyId, posDataRef.current);
    const savedTarget = readCompanyBookData(bookId);
    const targetMeta = companyBooks.find((b) => b.id === bookId);
    const nextState: PosStateData =
      savedTarget || {
        ...getInitialPosData(),
        store: {
          ...getDefaultStore(),
          name: targetMeta?.name || 'New Company Book',
        },
        vyaparSettings: posDataRef.current.vyaparSettings || getDefaultVyaparSettings(),
      };
    resetPosForm();
    setActiveCompanyId(bookId);
    writeActiveCompanyBookId(bookId);
    commitPosData(nextState);
    notify(`Switched company book to "${targetMeta?.name || bookId}".`, 'success');
  };

  const handleCreateCompanyBook = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const newBook: CompanyBookProfile = {
      id: `COMP-${Date.now()}`,
      name: clean,
      tagline: '',
      currency: posDataRef.current.currency || 'PKR',
      updatedAt: new Date().toISOString(),
    };
    const nextBooks = [...companyBooks, newBook];
    writeCompanyBookData(activeCompanyId, posDataRef.current);
    writeCompanyBooks(nextBooks);
    setCompanyBooks(nextBooks);
    const freshBookData: PosStateData = {
      ...getInitialPosData(),
      store: {
        ...getDefaultStore(),
        name: clean,
      },
      vyaparSettings: posDataRef.current.vyaparSettings || getDefaultVyaparSettings(),
    };
    writeCompanyBookData(newBook.id, freshBookData);
    setActiveCompanyId(newBook.id);
    writeActiveCompanyBookId(newBook.id);
    resetPosForm();
    commitPosData(freshBookData);
    notify(`Created & switched to company book "${clean}"!`, 'success');
  };

  // Shift Handlers (Single Shift Mode update + Close & Start Next Day)
  const handleUpdateCurrentShift = (pharmacist: string, shiftName: string, openingFloat: number) => {
    commitPosData((prev) => ({
      ...prev,
      shift: {
        ...prev.shift,
        pharmacist,
        shiftName,
        openingFloat: round2(openingFloat),
      },
    }));
    notify(`Current shift updated (${pharmacist} • ${shiftName}).`, 'success');
  };

  const handleSwitchShift = (pharmacist: string, shiftName: string, openingFloat: number) => {
    const currentStats = getShiftStats(
      posData.shift,
      posData.sales,
      posData.khataPayments,
      posData.billingDocs || []
    );
    const closedEntry = {
      ...posData.shift,
      closedAt: new Date().toISOString(),
      expectedDrawer: currentStats.expectedDrawer,
      totalSales: currentStats.totalSales,
    };
    const nextShift = {
      id: `SH-${Date.now()}`,
      pharmacist,
      shiftName,
      openingFloat: round2(openingFloat),
      startedAt: new Date().toISOString(),
    };
    commitPosData((prev) => ({
      ...prev,
      shift: nextShift,
      shiftHistory: [closedEntry, ...prev.shiftHistory],
    }));
    notify(`Shift closed & started new day (${pharmacist} • ${shiftName}).`, 'success');
  };

  const handleReconnectSyncWithPassword = async (identifier: string, password: string) => {
    const uid = activeUidRef.current;
    const normalizedId = normalizeLoginIdentifier(identifier);
    const localAcc = findLocalCredentialAccount(identifier);
    const remembered = rememberedAccount || readRememberedAccount();
    const clientCredentialBackup = localAcc
      ? {
          uid: localAcc.uid,
          email: localAcc.email,
          username: localAcc.username,
          phone: localAcc.phone || '',
          passwordVerifier: localAcc.passwordVerifier,
        }
      : remembered &&
        remembered.passwordVerifier &&
        remembered.username &&
        (normalizeLoginIdentifier(remembered.username) === normalizedId ||
          (remembered.email && remembered.email.trim().toLowerCase() === normalizedId) ||
          (remembered.phone && doesPhoneMatch(remembered.phone, identifier)))
      ? {
          uid: remembered.uid,
          email: remembered.email,
          username: remembered.username,
          phone: remembered.phone || '',
          passwordVerifier: remembered.passwordVerifier,
        }
      : undefined;

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        identifier: normalizedId || identifier.trim(),
        password,
        clientCredentialBackup,
      }),
    }).catch(() => null);

    if (!res) {
      throw new Error('Could not reach the server. Please check your internet connection.');
    }

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      uid?: string | null;
      username?: string;
      email?: string;
      phone?: string;
      token?: string;
      passwordVerifier?: string;
      driveConnected?: boolean;
      driveAccount?: GoogleDriveAccount | null;
      driveExpiresAt?: number | null;
    };

    if (!res.ok || !data.ok || !data.uid || !data.token) {
      throw new Error(data.error || 'Invalid username or password.');
    }

    if (uid && data.uid !== uid) {
      throw new Error(
        'That login belongs to a different store account. Use Lock / Switch Account to switch stores.'
      );
    }

    posSessionTokenRef.current = data.token;
    savePosSessionToken(data.token);
    setDriveProxyPosToken(data.token);
    setAuthTokenVersion((v) => v + 1);
    setSyncSessionExpired(false);
    lastServerSyncErrorRef.current = null;

    if (
      data.driveConnected &&
      data.driveAccount &&
      typeof data.driveExpiresAt === 'number'
    ) {
      markServerDriveSessionActive(data.driveAccount, data.driveExpiresAt);
    }

    const effectiveVerifier =
      data.passwordVerifier ||
      clientCredentialBackup?.passwordVerifier ||
      createPortablePasswordVerifier(password);

    if (data.username) {
      saveLocalCredentialAccount({
        uid: data.uid,
        email: data.email || '',
        username: data.username,
        phone: data.phone || clientCredentialBackup?.phone,
        passwordVerifier: effectiveVerifier,
        storeName: posDataRef.current.store.name,
      });
      syncRememberedAccountInfo({
        uid: data.uid,
        email: data.email || '',
        username: data.username,
        phone: data.phone || clientCredentialBackup?.phone,
        storeName: posDataRef.current.store.name,
        hasPassword: true,
        passwordVerifier: effectiveVerifier,
      });
    }

    reconnectLiveStreamsRef.current?.();
    const configuredNow =
      readStoreConfiguredFlag(data.uid) || !isStoreDetailsUnconfigured(posDataRef.current.store);
    const serverOk = await syncStoreToServer(posDataRef.current, configuredNow, data.token);
    if (serverOk) {
      dirtyIdsRef.current = {};
      markBackupCompleteForUid(data.uid);
      notify('Sync reconnected! All Phone & PC store data is up to date!', 'success');
    } else {
      const toast = getSyncFailureToast(lastServerSyncErrorRef.current);
      notify(toast.message, toast.type);
    }
  };

  const handleReconnectSyncWithGoogle = async () => {
    const uid = activeUidRef.current;
    const { account, accessToken, expiresIn } = await signInWithGoogleDrive(false, undefined, {
      syncToServer: false,
    });
    const authRes = await fetch('/api/auth/google-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Google-Access-Token': accessToken,
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        accessToken,
        expiresIn,
        profileHint: account,
      }),
    }).catch(() => null);

    const authJson = authRes
      ? ((await authRes.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          uid?: string;
          token?: string;
          driveConnected?: boolean;
          driveAccount?: GoogleDriveAccount | null;
          driveExpiresAt?: number | null;
        })
      : {};

    if (!authRes || !authRes.ok || !authJson.ok || !authJson.uid || !authJson.token) {
      lockGoogleDriveClientMemorySession();
      throw new Error(authJson.error || 'Could not restore your Google sync session.');
    }

    if (uid && authJson.uid !== uid) {
      throw new Error(
        `Signed in as ${account.email}, which belongs to a different store account. Use Lock / Switch Account to switch stores.`
      );
    }

    posSessionTokenRef.current = authJson.token;
    savePosSessionToken(authJson.token);
    setDriveProxyPosToken(authJson.token);
    setAuthTokenVersion((v) => v + 1);
    setSyncSessionExpired(false);
    lastServerSyncErrorRef.current = null;

    if (
      authJson.driveConnected &&
      authJson.driveAccount &&
      typeof authJson.driveExpiresAt === 'number'
    ) {
      markServerDriveSessionActive(authJson.driveAccount, authJson.driveExpiresAt);
    }

    reconnectLiveStreamsRef.current?.();
    const configuredNow =
      readStoreConfiguredFlag(authJson.uid) || !isStoreDetailsUnconfigured(posDataRef.current.store);
    const serverOk = await syncStoreToServer(posDataRef.current, configuredNow, authJson.token);
    if (hasActiveGoogleDriveSession()) {
      await pushAutoBackupToGoogleDrive(posDataRef.current);
    }
    if (serverOk) {
      dirtyIdsRef.current = {};
      markBackupCompleteForUid(authJson.uid);
      notify('Google sync reconnected! All Phone & PC store data is up to date!', 'success');
    } else {
      const toast = getSyncFailureToast(lastServerSyncErrorRef.current);
      notify(toast.message, toast.type);
    }
  };

  const handleBackupNow = async () => {
    const uid = activeUidRef.current;
    if (uid) {
      writeUserLocalCache(uid, posDataRef.current);
      if (hasMeaningfulWorkingDraft(workingDraftRef.current)) {
        writeWorkingDraft(uid, { ...workingDraftRef.current, parkedByBack: false });
      }
      dirtyIdsRef.current = {};
      markBackupCompleteForUid(uid);
    }
    notify('All store data saved safely on this device!', 'success');
    return;
  };

  const handleServerSyncLegacy = async () => {
    const uid = activeUidRef.current;
    if (!navigator.onLine) {
      const toast = getSyncFailureToast('offline');
      notify(toast.message, toast.type);
      return;
    }

    // Try silent cookie-backed session recovery before treating session as expired
    if (!posSessionTokenRef.current) {
      await refreshSessionTokenFromServer();
    }

    reconnectLiveStreamsRef.current?.();
    const hadLocalPending =
      pendingSyncRef.current ||
      hasAnyDirtyChanges(dirtyIdsRef.current) ||
      hasAnyPendingDeletes(pendingDeletesRef.current);

    const pulledServer = await pullLatestFromServer({ forceVersionCheck: true });
    let pulledDrive = false;
    if (driveAutoBackupRef.current && (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount())) {
      pulledDrive = await pullLatestFromDrive({ force: false });
    }

    const configuredNow =
      readStoreConfiguredFlag(uid || null) ||
      !isStoreDetailsUnconfigured(posDataRef.current.store);
    const shouldPushServer = hadLocalPending || !pulledServer || serverRevisionRef.current === 0;
    const serverOk = shouldPushServer
      ? await syncStoreToServer(posDataRef.current, configuredNow)
      : true;

    if (
      (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount()) &&
      (!pulledDrive || hadLocalPending)
    ) {
      const driveOk = await pushAutoBackupToGoogleDrive(posDataRef.current);
      if (driveOk) {
        dirtyIdsRef.current = {};
        markBackupCompleteForUid(uid);
        notify(
          pulledServer || pulledDrive
            ? 'Pulled latest updates & synced across devices!'
            : 'All Phone & PC store data is up to date!',
          'success'
        );
        return;
      }
      if (serverOk) {
        dirtyIdsRef.current = {};
        setDrivePendingFlag(uid, true);
        markBackupCompleteForUid(uid);
        notify(
          hasActiveGoogleDriveSession()
            ? 'Synced with server; Google Drive retry queued automatically.'
            : 'Synced with server. Open Backup to reconnect Google Drive.',
          'info'
        );
        return;
      }
      if (lastServerSyncErrorRef.current === 'auth_expired') {
        setSyncSessionExpired(true);
        setReconnectSyncModalOpen(true);
        const toast = getSyncFailureToast('auth_expired');
        notify(toast.message, toast.type);
        return;
      }
      const toast = getSyncFailureToast(lastServerSyncErrorRef.current || 'server_error');
      notify(toast.message, toast.type);
      return;
    }
    if (serverOk) {
      dirtyIdsRef.current = {};
      markBackupCompleteForUid(uid);
      notify(
        pulledServer || pulledDrive
          ? 'Updated with latest device changes & synced!'
          : 'All Phone & PC store data is up to date!',
        'success'
      );
    } else {
      const failureReason =
        lastServerSyncErrorRef.current ||
        (!posSessionTokenRef.current ? 'auth_expired' : 'server_error');
      if (failureReason === 'auth_expired') {
        setSyncSessionExpired(true);
        setReconnectSyncModalOpen(true);
        const toast = getSyncFailureToast('auth_expired');
        notify(toast.message, toast.type);
      } else {
        const toast = getSyncFailureToast(failureReason);
        notify(toast.message, toast.type);
      }
    }
  };

  const handleClearAllStoreData = async (): Promise<boolean> => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    const emptyState = getInitialPosData();
    setPosData(emptyState);
    posDataRef.current = emptyState;
    resetPosForm();
    setPendingSync(false);
    pendingSyncRef.current = false;
    setPendingChangesCount(0);
    setLastBackupAt(null);

    const clearUid = activeUidRef.current;
    clearUserLocalCache(clearUid);
    pendingDeletesRef.current = createEmptyPendingDeletes();
    dirtyIdsRef.current = {};
    serverRevisionRef.current = 0;
    lastServerSavedAtRef.current = null;
    writeStoreConfiguredFlag(clearUid, false);

    void getApiAuthToken().then((clearToken) => {
      if (navigator.onLine && clearToken) {
        void fetch('/api/store/state', {
          method: 'DELETE',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            'X-Pos-Session-Token': clearToken,
            'X-Pos-Client-Id': clientIdRef.current,
          },
          credentials: 'same-origin',
        }).catch(() => {});
      }
    });

    notify('Local store data cleared! You can start fresh or restore any saved .json backup.', 'success');
    return true;
  };

  const handleRefreshAppCode = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      notify('App code cache cleared — reloading latest version (your POS data is safe)...', 'success');
      window.setTimeout(() => {
        window.location.reload();
      }, 350);
    } catch {
      window.location.reload();
    }
  };

  // Ensure beforeinstallprompt listener stays active from initial boot
  usePWAInstall();

  if (activeLegalDoc) {
    return (
      <LegalDocumentPage
        activeDoc={activeLegalDoc}
        isAuthenticated={isAuthenticated}
        storeEmail={posData.store.email}
        theme={appTheme}
        onToggleTheme={toggleAppTheme}
        onSwitchDoc={openLegalDoc}
        onBackToApp={closeLegalDoc}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-sm font-bold text-slate-500 dark:text-slate-400">Loading {APP_BRANDING.appName}...</div>
      </div>
    );
  }

  if (requiredUpdate) {
    return (
      <ForceUpdateOverlay
        updateInfo={requiredUpdate}
        onRecheck={async () => {
          const next = await checkForMandatoryUpdate();
          setRequiredUpdate(next);
        }}
      />
    );
  }

  if (licenseStatus && licenseStatus.status === 'expired') {
    return (
      <LicenseActivationOverlay
        licenseStatus={licenseStatus}
        forceLock={true}
        businessName={posData.store?.name}
        onActivated={(next) => {
          setLicenseStatus(next);
          notify('License activated! Thank you for using Drop Business Solution.', 'success');
        }}
      />
    );
  }

  const syncStatus = computeSyncStatus({
    isOnline,
    syncingNow: serverSyncing,
    pendingSync,
    pendingCount: pendingChangesCount,
  });

  if (!isAuthenticated) {
    let hasPriorAccount = false;
    try {
      hasPriorAccount = localStorage.getItem('medi_solution_has_account') === 'true';
    } catch {}
    return (
      <LoginScreen
        isOnline={isOnline}
        theme={appTheme}
        onToggleTheme={toggleAppTheme}
        onOpenLegalDoc={openLegalDoc}
        hasPriorAccount={hasPriorAccount || Boolean(rememberedAccount)}
        offlineLabel={
          offlineSessionMeta?.name ||
          rememberedAccount?.username ||
          offlineSessionMeta?.email ||
          rememberedAccount?.email ||
          null
        }
        hasOfflineCache={Boolean(
          (offlineSessionMeta && readUserLocalCache(offlineSessionMeta.uid)) ||
            (rememberedAccount && readUserLocalCache(rememberedAccount.uid))
        )}
        rememberedAccount={rememberedAccount}
        onCreateAccountWithCredentials={handleCreateAccountWithCredentials}
        onLoginWithCredentials={handleLoginWithCredentials}
        onResetLocalPassword={handleResetLocalPassword}
        onSwitchAccount={handleSwitchAccount}
        onResumeOffline={handleResumeOffline}
      />
    );
  }

  const handleSwitchBusinessModel = (nextType: BusinessType) => {
    const prof = BUSINESS_PROFILES[nextType];
    const currentStore = posDataRef.current.store;
    const isUnconfigured = isStoreDetailsUnconfigured(currentStore);
    const isOtherProfileDefault = Object.entries(BUSINESS_PROFILES).some(
      ([bt, p]) => bt !== nextType && p.defaultStoreName === currentStore.name
    );
    const shouldUseNextDefaultName = isUnconfigured || isOtherProfileDefault;
    const nextStore: StoreSettings = {
      ...currentStore,
      businessType: nextType,
      name: shouldUseNextDefaultName ? prof.defaultStoreName : currentStore.name,
      tagline: shouldUseNextDefaultName ? prof.defaultTagline : currentStore.tagline,
      footer: shouldUseNextDefaultName ? prof.defaultFooter : currentStore.footer,
    };
    handleSaveStoreSettings(nextStore, { mergeRecommendedCategories: true });
    setBusinessSwitcherOpen(false);
    setFirstTimeStoreSetup(false);
    notify(`Switched workspace to ${prof.label}!`, 'success');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <HeaderBar
        store={posData.store}
        shift={posData.shift}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'pos') setPosMobilePane('catalog');
        }}
        alertCount={alertCount}
        pendingUdhaarCount={pendingUdhaarCount}
        heldBillsCount={posData.heldBills.length}
        hideProfit={posData.hideProfit}
        onToggleProfitPrivacy={() =>
          commitPosData((prev) => ({ ...prev, hideProfit: !prev.hideProfit }))
        }
        currency={posData.currency}
        onChangeCurrency={(currency: CurrencyCode) =>
          commitPosData((prev) => ({ ...prev, currency }))
        }
        theme={appTheme}
        onToggleTheme={toggleAppTheme}
        onOpenHeldBills={() => setHeldBillsModalOpen(true)}
        onOpenCalculator={() => setCalcModalOpen(true)}
        onOpenShift={() => setShiftModalOpen(true)}
        onOpenBackup={() => setBackupModalOpen(true)}
        onOpenStoreSettings={() => {
          setFirstTimeStoreSetup(false);
          setStoreModalOpen(true);
        }}
        onOpenBusinessSwitcher={() => {
          setFirstTimeStoreSetup(false);
          setBusinessSwitcherOpen(true);
        }}
        onLockPos={() => {
          void handleSignOutPos();
        }}
        syncStatus={syncStatus}
        pendingChangesCount={pendingChangesCount}
        realtimeConnected={realtimeConnected}
        syncSessionExpired={syncSessionExpired}
        onSyncNow={() => {
          void handleBackupNow();
        }}
        activeCompanyName={companyBooks.length > 1 ? activeCompanyBook?.name : undefined}
        activeStaffLabel={activeStaffMember ? `${activeStaffMember.name} (${activeStaffMember.role})` : undefined}
        mobileMenuOpen={mobileMenuOpen}
        onChangeMobileMenuOpen={setMobileMenuOpen}
        onCheckUpdate={() => {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            notify('Connect to the internet to check for new releases.', 'warning');
            return;
          }
          notify('Checking for new release...', 'info');
          void checkUpdateDetailed().then((res) => {
            if (res.update) {
              setRequiredUpdate(res.update);
            } else if (res.error) {
              notify(res.error, 'error');
            } else {
              notify(
                `You are on the latest version (v${res.latestVersion || '1.0.12'})!`,
                'success'
              );
            }
          });
        }}
      >
      <OfflineIndicator
        isOnline={isOnline}
        syncStatus={syncStatus}
        pendingChangesCount={pendingChangesCount}
        onSyncNow={() => {
          void handleBackupNow();
        }}
      />
      {licenseStatus && licenseStatus.status === 'trial' && (
        <div className="mx-3 mt-2 mb-1 flex items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/40 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
          <span>
            Free Trial: <strong>{licenseStatus.daysRemaining}</strong> day{licenseStatus.daysRemaining === 1 ? '' : 's'} remaining
          </span>
          <button
            type="button"
            onClick={() => setShowActivationModal(true)}
            className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 text-[11px] font-semibold transition"
          >
            Activate Key
          </button>
        </div>
      )}
      {showActivationModal && licenseStatus && (
        <LicenseActivationOverlay
          licenseStatus={licenseStatus}
          forceLock={false}
          businessName={posData.store?.name}
          onClose={() => setShowActivationModal(false)}
          onActivated={(next) => {
            setLicenseStatus(next);
            setShowActivationModal(false);
            notify('License activated! Thank you for using Drop Business Solution.', 'success');
          }}
        />
      )}
      {appUpdateReady && (
        <div className="bg-emerald-900 text-white px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold border-b border-emerald-700">
          <span>
            New app update installed — your store data is 100% safe and untouched.
          </span>
          <button
            type="button"
            onClick={() => {
              const uid = activeUidRef.current;
              if (uid) {
                writeUserLocalCache(uid, posDataRef.current);
                if (hasMeaningfulWorkingDraft(workingDraftRef.current)) {
                  writeWorkingDraft(uid, { ...workingDraftRef.current, parkedByBack: false });
                }
              }
              window.location.reload();
            }}
            className="px-3 py-1 rounded-lg bg-white text-emerald-950 font-extrabold hover:bg-emerald-50 transition cursor-pointer"
          >
            Reload App Code Safely
          </button>
        </div>
      )}

      <main className="w-full max-w-[2400px] mx-auto px-2.5 sm:px-4 lg:px-5 2xl:px-8 pt-3 pb-24 lg:pb-6">
        {activeTab === 'pos' && (
          !canRoleAccessFeature(activeRole, 'pos') ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                POS Billing Restricted for {activeRole}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switch active staff role to Admin or Salesman in Store Settings → Companies &amp; Staff.
              </p>
            </div>
          ) : (
            <PosTerminal
              medicines={posData.medicines}
              categories={posData.categories}
              onAddCustomCategory={handleAddCustomCategory}
              cart={cart}
              totals={cartTotals}
              currency={posData.currency}
              hideProfit={posData.hideProfit}
              editingInvoiceId={editingSaleSnapshot?.id || null}
              customerNames={customerNames}
              groupedAccounts={groupedAccounts}
              customerName={customerName}
              onChangeCustomerName={setCustomerName}
              customerPhone={customerPhone}
              onChangeCustomerPhone={setCustomerPhone}
              doctorName={doctorName}
              onChangeDoctorName={setDoctorName}
              billDateInput={billDateInput}
              onChangeBillDateInput={setBillDateInput}
              onResetBillDateToNow={() => setBillDateInput(toLocalDateTimeInput(new Date()))}
              linkedKhataKey={linkedKhataKey}
              onClearLinkedKhata={() => setLinkedKhataKey(null)}
              overallDiscValue={overallDiscValue}
              onChangeOverallDiscValue={setOverallDiscValue}
              overallDiscType={overallDiscType}
              onChangeOverallDiscType={setOverallDiscType}
              serviceFee={serviceFee}
              onChangeServiceFee={setServiceFee}
              serviceFeeNote={serviceFeeNote}
              onChangeServiceFeeNote={setServiceFeeNote}
              deliveryFee={deliveryFee}
              onChangeDeliveryFee={setDeliveryFee}
              gstRate={gstRate}
              onChangeGstRate={setGstRate}
              roundOffMode={roundOffMode}
              onChangeRoundOffMode={setRoundOffMode}
              paymentMethod={paymentMethod}
              onChangePaymentMethod={handleChangePaymentMethod}
              cashTendered={cashTendered}
              onChangeCashTendered={setCashTendered}
              onAddToCart={handleAddToCart}
              onAddToCartWithUnit={handleAddToCartWithUnit}
              onSwitchCartItemUnit={handleSwitchCartItemUnit}
              onScanBarcodeSell={handleBarcodeSell}
              onOpenBarcodeScanner={() => {
                primeAudioContext();
                setLastScannedBanner(null);
                setBarcodeScannerMode('pos');
              }}
              scannerModalOpen={Boolean(barcodeScannerMode)}
              onUpdateCartQty={handleUpdateCartQty}
              onUpdateCartDisc={handleUpdateCartDisc}
              onRemoveFromCart={handleRemoveFromCart}
              onClearCart={() => {
                if (editingSaleSnapshot) {
                  handleCancelEditSale();
                } else {
                  const uid = activeUidRef.current;
                  writeWorkingDraft(uid, null);
                  if (posData.heldBills.some((h) => h.id === AUTO_HOLD_BILL_ID)) {
                    queueExplicitDeletes('heldBills', [AUTO_HOLD_BILL_ID]);
                    commitPosData((prev) => ({
                      ...prev,
                      heldBills: removeAutoHeldBill(prev.heldBills),
                    }));
                  }
                  setCart([]);
                  setCustomerName('');
                  setCustomerPhone('');
                  setDoctorName('');
                  setOverallDiscValue(0);
                  setServiceFee(0);
                  setServiceFeeNote(businessProfile.labels.serviceFeeDefaultNote);
                  setDeliveryFee(0);
                  setPaymentMethod('Cash');
                  setSelectedBankAccountId('');
                  setCashTendered('');
                  setEwayBillNo('');
                  setVehicleNo('');
                  setRouteArea('');
                  setSalesmanName('');
                }
              }}
              onHoldBill={handleHoldBill}
              heldBills={posData.heldBills}
              onResumeHeldBill={handleResumeHeldBill}
              onCompleteSale={handleCompleteSale}
              onCancelEditSale={handleCancelEditSale}
              mobilePane={posMobilePane}
              onChangeMobilePane={setPosMobilePane}
              qtyModalOpen={qtyModalOpen}
              onQtyModalOpenChange={setQtyModalOpen}
              sortResetSeq={medicineSortResetSeq}
              invoiceType={invoiceType}
              onChangeInvoiceType={setInvoiceType}
              ewayBillNo={ewayBillNo}
              onChangeEwayBillNo={setEwayBillNo}
              vehicleNo={vehicleNo}
              onChangeVehicleNo={setVehicleNo}
              taxSlabs={vyaparSettings.taxSlabs}
              paymentQrValue={vyaparSettings.paymentQrValue}
              paymentQrImageUrl={vyaparSettings.paymentQrImageUrl}
              paymentQrLabel={vyaparSettings.paymentQrLabel}
              businessType={businessType}
              b2bB2cMode={vyaparSettings.b2bB2cMode}
              priceTier={priceTier}
              onChangePriceTier={handleChangePriceTier}
              routeArea={routeArea}
              onChangeRouteArea={setRouteArea}
              salesmanName={salesmanName}
              onChangeSalesmanName={setSalesmanName}
              onAddToCartBulk={handleAddToCartBulk}
              onUpdateCartBonusQty={handleUpdateCartBonusQty}
              sales={posData.sales}
              billingDocs={posData.billingDocs || []}
              khataPayments={posData.khataPayments}
              bankAccounts={posData.bankAccounts || []}
              selectedBankAccountId={selectedBankAccountId}
              onChangeSelectedBankAccountId={setSelectedBankAccountId}
              canViewSales={canRoleAccessFeature(activeRole, 'sales_dashboard')}
              onJumpToSales={(targetSubTab = 'invoices') => {
                setVyaparSubTabRequest({
                  tab: targetSubTab,
                  ...(targetSubTab === 'accounting' ? { accountingSubTab: 'banks' as const } : {}),
                  seq: Date.now(),
                });
                setActiveTab('sales');
              }}
              onQuickOpenDailyReportPdf={() =>
                setActivePrintDoc(
                  buildSalesReportPrintDoc(
                    posData.sales,
                    posData.khataPayments,
                    'daily',
                    posData.store,
                    posData.hideProfit,
                    posData.currency,
                    new Date(),
                    posData.billingDocs || []
                  )
                )
              }
              onOpenSaleReturn={(sale) =>
                setSaleReturnModalState({ open: true, sale: sale || null })
              }
            />
          )
        )}

        {activeTab === 'inventory' && (
          !canRoleAccessFeature(activeRole, 'inventory') ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Inventory Restricted for {activeRole}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switch active staff role to Admin or Stock Manager in Store Settings → Companies &amp; Staff.
              </p>
            </div>
          ) : (
            <Suspense fallback={<LazyViewFallback label="Loading Inventory..." />}>
              <InventoryView
                medicines={posData.medicines}
                categories={posData.categories}
                onAddCustomCategory={handleAddCustomCategory}
                currency={posData.currency}
                hideProfit={posData.hideProfit}
                businessType={businessType}
                highlightedMedId={highlightedMedId}
                sortResetSeq={medicineSortResetSeq}
                onAddMedicine={() => {
                  setEditingMedicine(null);
                  setMedicineInitialBarcode(null);
                  setScannedBarcodeForModal(null);
                  setMedicineModalOpen(true);
                }}
                onScanBarcode={() => {
                  primeAudioContext();
                  setLastScannedBanner(null);
                  setBarcodeScannerMode('inventory');
                }}
                onScanBarcodeValue={(code) => handleInventoryBarcodeScan(code, { playSound: true })}
                onEditMedicine={(med) => {
                  setEditingMedicine(med);
                  setMedicineInitialBarcode(null);
                  setScannedBarcodeForModal(null);
                  setMedicineModalOpen(true);
                }}
                onRestockMedicine={(med) => {
                  setCalcInjectedCost(null);
                  setCalcInjectedRetail(null);
                  setRestockingMedicine(med);
                }}
                onDeleteMedicine={handleDeleteMedicine}
                onAdjustStock={handleAdjustStock}
                onOpenAllInventoryPdf={() =>
                  setActivePrintDoc(
                    buildInventoryAllPrintDoc(
                      posData.medicines,
                      posData.store,
                      posData.hideProfit,
                      posData.currency
                    )
                  )
                }
                onOpenAlertsPdf={() =>
                  setActivePrintDoc(
                    buildInventoryAlertsPrintDoc(
                      posData.medicines,
                      'all',
                      posData.store,
                      posData.currency
                    )
                  )
                }
                onOpenStockAdjustment={() => setStockAdjModalState({ open: true, tab: 'adjustment' })}
                onOpenBulkCsv={() => setStockAdjModalState({ open: true, tab: 'csv' })}
                onOpenBarcodeLabels={() => setBarcodeLabelsOpen(true)}
              />
            </Suspense>
          )
        )}

        {activeTab === 'sales' && (
          <Suspense fallback={<LazyViewFallback label="Loading Business Suite..." />}>
            <VyaparBusinessSuite
              state={posData}
              currency={posData.currency}
              hideProfit={posData.hideProfit}
              activeRole={activeRole}
              requestedSubTab={vyaparSubTabRequest}
              khataAccounts={groupedAccounts}
              khataPayments={posData.khataPayments}
              medicines={posData.medicines}
              billingDocs={posData.billingDocs || []}
              purchaseDocs={posData.purchaseDocs || []}
              accountingEntries={posData.accountingEntries || []}
              bankAccounts={posData.bankAccounts || []}
              bankTransactions={posData.bankTransactions || []}
              cheques={posData.cheques || []}
              loans={posData.loans || []}
              onlineOrders={posData.onlineOrders || []}
              vyaparSettings={vyaparSettings}
              onViewReceipt={(sale) =>
                setActivePrintDoc(
                  buildSalePrintDoc(sale, posData.store, posData.sales, posData.currency, vyaparSettings)
                )
              }
              onEditBill={handleLoadSaleForEdit}
              onEditDiscount={(sale) => setEditDiscountSale(sale)}
              onReturnSale={(sale) => setSaleReturnModalState({ open: true, sale })}
              onOpenSaleReturn={(sale) =>
                setSaleReturnModalState({ open: true, sale: sale || null })
              }
              onVoidSale={handleVoidSale}
              onUnvoidSale={handleUnvoidSale}
              onOpenReportPdf={(period: SalesPeriod) =>
                setActivePrintDoc(
                  buildSalesReportPrintDoc(
                    posData.sales,
                    posData.khataPayments,
                    period,
                    posData.store,
                    posData.hideProfit,
                    posData.currency,
                    new Date(),
                    posData.billingDocs || []
                  )
                )
              }
              onCreateBillingDoc={handleCreateBillingDoc}
              onConvertBillingDocToSale={handleConvertBillingDocToSale}
              onDeleteBillingDoc={handleDeleteBillingDoc}
              onPrintBillingDoc={handlePrintBillingDoc}
              onCreatePurchaseDoc={handleCreatePurchaseDoc}
              onConvertPoToBill={handleConvertPoToBill}
              onRecordPaymentOut={handleRecordPaymentOut}
              onDeletePurchaseDoc={handleDeletePurchaseDoc}
              onPrintPurchaseDoc={handlePrintPurchaseDoc}
              onAddAccountingEntry={handleAddAccountingEntry}
              onDeleteAccountingEntry={handleDeleteAccountingEntry}
              onAddBankAccount={handleAddBankAccount}
              onUpdateBankAccount={handleUpdateBankAccount}
              onDeleteBankAccount={handleDeleteBankAccount}
              onSetDefaultBankAccount={handleSetDefaultBankAccount}
              onBankTransferOrTx={handleBankTransferOrTx}
              onUpdateBankTransaction={handleUpdateBankTransaction}
              onDeleteBankTransaction={handleDeleteBankTransaction}
              onAddCheque={handleAddCheque}
              onUpdateChequeStatus={handleUpdateChequeStatus}
              onDeleteCheque={handleDeleteCheque}
              onAddLoan={handleAddLoan}
              onPayLoanEmi={handlePayLoanEmi}
              onDeleteLoan={handleDeleteLoan}
              onPrintReport={(report: VyaparReportTable) =>
                setActivePrintDoc(
                  buildVyaparReportPrintDoc(report, posData.store, posData.currency)
                )
              }
              onCreateOnlineOrder={handleCreateOnlineOrder}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onConvertOrderToSale={handleConvertOrderToSale}
              onDeleteOnlineOrder={handleDeleteOnlineOrder}
              onNotify={notify}
            />
          </Suspense>
        )}

        {activeTab === 'udhaar' && (
          !canRoleAccessFeature(activeRole, 'udhaar') ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                Udhaar Ledger Restricted for {activeRole}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switch active staff role to Admin, Salesman, or Accountant in Store Settings → Companies &amp; Staff.
              </p>
            </div>
          ) : (
            <Suspense fallback={<LazyViewFallback label="Loading Khata Ledger..." />}>
              <UdhaarLedgerView
                sales={posData.sales}
                khataPayments={posData.khataPayments}
                khataParties={posData.khataParties || []}
                khataEntries={posData.khataEntries || []}
                cashbookEntries={posData.cashbookEntries || []}
                store={posData.store}
                vyaparSettings={vyaparSettings}
                currency={posData.currency}
                recentActivityMap={khataActivityMap}
                highlightedKhataKey={highlightedKhataKey}
                sortResetSeq={khataSortResetSeq}
                posCart={cart}
                posCartGrandTotal={cartTotals.grandTotal}
                onAddPosBillToCustomer={(acc: GroupedKhataAccount) =>
                  setKhataQuickBillState({
                    accountKey: acc.key,
                    initialMode: 'new',
                    autoImportPosCart: true,
                  })
                }
                onReceivePayment={(acc: GroupedKhataAccount) => setUdhaarPayAccountKey(acc.key)}
                onAddMedicineForCustomer={(name, phone) => {
                  setCustomerName(name);
                  setCustomerPhone(phone);
                  setPaymentMethod('Udhaar');
                  setLinkedKhataKey(name.toLowerCase());
                  setActiveTab('pos');
                  setPosMobilePane('catalog');
                  notify(`Linked POS bill to ${name}'s Udhaar account.`, 'info');
                }}
                onAddKhataBill={(acc: GroupedKhataAccount) =>
                  setKhataQuickBillState({
                    accountKey: acc.key,
                    initialMode: 'new',
                    autoImportPosCart: false,
                  })
                }
                onOpenStatement={(acc: GroupedKhataAccount) => setStatementAccountKey(acc.key)}
                onDeleteAccount={handleDeleteKhataAccount}
                onRenameCustomer={(oldKey, newName, newPhone) => {
                  commitPosData((prev) => {
                    const updated = renameKhataCustomerInState({
                      sales: prev.sales,
                      khataPayments: prev.khataPayments,
                      khataParties: prev.khataParties || [],
                      khataEntries: prev.khataEntries || [],
                      oldKey,
                      newName,
                      newPhone,
                    });
                    return {
                      ...prev,
                      sales: updated.sales,
                      khataPayments: updated.khataPayments,
                      khataParties: updated.khataParties,
                      khataEntries: updated.khataEntries,
                    };
                  });
                  bumpKhataActivity(newName.trim().toLowerCase(), oldKey);
                  notify(`Updated Khata customer name to "${newName}".`, 'success');
                }}
                onAddParty={(partyType) =>
                  setAddPartyState({ open: true, initialType: partyType, editingAccount: null })
                }
                onAddStock={() => setQuickAddStockOpen(true)}
                onEditParty={(acc) =>
                  setAddPartyState({ open: true, initialType: acc.partyType, editingAccount: acc })
                }
                onQuickEntry={(acc, entryType) =>
                  setKhataEntryState({
                    open: true,
                    accountKey: acc.key,
                    initialType: entryType,
                    editingEntry: null,
                  })
                }
                onAddCashbookEntry={(entryType) =>
                  setCashbookModalState({ open: true, initialType: entryType, editingEntry: null })
                }
                onEditCashbookEntry={(entry) =>
                  setCashbookModalState({ open: true, initialType: entry.entryType, editingEntry: entry })
                }
                onPrintCashbook={handlePrintCashbook}
                onNotify={notify}
                section={khataSection}
                onChangeSection={setKhataSection}
                bulkRemindersOpen={khataBulkRemindersOpen}
                onBulkRemindersOpenChange={setKhataBulkRemindersOpen}
              />
            </Suspense>
          )
        )}

        {activeTab === 'alerts' && (
          <Suspense fallback={<LazyViewFallback label="Loading Alerts..." />}>
            <AlertsView
              medicines={posData.medicines}
              businessType={businessType}
              groupedAccounts={groupedAccounts}
              currency={posData.currency}
              onManageMedicine={(med) => {
                setEditingMedicine(med);
                setMedicineModalOpen(true);
              }}
              onOpenKhataAccount={(acc) => {
                setActiveTab('udhaar');
                setStatementAccountKey(acc.key);
              }}
              onOpenAlertPdf={(filterType) =>
                setActivePrintDoc(
                  buildInventoryAlertsPrintDoc(
                    posData.medicines,
                    filterType,
                    posData.store,
                    posData.currency
                  )
                )
              }
            />
          </Suspense>
        )}
        <footer className="mt-5 pt-4 pb-2 border-t border-slate-200/80 dark:border-slate-800 text-center text-[11px] font-bold text-slate-400 dark:text-slate-500 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>
            {APP_BRANDING.appName} &bull; Developer: {APP_BRANDING.developerName} &bull; {APP_BRANDING.contactNumber}
          </span>
          <span aria-hidden="true">&bull;</span>
          <a
            href={getLegalPath('privacy')}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              openLegalDoc('privacy');
            }}
            className="text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline underline-offset-2"
          >
            Privacy Policy
          </a>
          <span aria-hidden="true">&bull;</span>
          <a
            href={getLegalPath('terms')}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              openLegalDoc('terms');
            }}
            className="text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline underline-offset-2"
          >
            Terms of Service
          </a>
        </footer>
      </main>
      </HeaderBar>

      {/* Modals */}
      {medicineModalOpen && (
        <Suspense fallback={null}>
          <MedicineModal
            open={medicineModalOpen}
            editingMedicine={editingMedicine}
            categories={posData.categories}
            existingMedicines={posData.medicines}
            businessType={businessType}
            initialBarcode={medicineInitialBarcode}
            scannedBarcode={scannedBarcodeForModal}
            injectedCalcCost={calcInjectedCost}
            injectedCalcRetail={calcInjectedRetail}
            onOpenCalculator={() => setCalcModalOpen(true)}
            onOpenBarcodeScanner={() => {
              setLastScannedBanner(null);
              setBarcodeScannerMode('medicine_field');
            }}
            onOpenRestock={(med) => {
              setMedicineModalOpen(false);
              setEditingMedicine(null);
              setCalcInjectedCost(null);
              setCalcInjectedRetail(null);
              setRestockingMedicine(med);
            }}
            onClose={() => {
              setMedicineModalOpen(false);
              setEditingMedicine(null);
              setMedicineInitialBarcode(null);
              setScannedBarcodeForModal(null);
              setCalcInjectedCost(null);
              setCalcInjectedRetail(null);
            }}
            onSave={handleSaveMedicine}
          />
        </Suspense>
      )}

      <RestockModal
        open={Boolean(restockingMedicine)}
        medicine={restockingMedicine}
        currency={posData.currency}
        hideProfit={posData.hideProfit}
        businessType={businessType}
        injectedCalcCost={calcInjectedCost}
        injectedCalcRetail={calcInjectedRetail}
        onOpenCalculator={() => setCalcModalOpen(true)}
        onSwitchToEdit={(med) => {
          setRestockingMedicine(null);
          setEditingMedicine(med);
          setMedicineInitialBarcode(null);
          setScannedBarcodeForModal(null);
          setMedicineModalOpen(true);
        }}
        onClose={() => {
          setRestockingMedicine(null);
          setCalcInjectedCost(null);
          setCalcInjectedRetail(null);
        }}
        onConfirmRestock={handleConfirmRestock}
      />

      <BatchSelectModal
        open={Boolean(batchSelectPrompt)}
        barcode={batchSelectPrompt?.barcode || ''}
        batches={batchSelectPrompt?.batches || []}
        currency={posData.currency}
        onSelectBatch={(med) => {
          handleAddToCart(med);
          setLastScannedBanner(`Added: ${med.name} (${formatMoney(med.price, posData.currency)})`);
          notify(
            `Added ${med.name} (${med.batch || businessProfile.labels.batchField}) to bill`,
            'success'
          );
          setBatchSelectPrompt(null);
        }}
        onClose={() => setBatchSelectPrompt(null)}
      />

      {activePrintDoc && (
        <Suspense fallback={null}>
          <ReceiptPrintModal
            doc={activePrintDoc}
            storeName={posData.store.name || APP_BRANDING.shortName}
            vyaparSettings={vyaparSettings}
            getAuthToken={async () => posSessionTokenRef.current}
            onClose={() => setActivePrintDoc(null)}
            onNotify={notify}
          />
        </Suspense>
      )}

      <UdhaarPaymentModal
        account={activeUdhaarAccount}
        currency={posData.currency}
        bankAccounts={posData.bankAccounts || []}
        onClose={() => setUdhaarPayAccountKey(null)}
        onConfirmPayment={handleConfirmUdhaarPayment}
      />

      {activeStatementAccount && (
        <Suspense fallback={null}>
          <KhataStatementModal
            account={activeStatementAccount}
            khataPayments={posData.khataPayments}
            store={posData.store}
            currency={posData.currency}
            vyaparSettings={vyaparSettings}
            posCart={cart}
            posCartGrandTotal={cartTotals.grandTotal}
            onClose={() => setStatementAccountKey(null)}
            onPrintStatement={(acc) => {
              setActivePrintDoc(
                buildKhataStatementPrintDoc(
                  acc,
                  posData.store,
                  posData.currency,
                  posData.khataPayments,
                  vyaparSettings
                )
              );
            }}
            onInspectBill={(sale) => setInspectedKhataBillId(sale.id)}
            onViewBill={(sale) => {
              setActivePrintDoc(
                buildSalePrintDoc(sale, posData.store, posData.sales, posData.currency, vyaparSettings)
              );
            }}
            onEditBill={(sale) => {
              if (!activeStatementAccount) return;
              setKhataQuickBillState({
                accountKey: activeStatementAccount.key,
                initialMode: 'new',
                editingSale: sale,
                autoImportPosCart: false,
              });
            }}
            onSetDueDate={handleQuickSaveKhataDueDate}
            onEditDiscount={(sale) => setEditDiscountSale(sale)}
            onReturnBill={(sale) => setSaleReturnModalState({ open: true, sale })}
            onAddBill={(acc) =>
              setKhataQuickBillState({
                accountKey: acc.key,
                initialMode: 'new',
                autoImportPosCart: false,
              })
            }
            onAddItemsToBill={(acc, sale) =>
              setKhataQuickBillState({
                accountKey: acc.key,
                initialMode: 'append',
                initialTargetSaleId: sale.id,
                autoImportPosCart: false,
              })
            }
            onAddPosBillToKhata={(acc, mode) =>
              setKhataQuickBillState({
                accountKey: acc.key,
                initialMode: mode,
                autoImportPosCart: true,
              })
            }
            onQuickEntry={(acc, entryType) =>
              setKhataEntryState({
                open: true,
                accountKey: acc.key,
                initialType: entryType,
                editingEntry: null,
              })
            }
            onEditManualEntry={(acc, entry) =>
              setKhataEntryState({
                open: true,
                accountKey: acc.key,
                initialType: entry.entryType,
                editingEntry: entry,
              })
            }
            onDeleteManualEntry={handleConfirmDeleteKhataEntry}
            onDeleteBill={handleDeleteKhataBill}
            onDeletePayment={handleDeleteKhataPayment}
            onDeleteAccount={handleDeleteKhataAccount}
            onEditParty={(acc) =>
              setAddPartyState({ open: true, initialType: acc.partyType, editingAccount: acc })
            }
            onNotify={notify}
          />
        </Suspense>
      )}

      <KhataBillDetailModal
        sale={activeInspectedKhataBill}
        account={activeStatementAccount}
        store={posData.store}
        currency={posData.currency}
        onClose={() => setInspectedKhataBillId(null)}
        onEditBill={(sale) => {
          const targetAccKey =
            activeStatementAccount?.key || resolveKhataKeyFromSale(sale);
          setInspectedKhataBillId(null);
          setKhataQuickBillState({
            accountKey: targetAccKey,
            initialMode: 'new',
            editingSale: sale,
            autoImportPosCart: false,
          });
        }}
        onDeleteBill={handleDeleteKhataBill}
        onReturnBill={(sale) => {
          setInspectedKhataBillId(null);
          setSaleReturnModalState({ open: true, sale });
        }}
        onPreviewPrint={(sale) => {
          setActivePrintDoc(
            buildSalePrintDoc(sale, posData.store, posData.sales, posData.currency, vyaparSettings)
          );
        }}
      />

      {Boolean(activeKhataQuickBillAccount) && (
        <Suspense fallback={null}>
          <KhataQuickBillModal
            open={Boolean(activeKhataQuickBillAccount)}
            account={activeKhataQuickBillAccount}
            businessType={businessType}
            medicines={posData.medicines}
            allSales={posData.sales}
            khataPayments={posData.khataPayments}
            bankAccounts={posData.bankAccounts || []}
            currency={posData.currency}
            initialMode={khataQuickBillState?.initialMode || 'new'}
            initialTargetSaleId={khataQuickBillState?.initialTargetSaleId || null}
            editingSale={khataQuickBillState?.editingSale || null}
            posCart={cart}
            posCartGrandTotal={cartTotals.grandTotal}
            autoImportPosCart={Boolean(khataQuickBillState?.autoImportPosCart)}
            onClose={() => setKhataQuickBillState(null)}
            onSaveBill={handleSaveKhataQuickBill}
            onCreateInventoryItem={handleQuickCreateItemFromKhata}
          />
        </Suspense>
      )}

      <AddPartyModal
        open={addPartyState.open}
        initialType={addPartyState.initialType}
        businessType={businessType}
        partyGroups={vyaparSettings.partyGroups}
        editingParty={addPartyState.editingAccount}
        currency={posData.currency}
        onClose={() => setAddPartyState({ open: false, initialType: 'customer', editingAccount: null })}
        onSaveParty={handleSaveKhataParty}
        onDeleteParty={
          addPartyState.editingAccount
            ? () => handleDeleteKhataAccount(addPartyState.editingAccount!)
            : undefined
        }
      />

      <KhataEntryModal
        open={khataEntryState.open}
        party={
          activeKhataEntryAccount
            ? {
                key: activeKhataEntryAccount.key,
                displayName: activeKhataEntryAccount.displayName,
                partyType: activeKhataEntryAccount.partyType,
                pendingBalance: activeKhataEntryAccount.pendingBalance,
                payableBalance: activeKhataEntryAccount.payableBalance,
                unpaidBillsCount: activeKhataEntryAccount.bills.filter(
                  (b) => (Number(b.pendingBalance) || 0) > 0.009
                ).length,
                dueDate: activeKhataEntryAccount.dueDate,
              }
            : null
        }
        initialEntryType={khataEntryState.initialType}
        editingEntry={khataEntryState.editingEntry}
        currency={posData.currency}
        bankAccounts={posData.bankAccounts || []}
        onClose={() =>
          setKhataEntryState({ open: false, accountKey: null, initialType: 'gave', editingEntry: null })
        }
        onSaveEntry={handleSaveKhataEntry}
        onDeleteEntry={handleDeleteKhataEntry}
      />

      <CashbookEntryModal
        open={cashbookModalState.open}
        initialType={cashbookModalState.initialType}
        editingEntry={cashbookModalState.editingEntry}
        currency={posData.currency}
        onClose={() => setCashbookModalState({ open: false, initialType: 'in', editingEntry: null })}
        onSaveEntry={handleSaveCashbookEntry}
        onDeleteEntry={handleDeleteCashbookEntry}
      />

      <HeldBillsModal
        open={heldBillsModalOpen}
        heldBills={posData.heldBills}
        currency={posData.currency}
        onClose={() => setHeldBillsModalOpen(false)}
        onResumeBill={handleResumeHeldBill}
        onDeleteHeldBill={(id) => {
          if (id === AUTO_HOLD_BILL_ID) {
            const uid = activeUidRef.current;
            writeWorkingDraft(uid, null);
          }
          queueExplicitDeletes('heldBills', [id]);
          commitPosData((prev) => ({
            ...prev,
            heldBills: prev.heldBills.filter((h) => h.id !== id),
          }));
        }}
      />

      {storeModalOpen && (
        <Suspense fallback={null}>
          <StoreSettingsModal
            open={storeModalOpen}
            store={posData.store}
            vyaparSettings={vyaparSettings}
            businessDatasets={posData.businessDatasets}
            staffMembers={posData.staffMembers || []}
            activeStaffId={vyaparSettings.activeStaffId || ''}
            companyBooks={companyBooks}
            activeCompanyId={activeCompanyId}
            linkedEmail={offlineSessionMeta?.email || rememberedAccount?.email || null}
            linkedUsername={
              resolveValidUsernameCandidate(
                rememberedAccount?.username,
                offlineSessionMeta?.name
              ) || null
            }
            hasPasswordCredentials={serverHasPasswordCredentials}
            isFirstTimeSetup={firstTimeStoreSetup}
            onOpenRestoreBackup={() => setBackupModalOpen(true)}
            onClose={() => {
              setStoreModalOpen(false);
              setFirstTimeStoreSetup(false);
            }}
            onSaveStore={handleSaveStoreSettings}
            onSaveVyaparSettings={handleSaveVyaparSettings}
            onSaveStaffMembers={handleSaveStaffMembers}
            onSwitchCompanyBook={handleSwitchCompanyBook}
            onCreateCompanyBook={handleCreateCompanyBook}
            onUpdateCredentials={handleUpdateAccountCredentials}
            onOpenBusinessCard={handleOpenBusinessCard}
            onNotify={notify}
          />
        </Suspense>
      )}

      <BusinessModelModal
        open={businessSwitcherOpen}
        currentType={businessType}
        isFirstTimeSetup={firstTimeStoreSetup}
        onSelectBusiness={handleSwitchBusinessModel}
        onOpenFullStoreSettings={() => setStoreModalOpen(true)}
        onClose={() => {
          setBusinessSwitcherOpen(false);
          setFirstTimeStoreSetup(false);
        }}
      />

      {stockAdjModalState.open && (
        <StockAdjustmentCsvModal
          open={stockAdjModalState.open}
          initialTab={stockAdjModalState.tab}
          storeName={posData.store.name}
          medicines={posData.medicines}
          stockAdjustments={posData.stockAdjustments || []}
          currency={posData.currency}
          onClose={() => setStockAdjModalState((s) => ({ ...s, open: false }))}
          onApplyStockAdjustment={handleApplyStockAdjustment}
          onImportMedicines={handleImportMedicines}
          onNotify={notify}
        />
      )}

      {quickAddStockOpen && (
        <QuickAddStockModal
          open={quickAddStockOpen}
          businessType={businessType}
          medicines={posData.medicines}
          currency={posData.currency}
          hideProfit={posData.hideProfit}
          onSelectRestock={(med) => {
            setQuickAddStockOpen(false);
            setCalcInjectedCost(null);
            setCalcInjectedRetail(null);
            setRestockingMedicine(med);
          }}
          onAddNewMedicine={() => {
            setQuickAddStockOpen(false);
            setEditingMedicine(null);
            setMedicineInitialBarcode(null);
            setScannedBarcodeForModal(null);
            setMedicineModalOpen(true);
          }}
          onScanBarcode={() => {
            setQuickAddStockOpen(false);
            setLastScannedBanner(null);
            setBarcodeScannerMode('inventory');
          }}
          onClose={() => setQuickAddStockOpen(false)}
        />
      )}

      {barcodeLabelsOpen && (
        <BarcodeLabelsModal
          open={barcodeLabelsOpen}
          medicines={posData.medicines}
          store={posData.store}
          currency={posData.currency}
          onClose={() => setBarcodeLabelsOpen(false)}
        />
      )}

      <ShiftModal
        open={shiftModalOpen}
        shift={posData.shift}
        stats={shiftStats}
        shiftHistory={posData.shiftHistory}
        hideProfit={posData.hideProfit}
        currency={posData.currency}
        businessType={businessType}
        onClose={() => setShiftModalOpen(false)}
        onUpdateCurrentShift={handleUpdateCurrentShift}
        onSwitchShift={handleSwitchShift}
        onPrintZReport={() =>
          setActivePrintDoc(
            buildShiftZReportPrintDoc(
              posData.shift,
              shiftStats,
              posData.store,
              posData.hideProfit,
              posData.currency
            )
          )
        }
      />

      <CalculatorModal
        open={calcModalOpen}
        onClose={() => setCalcModalOpen(false)}
        onUseAsCashPaid={(val) => {
          setActiveTab('pos');
          setPaymentMethod('Cash');
          setCashTendered(String(val));
          notify(`Cash Tendered set to ${formatMoney(val, posData.currency)}`, 'info');
        }}
        onUseAsCost={
          medicineModalOpen || Boolean(restockingMedicine)
            ? (val) => {
                setCalcInjectedCost(val);
                notify(
                  `${businessProfile.labels.itemSingular} Cost set to ${formatMoney(val, posData.currency)}`,
                  'info'
                );
              }
            : undefined
        }
        onUseAsRetail={
          medicineModalOpen || Boolean(restockingMedicine)
            ? (val) => {
                setCalcInjectedRetail(val);
                notify(
                  `${businessProfile.labels.itemSingular} Retail set to ${formatMoney(val, posData.currency)}`,
                  'info'
                );
              }
            : undefined
        }
        onNotify={notify}
      />

      <BackupRestoreModal
        open={backupModalOpen}
        data={posData}
        accountCredentials={buildCurrentAccountCredentials()}
        accountLabel={
          offlineSessionMeta?.name
            ? `@${offlineSessionMeta.name}${offlineSessionMeta.email ? ` (${offlineSessionMeta.email})` : ''}`
            : rememberedAccount?.username
            ? `@${rememberedAccount.username}`
            : null
        }
        lastBackupAt={lastBackupAt}
        autoSync={true}
        syncStatus={syncStatus}
        pendingChangesCount={pendingChangesCount}
        realtimeConnected={realtimeConnected}
        driveLastSyncAt={driveLastSyncAt}
        driveSyncing={driveSyncing}
        drivePendingBackup={drivePendingBackup}
        driveNeedsReconnect={driveNeedsReconnect}
        driveSyncError={driveSyncError}
        onDriveSyncComplete={(ts) => {
          recordDriveSyncedAt(activeUidRef.current, ts);
        }}
        onDriveSessionReady={() => {
          setDriveNeedsReconnect(false);
          setDriveSyncError('');
          if (drivePendingBackupRef.current || pendingSyncRef.current) {
            void pushAutoBackupToGoogleDrive(posDataRef.current);
          }
        }}
        onBackupNow={handleBackupNow}
        onSignOutAccount={handleSignOutPos}
        onRefreshAppCode={handleRefreshAppCode}
        onClose={() => setBackupModalOpen(false)}
        onToggleAutoSync={() => {
          // Auto-save is permanently locked ON
          setAutoSync(true);
          autoSyncRef.current = true;
          driveAutoBackupRef.current = true;
          try {
            localStorage.setItem(OFFLINE_STORAGE_KEYS.autoSync, 'true');
            localStorage.setItem(DRIVE_AUTO_BACKUP_LOCKED_KEY, 'true');
          } catch {}
          notify('Automatic backup is locked ON to protect your store data.', 'info');
        }}
        onApplyRestore={async (payload) => {
          if (syncTimerRef.current) {
            window.clearTimeout(syncTimerRef.current);
            syncTimerRef.current = null;
          }
          const uid = activeUidRef.current;
          const normalizedRestore = normalizePosState(payload.data);
          const restored = ensureStoreDetailsPreserved(
            uid,
            normalizedRestore,
            posDataRef.current.store
          );
          resetPosForm();
          setFirstTimeStoreSetup(false);
          pendingDeletesRef.current = createEmptyPendingDeletes();
          writePendingDeletes(uid, createEmptyPendingDeletes());
          dirtyIdsRef.current = {};
          setPosData(restored);
          posDataRef.current = restored;

          writeSavedStoreDetails(uid, restored.store);
          writeUserLocalCache(uid, restored);
          const restoredConfigured = !isStoreDetailsUnconfigured(restored.store);

          if (uid && restoredConfigured) {
            writeStoreConfiguredFlag(uid, true);
            syncRememberedAccountInfo({
              uid,
              email: offlineSessionMeta?.email || payload.accountCredentials?.email || '',
              username:
                resolveValidUsernameCandidate(
                  rememberedAccount?.uid === uid ? rememberedAccount?.username : undefined,
                  offlineSessionMeta?.uid === uid ? offlineSessionMeta?.name : undefined,
                  payload.accountCredentials?.username
                ) || undefined,
              storeName: restored.store.name,
              hasPassword: true,
            });
          }

          markBackupCompleteForUid(uid);
          if (navigator.onLine) {
            void syncStoreToServer(restored, restoredConfigured, undefined, { forceReset: true });
            if (hasActiveGoogleDriveSession() || getSavedOrCurrentGoogleDriveAccount()) {
              setDrivePendingFlag(uid, true);
              void pushAutoBackupToGoogleDrive(restored);
            }
          }
          notify('Backup restored cleanly to your store!', 'success');
        }}
        onClearAllData={handleClearAllStoreData}
        onMarkBackedUp={() => {
          const ts = new Date().toISOString();
          setLastBackupAt(ts);
          const uid = activeUidRef.current;
          if (uid) {
            try {
              localStorage.setItem(getUserStorageKeys(uid).lastBackup, ts);
            } catch {}
          }
        }}
        onNotify={notify}
      />

      <EditDiscountModal
        sale={editDiscountSale}
        currency={posData.currency}
        businessType={businessType}
        onClose={() => setEditDiscountSale(null)}
        onSaveDiscount={handleSaveBillDiscount}
      />

      {saleReturnModalState.open && (
        <Suspense fallback={null}>
          <SaleReturnModal
            open={saleReturnModalState.open}
            initialSale={saleReturnModalState.sale}
            initialMode={saleReturnModalState.mode || 'invoice'}
            sales={posData.sales}
            medicines={posData.medicines}
            businessType={businessType}
            khataParties={posData.khataParties || []}
            billingDocs={posData.billingDocs || []}
            bankAccounts={posData.bankAccounts || []}
            currency={posData.currency}
            onClose={() => setSaleReturnModalState({ open: false, sale: null })}
            onConfirmReturn={handleConfirmSaleReturn}
            onConfirmDirectReturn={handleConfirmDirectSaleReturn}
          />
        </Suspense>
      )}

      <ConfirmModal
        open={Boolean(confirmDialog?.open)}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmLabel={confirmDialog?.confirmLabel}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />

      <ReconnectSyncModal
        isOpen={reconnectSyncModalOpen}
        defaultIdentifier={
          offlineSessionMeta?.name ||
          rememberedAccount?.username ||
          offlineSessionMeta?.email ||
          rememberedAccount?.email ||
          ''
        }
        pendingChangesCount={pendingChangesCount}
        isGoogleAccount={false}
        hasPasswordCredentials={true}
        onReconnectWithPassword={handleReconnectSyncWithPassword}
        onOpenBackupModal={() => setBackupModalOpen(true)}
        onClose={() => setReconnectSyncModalOpen(false)}
      />

      <SetupLoginCredentialsModal
        open={setupCredentialsModalOpen}
        defaultUsername={setupCredentialsDefaultUsername || offlineSessionMeta?.name || ''}
        linkedEmail={setupCredentialsLinkedEmail || offlineSessionMeta?.email || ''}
        onSave={handleUpdateAccountCredentials}
        onClose={() => setSetupCredentialsModalOpen(false)}
      />

      {barcodeScannerMode && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            open={Boolean(barcodeScannerMode)}
            title={
              barcodeScannerMode === 'pos'
                ? 'POS Barcode Scanner (Sell)'
                : barcodeScannerMode === 'inventory'
                ? 'Scan Barcode to Add / Find Medicine'
                : 'Scan Medicine Box Barcode'
            }
            subtitle={
              barcodeScannerMode === 'pos'
                ? 'Point mobile camera at box barcode or tap Mobile Camera Photo. Multi-Scan stays open for fast billing.'
                : barcodeScannerMode === 'inventory'
                ? 'Use mobile camera or USB scanner: new barcodes open Add Medicine pre-filled; existing items open for edit.'
                : 'Point mobile camera at the medicine box barcode or snap a photo to link it.'
            }
            allowContinuous={barcodeScannerMode === 'pos'}
            soundMode={
              barcodeScannerMode === 'inventory' || barcodeScannerMode === 'medicine_field'
                ? 'ring'
                : 'beep'
            }
            lastScanLabel={barcodeScannerMode === 'pos' ? lastScannedBanner : null}
            onDetected={(code) => {
              if (barcodeScannerMode === 'pos') {
                handleBarcodeSell(code);
              } else if (barcodeScannerMode === 'inventory') {
                handleInventoryBarcodeScan(code, { playSound: false });
              } else if (barcodeScannerMode === 'medicine_field') {
                const clean = normalizeBarcodeValue(code);
                if (clean) {
                  setScannedBarcodeForModal({ code: clean, seq: Date.now() });
                }
                setBarcodeScannerMode(null);
              }
            }}
            onClose={() => setBarcodeScannerMode(null)}
          />
        </Suspense>
      )}

      {/* Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed top-16 right-3 sm:right-5 z-50 flex flex-col gap-2 max-w-[calc(100vw-24px)] sm:max-w-xs w-full pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl px-3.5 py-2.5 shadow-lg border text-xs font-bold flex items-center gap-2 ${
              t.type === 'success'
                ? 'bg-emerald-900 dark:bg-emerald-950 text-white dark:text-emerald-100 border-emerald-700 dark:border-emerald-700/80'
                : t.type === 'error'
                ? 'bg-rose-900 dark:bg-rose-950 text-white dark:text-rose-100 border-rose-700 dark:border-rose-700/80'
                : t.type === 'warning'
                ? 'bg-amber-100 dark:bg-amber-950 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700/80'
                : 'bg-slate-900 dark:bg-slate-800 text-white dark:text-slate-100 border-slate-700 dark:border-slate-600'
            }`}
          >
            {t.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300 dark:text-emerald-400" />
            ) : t.type === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0 text-rose-300 dark:text-rose-400" />
            ) : (
              <Info className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll back to top"
          title="Back to top"
          className="fixed bottom-20 lg:bottom-5 right-4 z-30 min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-lg border border-emerald-500/40 flex items-center gap-1.5 cursor-pointer transition-all"
        >
          <ArrowUp className="w-4 h-4" />
          <span>Top</span>
        </button>
      )}
    </div>
  );
}
