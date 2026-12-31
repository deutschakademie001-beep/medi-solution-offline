import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearPersistedNavigationState,
  computeUiNavigationDepth,
  normalizeNavigationState,
  POS_HISTORY_BASE_KEY,
  POS_HISTORY_GUARD_KEY,
  readPersistedNavigationState,
  resolveBackNavigationAction,
  resolveHistoryGuardBootPlan,
  shouldBlockRootExit,
  writePersistedNavigationState,
  type BackNavSnapshot,
  type StorageLike,
} from './backNavigation.ts';

function createBaseSnapshot(overrides: Partial<BackNavSnapshot> = {}): BackNavSnapshot {
  return {
    isAuthenticated: true,
    confirmDialogOpen: false,
    calcModalOpen: false,
    activePrintDocOpen: false,
    editDiscountSaleOpen: false,
    medicineModalOpen: false,
    qtyModalOpen: false,
    udhaarPayAccountOpen: false,
    statementAccountOpen: false,
    heldBillsModalOpen: false,
    storeModalOpen: false,
    shiftModalOpen: false,
    backupModalOpen: false,
    mobileMenuOpen: false,
    activeTab: 'pos',
    posMobilePane: 'catalog',
    ...overrides,
  };
}

test('ignores back navigation when not authenticated', () => {
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({ isAuthenticated: false, activeTab: 'inventory', calcModalOpen: true })
    ),
    'ignore'
  );
});

test('closes topmost nested modals before underlying modals', () => {
  // Confirm dialog overrides everything
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        confirmDialogOpen: true,
        calcModalOpen: true,
        heldBillsModalOpen: true,
        activeTab: 'inventory',
      })
    ),
    'close_confirm'
  );

  // Barcode scanner closes before medicine modal / confirm dialog overrides scanner
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        barcodeScannerOpen: true,
        medicineModalOpen: true,
        activeTab: 'inventory',
      })
    ),
    'close_barcode_scanner'
  );

  // Calculator opened inside MedicineModal closes calculator first
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        calcModalOpen: true,
        medicineModalOpen: true,
        activeTab: 'inventory',
      })
    ),
    'close_calc'
  );

  // Z-Report or Khata Statement print preview closes before Shift / Statement modal
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activePrintDocOpen: true,
        shiftModalOpen: true,
        statementAccountOpen: true,
        activeTab: 'udhaar',
      })
    ),
    'close_print'
  );

  // Edit discount opened inside Khata Statement closes before Statement modal
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        editDiscountSaleOpen: true,
        statementAccountOpen: true,
        activeTab: 'udhaar',
      })
    ),
    'close_edit_discount'
  );

  // Batch select modal closes after barcode scanner, and calculator closes before restock modal
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        batchSelectOpen: true,
        activeTab: 'pos',
      })
    ),
    'close_batch_select'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        calcModalOpen: true,
        restockModalOpen: true,
        activeTab: 'inventory',
      })
    ),
    'close_calc'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        restockModalOpen: true,
        activeTab: 'inventory',
      })
    ),
    'close_restock'
  );
});

test('closes mobile tools menu and qty keypad modal before navigating tabs', () => {
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        mobileMenuOpen: true,
        activeTab: 'sales',
      })
    ),
    'close_mobile_menu'
  );

  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        qtyModalOpen: true,
        activeTab: 'pos',
        posMobilePane: 'bill',
      })
    ),
    'close_qty_modal'
  );
});

test('returns from non-POS tabs (inventory, sales, alerts) back to POS page while udhaar stays in Khata', () => {
  for (const tab of ['inventory', 'sales', 'alerts'] as const) {
    assert.equal(
      resolveBackNavigationAction(createBaseSnapshot({ activeTab: tab, posMobilePane: 'bill' })),
      'go_pos_tab'
    );
  }
  assert.equal(
    resolveBackNavigationAction(createBaseSnapshot({ activeTab: 'udhaar', posMobilePane: 'bill' })),
    'at_pos_root'
  );
});

test('returns from mobile Current Bill pane back to Medicine Catalog', () => {
  assert.equal(
    resolveBackNavigationAction(createBaseSnapshot({ activeTab: 'pos', posMobilePane: 'bill' })),
    'go_pos_catalog'
  );
});

test('returns at_pos_root when already on POS catalog with no overlays', () => {
  assert.equal(
    resolveBackNavigationAction(createBaseSnapshot({ activeTab: 'pos', posMobilePane: 'catalog' })),
    'at_pos_root'
  );
});

test('shouldBlockRootExit requires two back presses within exit window', () => {
  assert.equal(shouldBlockRootExit(null, 1000), true);
  assert.equal(shouldBlockRootExit(0, 1000), true);
  // Within 2.5s window -> allow exit (false)
  assert.equal(shouldBlockRootExit(1000, 2200), false);
  // Boundary exactly 2500ms -> allow exit
  assert.equal(shouldBlockRootExit(1000, 3500), false);
  // After 2500ms window -> block exit again
  assert.equal(shouldBlockRootExit(1000, 3600), true);
});

test('computeUiNavigationDepth counts active view and stacked overlays', () => {
  assert.equal(computeUiNavigationDepth(createBaseSnapshot({ isAuthenticated: false })), 0);
  assert.equal(computeUiNavigationDepth(createBaseSnapshot()), 0);
  assert.equal(
    computeUiNavigationDepth(createBaseSnapshot({ activeTab: 'pos', posMobilePane: 'bill' })),
    1
  );
  assert.equal(computeUiNavigationDepth(createBaseSnapshot({ activeTab: 'inventory' })), 1);
  assert.equal(
    computeUiNavigationDepth(
      createBaseSnapshot({ activeTab: 'inventory', medicineModalOpen: true, calcModalOpen: true })
    ),
    3
  );
});

test('closes DigiKhata entry, cashbook, and add-party modals in nested order', () => {
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        khataEntryModalOpen: true,
        statementAccountOpen: true,
        activeTab: 'udhaar',
      })
    ),
    'close_khata_entry'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        cashbookEntryModalOpen: true,
        activeTab: 'udhaar',
      })
    ),
    'close_cashbook_entry'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        addPartyModalOpen: true,
        statementAccountOpen: true,
        activeTab: 'udhaar',
      })
    ),
    'close_add_party'
  );
  assert.equal(
    computeUiNavigationDepth(
      createBaseSnapshot({
        activeTab: 'udhaar',
        statementAccountOpen: true,
        khataEntryModalOpen: true,
      })
    ),
    2
  );
});

test('closes khata quick bill, stock adjustment, and barcode labels modals before returning to POS', () => {
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({ activeTab: 'udhaar', khataQuickBillOpen: true })
    ),
    'close_khata_quick_bill'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({ activeTab: 'inventory', stockAdjModalOpen: true })
    ),
    'close_stock_adj'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({ activeTab: 'inventory', barcodeLabelsOpen: true })
    ),
    'close_barcode_labels'
  );
});

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('persists and restores active main tab and sub-tabs across page refresh without jumping to POS', () => {
  const session = createMemoryStorage();
  const local = createMemoryStorage();

  // Default when empty is POS
  assert.deepEqual(readPersistedNavigationState(session, local), {
    activeTab: 'pos',
    businessSubTab: 'dashboard',
    accountingSubTab: 'expenses',
    khataSection: 'customers',
  });

  // Navigating into Business -> Cash, Bank & Loans -> Bank Accounts & QR
  writePersistedNavigationState({ activeTab: 'sales' }, session, local);
  writePersistedNavigationState({ businessSubTab: 'accounting' }, session, local);
  writePersistedNavigationState({ accountingSubTab: 'banks' }, session, local);

  // Page refresh reads the exact tab & sub-tabs back
  assert.deepEqual(readPersistedNavigationState(session, local), {
    activeTab: 'sales',
    businessSubTab: 'accounting',
    accountingSubTab: 'banks',
    khataSection: 'customers',
  });

  // Even if sessionStorage is cleared (e.g. mobile PWA background reload), localStorage preserves it
  const freshSession = createMemoryStorage();
  assert.equal(readPersistedNavigationState(freshSession, local).activeTab, 'sales');
  assert.equal(readPersistedNavigationState(freshSession, local).businessSubTab, 'accounting');
  assert.equal(readPersistedNavigationState(freshSession, local).accountingSubTab, 'banks');

  // Invalid values safely normalize to defaults
  assert.deepEqual(
    normalizeNavigationState({
      activeTab: 'unknown',
      businessSubTab: 'hacked',
      accountingSubTab: 'bad',
      khataSection: 'cashbook',
    }),
    {
      activeTab: 'pos',
      businessSubTab: 'dashboard',
      accountingSubTab: 'expenses',
      khataSection: 'cashbook',
    }
  );

  // Explicit lock/sign-out resets saved navigation state back to POS
  clearPersistedNavigationState(session, local);
  assert.equal(readPersistedNavigationState(session, local).activeTab, 'pos');
});

test('resolveHistoryGuardBootPlan preserves existing guard entry across page refresh so Back returns to POS', () => {
  // Brand new load -> mark base + push guard
  assert.deepEqual(resolveHistoryGuardBootPlan(null), {
    shouldReplaceBase: true,
    shouldPushGuard: true,
    initialGuardDepth: 1,
  });

  // Refresh while sitting on active guard entry -> do NOT clobber guardDepth to 0
  assert.deepEqual(
    resolveHistoryGuardBootPlan({
      [POS_HISTORY_GUARD_KEY]: true,
      guardDepth: 2,
    }),
    {
      shouldReplaceBase: false,
      shouldPushGuard: false,
      initialGuardDepth: 2,
    }
  );

  // Refresh while sitting on base entry -> keep base and push guard on top
  assert.deepEqual(
    resolveHistoryGuardBootPlan({
      [POS_HISTORY_BASE_KEY]: true,
      [POS_HISTORY_GUARD_KEY]: false,
      guardDepth: 0,
    }),
    {
      shouldReplaceBase: false,
      shouldPushGuard: true,
      initialGuardDepth: 1,
    }
  );
});

test('Khata back navigation unwinds bill detail, statement, bulk reminders, and sub-sections inside Khata before returning to POS', () => {
  // Bill detail closes before statement modal
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        statementAccountOpen: true,
        inspectedKhataBillOpen: true,
      })
    ),
    'close_khata_bill_detail'
  );

  // Print preview closes before bill detail / statement modal
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        statementAccountOpen: true,
        inspectedKhataBillOpen: true,
        activePrintDocOpen: true,
      })
    ),
    'close_print'
  );

  // Bulk reminders modal closes before leaving Khata
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        khataSection: 'suppliers',
        khataBulkRemindersOpen: true,
      })
    ),
    'close_khata_bulk_reminders'
  );

  // Suppliers / Cashbook inside Khata return to Khata Customers tab before going to POS
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        khataSection: 'suppliers',
      })
    ),
    'go_khata_customers'
  );
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        khataSection: 'cashbook',
      })
    ),
    'go_khata_customers'
  );

  // Once back at Khata Customers with no modals, Back guards root exit (stays in Khata, never leaves to POS)
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        khataSection: 'customers',
      })
    ),
    'at_pos_root'
  );

  // Depth increments for Khata sub-section + nested modals
  assert.equal(
    computeUiNavigationDepth(
      createBaseSnapshot({
        activeTab: 'udhaar',
        khataSection: 'suppliers',
        statementAccountOpen: true,
        inspectedKhataBillOpen: true,
      })
    ),
    3
  );
});

test('closes QuickAddStockModal before returning to Khata or POS root', () => {
  assert.equal(
    resolveBackNavigationAction(
      createBaseSnapshot({
        activeTab: 'udhaar',
        quickAddStockModalOpen: true,
      })
    ),
    'close_quick_add_stock'
  );
  assert.equal(
    computeUiNavigationDepth(
      createBaseSnapshot({
        activeTab: 'udhaar',
        quickAddStockModalOpen: true,
      })
    ),
    1
  );
});
