import type {
  AccountingEntry,
  BankAccount,
  BankTransaction,
  BillingDoc,
  CashbookEntry,
  ChequeRecord,
  HeldBill,
  KhataEntry,
  KhataParty,
  KhataPayment,
  LoanAccount,
  Medicine,
  OnlineStoreOrder,
  PosStateData,
  PurchaseDoc,
  Sale,
  ShiftHistoryEntry,
  StaffMember,
  StockAdjustmentRecord,
  StoreSettings,
} from '../types/pos';
import { isStoreDetailsUnconfigured } from './googleAuth.ts';
import { sortMedicinesNewestFirst } from './posLogic.ts';

function safeDateMs(value: string | number | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (!value) return 0;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : 0;
}

export type SyncCollectionName =
  | 'medicines'
  | 'sales'
  | 'khataPayments'
  | 'khataParties'
  | 'khataEntries'
  | 'cashbookEntries'
  | 'heldBills'
  | 'shiftHistory'
  | 'billingDocs'
  | 'purchaseDocs'
  | 'accountingEntries'
  | 'bankAccounts'
  | 'bankTransactions'
  | 'cheques'
  | 'loans'
  | 'stockAdjustments'
  | 'onlineOrders'
  | 'staffMembers';

export interface PendingDeletesMap {
  medicines: string[];
  sales: string[];
  khataPayments: string[];
  khataParties: string[];
  khataEntries: string[];
  cashbookEntries: string[];
  heldBills: string[];
  shiftHistory: string[];
  billingDocs: string[];
  purchaseDocs: string[];
  accountingEntries: string[];
  bankAccounts: string[];
  bankTransactions: string[];
  cheques: string[];
  loans: string[];
  stockAdjustments: string[];
  onlineOrders: string[];
  staffMembers: string[];
}

export function createEmptyPendingDeletes(): PendingDeletesMap {
  return {
    medicines: [],
    sales: [],
    khataPayments: [],
    khataParties: [],
    khataEntries: [],
    cashbookEntries: [],
    heldBills: [],
    shiftHistory: [],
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

export function normalizePendingDeletes(raw: unknown): PendingDeletesMap {
  const empty = createEmptyPendingDeletes();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const cleanList = (arr: unknown): string[] => {
    if (!Array.isArray(arr)) return [];
    return Array.from(
      new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))
    ).slice(0, 5000);
  };
  return {
    medicines: cleanList(obj.medicines),
    sales: cleanList(obj.sales),
    khataPayments: cleanList(obj.khataPayments),
    khataParties: cleanList(obj.khataParties),
    khataEntries: cleanList(obj.khataEntries),
    cashbookEntries: cleanList(obj.cashbookEntries),
    heldBills: cleanList(obj.heldBills),
    shiftHistory: cleanList(obj.shiftHistory),
    billingDocs: cleanList(obj.billingDocs),
    purchaseDocs: cleanList(obj.purchaseDocs),
    accountingEntries: cleanList(obj.accountingEntries),
    bankAccounts: cleanList(obj.bankAccounts),
    bankTransactions: cleanList(obj.bankTransactions),
    cheques: cleanList(obj.cheques),
    loans: cleanList(obj.loans),
    stockAdjustments: cleanList(obj.stockAdjustments),
    onlineOrders: cleanList(obj.onlineOrders),
    staffMembers: cleanList(obj.staffMembers),
  };
}

export function addPendingDeletes(
  prev: PendingDeletesMap,
  collection: SyncCollectionName,
  ids: string[]
): PendingDeletesMap {
  const cleaned = ids.map((id) => String(id || '').trim()).filter(Boolean);
  if (cleaned.length === 0) return prev;
  return {
    ...prev,
    [collection]: Array.from(new Set([...(prev[collection] || []), ...cleaned])),
  };
}

export function removePendingDeletes(
  prev: PendingDeletesMap,
  collection: SyncCollectionName,
  ids: string[]
): PendingDeletesMap {
  const removeSet = new Set(ids.map((id) => String(id || '').trim()).filter(Boolean));
  if (removeSet.size === 0) return prev;
  return {
    ...prev,
    [collection]: (prev[collection] || []).filter((id) => !removeSet.has(id)),
  };
}

export function subtractPendingDeletes(
  current: PendingDeletesMap,
  synced: PendingDeletesMap
): PendingDeletesMap {
  const subtractList = (curr: string[], done: string[]) => {
    if (!curr.length || !done.length) return curr;
    const doneSet = new Set(done);
    return curr.filter((id) => !doneSet.has(id));
  };
  return {
    medicines: subtractList(current.medicines, synced.medicines),
    sales: subtractList(current.sales, synced.sales),
    khataPayments: subtractList(current.khataPayments, synced.khataPayments),
    khataParties: subtractList(current.khataParties, synced.khataParties),
    khataEntries: subtractList(current.khataEntries, synced.khataEntries),
    cashbookEntries: subtractList(current.cashbookEntries, synced.cashbookEntries),
    heldBills: subtractList(current.heldBills, synced.heldBills),
    shiftHistory: subtractList(current.shiftHistory, synced.shiftHistory),
    billingDocs: subtractList(current.billingDocs, synced.billingDocs),
    purchaseDocs: subtractList(current.purchaseDocs, synced.purchaseDocs),
    accountingEntries: subtractList(current.accountingEntries, synced.accountingEntries),
    bankAccounts: subtractList(current.bankAccounts, synced.bankAccounts),
    bankTransactions: subtractList(current.bankTransactions, synced.bankTransactions),
    cheques: subtractList(current.cheques, synced.cheques),
    loans: subtractList(current.loans, synced.loans),
    stockAdjustments: subtractList(current.stockAdjustments, synced.stockAdjustments),
    onlineOrders: subtractList(current.onlineOrders, synced.onlineOrders),
    staffMembers: subtractList(current.staffMembers, synced.staffMembers),
  };
}

export function hasAnyPendingDeletes(map: PendingDeletesMap): boolean {
  return (
    map.medicines.length > 0 ||
    map.sales.length > 0 ||
    map.khataPayments.length > 0 ||
    map.khataParties.length > 0 ||
    map.khataEntries.length > 0 ||
    map.cashbookEntries.length > 0 ||
    map.heldBills.length > 0 ||
    map.shiftHistory.length > 0 ||
    map.billingDocs.length > 0 ||
    map.purchaseDocs.length > 0 ||
    map.accountingEntries.length > 0 ||
    map.bankAccounts.length > 0 ||
    map.bankTransactions.length > 0 ||
    map.cheques.length > 0 ||
    map.loans.length > 0 ||
    map.stockAdjustments.length > 0 ||
    map.onlineOrders.length > 0 ||
    map.staffMembers.length > 0
  );
}

/**
 * Returns true when `nextData` looks like a blank/default store after an app
 * update or fresh container boot, while `remoteData` already holds real pharmacy
 * records or configured store details. Pushing `nextData` over `remoteData`
 * would be destructive and must be blocked unless explicitly forced.
 */
export function isDestructiveEmptyOverwrite(params: {
  nextData: PosStateData;
  remoteData: PosStateData | null | undefined;
  forceReset?: boolean;
}): boolean {
  if (params.forceReset) return false;
  const { nextData, remoteData } = params;
  if (!remoteData) return false;

  const hasRecords = (d: PosStateData) =>
    d.medicines.length > 0 ||
    d.sales.length > 0 ||
    d.khataPayments.length > 0 ||
    (d.khataParties?.length || 0) > 0 ||
    (d.khataEntries?.length || 0) > 0 ||
    (d.cashbookEntries?.length || 0) > 0 ||
    d.shiftHistory.length > 0 ||
    d.heldBills.length > 0 ||
    (d.billingDocs?.length || 0) > 0 ||
    (d.purchaseDocs?.length || 0) > 0 ||
    (d.accountingEntries?.length || 0) > 0 ||
    (d.bankAccounts?.length || 0) > 0 ||
    (d.cheques?.length || 0) > 0 ||
    (d.loans?.length || 0) > 0 ||
    (d.onlineOrders?.length || 0) > 0;

  const nextHasRecords = hasRecords(nextData);
  const nextConfigured = !isStoreDetailsUnconfigured(nextData.store);

  if (nextHasRecords || nextConfigured) {
    return false;
  }

  const remoteHasRecords = hasRecords(remoteData);
  const remoteConfigured = !isStoreDetailsUnconfigured(remoteData.store);

  return remoteHasRecords || remoteConfigured;
}

export function pickSafeStoreSettings(
  localStore: StoreSettings,
  remoteStore: StoreSettings,
  preferRemote: boolean
): StoreSettings {
  const localUnconfigured = isStoreDetailsUnconfigured(localStore);
  const remoteUnconfigured = isStoreDetailsUnconfigured(remoteStore);

  if (localUnconfigured && !remoteUnconfigured) return remoteStore;
  if (!localUnconfigured && remoteUnconfigured) return localStore;
  return preferRemote ? remoteStore : localStore;
}

export interface DirtyCollectionIds {
  store?: boolean;
  medicines?: Set<string>;
  sales?: Set<string>;
  khataPayments?: Set<string>;
  khataParties?: Set<string>;
  khataEntries?: Set<string>;
  cashbookEntries?: Set<string>;
  heldBills?: Set<string>;
  shiftHistory?: Set<string>;
  billingDocs?: Set<string>;
  purchaseDocs?: Set<string>;
  accountingEntries?: Set<string>;
  bankAccounts?: Set<string>;
  bankTransactions?: Set<string>;
  cheques?: Set<string>;
  loans?: Set<string>;
  stockAdjustments?: Set<string>;
  onlineOrders?: Set<string>;
  staffMembers?: Set<string>;
}

export interface SerializedDirtyIds {
  store?: boolean;
  medicines?: string[];
  sales?: string[];
  khataPayments?: string[];
  khataParties?: string[];
  khataEntries?: string[];
  cashbookEntries?: string[];
  heldBills?: string[];
  shiftHistory?: string[];
  billingDocs?: string[];
  purchaseDocs?: string[];
  accountingEntries?: string[];
  bankAccounts?: string[];
  bankTransactions?: string[];
  cheques?: string[];
  loans?: string[];
  stockAdjustments?: string[];
  onlineOrders?: string[];
  staffMembers?: string[];
}

const SYNC_COLLECTIONS: SyncCollectionName[] = [
  'medicines',
  'sales',
  'khataPayments',
  'khataParties',
  'khataEntries',
  'cashbookEntries',
  'heldBills',
  'shiftHistory',
  'billingDocs',
  'purchaseDocs',
  'accountingEntries',
  'bankAccounts',
  'bankTransactions',
  'cheques',
  'loans',
  'stockAdjustments',
  'onlineOrders',
  'staffMembers',
];

export function hasAnyDirtyChanges(dirty: DirtyCollectionIds | null | undefined): boolean {
  if (!dirty) return false;
  if (dirty.store) return true;
  return SYNC_COLLECTIONS.some((col) => (dirty[col]?.size || 0) > 0);
}

export function serializeDirtyIds(dirty: DirtyCollectionIds | null | undefined): SerializedDirtyIds {
  if (!dirty) return {};
  const out: SerializedDirtyIds = {};
  if (dirty.store) out.store = true;
  for (const col of SYNC_COLLECTIONS) {
    const set = dirty[col];
    if (set && set.size > 0) {
      out[col] = Array.from(set).slice(0, 5000);
    }
  }
  return out;
}

export function deserializeDirtyIds(raw: unknown): DirtyCollectionIds {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: DirtyCollectionIds = {};
  if (obj.store === true) out.store = true;
  for (const col of SYNC_COLLECTIONS) {
    const arr = obj[col];
    if (Array.isArray(arr) && arr.length > 0) {
      const cleaned = arr
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .slice(0, 5000);
      if (cleaned.length > 0) {
        out[col] = new Set(cleaned);
      }
    }
  }
  return out;
}

function mergeByIdNonDestructive<T extends { id: string }>(params: {
  localList: T[];
  remoteList: T[];
  deletedIds?: string[];
  dirtyIds?: Set<string>;
  preferRemoteForClean?: boolean;
  trustRemoteDeletions?: boolean;
  resolveConflict?: (localItem: T, remoteItem: T) => T;
}): T[] {
  const deleteSet = new Set(params.deletedIds || []);
  const dirty = params.dirtyIds || new Set<string>();

  const remoteMap = new Map<string, T>();
  for (const r of params.remoteList) {
    if (!deleteSet.has(r.id)) {
      remoteMap.set(r.id, r);
    }
  }

  const localMap = new Map<string, T>();
  for (const l of params.localList) {
    if (!deleteSet.has(l.id)) {
      localMap.set(l.id, l);
    }
  }

  const merged: T[] = [];
  const seen = new Set<string>();

  // 1. Walk local items first so local ordering & unsynced offline creations stay intact
  for (const l of params.localList) {
    if (deleteSet.has(l.id) || seen.has(l.id)) continue;
    seen.add(l.id);
    const r = remoteMap.get(l.id);
    if (!r) {
      // In offline-first POS architecture, local items created offline or stored
      // in browser cache are NEVER dropped unless explicitly in deleteSet.
      merged.push(l);
    } else if (dirty.has(l.id) || !params.preferRemoteForClean) {
      merged.push(params.resolveConflict ? params.resolveConflict(l, r) : l);
    } else {
      merged.push(params.resolveConflict ? params.resolveConflict(r, l) : r);
    }
  }

  // 2. Append any items present in remote (real-time additions from other counters/devices)
  for (const r of params.remoteList) {
    if (deleteSet.has(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    if (!localMap.has(r.id)) {
      merged.push(r);
    }
  }

  return merged;
}

/**
 * Deep, non-destructive merge of multiple business model datasets (Pharmacy, Retail, Book Shop, Distributor).
 */
export function mergeBusinessDatasetsNonDestructive(
  local?: PosStateData['businessDatasets'],
  remote?: PosStateData['businessDatasets'],
  preferRemote = true
): PosStateData['businessDatasets'] {
  if (!local && !remote) return undefined;
  if (!local) return remote;
  if (!remote) return local;

  const merged: NonNullable<PosStateData['businessDatasets']> = {};
  const allKeys = new Set([...Object.keys(local), ...Object.keys(remote)]) as Set<keyof NonNullable<PosStateData['businessDatasets']>>;

  for (const bType of allKeys) {
    const lDs = local[bType];
    const rDs = remote[bType];
    if (lDs && !rDs) {
      merged[bType] = lDs;
    } else if (rDs && !lDs) {
      merged[bType] = rDs;
    } else if (lDs && rDs) {
      const storeConfig = preferRemote
        ? rDs.storeConfig || lDs.storeConfig
        : lDs.storeConfig || rDs.storeConfig;
      const vyaparSettings = preferRemote
        ? rDs.vyaparSettings || lDs.vyaparSettings
        : lDs.vyaparSettings || rDs.vyaparSettings;
      merged[bType] = {
        medicines: mergeByIdNonDestructive({
          localList: lDs.medicines || [],
          remoteList: rDs.medicines || [],
          preferRemoteForClean: preferRemote,
        }),
        categories: Array.from(new Set([...(lDs.categories || []), ...(rDs.categories || [])])),
        ...(storeConfig ? { storeConfig } : {}),
        ...(vyaparSettings ? { vyaparSettings } : {}),
      };
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

/**
 * Conflict-free, non-destructive merge of local state and remote state.
 */
export function mergePosStatesNonDestructive(params: {
  local: PosStateData;
  remote: PosStateData;
  pendingDeletes?: PendingDeletesMap;
  dirtyIds?: DirtyCollectionIds;
  preferRemoteForClean?: boolean;
  trustRemoteDeletions?: boolean;
}): PosStateData {
  const { local, remote } = params;
  const deletes = params.pendingDeletes || createEmptyPendingDeletes();
  const dirty = params.dirtyIds || {};
  const preferRemote = params.preferRemoteForClean ?? true;
  const trustRemoteDeletions = Boolean(params.trustRemoteDeletions);

  const store = pickSafeStoreSettings(
    local.store,
    remote.store,
    Boolean(preferRemote && !dirty.store)
  );

  const mergedCategories =
    trustRemoteDeletions && preferRemote && !dirty.store && remote.categories.length > 0
      ? remote.categories.slice(0, 50)
      : Array.from(
          new Set([
            ...(preferRemote && !dirty.store ? remote.categories : local.categories),
            ...(preferRemote && !dirty.store ? local.categories : remote.categories),
          ])
        ).slice(0, 50);

  const medicines = sortMedicinesNewestFirst(
    mergeByIdNonDestructive<Medicine>({
      localList: local.medicines,
      remoteList: remote.medicines,
      deletedIds: deletes.medicines,
      dirtyIds: dirty.medicines,
      preferRemoteForClean: preferRemote,
      trustRemoteDeletions,
      resolveConflict: (primary, secondary) => {
        const pCreated = typeof primary.createdAt === 'number' ? primary.createdAt : 0;
        const sCreated = typeof secondary.createdAt === 'number' ? secondary.createdAt : 0;
        const bestCreated = Math.max(pCreated, sCreated);
        return bestCreated > 0 ? { ...primary, createdAt: bestCreated } : primary;
      },
    })
  );

  const sales = mergeByIdNonDestructive<Sale>({
    localList: local.sales,
    remoteList: remote.sales,
    deletedIds: deletes.sales,
    dirtyIds: dirty.sales,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
    resolveConflict: (primary, secondary) => {
      const pStatusAt = typeof primary.statusUpdatedAt === 'number' ? primary.statusUpdatedAt : 0;
      const sStatusAt = typeof secondary.statusUpdatedAt === 'number' ? secondary.statusUpdatedAt : 0;
      if (pStatusAt > 0 || sStatusAt > 0) {
        if (sStatusAt > pStatusAt) return secondary;
        if (pStatusAt > sStatusAt) return primary;
      }
      if (secondary.status === 'Voided' && primary.status !== 'Voided') {
        return secondary;
      }
      return primary;
    },
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const khataPayments = mergeByIdNonDestructive<KhataPayment>({
    localList: local.khataPayments,
    remoteList: remote.khataPayments,
    deletedIds: deletes.khataPayments,
    dirtyIds: dirty.khataPayments,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const khataParties = mergeByIdNonDestructive<KhataParty>({
    localList: local.khataParties || [],
    remoteList: remote.khataParties || [],
    deletedIds: deletes.khataParties || [],
    dirtyIds: dirty.khataParties,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const khataEntries = mergeByIdNonDestructive<KhataEntry>({
    localList: local.khataEntries || [],
    remoteList: remote.khataEntries || [],
    deletedIds: deletes.khataEntries || [],
    dirtyIds: dirty.khataEntries,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const cashbookEntries = mergeByIdNonDestructive<CashbookEntry>({
    localList: local.cashbookEntries || [],
    remoteList: remote.cashbookEntries || [],
    deletedIds: deletes.cashbookEntries || [],
    dirtyIds: dirty.cashbookEntries,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const heldBills = mergeByIdNonDestructive<HeldBill>({
    localList: local.heldBills,
    remoteList: remote.heldBills,
    deletedIds: deletes.heldBills,
    dirtyIds: dirty.heldBills,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.heldAt) - safeDateMs(a.heldAt));

  const shiftHistory = mergeByIdNonDestructive<ShiftHistoryEntry>({
    localList: local.shiftHistory,
    remoteList: remote.shiftHistory,
    deletedIds: deletes.shiftHistory,
    dirtyIds: dirty.shiftHistory,
    preferRemoteForClean: true,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.closedAt) - safeDateMs(a.closedAt));

  const billingDocs = mergeByIdNonDestructive<BillingDoc>({
    localList: local.billingDocs || [],
    remoteList: remote.billingDocs || [],
    deletedIds: deletes.billingDocs || [],
    dirtyIds: dirty.billingDocs,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const purchaseDocs = mergeByIdNonDestructive<PurchaseDoc>({
    localList: local.purchaseDocs || [],
    remoteList: remote.purchaseDocs || [],
    deletedIds: deletes.purchaseDocs || [],
    dirtyIds: dirty.purchaseDocs,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const accountingEntries = mergeByIdNonDestructive<AccountingEntry>({
    localList: local.accountingEntries || [],
    remoteList: remote.accountingEntries || [],
    deletedIds: deletes.accountingEntries || [],
    dirtyIds: dirty.accountingEntries,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const bankAccounts = mergeByIdNonDestructive<BankAccount>({
    localList: local.bankAccounts || [],
    remoteList: remote.bankAccounts || [],
    deletedIds: deletes.bankAccounts || [],
    dirtyIds: dirty.bankAccounts,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  });

  const bankTransactions = mergeByIdNonDestructive<BankTransaction>({
    localList: local.bankTransactions || [],
    remoteList: remote.bankTransactions || [],
    deletedIds: deletes.bankTransactions || [],
    dirtyIds: dirty.bankTransactions,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const cheques = mergeByIdNonDestructive<ChequeRecord>({
    localList: local.cheques || [],
    remoteList: remote.cheques || [],
    deletedIds: deletes.cheques || [],
    dirtyIds: dirty.cheques,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.issueDate || b.dueDate) - safeDateMs(a.issueDate || a.dueDate));

  const loans = mergeByIdNonDestructive<LoanAccount>({
    localList: local.loans || [],
    remoteList: remote.loans || [],
    deletedIds: deletes.loans || [],
    dirtyIds: dirty.loans,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  });

  const stockAdjustments = mergeByIdNonDestructive<StockAdjustmentRecord>({
    localList: local.stockAdjustments || [],
    remoteList: remote.stockAdjustments || [],
    deletedIds: deletes.stockAdjustments || [],
    dirtyIds: dirty.stockAdjustments,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const onlineOrders = mergeByIdNonDestructive<OnlineStoreOrder>({
    localList: local.onlineOrders || [],
    remoteList: remote.onlineOrders || [],
    deletedIds: deletes.onlineOrders || [],
    dirtyIds: dirty.onlineOrders,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  }).sort((a, b) => safeDateMs(b.date) - safeDateMs(a.date));

  const staffMembers = mergeByIdNonDestructive<StaffMember>({
    localList: local.staffMembers || [],
    remoteList: remote.staffMembers || [],
    deletedIds: deletes.staffMembers || [],
    dirtyIds: dirty.staffMembers,
    preferRemoteForClean: preferRemote,
    trustRemoteDeletions,
  });

  const shift =
    preferRemote && !dirty.store
      ? remote.shift.startedAt >= local.shift.startedAt
        ? remote.shift
        : local.shift
      : local.shift;

  const vyaparSettings =
    preferRemote && !dirty.store
      ? remote.vyaparSettings || local.vyaparSettings
      : local.vyaparSettings || remote.vyaparSettings;

  const mergedBusinessDatasets = mergeBusinessDatasetsNonDestructive(
    local.businessDatasets,
    remote.businessDatasets,
    preferRemote && !dirty.store
  );

  return {
    medicines,
    sales,
    khataPayments,
    khataParties,
    khataEntries,
    cashbookEntries,
    heldBills,
    store,
    categories: mergedCategories.length > 0 ? mergedCategories : local.categories,
    shift,
    shiftHistory,
    currency: preferRemote && !dirty.store ? remote.currency : local.currency,
    hideProfit: preferRemote && !dirty.store ? remote.hideProfit : local.hideProfit,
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
    ...(mergedBusinessDatasets && Object.keys(mergedBusinessDatasets).length > 0
      ? { businessDatasets: mergedBusinessDatasets }
      : {}),
  };
}

export interface ReconcileServerSaveResult {
  blockedEmptyOverwrite: boolean;
  merged: boolean;
  nextRevision: number;
  posData: PosStateData;
  storeConfigured: boolean;
}

/**
 * Authoritative server-side store state reconciliation:
 * - Blocks accidental blank-state overwrites over real persisted store data (unless forceReset).
 * - Accepts sequential up-to-date saves directly (preserving intentional deletions cleanly).
 * - Merges stale/concurrent multi-device saves non-destructively while honoring pendingDeletes & dirtyIds.
 */
export function reconcileServerStateSave(params: {
  currentOnServer: PosStateData | null;
  currentStoreConfigured: boolean;
  currentRevision: number;
  incoming: PosStateData;
  incomingStoreConfigured: boolean;
  baseRevision?: number | null;
  pendingDeletes?: unknown;
  dirtyIds?: unknown;
  forceReset?: boolean;
}): ReconcileServerSaveResult {
  const safeCurrentRev = Math.max(0, Math.floor(Number(params.currentRevision) || 0));
  const safeBaseRev =
    params.baseRevision === null || params.baseRevision === undefined
      ? null
      : Math.max(0, Math.floor(Number(params.baseRevision) || 0));

  if (
    params.currentOnServer &&
    isDestructiveEmptyOverwrite({
      nextData: params.incoming,
      remoteData: params.currentOnServer,
      forceReset: params.forceReset,
    })
  ) {
    return {
      blockedEmptyOverwrite: true,
      merged: true,
      nextRevision: safeCurrentRev,
      posData: params.currentOnServer,
      storeConfigured: params.currentStoreConfigured,
    };
  }

  // First write or explicit reset/restore
  if (!params.currentOnServer || params.forceReset) {
    return {
      blockedEmptyOverwrite: false,
      merged: false,
      nextRevision: safeCurrentRev + 1,
      posData: params.incoming,
      storeConfigured:
        params.incomingStoreConfigured || !isStoreDetailsUnconfigured(params.incoming.store),
    };
  }

  // Concurrent or sequential edit: merge non-destructively so neither device loses
  // sales, medicines, or khata entries.
  const deletes = normalizePendingDeletes(params.pendingDeletes);
  const dirty = deserializeDirtyIds(params.dirtyIds);

  const mergedData = mergePosStatesNonDestructive({
    local: params.incoming,
    remote: params.currentOnServer,
    pendingDeletes: deletes,
    dirtyIds: dirty,
    preferRemoteForClean: false,
    trustRemoteDeletions: false,
  });

  return {
    blockedEmptyOverwrite: false,
    merged: true,
    nextRevision: safeCurrentRev + 1,
    posData: mergedData,
    storeConfigured:
      params.currentStoreConfigured ||
      params.incomingStoreConfigured ||
      !isStoreDetailsUnconfigured(mergedData.store),
  };
}

/**
 * Determines whether a Google Drive auto-backup snapshot is strictly newer than
 * both the last snapshot applied by this device and the last snapshot uploaded
 * by this device, preventing infinite sync echo loops.
 */
export function shouldApplyRemoteDriveSnapshot(params: {
  remoteModifiedTime: string | null | undefined;
  lastAppliedModifiedTime?: string | null;
  lastPushedModifiedTime?: string | null;
  force?: boolean;
}): boolean {
  const remoteMs = params.remoteModifiedTime ? Date.parse(params.remoteModifiedTime) : NaN;
  if (!Number.isFinite(remoteMs)) return Boolean(params.force);
  if (params.force) return true;

  const appliedMs = params.lastAppliedModifiedTime
    ? Date.parse(params.lastAppliedModifiedTime)
    : NaN;
  const pushedMs = params.lastPushedModifiedTime
    ? Date.parse(params.lastPushedModifiedTime)
    : NaN;

  const latestKnown = Math.max(
    Number.isFinite(appliedMs) ? appliedMs : 0,
    Number.isFinite(pushedMs) ? pushedMs : 0
  );

  if (latestKnown === 0) return true;
  // Require > 200ms delta to absorb minor timestamp rounding on Google Drive API responses
  return remoteMs > latestKnown + 200;
}

/**
 * Resolves initial boot/refresh direction between Google Drive AutoBackup and
 * local server state so stale containers pull from Drive while newer local
 * saves push to Drive without getting overwritten.
 */
export function resolveDriveVsLocalSyncDirection(params: {
  driveModifiedTime: string | null | undefined;
  localSavedAt: string | null | undefined;
  hasLocalSnapshot: boolean;
}): 'pull_drive' | 'push_drive' | 'in_sync' {
  const driveMs = safeDateMs(params.driveModifiedTime);
  const localMs = safeDateMs(params.localSavedAt);

  if (!params.hasLocalSnapshot) {
    return driveMs > 0 ? 'pull_drive' : 'in_sync';
  }
  if (driveMs === 0) {
    return 'push_drive';
  }
  if (localMs === 0) {
    return 'pull_drive';
  }
  if (driveMs > localMs + 200) {
    return 'pull_drive';
  }
  if (localMs > driveMs + 200) {
    return 'push_drive';
  }
  return 'in_sync';
}

export interface RemoteVersionCheckParams {
  remoteRevision?: number | null;
  remoteSavedAt?: string | null;
  localRevision?: number | null;
  localSavedAt?: string | null;
  updatedByClientId?: string | null;
  localClientId?: string | null;
  force?: boolean;
}

/**
 * Determines whether an incoming server/WS/SSE store update should be applied on
 * this device. Handles:
 * - Self-echo filtering (same clientId)
 * - Normal monotonic revision progression (remoteRevision > localRevision)
 * - Server cold-starts / container restarts where server revision resets lower
 *   than the browser's cached revision while savedAt is strictly newer.
 */
export function shouldAcceptRemoteStoreVersion(params: RemoteVersionCheckParams): boolean {
  if (
    params.updatedByClientId &&
    params.localClientId &&
    params.updatedByClientId === params.localClientId
  ) {
    return false;
  }
  if (params.force) return true;

  const remoteRev = Math.max(0, Math.floor(Number(params.remoteRevision) || 0));
  const localRev = Math.max(0, Math.floor(Number(params.localRevision) || 0));
  if (remoteRev > localRev) {
    return true;
  }

  const remoteMs = safeDateMs(params.remoteSavedAt);
  const localMs = safeDateMs(params.localSavedAt);
  if (remoteMs > 0 && (localMs === 0 || remoteMs > localMs + 250)) {
    return true;
  }

  return localRev === 0 && remoteRev >= 1;
}

function normalizeHostPort(rawHost: string): string {
  const clean = String(rawHost || '').trim().toLowerCase();
  if (!clean) return '';
  return clean.replace(/:(80|443)$/, '');
}

/**
 * Validates WebSocket upgrade Origin headers across reverse proxies (which may
 * rewrite Host to an internal loopback address while preserving Origin).
 */
export function isTrustedWsUpgradeOrigin(params: {
  origin?: string | null;
  forwardedHost?: string | null;
  host?: string | null;
}): boolean {
  if (!params.origin || typeof params.origin !== 'string') return true;

  let originHost = '';
  try {
    originHost = normalizeHostPort(new URL(params.origin).host);
  } catch {
    return false;
  }
  if (!originHost) return false;

  const candidates = [
    ...String(params.forwardedHost || '').split(','),
    ...String(params.host || '').split(','),
  ]
    .map(normalizeHostPort)
    .filter(Boolean);

  if (candidates.length === 0) return false;
  if (candidates.includes(originHost)) return true;

  // Reverse proxies often forward Host as internal loopback/listen address on upgrade
  const isInternalProxyHost = candidates.some(
    (c) =>
      c.startsWith('localhost') ||
      c.startsWith('127.0.0.1') ||
      c.startsWith('0.0.0.0') ||
      c.startsWith('[::1]')
  );
  return isInternalProxyHost;
}

export type SyncFailureReason =
  | 'offline'
  | 'auth_expired'
  | 'payload_too_large'
  | 'server_error'
  | 'network_error'
  | null;

export function classifySyncHttpStatus(status: number): SyncFailureReason {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return 'auth_expired';
  if (status === 413) return 'payload_too_large';
  return 'server_error';
}

export function getSyncFailureToast(reason: SyncFailureReason): {
  message: string;
  type: 'info' | 'warning' | 'error';
} {
  switch (reason) {
    case 'offline':
      return {
        message: 'Saved locally on this device (offline). Changes will sync automatically once connected.',
        type: 'info',
      };
    case 'auth_expired':
      return {
        message: 'Sync session expired. Please sign in to reconnect and sync your pending changes.',
        type: 'info',
      };
    case 'payload_too_large':
      return {
        message: 'Store backup is too large for live sync. Reduce custom logo/QR image size or use Download .json.',
        type: 'warning',
      };
    case 'network_error':
      return {
        message: 'Could not reach the sync server. Your data is safely saved on this device and will retry automatically.',
        type: 'warning',
      };
    case 'server_error':
    default:
      return {
        message: 'Server sync is temporarily unavailable. Your data is safely saved on this device and will retry automatically.',
        type: 'warning',
      };
  }
}
