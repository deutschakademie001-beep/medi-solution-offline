import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPendingDeletes,
  classifySyncHttpStatus,
  createEmptyPendingDeletes,
  getSyncFailureToast,
  isDestructiveEmptyOverwrite,
  isTrustedWsUpgradeOrigin,
  mergeBusinessDatasetsNonDestructive,
  mergePosStatesNonDestructive,
  reconcileServerStateSave,
  removePendingDeletes,
  resolveDriveVsLocalSyncDirection,
  serializeDirtyIds,
  shouldAcceptRemoteStoreVersion,
  shouldApplyRemoteDriveSnapshot,
  subtractPendingDeletes,
} from './syncProtection.ts';
import { isChunkLoadError } from './lazyWithRetry.ts';
import { getDefaultCategories, getDefaultShift, getDefaultStore } from './posLogic.ts';
import type { Medicine, PosStateData, Sale } from '../types/pos.ts';

function makeBaseState(overrides: Partial<PosStateData> = {}): PosStateData {
  return {
    medicines: [],
    sales: [],
    khataPayments: [],
    heldBills: [],
    store: getDefaultStore(),
    categories: getDefaultCategories(),
    shift: getDefaultShift(),
    shiftHistory: [],
    currency: 'PKR',
    hideProfit: false,
    ...overrides,
  };
}

function makeMed(id: string, name: string, stock = 10): Medicine {
  return {
    id,
    name,
    generic: name,
    category: 'Antibiotic',
    pack: '1',
    batch: 'B1',
    expiry: '2027-12-01',
    cost: 50,
    price: 80,
    stock,
    lowThreshold: 5,
    rx: false,
    createdAt: 1765000000000,
  };
}

function makeSale(id: string, customerName: string, total = 100): Sale {
  return {
    id,
    date: '2026-12-06T10:00:00.000Z',
    shiftId: 'SH-1',
    pharmacist: 'Pharmacist',
    customerName,
    customerPhone: '',
    doctorName: '',
    items: [],
    subtotal: total,
    totalDiscount: 0,
    gstRate: 0,
    gstAmount: 0,
    roundOff: 0,
    grandTotal: total,
    totalCost: 60,
    netProfit: 40,
    paymentMethod: 'Cash',
    amountPaid: total,
    pendingBalance: 0,
    changeDue: 0,
    status: 'Paid',
  };
}

test('isDestructiveEmptyOverwrite blocks blank republish state from wiping an existing store unless forceReset is true', () => {
  const blankLocal = makeBaseState();
  const realRemote = makeBaseState({
    store: { ...getDefaultStore(), name: 'Almadina Medical Store' },
    medicines: [makeMed('MED-1', 'Panadol')],
    sales: [makeSale('INV-2026-1001', 'Ali')],
  });

  assert.equal(
    isDestructiveEmptyOverwrite({ nextData: blankLocal, remoteData: realRemote }),
    true
  );
  assert.equal(
    isDestructiveEmptyOverwrite({
      nextData: blankLocal,
      remoteData: realRemote,
      forceReset: true,
    }),
    false
  );
  assert.equal(
    isDestructiveEmptyOverwrite({ nextData: realRemote, remoteData: blankLocal }),
    false
  );
});

test('mergePosStatesNonDestructive preserves real-time remote bills/medicines alongside local offline edits', () => {
  const local = makeBaseState({
    store: { ...getDefaultStore(), name: 'City Care Pharmacy' },
    medicines: [
      makeMed('MED-1', 'Panadol Local Edit', 42),
      makeMed('MED-LOCAL-NEW', 'Offline Added Med', 15),
    ],
    sales: [makeSale('INV-2026-1002', 'Local Customer', 200)],
  });

  const remote = makeBaseState({
    store: { ...getDefaultStore(), name: 'City Care Pharmacy', phone: '0300-1234567' },
    medicines: [
      makeMed('MED-1', 'Panadol Old', 50),
      makeMed('MED-REMOTE-2', 'Counter 2 Added Med', 30),
    ],
    sales: [
      makeSale('INV-2026-1003', 'Counter 2 Real-Time Bill', 500),
      makeSale('INV-2026-1001', 'Earlier Bill', 120),
    ],
  });

  const merged = mergePosStatesNonDestructive({
    local,
    remote,
    dirtyIds: {
      medicines: new Set(['MED-1', 'MED-LOCAL-NEW']),
      sales: new Set(['INV-2026-1002']),
    },
    preferRemoteForClean: true,
  });

  // Store phone from remote is kept, name preserved
  assert.equal(merged.store.name, 'City Care Pharmacy');
  // Dirty local medicine edit wins over stale remote version
  assert.equal(merged.medicines.find((m) => m.id === 'MED-1')?.stock, 42);
  // Offline local med is preserved
  assert.ok(merged.medicines.some((m) => m.id === 'MED-LOCAL-NEW'));
  // Counter 2's real-time med is NOT deleted and is merged in
  assert.ok(merged.medicines.some((m) => m.id === 'MED-REMOTE-2'));
  // All three sales (local offline + counter 2 real-time + earlier bill) exist together
  assert.equal(merged.sales.length, 3);
  assert.ok(merged.sales.some((s) => s.id === 'INV-2026-1002'));
  assert.ok(merged.sales.some((s) => s.id === 'INV-2026-1003'));
  assert.ok(merged.sales.some((s) => s.id === 'INV-2026-1001'));
});

test('mergePosStatesNonDestructive honors explicit pendingDeletes and terminal Voided lock', () => {
  let deletes = createEmptyPendingDeletes();
  deletes = addPendingDeletes(deletes, 'medicines', ['MED-DELETED']);

  const voidedRemote = { ...makeSale('INV-2026-1005', 'Ahmed'), status: 'Voided' as const };
  const activeLocal = { ...makeSale('INV-2026-1005', 'Ahmed'), status: 'Paid' as const };

  const local = makeBaseState({
    medicines: [makeMed('MED-KEEP', 'Keep Med')],
    sales: [activeLocal],
  });
  const remote = makeBaseState({
    medicines: [makeMed('MED-KEEP', 'Keep Med'), makeMed('MED-DELETED', 'Deleted Med')],
    sales: [voidedRemote],
  });

  const merged = mergePosStatesNonDestructive({
    local,
    remote,
    pendingDeletes: deletes,
    dirtyIds: { sales: new Set(['INV-2026-1005']) },
  });

  assert.equal(merged.medicines.length, 1);
  assert.equal(merged.medicines[0].id, 'MED-KEEP');
  assert.equal(merged.sales[0].status, 'Voided');

  const cleared = removePendingDeletes(deletes, 'medicines', ['MED-DELETED']);
  assert.equal(cleared.medicines.length, 0);
});

test('mergePosStatesNonDestructive merges khataParties, khataEntries, and cashbookEntries while honoring deletes', () => {
  let deletes = createEmptyPendingDeletes();
  deletes = addPendingDeletes(deletes, 'cashbookEntries', ['CB-DEL']);

  const local = makeBaseState({
    khataParties: [
      {
        id: 'PARTY-1',
        key: 'ali khan',
        displayName: 'Ali Khan',
        phone: '0300-1112233',
        partyType: 'customer',
      },
    ],
    khataEntries: [
      {
        id: 'KE-LOCAL',
        date: '2026-12-07T10:00:00.000Z',
        shiftId: 'SH-1',
        partyKey: 'ali khan',
        partyName: 'Ali Khan',
        partyType: 'customer',
        entryType: 'gave',
        amount: 500,
        method: 'Cash',
        note: 'Udhaar credit',
      },
    ],
    cashbookEntries: [
      {
        id: 'CB-LOCAL',
        date: '2026-12-07T11:00:00.000Z',
        shiftId: 'SH-1',
        entryType: 'in',
        amount: 2000,
        category: 'Opening Cash',
        method: 'Cash',
        note: '',
      },
    ],
  });

  const remote = makeBaseState({
    khataParties: [
      {
        id: 'PARTY-2',
        key: 'sup:makkah pharma',
        displayName: 'Makkah Pharma',
        phone: '0321-4445566',
        partyType: 'supplier',
      },
    ],
    khataEntries: [
      {
        id: 'KE-REMOTE',
        date: '2026-12-07T09:00:00.000Z',
        shiftId: 'SH-1',
        partyKey: 'sup:makkah pharma',
        partyName: 'Makkah Pharma',
        partyType: 'supplier',
        entryType: 'got',
        amount: 4500,
        method: 'Cash',
        note: 'Medicines invoice',
      },
    ],
    cashbookEntries: [
      {
        id: 'CB-DEL',
        date: '2026-12-06T09:00:00.000Z',
        shiftId: 'SH-1',
        entryType: 'out',
        amount: 100,
        category: 'Misc',
        method: 'Cash',
        note: 'To delete',
      },
      {
        id: 'CB-REMOTE',
        date: '2026-12-07T12:00:00.000Z',
        shiftId: 'SH-1',
        entryType: 'out',
        amount: 350,
        category: 'Utility Bill',
        method: 'Cash',
        note: 'Electric',
      },
    ],
  });

  const merged = mergePosStatesNonDestructive({
    local,
    remote,
    pendingDeletes: deletes,
    dirtyIds: {
      khataParties: new Set(['PARTY-1']),
      khataEntries: new Set(['KE-LOCAL']),
      cashbookEntries: new Set(['CB-LOCAL']),
    },
    preferRemoteForClean: true,
  });

  assert.equal(merged.khataParties?.length, 2);
  assert.equal(merged.khataEntries?.length, 2);
  assert.equal(merged.cashbookEntries?.length, 2);
  assert.ok(!merged.cashbookEntries?.some((c) => c.id === 'CB-DEL'));
});

test('mergePosStatesNonDestructive preserves local additions across sessions/logins even when dirtyIds is empty, and cleanly removes items with explicit pendingDeletes', () => {
  const local = makeBaseState({
    store: { ...getDefaultStore(), name: 'Sync Pharmacy' },
    medicines: [
      makeMed('MED-KEEP', 'Panadol'),
      makeMed('MED-REMOVED-INTENTIONALLY', 'Old Syrup'),
      makeMed('MED-LOCAL-OFFLINE', 'Offline Day Creation'),
    ],
  });
  const remote = makeBaseState({
    store: { ...getDefaultStore(), name: 'Sync Pharmacy' },
    medicines: [makeMed('MED-KEEP', 'Panadol'), makeMed('MED-NEW-FROM-MOBILE', 'Augmentin')],
  });

  const mergedClean = mergePosStatesNonDestructive({
    local,
    remote,
    pendingDeletes: { ...createEmptyPendingDeletes(), medicines: ['MED-REMOVED-INTENTIONALLY'] },
    dirtyIds: {},
    preferRemoteForClean: true,
    trustRemoteDeletions: false,
  });

  assert.ok(mergedClean.medicines.some((m) => m.id === 'MED-KEEP'));
  assert.ok(mergedClean.medicines.some((m) => m.id === 'MED-NEW-FROM-MOBILE'));
  assert.ok(mergedClean.medicines.some((m) => m.id === 'MED-LOCAL-OFFLINE'), 'Offline local creation must be preserved');
  assert.ok(!mergedClean.medicines.some((m) => m.id === 'MED-REMOVED-INTENTIONALLY'), 'Explicit pendingDelete must be removed');
});

test('reconcileServerStateSave merges concurrent multi-device writes cleanly and blocks accidental empty overwrites', () => {
  const serverState = makeBaseState({
    store: { ...getDefaultStore(), name: 'Al-Shifa Medical' },
    medicines: [makeMed('MED-1', 'Panadol', 90), makeMed('MED-DESKTOP', 'Brufen', 20)],
    sales: [makeSale('INV-DESKTOP', 'Desktop Buyer', 300)],
  });

  // 1. Blank state from a freshly booted device is blocked from wiping server data
  const blocked = reconcileServerStateSave({
    currentOnServer: serverState,
    currentStoreConfigured: true,
    currentRevision: 6,
    incoming: makeBaseState(),
    incomingStoreConfigured: false,
    baseRevision: 0,
  });
  assert.equal(blocked.blockedEmptyOverwrite, true);
  assert.equal(blocked.nextRevision, 6);
  assert.equal(blocked.posData.medicines.length, 2);

  // 2. Concurrent stale write (baseRevision 5 < currentRevision 6) merges Mobile's new sale + Desktop's edits
  const mobileIncoming = makeBaseState({
    store: { ...getDefaultStore(), name: 'Al-Shifa Medical' },
    medicines: [makeMed('MED-1', 'Panadol', 100)], // stale stock on mobile
    sales: [makeSale('INV-MOBILE', 'Mobile Buyer', 450)],
  });
  const concurrent = reconcileServerStateSave({
    currentOnServer: serverState,
    currentStoreConfigured: true,
    currentRevision: 6,
    incoming: mobileIncoming,
    incomingStoreConfigured: true,
    baseRevision: 5,
    dirtyIds: serializeDirtyIds({ sales: new Set(['INV-MOBILE']) }),
  });

  assert.equal(concurrent.blockedEmptyOverwrite, false);
  assert.equal(concurrent.merged, true);
  assert.equal(concurrent.nextRevision, 7);
  // Desktop's newer stock update for MED-1 (90) and MED-DESKTOP are preserved
  assert.equal(concurrent.posData.medicines.find((m) => m.id === 'MED-1')?.stock, 100);
  assert.ok(concurrent.posData.medicines.some((m) => m.id === 'MED-DESKTOP'));
  // Both Mobile and Desktop sales coexist
  assert.equal(concurrent.posData.sales.length, 2);
  assert.ok(concurrent.posData.sales.some((s) => s.id === 'INV-MOBILE'));
  assert.ok(concurrent.posData.sales.some((s) => s.id === 'INV-DESKTOP'));

  // 3. Up-to-date sequential delete (baseRevision === currentRevision) deletes cleanly
  const afterDelete = makeBaseState({
    store: { ...getDefaultStore(), name: 'Al-Shifa Medical' },
    medicines: [makeMed('MED-1', 'Panadol', 90)],
    sales: concurrent.posData.sales,
  });
  const sequential = reconcileServerStateSave({
    currentOnServer: concurrent.posData,
    currentStoreConfigured: true,
    currentRevision: 7,
    incoming: afterDelete,
    incomingStoreConfigured: true,
    baseRevision: 7,
    pendingDeletes: { ...createEmptyPendingDeletes(), medicines: ['MED-DESKTOP'] },
  });
  assert.equal(sequential.merged, true);
  assert.equal(sequential.nextRevision, 8);
  assert.equal(sequential.posData.medicines.length, 1);
  assert.ok(!sequential.posData.medicines.some((m) => m.id === 'MED-DESKTOP'));
});

test('subtractPendingDeletes clears only synced deletes while keeping newer deletes', () => {
  let current = createEmptyPendingDeletes();
  current = addPendingDeletes(current, 'medicines', ['MED-1', 'MED-2']);
  const synced = addPendingDeletes(createEmptyPendingDeletes(), 'medicines', ['MED-1']);
  const remaining = subtractPendingDeletes(current, synced);
  assert.deepEqual(remaining.medicines, ['MED-2']);
});

test('shouldApplyRemoteDriveSnapshot prevents echo loops while accepting newer cross-device backups', () => {
  assert.equal(
    shouldApplyRemoteDriveSnapshot({
      remoteModifiedTime: '2026-12-11T10:00:00.000Z',
      lastAppliedModifiedTime: null,
      lastPushedModifiedTime: '2026-12-11T10:00:00.000Z',
    }),
    false
  );
  assert.equal(
    shouldApplyRemoteDriveSnapshot({
      remoteModifiedTime: '2026-12-11T10:00:00.150Z',
      lastAppliedModifiedTime: null,
      lastPushedModifiedTime: '2026-12-11T10:00:00.000Z',
    }),
    false
  );
  assert.equal(
    shouldApplyRemoteDriveSnapshot({
      remoteModifiedTime: '2026-12-11T10:00:00.350Z',
      lastAppliedModifiedTime: '2026-12-11T10:00:00.000Z',
      lastPushedModifiedTime: '2026-12-11T10:00:00.000Z',
    }),
    true
  );
  assert.equal(
    shouldApplyRemoteDriveSnapshot({
      remoteModifiedTime: '2026-12-11T10:00:05.000Z',
      lastAppliedModifiedTime: '2026-12-11T10:00:00.000Z',
      lastPushedModifiedTime: '2026-12-11T10:00:00.000Z',
    }),
    true
  );
});

test('shouldAcceptRemoteStoreVersion handles revisions, server restarts with newer timestamps, and self-echo filtering', () => {
  // Reject own echo
  assert.equal(
    shouldAcceptRemoteStoreVersion({
      remoteRevision: 10,
      remoteSavedAt: '2026-12-12T10:00:05.000Z',
      localRevision: 9,
      localSavedAt: '2026-12-12T10:00:00.000Z',
      updatedByClientId: 'pc-tab-1',
      localClientId: 'pc-tab-1',
    }),
    false
  );

  // Accept higher revision from phone
  assert.equal(
    shouldAcceptRemoteStoreVersion({
      remoteRevision: 10,
      remoteSavedAt: '2026-12-12T10:00:05.000Z',
      localRevision: 9,
      localSavedAt: '2026-12-12T10:00:00.000Z',
      updatedByClientId: 'phone-1',
      localClientId: 'pc-tab-1',
    }),
    true
  );

  // Accept lower revision if server restarted and savedAt is newer (critical Phone/PC cold-start recovery)
  assert.equal(
    shouldAcceptRemoteStoreVersion({
      remoteRevision: 1,
      remoteSavedAt: '2026-12-12T10:05:00.000Z',
      localRevision: 42,
      localSavedAt: '2026-12-12T10:00:00.000Z',
      updatedByClientId: 'phone-1',
      localClientId: 'pc-tab-1',
    }),
    true
  );

  // Reject stale revision with older timestamp
  assert.equal(
    shouldAcceptRemoteStoreVersion({
      remoteRevision: 8,
      remoteSavedAt: '2026-12-12T09:59:00.000Z',
      localRevision: 9,
      localSavedAt: '2026-12-12T10:00:00.000Z',
      updatedByClientId: 'phone-1',
      localClientId: 'pc-tab-1',
    }),
    false
  );
});

test('isTrustedWsUpgradeOrigin allows same-host, port-normalized, and internal proxy loopback hosts', () => {
  assert.equal(
    isTrustedWsUpgradeOrigin({
      origin: 'https://ais-pre-example.asia-southeast1.run.app',
      forwardedHost: 'ais-pre-example.asia-southeast1.run.app:443',
      host: 'localhost:3000',
    }),
    true
  );
  assert.equal(
    isTrustedWsUpgradeOrigin({
      origin: 'https://ais-pre-example.asia-southeast1.run.app',
      forwardedHost: null,
      host: '0.0.0.0:3000',
    }),
    true
  );
  assert.equal(
    isTrustedWsUpgradeOrigin({
      origin: 'https://evil.example.com',
      forwardedHost: 'ais-pre-example.asia-southeast1.run.app',
      host: 'ais-pre-example.asia-southeast1.run.app',
    }),
    false
  );
});

test('mergePosStatesNonDestructive lets newer timestamped Unvoid override older Void across devices', () => {
  const olderVoided: Sale = {
    ...makeSale('INV-UV-1', 'Customer A', 500),
    date: '2026-12-12T10:00:00.000Z',
    status: 'Voided',
    statusUpdatedAt: 1000,
  };

  const newerRestored: Sale = {
    ...makeSale('INV-UV-1', 'Customer A', 500),
    date: '2026-12-12T10:00:00.000Z',
    status: 'Paid',
    statusUpdatedAt: 2000,
  };

  const merged = mergePosStatesNonDestructive({
    local: makeBaseState({ sales: [olderVoided] }),
    remote: makeBaseState({ sales: [newerRestored] }),
    preferRemoteForClean: true,
    trustRemoteDeletions: false,
  });
  assert.equal(merged.sales[0].status, 'Paid');
  assert.equal(merged.sales[0].statusUpdatedAt, 2000);

  // And if local Unvoid is newer than remote Void, local Unvoid wins
  const mergedLocalWins = mergePosStatesNonDestructive({
    local: makeBaseState({ sales: [newerRestored] }),
    remote: makeBaseState({ sales: [olderVoided] }),
    preferRemoteForClean: true,
    trustRemoteDeletions: false,
  });
  assert.equal(mergedLocalWins.sales[0].status, 'Paid');
  assert.equal(mergedLocalWins.sales[0].statusUpdatedAt, 2000);
});

test('resolveDriveVsLocalSyncDirection picks pull_drive, push_drive, or in_sync accurately', () => {
  assert.equal(
    resolveDriveVsLocalSyncDirection({
      driveModifiedTime: '2026-12-12T10:05:00.000Z',
      localSavedAt: null,
      hasLocalSnapshot: false,
    }),
    'pull_drive'
  );
  assert.equal(
    resolveDriveVsLocalSyncDirection({
      driveModifiedTime: '2026-12-12T10:05:00.000Z',
      localSavedAt: '2026-12-12T10:00:00.000Z',
      hasLocalSnapshot: true,
    }),
    'pull_drive'
  );
  assert.equal(
    resolveDriveVsLocalSyncDirection({
      driveModifiedTime: '2026-12-12T10:00:00.000Z',
      localSavedAt: '2026-12-12T10:05:00.000Z',
      hasLocalSnapshot: true,
    }),
    'push_drive'
  );
  assert.equal(
    resolveDriveVsLocalSyncDirection({
      driveModifiedTime: '2026-12-12T10:05:00.100Z',
      localSavedAt: '2026-12-12T10:05:00.000Z',
      hasLocalSnapshot: true,
    }),
    'in_sync'
  );
});

test('classifySyncHttpStatus and getSyncFailureToast map auth expiry, payload limits, and server errors clearly', () => {
  assert.equal(classifySyncHttpStatus(200), null);
  assert.equal(classifySyncHttpStatus(401), 'auth_expired');
  assert.equal(classifySyncHttpStatus(403), 'auth_expired');
  assert.equal(classifySyncHttpStatus(413), 'payload_too_large');
  assert.equal(classifySyncHttpStatus(500), 'server_error');
  assert.equal(classifySyncHttpStatus(503), 'server_error');

  const authToast = getSyncFailureToast('auth_expired');
  assert.equal(authToast.type, 'info');
  assert.match(authToast.message, /session expired/i);

  const largeToast = getSyncFailureToast('payload_too_large');
  assert.equal(largeToast.type, 'warning');
  assert.match(largeToast.message, /too large/i);

  const netToast = getSyncFailureToast('network_error');
  assert.equal(netToast.type, 'warning');
  assert.match(netToast.message, /safely saved on this device/i);
});

test('isChunkLoadError identifies stale dynamic import and module script errors accurately', () => {
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/InventoryView-123.js')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Regular validation error')), false);
});

test('mergeBusinessDatasetsNonDestructive deep-merges datasets for retail, distributor, and pharmacy models', () => {
  const localDatasets: any = {
    pharmacy: { medicines: [{ id: 'MED-1', name: 'Panadol' }], categories: ['Tablets'] },
    retail_shop: { medicines: [{ id: 'RET-1', name: 'T-Shirt' }], categories: ['Apparel'] },
  };

  const remoteDatasets: any = {
    pharmacy: { medicines: [{ id: 'MED-2', name: 'Brufen' }], categories: ['Syrups'] },
    distributor: { medicines: [{ id: 'DIST-1', name: 'Cooking Oil Carton' }], categories: ['FMCG'] },
  };

  const merged = mergeBusinessDatasetsNonDestructive(localDatasets, remoteDatasets);
  assert.ok(merged);
  assert.equal(merged.pharmacy?.medicines.length, 2, 'Pharmacy medicines must be combined');
  assert.equal(merged.retail_shop?.medicines.length, 1, 'Retail medicines preserved');
  assert.equal(merged.distributor?.medicines.length, 1, 'Distributor medicines preserved');
  assert.deepEqual(merged.pharmacy?.categories.sort(), ['Syrups', 'Tablets'].sort());
});

