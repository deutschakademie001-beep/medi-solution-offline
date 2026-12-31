import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_HOLD_BILL_ID,
  buildAutoHeldBillFromDraft,
  clearPosSessionToken,
  computeSyncStatus,
  findLocalCredentialAccount,
  findLocalCredentialAccountByUid,
  getUserStorageKeys,
  hasMeaningfulWorkingDraft,
  isLikelyNetworkError,
  markSyncCompletedState,
  readPosSessionToken,
  recordLocalMutationState,
  removeAutoHeldBill,
  saveLocalCredentialAccount,
  savePosSessionToken,
  shouldPreferLocalCache,
  upsertAutoHeldBill,
  type PosWorkingDraft,
} from './offlineSupport';

test('getUserStorageKeys isolates browser storage keys per Gmail UID', () => {
  const keysA = getUserStorageKeys('uid-alpha-123');
  const keysB = getUserStorageKeys('uid-beta-456');

  assert.notEqual(keysA.cache, keysB.cache);
  assert.notEqual(keysA.pendingSync, keysB.pendingSync);
  assert.notEqual(keysA.storeConfigured, keysB.storeConfigured);
  assert.notEqual(keysA.workingDraft, keysB.workingDraft);
  assert.match(keysA.cache, /uid-alpha-123$/);
  assert.match(keysB.cache, /uid-beta-456$/);
  assert.match(keysA.storeConfigured, /uid-alpha-123$/);
});

test('offline queue state records mutations and clears cleanly on backup completion', () => {
  const initial = {
    pendingSync: false,
    pendingCount: 0,
    localUpdatedAt: null,
    lastBackupAt: null,
  };

  const afterFirst = recordLocalMutationState(initial, '2026-12-04T10:00:00.000Z');
  assert.equal(afterFirst.pendingSync, true);
  assert.equal(afterFirst.pendingCount, 1);
  assert.equal(afterFirst.localUpdatedAt, '2026-12-04T10:00:00.000Z');

  const afterSecond = recordLocalMutationState(afterFirst, '2026-12-04T10:05:00.000Z');
  assert.equal(afterSecond.pendingCount, 2);

  // If newer edits occurred mid-sync, pending flag remains active
  const midSync = markSyncCompletedState(afterSecond, '2026-12-04T10:06:00.000Z', true);
  assert.equal(midSync.pendingSync, true);
  assert.equal(midSync.lastBackupAt, '2026-12-04T10:06:00.000Z');

  // Once final sync completes with no newer edits, queue clears completely
  const completed = markSyncCompletedState(midSync, '2026-12-04T10:06:10.000Z', false);
  assert.equal(completed.pendingSync, false);
  assert.equal(completed.pendingCount, 0);
  assert.equal(completed.lastBackupAt, '2026-12-04T10:06:10.000Z');
});

test('computeSyncStatus reflects offline, syncing, pending, and synced accurately', () => {
  assert.equal(
    computeSyncStatus({ isOnline: false, syncingNow: false, pendingSync: true, pendingCount: 2 }),
    'offline'
  );
  assert.equal(
    computeSyncStatus({ isOnline: true, syncingNow: true, pendingSync: true, pendingCount: 2 }),
    'syncing'
  );
  assert.equal(
    computeSyncStatus({ isOnline: true, syncingNow: false, pendingSync: true, pendingCount: 1 }),
    'pending'
  );
  assert.equal(
    computeSyncStatus({ isOnline: true, syncingNow: false, pendingSync: false, pendingCount: 0 }),
    'synced'
  );
});

test('shouldPreferLocalCache protects unsynced offline changes from cloud overwrite', () => {
  assert.equal(
    shouldPreferLocalCache({ pendingSync: true, pendingCount: 0, hasLocalCache: true }),
    true
  );
  assert.equal(
    shouldPreferLocalCache({ pendingSync: false, pendingCount: 2, hasLocalCache: true }),
    true
  );
  assert.equal(
    shouldPreferLocalCache({ pendingSync: false, pendingCount: 0, hasLocalCache: true }),
    false
  );
  assert.equal(
    shouldPreferLocalCache({ pendingSync: true, pendingCount: 3, hasLocalCache: false }),
    false
  );
});

test('isLikelyNetworkError detects fetch network failures and aborts without flagging validation errors', () => {
  assert.equal(isLikelyNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isLikelyNetworkError(new DOMException('The operation was aborted', 'AbortError')), true);
  assert.equal(isLikelyNetworkError(new Error('Permission denied')), false);
});

test('buildAutoHeldBillFromDraft and upsertAutoHeldBill convert active cart drafts to HeldBills without duplicates', () => {
  const emptyDraft: PosWorkingDraft = {
    cart: [],
    customerName: '',
    customerPhone: '',
    doctorName: '',
    billDateInput: '2026-12-06T09:00',
    linkedKhataKey: null,
    overallDiscValue: 0,
    overallDiscType: 'rs',
    serviceFee: 0,
    serviceFeeNote: 'Injection / Service Fee',
    deliveryFee: 0,
    gstRate: 0,
    roundOffMode: 'exact',
    paymentMethod: 'Cash',
    cashTendered: '',
    updatedAt: '2026-12-06T09:00:00.000Z',
  };
  assert.equal(hasMeaningfulWorkingDraft(emptyDraft), false);
  assert.equal(buildAutoHeldBillFromDraft(emptyDraft), null);

  const activeDraft: PosWorkingDraft = {
    ...emptyDraft,
    customerName: 'Bilal Khan',
    customerPhone: '03001234567',
    cart: [
      {
        medId: 'M-1',
        name: 'Panadol 500mg',
        batch: 'B1',
        cost: 20,
        price: 30,
        qty: 2,
        discPct: 0,
        rx: false,
        maxStock: 50,
      },
    ],
  };
  assert.equal(hasMeaningfulWorkingDraft(activeDraft), true);

  const autoHeld = buildAutoHeldBillFromDraft(activeDraft, '2026-12-06T09:05:00.000Z');
  assert.ok(autoHeld);
  assert.equal(autoHeld.id, AUTO_HOLD_BILL_ID);
  assert.equal(autoHeld.customerName, 'Bilal Khan (Auto-Hold)');
  assert.equal(autoHeld.items.length, 1);

  const list1 = upsertAutoHeldBill([], autoHeld);
  assert.equal(list1.length, 1);

  // Second upsert replaces the existing auto-hold rather than duplicating
  const updatedAutoHeld = { ...autoHeld, customerPhone: '03219998877' };
  const list2 = upsertAutoHeldBill(list1, updatedAutoHeld);
  assert.equal(list2.length, 1);
  assert.equal(list2[0].customerPhone, '03219998877');

  const cleaned = removeAutoHeldBill(list2);
  assert.equal(cleaned.length, 0);
});

test('saveLocalCredentialAccount and findLocalCredentialAccount look up accounts by username or Gmail', () => {
  const store = new Map<string, string>();
  const prevStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
  });

  try {
    const verifier = 'v1:0123456789abcdef:' + 'a'.repeat(64);
    const saved = saveLocalCredentialAccount({
      uid: 'uid-citycare-1',
      email: 'CityCare@Gmail.com',
      username: 'CityCare_POS',
      phone: '0300-1234567',
      passwordVerifier: verifier,
      storeName: 'CityCare Pharmacy',
    });
    assert.ok(saved);
    assert.equal(saved.uid, 'uid-citycare-1');
    assert.equal(saved.phone, '0300-1234567');

    const byUsername = findLocalCredentialAccount('citycare_pos');
    assert.equal(byUsername?.uid, 'uid-citycare-1');
    assert.equal(byUsername?.passwordVerifier, verifier);

    const byHandle = findLocalCredentialAccount('@CityCare_POS');
    assert.equal(byHandle?.uid, 'uid-citycare-1');

    const byEmail = findLocalCredentialAccount('citycare@gmail.com');
    assert.equal(byEmail?.uid, 'uid-citycare-1');

    const byPhoneLocal = findLocalCredentialAccount('03001234567');
    assert.equal(byPhoneLocal?.uid, 'uid-citycare-1');

    const byPhoneIntl = findLocalCredentialAccount('+92 300 1234567');
    assert.equal(byPhoneIntl?.uid, 'uid-citycare-1');

    const byUid = findLocalCredentialAccountByUid('uid-citycare-1');
    assert.equal(byUid?.username, 'CityCare_POS');
    assert.equal(byUid?.phone, '0300-1234567');
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: prevStorage,
    });
  }
});

test('readPosSessionToken, savePosSessionToken, and clearPosSessionToken persist and clear device session tokens', () => {
  const store = new Map<string, string>();
  const prevStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
  });

  try {
    assert.equal(readPosSessionToken(), null);
    savePosSessionToken('  hmac.pos.token.v1  ');
    assert.equal(readPosSessionToken(), 'hmac.pos.token.v1');
    savePosSessionToken('');
    assert.equal(readPosSessionToken(), null);
    savePosSessionToken('second.token.v1');
    clearPosSessionToken();
    assert.equal(readPosSessionToken(), null);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: prevStorage,
    });
  }
});




