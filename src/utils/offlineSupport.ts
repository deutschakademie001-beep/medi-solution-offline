import type {
  BusinessType,
  CartItem,
  HeldBill,
  MainTab,
  PaymentMethod,
  RoundOffMode,
  StoreSettings,
} from '../types/pos';
import {
  createEmptyPendingDeletes,
  normalizePendingDeletes,
  type PendingDeletesMap,
} from './syncProtection';
import { getBusinessProfile, resolveServiceFeeNoteForBusiness } from './businessProfiles';
import { doesPhoneMatch } from './credentialValidation';

export const AUTO_HOLD_BILL_ID = 'HOLD-AUTO-DRAFT';

export interface OfflineQueueState {
  pendingSync: boolean;
  pendingCount: number;
  localUpdatedAt: string | null;
  lastBackupAt: string | null;
}

export interface RememberedAccount {
  uid: string;
  email: string;
  username: string;
  phone?: string;
  storeName: string;
  hasPassword?: boolean;
  passwordVerifier?: string;
}

export interface LocalCredentialAccount {
  uid: string;
  email: string;
  emailLower: string;
  username: string;
  usernameLower: string;
  phone?: string;
  passwordVerifier: string;
  storeName?: string;
  updatedAt: string;
}

export interface PosWorkingDraft {
  cart: CartItem[];
  customerName: string;
  customerPhone: string;
  doctorName: string;
  billDateInput: string;
  linkedKhataKey: string | null;
  overallDiscValue: number;
  overallDiscType: 'rs' | 'pct';
  serviceFee: number;
  serviceFeeNote: string;
  deliveryFee: number;
  gstRate: number;
  roundOffMode: RoundOffMode;
  paymentMethod: PaymentMethod;
  cashTendered: string;
  activeTab?: MainTab;
  posMobilePane?: 'catalog' | 'bill';
  parkedByBack?: boolean;
  invoiceType?: 'gst' | 'non_gst';
  ewayBillNo?: string;
  vehicleNo?: string;
  updatedAt: string;
}

export interface MedicineFormDraft {
  itemType?: 'product' | 'service';
  name: string;
  generic: string;
  barcode?: string;
  categorySelect: string;
  useCustomCat: boolean;
  customCategory: string;
  pack: string;
  batch: string;
  expiry: string;
  cost: string;
  price: string;
  wholesalePrice?: string;
  mrp?: string;
  taxRate?: string;
  hsnCode?: string;
  mfgDate?: string;
  sizeVariant?: string;
  serialNumber?: string;
  bulkUnitName?: string;
  unitsPerBulk?: string;
  unitsPerStrip?: string;
  stripsPerBox?: string;
  boxPurchasePrice?: string;
  boxRetailPrice?: string;
  stock: string;
  lowThreshold: string;
  rx: boolean;
  updatedAt: string;
}

export const OFFLINE_STORAGE_KEYS = {
  activeUid: 'medi_solution_active_uid_v1',
  activeEmail: 'medi_solution_active_email_v1',
  activeName: 'medi_solution_active_name_v1',
  autoSync: 'medi_solution_auto_sync_v1',
  sessionLocked: 'medi_solution_session_locked_v1',
  rememberedAccount: 'medi_solution_remembered_account_v1',
  credentialAccounts: 'medi_solution_credential_accounts_v1',
  lastStoreDetails: 'medi_solution_last_store_details_v1',
  lastWorkingDraft: 'medi_solution_last_working_draft_v1',
  lastMedicineDraft: 'medi_solution_last_med_draft_v1',
  posSessionToken: 'medi_solution_pos_session_token_v1',
};

const LEGACY_KEYS = [
  'almadina_pos_token_v2',
  'almadina_pos_cache_v2',
  'almadina_pos_cache_owner_uid_v1',
  'almadina_pos_pending_sync_v2',
  'almadina_pos_auto_sync_v2',
  'almadina_pos_last_backup_v2',
  'almadina_pos_google_uid_v1',
  'almadina_pos_offline_auth_v1',
  'almadina_pos_last_username_v1',
  'almadina_pos_store_meta_v1',
  'almadina_pos_pending_count_v2',
  'almadina_pos_local_updated_at_v2',
  'almadina_pos_offline_unlocked_v1',
  'almadina_pos_account_hints_v1',
];

export function getUserStorageKeys(uid: string) {
  const safeUid = String(uid || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  return {
    cache: `medi_solution_cache_v1_${safeUid}`,
    pendingSync: `medi_solution_pending_v1_${safeUid}`,
    pendingCount: `medi_solution_pending_count_v1_${safeUid}`,
    lastBackup: `medi_solution_last_backup_v1_${safeUid}`,
    localUpdatedAt: `medi_solution_local_updated_at_v1_${safeUid}`,
    storeConfigured: `medi_solution_store_configured_v1_${safeUid}`,
    storeDetails: `medi_solution_store_details_v1_${safeUid}`,
    workingDraft: `medi_solution_working_draft_v1_${safeUid}`,
    medicineDraft: `medi_solution_med_draft_v1_${safeUid}`,
    pendingDeletes: `medi_solution_pending_deletes_v1_${safeUid}`,
  };
}

export function hasMeaningfulWorkingDraft(
  draft: Partial<PosWorkingDraft> | null | undefined
): boolean {
  if (!draft) return false;
  if (Array.isArray(draft.cart) && draft.cart.length > 0) return true;
  if (typeof draft.customerName === 'string' && draft.customerName.trim().length > 0) return true;
  if (typeof draft.customerPhone === 'string' && draft.customerPhone.trim().length > 0) return true;
  if (typeof draft.doctorName === 'string' && draft.doctorName.trim().length > 0) return true;
  if (typeof draft.overallDiscValue === 'number' && draft.overallDiscValue > 0) return true;
  if (typeof draft.serviceFee === 'number' && draft.serviceFee > 0) return true;
  if (typeof draft.deliveryFee === 'number' && draft.deliveryFee > 0) return true;
  if (typeof draft.cashTendered === 'string' && draft.cashTendered.trim().length > 0) return true;
  return false;
}

export function buildAutoHeldBillFromDraft(
  draft: PosWorkingDraft,
  nowIso: string = new Date().toISOString(),
  businessType?: BusinessType
): HeldBill | null {
  if (!Array.isArray(draft.cart) || draft.cart.length === 0) return null;
  const rawName = (draft.customerName || '').trim();
  const customerName = rawName
    ? rawName.includes('(Auto-Hold)')
      ? rawName
      : `${rawName} (Auto-Hold)`
    : 'Walk-in Customer (Auto-Hold)';
  return {
    id: AUTO_HOLD_BILL_ID,
    heldAt: nowIso,
    customerName,
    customerPhone: (draft.customerPhone || '').trim(),
    doctorName: (draft.doctorName || '').trim(),
    items: draft.cart,
    overallDiscValue: Number(draft.overallDiscValue) || 0,
    overallDiscType: draft.overallDiscType === 'pct' ? 'pct' : 'rs',
    serviceFee: Number(draft.serviceFee) || 0,
    serviceFeeNote: resolveServiceFeeNoteForBusiness(draft.serviceFeeNote, businessType),
    deliveryFee: Number(draft.deliveryFee) || 0,
    gstRate: Number(draft.gstRate) || 0,
    roundOffMode: draft.roundOffMode || 'exact',
  };
}

export function upsertAutoHeldBill(heldBills: HeldBill[], autoHeld: HeldBill): HeldBill[] {
  const withoutOldAuto = (heldBills || []).filter((h) => h.id !== AUTO_HOLD_BILL_ID);
  return [autoHeld, ...withoutOldAuto];
}

export function removeAutoHeldBill(heldBills: HeldBill[]): HeldBill[] {
  return (heldBills || []).filter((h) => h.id !== AUTO_HOLD_BILL_ID);
}

export function readWorkingDraft(uid: string | null, businessType?: BusinessType): PosWorkingDraft | null {
  try {
    const rawUser = uid ? localStorage.getItem(getUserStorageKeys(uid).workingDraft) : null;
    const rawFallback = localStorage.getItem(OFFLINE_STORAGE_KEYS.lastWorkingDraft);
    const raw = rawUser || rawFallback;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PosWorkingDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!hasMeaningfulWorkingDraft(parsed)) return null;
    return {
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : '',
      customerPhone: typeof parsed.customerPhone === 'string' ? parsed.customerPhone : '',
      doctorName: typeof parsed.doctorName === 'string' ? parsed.doctorName : '',
      billDateInput: typeof parsed.billDateInput === 'string' ? parsed.billDateInput : '',
      linkedKhataKey: typeof parsed.linkedKhataKey === 'string' ? parsed.linkedKhataKey : null,
      overallDiscValue: Number(parsed.overallDiscValue) || 0,
      overallDiscType: parsed.overallDiscType === 'pct' ? 'pct' : 'rs',
      serviceFee: Number(parsed.serviceFee) || 0,
      serviceFeeNote: resolveServiceFeeNoteForBusiness(parsed.serviceFeeNote, businessType),
      deliveryFee: Number(parsed.deliveryFee) || 0,
      gstRate: Number(parsed.gstRate) || 0,
      roundOffMode: parsed.roundOffMode || 'exact',
      paymentMethod: parsed.paymentMethod || 'Cash',
      cashTendered: typeof parsed.cashTendered === 'string' ? parsed.cashTendered : '',
      activeTab: parsed.activeTab,
      posMobilePane: parsed.posMobilePane,
      parkedByBack: Boolean(parsed.parkedByBack),
      invoiceType: parsed.invoiceType === 'non_gst' ? 'non_gst' : 'gst',
      ewayBillNo: typeof parsed.ewayBillNo === 'string' ? parsed.ewayBillNo : '',
      vehicleNo: typeof parsed.vehicleNo === 'string' ? parsed.vehicleNo : '',
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeWorkingDraft(uid: string | null, draft: PosWorkingDraft | null): void {
  try {
    if (!draft || !hasMeaningfulWorkingDraft(draft)) {
      if (uid) localStorage.removeItem(getUserStorageKeys(uid).workingDraft);
      localStorage.removeItem(OFFLINE_STORAGE_KEYS.lastWorkingDraft);
      return;
    }
    const serialized = JSON.stringify(draft);
    if (uid) {
      localStorage.setItem(getUserStorageKeys(uid).workingDraft, serialized);
    }
    localStorage.setItem(OFFLINE_STORAGE_KEYS.lastWorkingDraft, serialized);
  } catch {}
}

export function readMedicineFormDraft(uid: string | null): MedicineFormDraft | null {
  try {
    const rawUser = uid ? localStorage.getItem(getUserStorageKeys(uid).medicineDraft) : null;
    const rawFallback = localStorage.getItem(OFFLINE_STORAGE_KEYS.lastMedicineDraft);
    const raw = rawUser || rawFallback;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MedicineFormDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    const hasData =
      Boolean((parsed.name || '').trim()) ||
      Boolean((parsed.generic || '').trim()) ||
      Boolean((parsed.barcode || '').trim()) ||
      Boolean((parsed.batch || '').trim()) ||
      Boolean((parsed.cost || '').trim()) ||
      Boolean((parsed.price || '').trim()) ||
      Boolean((parsed.boxPurchasePrice || '').trim()) ||
      Boolean((parsed.boxRetailPrice || '').trim());
    if (!hasData) return null;
    return {
      itemType: parsed.itemType === 'service' ? 'service' : 'product',
      name: String(parsed.name || ''),
      generic: String(parsed.generic || ''),
      barcode: String(parsed.barcode || ''),
      categorySelect: String(parsed.categorySelect || ''),
      useCustomCat: Boolean(parsed.useCustomCat),
      customCategory: String(parsed.customCategory || ''),
      pack: String(parsed.pack || '1'),
      batch: String(parsed.batch || ''),
      expiry: String(parsed.expiry || ''),
      cost: String(parsed.cost || ''),
      price: String(parsed.price || ''),
      wholesalePrice: String(parsed.wholesalePrice || ''),
      mrp: String(parsed.mrp || ''),
      taxRate: String(parsed.taxRate || ''),
      hsnCode: String(parsed.hsnCode || ''),
      mfgDate: String(parsed.mfgDate || ''),
      sizeVariant: String(parsed.sizeVariant || ''),
      serialNumber: String(parsed.serialNumber || ''),
      bulkUnitName: String(parsed.bulkUnitName || ''),
      unitsPerBulk: String(parsed.unitsPerBulk || ''),
      unitsPerStrip: String(parsed.unitsPerStrip || ''),
      stripsPerBox: String(parsed.stripsPerBox || ''),
      boxPurchasePrice: String(parsed.boxPurchasePrice || ''),
      boxRetailPrice: String(parsed.boxRetailPrice || ''),
      stock: String(parsed.stock || '50'),
      lowThreshold: String(parsed.lowThreshold || '10'),
      rx: Boolean(parsed.rx),
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeMedicineFormDraft(
  uid: string | null,
  draft: MedicineFormDraft | null
): void {
  try {
    const hasData =
      draft &&
      (Boolean(draft.name.trim()) ||
        Boolean(draft.generic.trim()) ||
        Boolean((draft.barcode || '').trim()) ||
        Boolean(draft.batch.trim()) ||
        Boolean(draft.cost.trim()) ||
        Boolean(draft.price.trim()) ||
        Boolean((draft.boxPurchasePrice || '').trim()) ||
        Boolean((draft.boxRetailPrice || '').trim()));
    if (!draft || !hasData) {
      if (uid) localStorage.removeItem(getUserStorageKeys(uid).medicineDraft);
      localStorage.removeItem(OFFLINE_STORAGE_KEYS.lastMedicineDraft);
      return;
    }
    const serialized = JSON.stringify(draft);
    if (uid) {
      localStorage.setItem(getUserStorageKeys(uid).medicineDraft, serialized);
    }
    localStorage.setItem(OFFLINE_STORAGE_KEYS.lastMedicineDraft, serialized);
  } catch {}
}

export function readStoreConfiguredFlag(uid: string | null): boolean {
  if (!uid) return false;
  try {
    return localStorage.getItem(getUserStorageKeys(uid).storeConfigured) === 'true';
  } catch {
    return false;
  }
}

export function writeStoreConfiguredFlag(uid: string | null, configured: boolean): void {
  if (!uid) return;
  try {
    const key = getUserStorageKeys(uid).storeConfigured;
    if (configured) {
      localStorage.setItem(key, 'true');
    } else {
      localStorage.removeItem(key);
    }
  } catch {}
}

export function readSavedStoreDetails(uid: string | null): StoreSettings | null {
  try {
    const rawUser = uid ? localStorage.getItem(getUserStorageKeys(uid).storeDetails) : null;
    const rawFallback = localStorage.getItem(OFFLINE_STORAGE_KEYS.lastStoreDetails);
    const raw = rawUser || rawFallback;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoreSettings>;
    if (!parsed || typeof parsed !== 'object') return null;
    const profile = getBusinessProfile(parsed.businessType);
    return {
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : profile.defaultStoreName,
      tagline:
        typeof parsed.tagline === 'string' && parsed.tagline.trim()
          ? parsed.tagline
          : profile.defaultTagline,
      address: typeof parsed.address === 'string' ? parsed.address : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      license: typeof parsed.license === 'string' ? parsed.license : '',
      ntn: typeof parsed.ntn === 'string' ? parsed.ntn : '',
      footer:
        typeof parsed.footer === 'string' && parsed.footer.trim()
          ? parsed.footer
          : profile.defaultFooter,
      ...(parsed.businessType === 'pharmacy' ||
      parsed.businessType === 'retail_shop' ||
      parsed.businessType === 'distributor'
        ? { businessType: parsed.businessType }
        : {}),
    };
  } catch {
    return null;
  }
}

export function writeSavedStoreDetails(uid: string | null, store: StoreSettings | null): void {
  try {
    if (!store) {
      if (uid) localStorage.removeItem(getUserStorageKeys(uid).storeDetails);
      localStorage.removeItem(OFFLINE_STORAGE_KEYS.lastStoreDetails);
      return;
    }
    const serialized = JSON.stringify(store);
    if (uid) {
      localStorage.setItem(getUserStorageKeys(uid).storeDetails, serialized);
    }
    localStorage.setItem(OFFLINE_STORAGE_KEYS.lastStoreDetails, serialized);
  } catch {}
}

export function readPendingDeletes(uid: string | null): PendingDeletesMap {
  if (!uid) return createEmptyPendingDeletes();
  try {
    const raw = localStorage.getItem(getUserStorageKeys(uid).pendingDeletes);
    if (!raw) return createEmptyPendingDeletes();
    return normalizePendingDeletes(JSON.parse(raw));
  } catch {
    return createEmptyPendingDeletes();
  }
}

export function writePendingDeletes(uid: string | null, map: PendingDeletesMap): void {
  if (!uid) return;
  try {
    const key = getUserStorageKeys(uid).pendingDeletes;
    const normalized = normalizePendingDeletes(map);
    const hasAny = Object.values(normalized).some((arr) => Array.isArray(arr) && arr.length > 0);
    if (!hasAny) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(normalized));
    }
  } catch {}
}

export function readSessionLockedFlag(): boolean {
  try {
    return localStorage.getItem(OFFLINE_STORAGE_KEYS.sessionLocked) === 'true';
  } catch {
    return false;
  }
}

export function writeSessionLockedFlag(locked: boolean): void {
  try {
    if (locked) {
      localStorage.setItem(OFFLINE_STORAGE_KEYS.sessionLocked, 'true');
    } else {
      localStorage.setItem(OFFLINE_STORAGE_KEYS.sessionLocked, 'false');
    }
  } catch {}
}

export function readPosSessionToken(): string | null {
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEYS.posSessionToken);
    const trimmed = raw ? raw.trim() : '';
    return trimmed || null;
  } catch {
    return null;
  }
}

export function savePosSessionToken(token: string | null | undefined): void {
  try {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    if (!trimmed) {
      localStorage.removeItem(OFFLINE_STORAGE_KEYS.posSessionToken);
      return;
    }
    localStorage.setItem(OFFLINE_STORAGE_KEYS.posSessionToken, trimmed);
  } catch {}
}

export function clearPosSessionToken(): void {
  try {
    localStorage.removeItem(OFFLINE_STORAGE_KEYS.posSessionToken);
  } catch {}
}

export function readRememberedAccount(): RememberedAccount | null {
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEYS.rememberedAccount);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedAccount>;
    if (!parsed || typeof parsed !== 'object') return null;
    const uid = String(parsed.uid || '').trim();
    const email = String(parsed.email || '').trim();
    const username = String(parsed.username || '').trim();
    if (!uid && !email && !username) return null;
    const passwordVerifier =
      typeof parsed.passwordVerifier === 'string' && parsed.passwordVerifier.startsWith('v1:')
        ? parsed.passwordVerifier
        : undefined;
    const phone = String(parsed.phone || '').trim();
    return {
      uid,
      email,
      username: username || (email ? email.split('@')[0] : ''),
      ...(phone ? { phone } : {}),
      storeName: String(parsed.storeName || '').trim(),
      hasPassword: Boolean(parsed.hasPassword || passwordVerifier),
      passwordVerifier,
    };
  } catch {
    return null;
  }
}

export function writeRememberedAccount(account: RememberedAccount | null): void {
  try {
    if (!account) {
      localStorage.removeItem(OFFLINE_STORAGE_KEYS.rememberedAccount);
      return;
    }
    const existingCred = account.uid ? findLocalCredentialAccountByUid(account.uid) : null;
    const phone = String(account.phone || existingCred?.phone || '').trim();
    const merged: RememberedAccount = {
      ...account,
      username: account.username || existingCred?.username || '',
      ...(phone ? { phone } : {}),
      hasPassword: Boolean(
        account.hasPassword || account.passwordVerifier || existingCred?.passwordVerifier
      ),
      passwordVerifier: account.passwordVerifier || existingCred?.passwordVerifier,
    };
    localStorage.setItem(OFFLINE_STORAGE_KEYS.rememberedAccount, JSON.stringify(merged));
    localStorage.setItem('medi_solution_has_account', 'true');
  } catch {}
}

function normalizeIdentifierForLookup(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('@') && !trimmed.slice(1).includes('@')) {
    return trimmed.slice(1).trim().toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function readLocalCredentialAccounts(): LocalCredentialAccount[] {
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEYS.credentialAccounts);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: LocalCredentialAccount[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const uid = String((item as Partial<LocalCredentialAccount>).uid || '').trim();
      const email = String((item as Partial<LocalCredentialAccount>).email || '').trim();
      const username = String((item as Partial<LocalCredentialAccount>).username || '').trim();
      const passwordVerifier = String(
        (item as Partial<LocalCredentialAccount>).passwordVerifier || ''
      ).trim();
      if (!uid || !username || !passwordVerifier.startsWith('v1:')) continue;
      const phone = String((item as Partial<LocalCredentialAccount>).phone || '').trim();
      results.push({
        uid,
        email,
        emailLower: email.toLowerCase(),
        username,
        usernameLower: normalizeIdentifierForLookup(username),
        ...(phone ? { phone } : {}),
        passwordVerifier,
        storeName: String((item as Partial<LocalCredentialAccount>).storeName || '').trim(),
        updatedAt:
          typeof (item as Partial<LocalCredentialAccount>).updatedAt === 'string'
            ? String((item as Partial<LocalCredentialAccount>).updatedAt)
            : new Date().toISOString(),
      });
    }
    return results;
  } catch {
    return [];
  }
}

export function saveLocalCredentialAccount(params: {
  uid: string;
  email: string;
  username: string;
  phone?: string;
  passwordVerifier: string;
  storeName?: string;
}): LocalCredentialAccount | null {
  try {
    const uid = String(params.uid || '').trim();
    const email = String(params.email || '').trim();
    const username = String(params.username || '').trim();
    const phone = String(params.phone || '').trim();
    const passwordVerifier = String(params.passwordVerifier || '').trim();
    if (!uid || !username || !passwordVerifier.startsWith('v1:')) return null;

    const emailLower = email.toLowerCase();
    const usernameLower = normalizeIdentifierForLookup(username);
    const existing = readLocalCredentialAccounts();
    const prevSameUid = existing.find((acc) => acc.uid === uid);
    const effectivePhone = phone || prevSameUid?.phone || '';
    const filtered = existing.filter(
      (acc) =>
        acc.uid !== uid &&
        acc.usernameLower !== usernameLower &&
        (!emailLower || acc.emailLower !== emailLower)
    );
    const entry: LocalCredentialAccount = {
      uid,
      email,
      emailLower,
      username,
      usernameLower,
      ...(effectivePhone ? { phone: effectivePhone } : {}),
      passwordVerifier,
      storeName: String(params.storeName || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    const nextList = [entry, ...filtered].slice(0, 25);
    localStorage.setItem(OFFLINE_STORAGE_KEYS.credentialAccounts, JSON.stringify(nextList));
    localStorage.setItem('medi_solution_has_account', 'true');
    return entry;
  } catch {
    return null;
  }
}

export function findLocalCredentialAccount(identifier: string): LocalCredentialAccount | null {
  const target = normalizeIdentifierForLookup(identifier);
  if (!target) return null;
  const list = readLocalCredentialAccounts();
  const match = list.find(
    (acc) =>
      acc.usernameLower === target ||
      (acc.emailLower && acc.emailLower === target) ||
      (acc.phone && doesPhoneMatch(acc.phone, identifier))
  );
  if (match) return match;

  // Fallback to rememberedAccount if it carries a passwordVerifier
  const remembered = readRememberedAccount();
  if (
    remembered &&
    remembered.uid &&
    remembered.passwordVerifier &&
    (normalizeIdentifierForLookup(remembered.username) === target ||
      normalizeIdentifierForLookup(remembered.email) === target ||
      (remembered.phone && doesPhoneMatch(remembered.phone, identifier)))
  ) {
    return {
      uid: remembered.uid,
      email: remembered.email,
      emailLower: remembered.email.toLowerCase(),
      username: remembered.username,
      usernameLower: normalizeIdentifierForLookup(remembered.username),
      ...(remembered.phone ? { phone: remembered.phone } : {}),
      passwordVerifier: remembered.passwordVerifier,
      storeName: remembered.storeName,
      updatedAt: new Date().toISOString(),
    };
  }
  return null;
}

export function findLocalCredentialAccountByUid(uid: string): LocalCredentialAccount | null {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const list = readLocalCredentialAccounts();
  return list.find((acc) => acc.uid === cleanUid) || null;
}


function removeLegacyPrefixKeys(storage: Storage | undefined): void {
  if (!storage) return;
  for (const key of LEGACY_KEYS) {
    storage.removeItem(key);
  }
  const toDelete: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && key.toLowerCase().startsWith('almadina_')) {
      toDelete.push(key);
    }
  }
  for (const key of toDelete) {
    storage.removeItem(key);
  }
}

export function purgeLegacyCredentialStorage(): void {
  try {
    if (typeof localStorage !== 'undefined') removeLegacyPrefixKeys(localStorage);
    if (typeof sessionStorage !== 'undefined') removeLegacyPrefixKeys(sessionStorage);
  } catch {
    // Ignore storage errors
  }
}

export function recordLocalMutationState(
  prev: OfflineQueueState,
  nowIso: string = new Date().toISOString()
): OfflineQueueState {
  return {
    pendingSync: true,
    pendingCount: Math.max(1, prev.pendingCount + 1),
    localUpdatedAt: nowIso,
    lastBackupAt: prev.lastBackupAt,
  };
}

export function markSyncCompletedState(
  prev: OfflineQueueState,
  savedAtIso: string,
  hasNewerEditsDuringSync = false
): OfflineQueueState {
  if (hasNewerEditsDuringSync) {
    return {
      ...prev,
      pendingSync: true,
      pendingCount: Math.max(1, prev.pendingCount),
      lastBackupAt: savedAtIso,
    };
  }
  return {
    pendingSync: false,
    pendingCount: 0,
    localUpdatedAt: prev.localUpdatedAt,
    lastBackupAt: savedAtIso,
  };
}

export function computeSyncStatus(params: {
  isOnline: boolean;
  syncingNow: boolean;
  pendingSync: boolean;
  pendingCount: number;
}): 'synced' | 'syncing' | 'pending' | 'offline' {
  if (!params.isOnline) return 'offline';
  if (params.syncingNow) return 'syncing';
  if (params.pendingSync || params.pendingCount > 0) return 'pending';
  return 'synced';
}

export function shouldPreferLocalCache(params: {
  pendingSync: boolean;
  pendingCount: number;
  hasLocalCache: boolean;
}): boolean {
  return params.hasLocalCache && (params.pendingSync || params.pendingCount > 0);
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('aborted') ||
    msg.includes('internet') ||
    msg.includes('offline')
  );
}
