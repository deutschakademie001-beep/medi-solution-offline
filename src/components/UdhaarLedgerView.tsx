import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowUpRight,
  BookOpen,
  Building2,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  MessageCircle,
  PackagePlus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CashbookEntry,
  CurrencyCode,
  GroupedKhataAccount,
  KhataEntry,
  KhataParty,
  KhataPartyType,
  KhataPayment,
  Sale,
  SalesPeriod,
  StoreSettings,
  VyaparSettings,
} from '../types/pos';
import {
  readPersistedNavigationState,
  writePersistedNavigationState,
} from '../utils/backNavigation';
import {
  buildDigiKhataReminderText,
  buildWhatsAppShareUrl,
  computeCashbookSummary,
  formatMoney,
  getDefaultStore,
  getGroupedKhataAccounts,
  isDateDueToday,
  isDateOverdue,
  round2,
} from '../utils/posLogic';
import { getBusinessProfile, resolvePartyGroupsForBusiness } from '../utils/businessProfiles';

type DigiKhataSection = 'customers' | 'suppliers' | 'cashbook';
type KhataFilterMode = 'all' | 'pending' | 'overdue' | 'settled';

interface UdhaarLedgerViewProps {
  sales: Sale[];
  khataPayments: KhataPayment[];
  khataParties?: KhataParty[];
  khataEntries?: KhataEntry[];
  cashbookEntries?: CashbookEntry[];
  store?: StoreSettings;
  vyaparSettings?: VyaparSettings;
  currency: CurrencyCode;
  recentActivityMap?: Record<string, number>;
  highlightedKhataKey?: string | null;
  sortResetSeq?: number;
  posCart?: CartItem[];
  posCartGrandTotal?: number;
  onAddPosBillToCustomer?: (acc: GroupedKhataAccount) => void;
  onReceivePayment: (acc: GroupedKhataAccount) => void;
  onAddMedicineForCustomer: (name: string, phone: string) => void;
  onAddKhataBill?: (acc: GroupedKhataAccount) => void;
  onOpenStatement: (acc: GroupedKhataAccount) => void;
  onDeleteAccount?: (acc: GroupedKhataAccount) => void;
  onRenameCustomer?: (oldKey: string, newName: string, newPhone: string) => void;
  onAddParty?: (partyType: KhataPartyType) => void;
  onAddStock?: () => void;
  onEditParty?: (acc: GroupedKhataAccount) => void;
  onQuickEntry?: (acc: GroupedKhataAccount, entryType: 'gave' | 'got') => void;
  onAddCashbookEntry?: (entryType: 'in' | 'out') => void;
  onEditCashbookEntry?: (entry: CashbookEntry) => void;
  onPrintCashbook?: (period: SalesPeriod, includeAutoPos: boolean) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  section?: DigiKhataSection;
  onChangeSection?: (next: DigiKhataSection) => void;
  bulkRemindersOpen?: boolean;
  onBulkRemindersOpenChange?: (open: boolean) => void;
}

export const UdhaarLedgerView: React.FC<UdhaarLedgerViewProps> = ({
  sales,
  khataPayments,
  khataParties = [],
  khataEntries = [],
  cashbookEntries = [],
  store = getDefaultStore(),
  vyaparSettings,
  currency,
  recentActivityMap,
  highlightedKhataKey = null,
  sortResetSeq = 0,
  posCart = [],
  posCartGrandTotal = 0,
  onAddPosBillToCustomer,
  onReceivePayment,
  onAddMedicineForCustomer,
  onAddKhataBill,
  onOpenStatement,
  onDeleteAccount,
  onRenameCustomer,
  onAddParty,
  onAddStock,
  onEditParty,
  onQuickEntry,
  onAddCashbookEntry,
  onEditCashbookEntry,
  onPrintCashbook,
  onNotify,
  section: controlledSection,
  onChangeSection,
  bulkRemindersOpen: controlledBulkRemindersOpen,
  onBulkRemindersOpenChange,
}) => {
  const [internalSection, setInternalSection] = useState<DigiKhataSection>(
    () => readPersistedNavigationState().khataSection
  );
  const section = controlledSection ?? internalSection;
  const setSection = (next: DigiKhataSection) => {
    setInternalSection(next);
    onChangeSection?.(next);
  };

  useEffect(() => {
    writePersistedNavigationState({ khataSection: section });
  }, [section]);
  const [filterMode, setFilterMode] = useState<KhataFilterMode>('all');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [routeFilter, setRouteFilter] = useState<string>('ALL');
  const [salesmanFilter, setSalesmanFilter] = useState<string>('ALL');
  const [sortMode, setSortMode] = useState<'recent' | 'highest'>('recent');
  const [search, setSearch] = useState('');
  const [internalBulkRemindersOpen, setInternalBulkRemindersOpen] = useState(false);
  const bulkRemindersOpen = controlledBulkRemindersOpen ?? internalBulkRemindersOpen;
  const setBulkRemindersOpen = (open: boolean) => {
    setInternalBulkRemindersOpen(open);
    onBulkRemindersOpenChange?.(open);
  };
  const [bulkFilterOverdueOnly, setBulkFilterOverdueOnly] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editError, setEditError] = useState('');

  // Cashbook state
  const [cashPeriod, setCashPeriod] = useState<SalesPeriod>('daily');
  const [includeAutoPos, setIncludeAutoPos] = useState(true);

  useEffect(() => {
    if (sortResetSeq > 0) {
      setSortMode('recent');
    }
  }, [sortResetSeq]);

  const profile = getBusinessProfile(store);

  useEffect(() => {
    if (!profile.showRouteSalesman) {
      setRouteFilter('ALL');
      setSalesmanFilter('ALL');
    }
  }, [profile.showRouteSalesman]);

  useEffect(() => {
    if (!bulkRemindersOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBulkRemindersOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bulkRemindersOpen]);

  const allAccounts = useMemo(
    () =>
      getGroupedKhataAccounts(
        sales,
        khataPayments,
        recentActivityMap,
        khataParties,
        khataEntries
      ),
    [sales, khataPayments, recentActivityMap, khataParties, khataEntries]
  );

  const customerAccounts = useMemo(
    () => allAccounts.filter((a) => a.partyType !== 'supplier'),
    [allAccounts]
  );

  const supplierAccounts = useMemo(
    () => allAccounts.filter((a) => a.partyType === 'supplier'),
    [allAccounts]
  );

  const totalReceivable = useMemo(
    () => round2(allAccounts.reduce((sum, a) => sum + (Number(a.pendingBalance) || 0), 0)),
    [allAccounts]
  );

  const totalPayable = useMemo(
    () => round2(allAccounts.reduce((sum, a) => sum + (Number(a.payableBalance) || 0), 0)),
    [allAccounts]
  );

  const collectedToday = useMemo(() => {
    const todayStr = new Date().toDateString();
    const fifoToday = khataPayments
      .filter((p) => new Date(p.date).toDateString() === todayStr)
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const manualGotToday = khataEntries
      .filter(
        (e) =>
          e.partyType === 'customer' &&
          e.entryType === 'got' &&
          new Date(e.date).toDateString() === todayStr
      )
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    return round2(fifoToday + manualGotToday);
  }, [khataPayments, khataEntries]);

  const activePartyList = section === 'suppliers' ? supplierAccounts : customerAccounts;

  const isAccountPending = (acc: GroupedKhataAccount) =>
    acc.pendingBalance > 0.009 || acc.payableBalance > 0.009;

  const isAccountOverdueOrDue = (acc: GroupedKhataAccount) =>
    isAccountPending(acc) && (isDateOverdue(acc.dueDate) || isDateDueToday(acc.dueDate));

  const pendingInSection = useMemo(
    () => activePartyList.filter((a) => isAccountPending(a)),
    [activePartyList]
  );
  const overdueInSection = useMemo(
    () => activePartyList.filter((a) => isAccountOverdueOrDue(a)),
    [activePartyList]
  );
  const settledInSection = useMemo(
    () => activePartyList.filter((a) => !isAccountPending(a)),
    [activePartyList]
  );

  const availableGroups = useMemo(() => {
    const base = resolvePartyGroupsForBusiness(vyaparSettings?.partyGroups, store);
    const found = activePartyList.map((a) => String(a.partyGroup || '').trim()).filter(Boolean);
    return Array.from(new Set([...base, ...found]));
  }, [activePartyList, vyaparSettings?.partyGroups, store]);

  const availableRoutes = useMemo(() => {
    const found = activePartyList.map((a) => String(a.routeArea || '').trim()).filter(Boolean);
    return Array.from(new Set(found)).sort((a, b) => a.localeCompare(b));
  }, [activePartyList]);

  const availableSalesmen = useMemo(() => {
    const found = activePartyList.map((a) => String(a.salesmanName || '').trim()).filter(Boolean);
    return Array.from(new Set(found)).sort((a, b) => a.localeCompare(b));
  }, [activePartyList]);

  const visibleAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      filterMode === 'pending'
        ? pendingInSection
        : filterMode === 'overdue'
        ? overdueInSection
        : filterMode === 'settled'
        ? settledInSection
        : activePartyList;

    const filteredBase = base.filter((a) => {
      if (groupFilter !== 'ALL' && (a.partyGroup || '').toLowerCase() !== groupFilter.toLowerCase()) {
        return false;
      }
      if (
        profile.showRouteSalesman &&
        routeFilter !== 'ALL' &&
        (a.routeArea || '').toLowerCase() !== routeFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        profile.showRouteSalesman &&
        salesmanFilter !== 'ALL' &&
        (a.salesmanName || '').toLowerCase() !== salesmanFilter.toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    const sorted =
      sortMode === 'highest'
        ? [...filteredBase].sort((a, b) => {
            const balA = Math.max(a.pendingBalance, a.payableBalance);
            const balB = Math.max(b.pendingBalance, b.payableBalance);
            if (balB !== balA) return balB - balA;
            if (b.lastActivityAt !== a.lastActivityAt) return b.lastActivityAt - a.lastActivityAt;
            return a.displayName.localeCompare(b.displayName);
          })
        : filteredBase;

    if (!q) return sorted;
    return sorted.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        (a.phone || '').toLowerCase().includes(q) ||
        (a.taxId || '').toLowerCase().includes(q) ||
        (a.partyGroup || '').toLowerCase().includes(q) ||
        (a.routeArea || '').toLowerCase().includes(q) ||
        (a.salesmanName || '').toLowerCase().includes(q) ||
        (a.address || '').toLowerCase().includes(q) ||
        a.bills.some(
          (b) =>
            (b.id || '').toLowerCase().includes(q) ||
            b.items.some((it) => (it.name || '').toLowerCase().includes(q))
        ) ||
        a.manualEntries.some((e) => (e.note || '').toLowerCase().includes(q))
    );
  }, [
    filterMode,
    groupFilter,
    routeFilter,
    salesmanFilter,
    sortMode,
    activePartyList,
    pendingInSection,
    overdueInSection,
    settledInSection,
    search,
    profile.showRouteSalesman,
  ]);

  const cashbookSummary = useMemo(
    () =>
      computeCashbookSummary({
        sales,
        khataPayments,
        khataEntries,
        cashbookEntries,
        period: cashPeriod,
        includeAutoPosCash: includeAutoPos,
      }),
    [sales, khataPayments, khataEntries, cashbookEntries, cashPeriod, includeAutoPos]
  );

  const startEditingAccount = (acc: GroupedKhataAccount) => {
    if (onEditParty) {
      onEditParty(acc);
      return;
    }
    setEditingKey(acc.key);
    const isUnnamedUdhaar = /^walk-in udhaar\b/i.test(acc.displayName);
    setEditName(isUnnamedUdhaar ? '' : acc.displayName);
    setEditPhone(acc.phone || '');
    setEditError('');
  };

  const handleSaveRename = (oldKey: string) => {
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('Please enter customer name.');
      return;
    }
    if (!onRenameCustomer) return;
    onRenameCustomer(oldKey, trimmedName, editPhone.trim());
    setEditingKey(null);
    setEditError('');
  };

  return (
    <div className="space-y-4">
      {/* DigiKhata Section Navigation */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => {
              setSection('customers');
              setFilterMode('all');
            }}
            className={`min-h-[38px] px-1.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              section === 'customers'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Customers ({customerAccounts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSection('suppliers');
              setFilterMode('all');
            }}
            className={`min-h-[38px] px-1.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              section === 'suppliers'
                ? 'bg-indigo-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Suppliers ({supplierAccounts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('cashbook')}
            className={`min-h-[38px] px-1.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              section === 'cashbook'
                ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Cashbook</span>
          </button>
        </div>

        {(onAddStock || (onAddParty && (section === 'customers' || section === 'suppliers'))) && (
          <div
            className={`grid gap-2 w-full lg:w-auto sm:flex sm:items-center shrink-0 ${
              onAddStock && onAddParty && (section === 'customers' || section === 'suppliers')
                ? 'grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            {onAddStock && (
              <button
                type="button"
                onClick={onAddStock}
                data-testid="khata-add-stock-btn"
                className="min-h-[38px] px-3.5 rounded-xl border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <PackagePlus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Add Stock</span>
              </button>
            )}

            {onAddParty && (section === 'customers' || section === 'suppliers') && (
              <button
                type="button"
                onClick={() => onAddParty(section === 'suppliers' ? 'supplier' : 'customer')}
                className={`min-h-[38px] px-3.5 rounded-xl text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  section === 'suppliers'
                    ? 'bg-indigo-700 hover:bg-indigo-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>{section === 'suppliers' ? 'Add Supplier' : 'Add Customer'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* CUSTOMERS & SUPPLIERS DIRECTORY */}
      {(section === 'customers' || section === 'suppliers') && (
        <>
          {/* Active POS Bill Ready Banner — lets user attach their POS bill straight into any existing customer Khata */}
          {section === 'customers' && posCart.length > 0 && onAddPosBillToCustomer && (
            <div className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/45 border border-emerald-300 dark:border-emerald-700/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                    Active POS Bill Ready ({posCart.length} {posCart.length === 1 ? 'item' : 'items'} ·{' '}
                    <span className="font-mono tabular-nums">{formatMoney(posCartGrandTotal, currency)}</span>)
                  </div>
                  <div className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 truncate">
                    {posCart.map((c) => `${c.name} ×${c.qty}`).join(', ')}
                  </div>
                </div>
              </div>
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200 shrink-0">
                Tap <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-extrabold">Add POS Bill</span> on any customer below or inside their Ledger
              </div>
            </div>
          )}

          {/* KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-rose-50/70 dark:bg-rose-950/35 rounded-2xl border border-rose-200 dark:border-rose-800/80 p-3.5 sm:p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Maine Lene Hain (You Will Get)
              </div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold text-rose-800 dark:text-rose-200 tabular-nums truncate">
                {formatMoney(totalReceivable, currency)}
              </div>
              <div className="mt-0.5 text-xs text-rose-700/80 dark:text-rose-400">
                {(() => {
                  const count = allAccounts.filter((a) => a.pendingBalance > 0.009).length;
                  return `Across ${count} receivable ${count === 1 ? 'account' : 'accounts'}`;
                })()}
              </div>
            </div>

            <div className="bg-indigo-50/70 dark:bg-indigo-950/35 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 p-3.5 sm:p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
                Left to Give (Maine Dene)
              </div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold text-indigo-900 dark:text-indigo-200 tabular-nums truncate">
                {formatMoney(totalPayable, currency)}
              </div>
              <div className="mt-0.5 text-xs text-indigo-700/80 dark:text-indigo-400">
                {(() => {
                  const count = allAccounts.filter((a) => a.payableBalance > 0.009).length;
                  return `Across ${count} payable ${count === 1 ? 'account' : 'accounts'}`;
                })()}
              </div>
            </div>

            <div className="bg-emerald-50/70 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-3.5 sm:p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Collected Today (Wasool)
              </div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums truncate">
                {formatMoney(collectedToday, currency)}
              </div>
              <div className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                Customer repayments received today
              </div>
            </div>
          </div>

          {/* Filters, Groups & Search */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', `All (${activePartyList.length})`],
                      ['pending', `Pending (${pendingInSection.length})`],
                      ['overdue', `Overdue / Due (${overdueInSection.length})`],
                      ['settled', `Settled (${settledInSection.length})`],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      className={`min-h-[36px] px-2.5 sm:px-3 rounded-xl text-xs font-bold text-center whitespace-nowrap cursor-pointer ${
                        filterMode === mode
                          ? mode === 'overdue'
                            ? 'bg-rose-600 text-white'
                            : mode === 'pending'
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-900 dark:bg-emerald-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSortMode((prev) => (prev === 'recent' ? 'highest' : 'recent'))}
                    aria-label="Toggle Khata sort order"
                    className="flex-1 sm:flex-initial min-h-[36px] px-3 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center sm:justify-start gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ArrowDownUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{sortMode === 'recent' ? 'Sort: Latest Updated' : 'Sort: Highest Balance'}</span>
                  </button>
                  {pendingInSection.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBulkRemindersOpen(true)}
                      className="flex-1 sm:flex-initial min-h-[36px] px-3 rounded-xl text-xs font-extrabold bg-[#25D366] hover:bg-[#1ebe5d] text-white flex items-center justify-center sm:justify-start gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Bulk Reminders ({pendingInSection.length})</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex-1 lg:max-w-xs">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${section === 'suppliers' ? 'supplier' : 'customer'} name, phone, group, tax ID...`}
                  className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-xs focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Party Groups & Distributor Territory Filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
                  Party Group
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGroupFilter('ALL')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                      groupFilter === 'ALL'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    All Groups
                  </button>
                  {availableGroups.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGroupFilter(g)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        groupFilter === g
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              {profile.showRouteSalesman && (availableRoutes.length > 0 || availableSalesmen.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  {availableRoutes.length > 0 && (
                    <select
                      aria-label="Filter by route or area"
                      value={routeFilter}
                      onChange={(e) => setRouteFilter(e.target.value)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <option value="ALL">All Routes ({availableRoutes.length})</option>
                      {availableRoutes.map((r) => (
                        <option key={r} value={r}>
                          Route: {r}
                        </option>
                      ))}
                    </select>
                  )}
                  {availableSalesmen.length > 0 && (
                    <select
                      aria-label="Filter by salesman"
                      value={salesmanFilter}
                      onChange={(e) => setSalesmanFilter(e.target.value)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      <option value="ALL">All Salesmen ({availableSalesmen.length})</option>
                      {availableSalesmen.map((sm) => (
                        <option key={sm} value={sm}>
                          Salesman: {sm}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Account Cards */}
          {visibleAccounts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                No {section === 'suppliers' ? 'suppliers' : 'customers'} matched this view yet.
              </div>
              {onAddParty && (
                <button
                  type="button"
                  onClick={() => onAddParty(section === 'suppliers' ? 'supplier' : 'customer')}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{section === 'suppliers' ? 'Add First Supplier' : 'Add First Customer'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleAccounts.map((acc) => {
                const isSupplier = acc.partyType === 'supplier';
                const isUnnamedUdhaar = /^walk-in udhaar\b/i.test(acc.displayName);
                const isEditing = editingKey === acc.key;
                const isHighlighted = highlightedKhataKey === acc.key;
                const pendingDue = isAccountPending(acc);
                const overdue = pendingDue && isDateOverdue(acc.dueDate);
                const dueToday = pendingDue && !overdue && isDateDueToday(acc.dueDate);
                const latestBill = acc.bills[0];
                const latestEntry = acc.manualEntries[0];
                const whatsappHref = buildWhatsAppShareUrl(
                  acc.phone,
                  buildDigiKhataReminderText({ account: acc, store, currency })
                );

                return (
                  <div
                    key={acc.key}
                    data-khata-key={acc.key}
                    className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-all ${
                      isHighlighted
                        ? 'border-emerald-500 ring-2 ring-emerald-500/40 dark:border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/30'
                        : overdue
                        ? 'border-rose-300 dark:border-rose-700/80'
                        : pendingDue
                        ? 'border-amber-300 dark:border-amber-700/80'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      {isEditing ? (
                        <div className="space-y-1.5 bg-slate-50 dark:bg-slate-800/80 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => {
                                setEditName(e.target.value);
                                if (editError) setEditError('');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename(acc.key);
                                if (e.key === 'Escape') {
                                  setEditingKey(null);
                                  setEditError('');
                                }
                              }}
                              placeholder="Enter customer full name..."
                              autoFocus
                              className="flex-1 min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              value={editPhone}
                              onChange={(e) => setEditPhone(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename(acc.key);
                                if (e.key === 'Escape') {
                                  setEditingKey(null);
                                  setEditError('');
                                }
                              }}
                              placeholder="Phone (03XX-...)"
                              className="sm:w-40 min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono text-slate-800 dark:text-slate-100"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveRename(acc.key)}
                                className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Save</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingKey(null);
                                  setEditError('');
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          {editError && (
                            <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                              {editError}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onOpenStatement(acc)}
                            aria-label={`Open ledger for ${acc.displayName}`}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs sm:text-sm font-extrabold cursor-pointer transition-colors ${
                              isUnnamedUdhaar
                                ? 'bg-amber-100 dark:bg-amber-950/70 hover:bg-amber-200/80 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700'
                                : isSupplier
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-950 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-950 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {isSupplier ? (
                              <Building2 className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400 shrink-0" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                            )}
                            <span>{acc.displayName}</span>
                          </button>

                          {isHighlighted && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                              Updated
                            </span>
                          )}

                          {acc.dueDate && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                                overdue
                                  ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                  : dueToday
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <CalendarClock className="w-3 h-3" />
                              <span>{overdue ? `Overdue ${acc.dueDate}` : dueToday ? 'Due Today' : `Due ${acc.dueDate}`}</span>
                            </span>
                          )}

                          {profile.showCreditLimits &&
                            acc.creditLimit &&
                            acc.creditLimit > 0 &&
                            acc.pendingBalance > acc.creditLimit + 0.009 && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                                Over Limit ({formatMoney(acc.creditLimit, currency)})
                              </span>
                            )}

                          {profile.showWholesaleToggle && acc.defaultPriceTier === 'wholesale' && (
                            <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-[10px] font-extrabold uppercase">
                              Wholesale
                            </span>
                          )}

                          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {[
                              acc.partyGroup || '',
                              profile.showRouteSalesman && acc.routeArea ? `Route: ${acc.routeArea}` : '',
                              profile.showRouteSalesman && acc.salesmanName ? `Booker: ${acc.salesmanName}` : '',
                              profile.showCreditLimits &&
                              acc.creditLimit &&
                              acc.creditLimit > 0 &&
                              acc.pendingBalance <= acc.creditLimit + 0.009
                                ? `Limit: ${formatMoney(acc.creditLimit, currency)}`
                                : '',
                              acc.taxId ? `Tax ID: ${acc.taxId}` : '',
                              acc.phone || '',
                              acc.bills.length > 0 ? `${acc.bills.length} ${acc.bills.length === 1 ? 'bill' : 'bills'}` : '',
                              acc.manualEntries.length > 0
                                ? `${acc.manualEntries.length} ${acc.manualEntries.length === 1 ? 'entry' : 'entries'}`
                                : acc.bills.length === 0
                                ? 'New account'
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>

                          {(onEditParty || onRenameCustomer) && (
                            <button
                              type="button"
                              onClick={() => startEditingAccount(acc)}
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                                isUnnamedUdhaar
                                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                              }`}
                              title="Edit contact details"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>{isUnnamedUdhaar ? 'Set Name' : 'Edit'}</span>
                            </button>
                          )}
                        </div>
                      )}

                      <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums flex items-center gap-2 flex-wrap">
                        <span>
                          Gave:{' '}
                          <strong className="text-rose-700 dark:text-rose-400">
                            {formatMoney(acc.totalBilled, currency)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Got:{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {formatMoney(acc.totalPaidOnBills, currency)}
                          </strong>
                        </span>
                        {(latestBill || latestEntry) && (
                          <>
                            <span>·</span>
                            <span className="text-slate-500 dark:text-slate-400 truncate max-w-xs">
                              {latestEntry &&
                              (!latestBill ||
                                new Date(latestEntry.date).getTime() >= new Date(latestBill.date).getTime())
                                ? `Last: ${latestEntry.entryType === 'gave' ? 'Gave' : 'Got'} ${formatMoney(
                                    latestEntry.amount,
                                    currency
                                  )}${latestEntry.note ? ` (${latestEntry.note})` : ''}`
                                : latestBill
                                ? `Last: ${latestBill.id}`
                                : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
                      <div
                        className={`px-3.5 py-2 rounded-xl border flex sm:block items-center justify-between sm:text-right ${
                          acc.payableBalance > 0.009
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200'
                            : acc.pendingBalance > 0.009
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider">
                          {acc.payableBalance > 0.009
                            ? 'Left to Give'
                            : acc.pendingBalance > 0.009
                            ? 'Remaining'
                            : 'Settled'}
                        </div>
                        <div className="font-mono text-sm font-extrabold tabular-nums">
                          {formatMoney(
                            acc.payableBalance > 0.009 ? acc.payableBalance : acc.pendingBalance,
                            currency
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {onQuickEntry ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onQuickEntry(acc, 'gave')}
                              className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              <span>{isSupplier ? 'You Paid' : 'You Gave'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onQuickEntry(acc, 'got')}
                              className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              <span>{isSupplier ? 'Got Stock' : 'You Got'}</span>
                            </button>
                          </>
                        ) : (
                          acc.pendingBalance > 0.009 && (
                            <button
                              type="button"
                              onClick={() => onReceivePayment(acc)}
                              className="min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                              <span>Receive Payment</span>
                            </button>
                          )
                        )}

                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`WhatsApp reminder for ${acc.displayName}`}
                          title="Send WhatsApp Reminder"
                          className="min-h-[38px] px-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">WhatsApp</span>
                        </a>

                        {!isSupplier && posCart.length > 0 && onAddPosBillToCustomer && (
                          <button
                            type="button"
                            onClick={() => onAddPosBillToCustomer(acc)}
                            className="min-h-[38px] px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shadow-xs"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>Add POS Bill ({formatMoney(posCartGrandTotal, currency)})</span>
                          </button>
                        )}

                        {!isSupplier && onAddKhataBill && (
                          <button
                            type="button"
                            onClick={() => onAddKhataBill(acc)}
                            className="min-h-[38px] px-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>Add Bill</span>
                          </button>
                        )}

                        {!isSupplier && (
                          <button
                            type="button"
                            onClick={() => onAddMedicineForCustomer(acc.displayName, acc.phone)}
                            className="min-h-[38px] px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>POS Bill</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenStatement(acc)}
                          className="min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Ledger</span>
                        </button>

                        {onDeleteAccount && (
                          <button
                            type="button"
                            onClick={() => onDeleteAccount(acc)}
                            aria-label={`Delete Khata for ${acc.displayName}`}
                            title={`Delete ${acc.displayName}'s Khata`}
                            className="min-h-[38px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* DIGIKHATA CASHBOOK (ROZNAMCHA) */}
      {section === 'cashbook' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-emerald-50/70 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Today Cash In (+)
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-800 dark:text-emerald-200 tabular-nums">
                {formatMoney(cashbookSummary.todayIn, currency)}
              </div>
              <div className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                Period In: {formatMoney(cashbookSummary.periodIn, currency)}
              </div>
            </div>

            <div className="bg-rose-50/70 dark:bg-rose-950/35 rounded-2xl border border-rose-200 dark:border-rose-800/80 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                Today Cash Out (-)
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-rose-800 dark:text-rose-200 tabular-nums">
                {formatMoney(cashbookSummary.todayOut, currency)}
              </div>
              <div className="mt-0.5 text-xs text-rose-700 dark:text-rose-400">
                Period Out: {formatMoney(cashbookSummary.periodOut, currency)}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Cash in Hand
              </div>
              <div
                className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${
                  cashbookSummary.totalCashInHand >= 0
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {formatMoney(cashbookSummary.totalCashInHand, currency)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Today Net: {formatMoney(cashbookSummary.todayNet, currency)}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="grid grid-cols-2 min-[420px]:grid-cols-4 sm:flex items-center gap-1.5">
                {(
                  [
                    ['daily', 'Daily'],
                    ['weekly', 'Weekly'],
                    ['monthly', 'Monthly'],
                    ['all', 'All Time'],
                  ] as const
                ).map(([p, label]) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCashPeriod(p)}
                    className={`min-h-[36px] px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold text-center whitespace-nowrap cursor-pointer ${
                      cashPeriod === p
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAutoPos}
                  onChange={(e) => setIncludeAutoPos(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-700"
                />
                <span>Include POS Cash &amp; Khata</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              {onAddCashbookEntry && (
                <>
                  <button
                    type="button"
                    onClick={() => onAddCashbookEntry('in')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>+ Cash In</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddCashbookEntry('out')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>- Cash Out</span>
                  </button>
                </>
              )}
              {onPrintCashbook && (
                <button
                  type="button"
                  onClick={() => onPrintCashbook(cashPeriod, includeAutoPos)}
                  className="col-span-2 sm:col-span-1 min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>80mm Report</span>
                </button>
              )}
            </div>
          </div>

          {cashbookSummary.transactions.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs font-semibold text-slate-400 dark:text-slate-500">
              No cashbook transactions recorded for this period yet.
            </div>
          ) : (
            <div className="space-y-2">
              {cashbookSummary.transactions.map((tx) => {
                const isIn = tx.entryType === 'in';
                return (
                  <div
                    key={tx.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100">
                          {tx.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                          {tx.method}
                        </span>
                        {tx.source !== 'cashbook' && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                            Auto POS
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {new Date(tx.date).toLocaleString()}
                        {tx.subtitle ? ` · ${tx.subtitle}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`font-mono text-sm font-extrabold tabular-nums ${
                          isIn
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {isIn ? '+' : '-'}
                        {formatMoney(tx.amount, currency)}
                      </span>
                      {tx.source === 'cashbook' && tx.cashbookEntry && onEditCashbookEntry && (
                        <button
                          type="button"
                          onClick={() => onEditCashbookEntry(tx.cashbookEntry!)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* BULK OVERDUE & PAYMENT REMINDERS MODAL */}
      {bulkRemindersOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setBulkRemindersOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Bulk Payment Reminders ({section === 'suppliers' ? 'Suppliers' : 'Customers'})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Send WhatsApp / SMS payment reminders with one tap
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkRemindersOpen(false)}
                aria-label="Close bulk reminders modal"
                className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBulkFilterOverdueOnly(false)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    !bulkFilterOverdueOnly
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  All Pending ({pendingInSection.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBulkFilterOverdueOnly(true)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    bulkFilterOverdueOnly
                      ? 'bg-rose-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Overdue / Due ({overdueInSection.length})
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const list = bulkFilterOverdueOnly ? overdueInSection : pendingInSection;
                  const joined = list
                    .map((a) => `${a.displayName} (${a.phone || 'No Phone'}):\n${buildDigiKhataReminderText({ account: a, store, currency })}`)
                    .join('\n\n---\n\n');
                  navigator.clipboard
                    ?.writeText(joined)
                    .then(() => onNotify?.(`Copied ${list.length} reminder messages!`, 'success'))
                    .catch(() => onNotify?.('Clipboard unavailable.', 'warning'));
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy All Messages</span>
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1 min-h-0">
              {(bulkFilterOverdueOnly ? overdueInSection : pendingInSection).length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No accounts match this reminder filter.
                </div>
              ) : (
                (bulkFilterOverdueOnly ? overdueInSection : pendingInSection).map((acc) => {
                  const amt = Math.max(acc.pendingBalance, acc.payableBalance);
                  const customTpl = vyaparSettings?.reminderTemplate?.trim();
                  const msg = customTpl
                    ? customTpl
                        .replace(/\{name\}/gi, acc.displayName)
                        .replace(/\{amount\}/gi, formatMoney(amt, currency))
                        .replace(/\{store\}/gi, store.name || 'Our Store')
                        .replace(/\{dueDate\}/gi, acc.dueDate || 'today')
                    : buildDigiKhataReminderText({ account: acc, store, currency });
                  const waHref = buildWhatsAppShareUrl(acc.phone, msg);
                  return (
                    <div
                      key={acc.key}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-extrabold text-xs text-slate-900 dark:text-slate-100 truncate">
                            {acc.displayName} {acc.phone ? `· ${acc.phone}` : ''}
                          </div>
                          <div className="text-[11px] font-mono text-rose-700 dark:text-rose-400 tabular-nums">
                            Balance: {formatMoney(amt, currency)}
                            {acc.dueDate ? ` · Due ${acc.dueDate}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard
                                ?.writeText(msg)
                                .then(() => onNotify?.(`Copied reminder for ${acc.displayName}`, 'success'))
                                .catch(() => onNotify?.('Clipboard unavailable.', 'warning'));
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Copy
                          </button>
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Send</span>
                          </a>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {msg}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
