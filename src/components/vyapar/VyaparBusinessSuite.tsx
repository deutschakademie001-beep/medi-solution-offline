import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Globe,
  Landmark,
  LayoutDashboard,
  Lock,
  ShoppingBag,
} from 'lucide-react';
import type {
  AccountingEntry,
  BankAccount,
  BankTransaction,
  BillingDoc,
  ChequeRecord,
  CurrencyCode,
  GroupedKhataAccount,
  KhataPayment,
  LoanAccount,
  Medicine,
  OnlineStoreOrder,
  PosStateData,
  PurchaseDoc,
  Sale,
  SalesPeriod,
  StaffRole,
  VyaparSettings,
} from '../../types/pos';
import { canRoleAccessFeature, type VyaparReportTable } from '../../utils/vyaparLogic';
import { SalesProfitView } from '../SalesProfitView';
import { DashboardOverviewPanel } from './DashboardOverviewPanel';
import { BillingSuitePanel } from './BillingSuitePanel';
import { PurchaseSuitePanel } from './PurchaseSuitePanel';
import {
  AccountingBankPanel,
  type AccountingSubTab,
} from './AccountingBankPanel';
import { VyaparReportsPanel } from './VyaparReportsPanel';
import { OnlineStorePanel } from './OnlineStorePanel';
import {
  readPersistedNavigationState,
  writePersistedNavigationState,
} from '../../utils/backNavigation';
import { resolveBusinessType } from '../../utils/businessProfiles';

export type VyaparSuiteSubTab =
  | 'dashboard'
  | 'invoices'
  | 'billing'
  | 'purchases'
  | 'accounting'
  | 'reports'
  | 'online_store';

interface VyaparBusinessSuiteProps {
  state: PosStateData;
  currency: CurrencyCode;
  hideProfit: boolean;
  activeRole?: StaffRole;
  requestedSubTab?: {
    tab: VyaparSuiteSubTab;
    accountingSubTab?: AccountingSubTab;
    seq: number;
  } | null;
  khataAccounts: GroupedKhataAccount[];
  khataPayments: KhataPayment[];
  medicines: Medicine[];
  billingDocs: BillingDoc[];
  purchaseDocs: PurchaseDoc[];
  accountingEntries: AccountingEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  cheques: ChequeRecord[];
  loans: LoanAccount[];
  onlineOrders: OnlineStoreOrder[];
  vyaparSettings: VyaparSettings;
  // Existing SalesProfitView callbacks
  onViewReceipt: (sale: Sale) => void;
  onEditBill: (sale: Sale) => void;
  onEditDiscount: (sale: Sale) => void;
  onReturnSale?: (sale: Sale) => void;
  onOpenSaleReturn?: (sale?: Sale | null) => void;
  onVoidSale: (sale: Sale) => void;
  onUnvoidSale?: (sale: Sale) => void;
  onOpenReportPdf: (period: SalesPeriod) => void;
  // Vyapar Suite callbacks
  onCreateBillingDoc: (doc: BillingDoc) => void;
  onConvertBillingDocToSale: (
    doc: BillingDoc,
    paymentMethod: Sale['paymentMethod'],
    bankAccountId?: string
  ) => void;
  onDeleteBillingDoc: (doc: BillingDoc) => void;
  onPrintBillingDoc: (doc: BillingDoc) => void;
  onCreatePurchaseDoc: (doc: PurchaseDoc) => void;
  onConvertPoToBill: (po: PurchaseDoc) => void;
  onRecordPaymentOut: (params: {
    supplierName: string;
    supplierPhone: string;
    amount: number;
    paymentMode: PurchaseDoc['paymentMode'];
    bankAccountId?: string;
    linkedBillId?: string;
    note?: string;
  }) => void;
  onDeletePurchaseDoc: (doc: PurchaseDoc) => void;
  onPrintPurchaseDoc: (doc: PurchaseDoc) => void;
  onAddAccountingEntry: (entry: AccountingEntry) => void;
  onDeleteAccountingEntry: (entry: AccountingEntry) => void;
  onAddBankAccount: (acc: BankAccount) => void;
  onUpdateBankAccount?: (
    bankAccountId: string,
    updates: {
      bankName: string;
      accountTitle: string;
      accountNumber: string;
      ifscOrIban: string;
      upiOrRaastId: string;
      openingBalance: number;
    }
  ) => void;
  onDeleteBankAccount?: (bankAccountId: string) => void;
  onSetDefaultBankAccount?: (bankAccountId: string) => void;
  onBankTransferOrTx: (params: {
    bankAccountId: string;
    txType: 'deposit' | 'withdrawal' | 'transfer_out';
    amount: number;
    counterparty: string;
    referenceNo?: string;
    note?: string;
    targetBankAccountId?: string;
  }) => void;
  onUpdateBankTransaction?: (
    txId: string,
    updates: {
      bankAccountId: string;
      txType: BankTransaction['txType'];
      amount: number;
      counterparty: string;
      referenceNo?: string;
      note?: string;
    }
  ) => void;
  onDeleteBankTransaction?: (tx: BankTransaction) => void;
  onAddCheque: (cheque: ChequeRecord) => void;
  onUpdateChequeStatus: (cheque: ChequeRecord, status: ChequeRecord['status']) => void;
  onDeleteCheque: (cheque: ChequeRecord) => void;
  onAddLoan: (loan: LoanAccount) => void;
  onPayLoanEmi: (loan: LoanAccount) => void;
  onDeleteLoan: (loan: LoanAccount) => void;
  onPrintReport: (report: VyaparReportTable) => void;
  onCreateOnlineOrder: (order: OnlineStoreOrder) => void;
  onUpdateOrderStatus: (order: OnlineStoreOrder, status: OnlineStoreOrder['status']) => void;
  onConvertOrderToSale: (order: OnlineStoreOrder) => void;
  onDeleteOnlineOrder: (order: OnlineStoreOrder) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const VyaparBusinessSuite: React.FC<VyaparBusinessSuiteProps> = (props) => {
  const { activeRole = 'Admin' } = props;

  const tabs: Array<{
    id: VyaparSuiteSubTab;
    label: string;
    feature: Parameters<typeof canRoleAccessFeature>[1];
    icon: React.ComponentType<{ className?: string }>;
  }> = useMemo(
    () => [
      { id: 'dashboard', label: 'Dashboard', feature: 'sales_dashboard', icon: LayoutDashboard },
      { id: 'invoices', label: 'Sales Invoices', feature: 'sales_dashboard', icon: BarChart3 },
      { id: 'billing', label: 'Estimates & Orders', feature: 'sales_dashboard', icon: FileText },
      { id: 'purchases', label: 'Purchases', feature: 'purchases', icon: ShoppingBag },
      { id: 'accounting', label: 'Cash, Bank & Loans', feature: 'accounting_banking', icon: Landmark },
      { id: 'reports', label: 'Reports', feature: 'reports', icon: FileSpreadsheet },
      { id: 'online_store', label: 'Online Store', feature: 'online_store', icon: Globe },
    ],
    []
  );

  const firstAllowedTab = useMemo(
    () => tabs.find((t) => canRoleAccessFeature(activeRole, t.feature))?.id || 'dashboard',
    [tabs, activeRole]
  );

  const [subTab, setSubTab] = useState<VyaparSuiteSubTab>(() => {
    if (props.requestedSubTab?.tab) return props.requestedSubTab.tab;
    const saved = readPersistedNavigationState().businessSubTab;
    const savedMeta = tabs.find((t) => t.id === saved);
    if (savedMeta && canRoleAccessFeature(activeRole, savedMeta.feature)) {
      return saved;
    }
    return firstAllowedTab;
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const [accountingSubReq, setAccountingSubReq] = useState<{
    tab: AccountingSubTab;
    seq: number;
  } | null>(() =>
    props.requestedSubTab?.accountingSubTab
      ? { tab: props.requestedSubTab.accountingSubTab, seq: props.requestedSubTab.seq }
      : null
  );

  useEffect(() => {
    writePersistedNavigationState({ businessSubTab: subTab });
  }, [subTab]);

  useEffect(() => {
    if (!props.requestedSubTab) return;
    const target = tabs.find((t) => t.id === props.requestedSubTab?.tab);
    if (target && canRoleAccessFeature(activeRole, target.feature)) {
      setSubTab(target.id);
      setMobileNavOpen(false);
      if (props.requestedSubTab.accountingSubTab) {
        setAccountingSubReq({
          tab: props.requestedSubTab.accountingSubTab,
          seq: props.requestedSubTab.seq,
        });
      }
    }
  }, [props.requestedSubTab, tabs, activeRole]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (mobileNavRef.current && !mobileNavRef.current.contains(e.target as Node)) {
        setMobileNavOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

  const currentTabMeta = tabs.find((t) => t.id === subTab) || tabs[0];
  const CurrentTabIcon = currentTabMeta.icon;
  const hasPermission = canRoleAccessFeature(activeRole, currentTabMeta.feature);

  return (
    <div className="space-y-4">
      {/* Mobile Sub-Navigation Dropdown (< lg) */}
      <div ref={mobileNavRef} className="lg:hidden relative">
        <button
          type="button"
          onClick={() => setMobileNavOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={mobileNavOpen}
          aria-label={`Business section: ${currentTabMeta.label}`}
          className="w-full min-h-[46px] px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <CurrentTabIcon className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none">
                Business Menu
              </span>
              <span className="block text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                {currentTabMeta.label}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform duration-150 ${
              mobileNavOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {mobileNavOpen && (
          <div
            role="menu"
            aria-label="Business sections"
            className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 space-y-1"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const allowed = canRoleAccessFeature(activeRole, tab.feature);
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSubTab(tab.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : allowed
                      ? 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'text-slate-400 dark:text-slate-600 bg-slate-50/70 dark:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {active ? (
                    <Check className="w-4 h-4 shrink-0" />
                  ) : !allowed ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Sub-Navigation Bar (lg+) */}
      <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const allowed = canRoleAccessFeature(activeRole, tab.feature);
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold flex items-center justify-start gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : allowed
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-400 dark:text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {!allowed && <Lock className="w-3 h-3 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {!hasPermission ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
          <Lock className="w-8 h-8 text-amber-600 mx-auto" />
          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            Access Restricted for {activeRole} Role
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Your active staff role ({activeRole}) does not have permission for {currentTabMeta.label}. Switch to an Admin or authorized staff member in Store Settings → Companies & Staff.
          </p>
        </div>
      ) : (
        <>
          {subTab === 'dashboard' && (
            <DashboardOverviewPanel
              state={props.state}
              currency={props.currency}
              hideProfit={props.hideProfit}
              onNavigateSubTab={(t) => {
                if (t === 'accounting_banks') {
                  setSubTab('accounting');
                  setAccountingSubReq({ tab: 'banks', seq: Date.now() });
                } else {
                  setSubTab(t as VyaparSuiteSubTab);
                }
              }}
            />
          )}

          {subTab === 'invoices' && (
            <SalesProfitView
              sales={props.state.sales}
              billingDocs={props.billingDocs}
              khataPayments={props.khataPayments}
              currency={props.currency}
              hideProfit={props.hideProfit}
              onViewReceipt={props.onViewReceipt}
              onEditBill={props.onEditBill}
              onEditDiscount={props.onEditDiscount}
              onReturnSale={props.onReturnSale}
              onOpenSaleReturn={props.onOpenSaleReturn}
              onVoidSale={props.onVoidSale}
              onUnvoidSale={props.onUnvoidSale}
              onOpenReportPdf={props.onOpenReportPdf}
            />
          )}

          {subTab === 'billing' && (
            <BillingSuitePanel
              billingDocs={props.billingDocs}
              sales={props.state.sales}
              medicines={props.medicines}
              khataAccounts={props.khataAccounts}
              bankAccounts={props.bankAccounts}
              currency={props.currency}
              vyaparSettings={props.vyaparSettings}
              onOpenSaleReturn={props.onOpenSaleReturn}
              onCreateDoc={props.onCreateBillingDoc}
              onConvertToSale={props.onConvertBillingDocToSale}
              onDeleteDoc={props.onDeleteBillingDoc}
              onPrintDoc={props.onPrintBillingDoc}
            />
          )}

          {subTab === 'purchases' && (
            <PurchaseSuitePanel
              businessType={resolveBusinessType(props.state.store)}
              purchaseDocs={props.purchaseDocs}
              medicines={props.medicines}
              khataAccounts={props.khataAccounts}
              bankAccounts={props.bankAccounts}
              currency={props.currency}
              onCreatePurchaseDoc={props.onCreatePurchaseDoc}
              onConvertPoToBill={props.onConvertPoToBill}
              onRecordPaymentOut={props.onRecordPaymentOut}
              onDeletePurchaseDoc={props.onDeletePurchaseDoc}
              onPrintPurchaseDoc={props.onPrintPurchaseDoc}
            />
          )}

          {subTab === 'accounting' && (
            <AccountingBankPanel
              accountingEntries={props.accountingEntries}
              bankAccounts={props.bankAccounts}
              bankTransactions={props.bankTransactions}
              cheques={props.cheques}
              loans={props.loans}
              vyaparSettings={props.vyaparSettings}
              currency={props.currency}
              requestedSubTab={accountingSubReq}
              onAddAccountingEntry={props.onAddAccountingEntry}
              onDeleteAccountingEntry={props.onDeleteAccountingEntry}
              onAddBankAccount={props.onAddBankAccount}
              onUpdateBankAccount={props.onUpdateBankAccount}
              onDeleteBankAccount={props.onDeleteBankAccount}
              onSetDefaultBankAccount={props.onSetDefaultBankAccount}
              onBankTransferOrTx={props.onBankTransferOrTx}
              onUpdateBankTransaction={props.onUpdateBankTransaction}
              onDeleteBankTransaction={props.onDeleteBankTransaction}
              onAddCheque={props.onAddCheque}
              onUpdateChequeStatus={props.onUpdateChequeStatus}
              onDeleteCheque={props.onDeleteCheque}
              onAddLoan={props.onAddLoan}
              onPayLoanEmi={props.onPayLoanEmi}
              onDeleteLoan={props.onDeleteLoan}
            />
          )}

          {subTab === 'reports' && (
            <VyaparReportsPanel
              state={props.state}
              currency={props.currency}
              onPrintReport={props.onPrintReport}
              onNotify={props.onNotify}
            />
          )}

          {subTab === 'online_store' && (
            <OnlineStorePanel
              store={props.state.store}
              vyaparSettings={props.vyaparSettings}
              medicines={props.medicines}
              onlineOrders={props.onlineOrders}
              currency={props.currency}
              onCreateOnlineOrder={props.onCreateOnlineOrder}
              onUpdateOrderStatus={props.onUpdateOrderStatus}
              onConvertOrderToSale={props.onConvertOrderToSale}
              onDeleteOnlineOrder={props.onDeleteOnlineOrder}
              onNotify={props.onNotify}
            />
          )}
        </>
      )}
    </div>
  );
};
