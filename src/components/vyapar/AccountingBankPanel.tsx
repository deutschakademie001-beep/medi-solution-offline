import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookMarked,
  CheckCircle2,
  Landmark,
  Pencil,
  Percent,
  Plus,
  QrCode,
  ReceiptText,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AccountingEntry,
  AccountingEntryKind,
  BankAccount,
  BankTransaction,
  ChequeRecord,
  CurrencyCode,
  LoanAccount,
  VyaparSettings,
} from '../../types/pos';
import { formatMoney, round2 } from '../../utils/posLogic';
import {
  calculateMonthlyEmi,
  generateDeterministicQrMatrix,
  isBankTxCredit,
} from '../../utils/vyaparLogic';
import { sanitizePaymentQrImageUrl } from '../../utils/qrImageHelper';
import {
  readPersistedNavigationState,
  writePersistedNavigationState,
} from '../../utils/backNavigation';

export type AccountingSubTab = 'expenses' | 'banks' | 'cheques' | 'loans' | 'journal';

interface AccountingBankPanelProps {
  accountingEntries: AccountingEntry[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  cheques: ChequeRecord[];
  loans: LoanAccount[];
  vyaparSettings: VyaparSettings;
  currency: CurrencyCode;
  requestedSubTab?: { tab: AccountingSubTab; seq: number } | null;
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
}

export const AccountingBankPanel: React.FC<AccountingBankPanelProps> = ({
  accountingEntries,
  bankAccounts,
  bankTransactions,
  cheques,
  loans,
  vyaparSettings,
  currency,
  requestedSubTab,
  onAddAccountingEntry,
  onDeleteAccountingEntry,
  onAddBankAccount,
  onUpdateBankAccount,
  onDeleteBankAccount,
  onSetDefaultBankAccount,
  onBankTransferOrTx,
  onUpdateBankTransaction,
  onDeleteBankTransaction,
  onAddCheque,
  onUpdateChequeStatus,
  onDeleteCheque,
  onAddLoan,
  onPayLoanEmi,
  onDeleteLoan,
}) => {
  const [subTab, setSubTab] = useState<AccountingSubTab>(
    () => requestedSubTab?.tab || readPersistedNavigationState().accountingSubTab
  );

  useEffect(() => {
    if (requestedSubTab?.tab) {
      setSubTab(requestedSubTab.tab);
    }
  }, [requestedSubTab]);

  useEffect(() => {
    writePersistedNavigationState({ accountingSubTab: subTab });
  }, [subTab]);

  // Expense / Income form
  const [entryKind, setEntryKind] = useState<'expense' | 'other_income'>('expense');
  const [entryCategory, setEntryCategory] = useState(vyaparSettings.expenseCategories[0] || 'Rent');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryPayMode, setEntryPayMode] = useState<AccountingEntry['paymentMode']>('Cash');
  const [entryBankId, setEntryBankId] = useState(bankAccounts[0]?.id || '');
  const [entryNote, setEntryNote] = useState('');

  // Bank Account form (Add + Edit)
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);
  const [bankName, setBankName] = useState('');
  const [accountTitle, setAccountTitle] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscOrIban, setIfscOrIban] = useState('');
  const [upiOrRaastId, setUpiOrRaastId] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const bankFormRef = useRef<HTMLFormElement>(null);
  const bankNameInputRef = useRef<HTMLInputElement>(null);
  const accountTitleInputRef = useRef<HTMLInputElement>(null);

  // Bank Transaction form & Ledger filters
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingTxType, setEditingTxType] = useState<BankTransaction['txType']>('deposit');
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);
  const [txBankId, setTxBankId] = useState(bankAccounts[0]?.id || '');
  const [txTargetBankId, setTxTargetBankId] = useState(bankAccounts[1]?.id || '');
  const [txType, setTxType] = useState<'deposit' | 'withdrawal' | 'transfer_out'>('deposit');
  const [txAmount, setTxAmount] = useState('');
  const [txParty, setTxParty] = useState('Cash Drawer');
  const [txNote, setTxNote] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | 'receipts' | 'in' | 'out'>('all');
  const [txAccountFilter, setTxAccountFilter] = useState<string>('all');
  const txFormRef = useRef<HTMLDivElement>(null);
  const txAmountInputRef = useRef<HTMLInputElement>(null);

  // Cheque form
  const [chequeNo, setChequeNo] = useState('');
  const [chequeDir, setChequeDir] = useState<'received' | 'issued'>('received');
  const [chequeParty, setChequeParty] = useState('');
  const [chequeBankId, setChequeBankId] = useState(bankAccounts[0]?.id || '');
  const [chequeDueDate, setChequeDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [chequeAmount, setChequeAmount] = useState('');

  // Loan form
  const [lenderName, setLenderName] = useState('');
  const [loanAccNo, setLoanAccNo] = useState('');
  const [loanPrincipal, setLoanPrincipal] = useState('');
  const [loanInterest, setLoanInterest] = useState('12');
  const [loanTenure, setLoanTenure] = useState('12');
  const [loanBankId, setLoanBankId] = useState(bankAccounts[0]?.id || '');

  // Journal form
  const [jTitle, setJTitle] = useState('');
  const [jDebit, setJDebit] = useState('Cash Account');
  const [jCredit, setJCredit] = useState('Owner Capital');
  const [jAmount, setJAmount] = useState('');
  const [jRef, setJRef] = useState('');
  const [jNote, setJNote] = useState('');

  const expensesList = useMemo(
    () =>
      accountingEntries
        .filter((e) => e.kind === 'expense' || e.kind === 'other_income')
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)),
    [accountingEntries]
  );

  const journalList = useMemo(
    () =>
      accountingEntries
        .filter((e) => e.kind === 'journal')
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)),
    [accountingEntries]
  );

  const totals = useMemo(() => {
    const exp = accountingEntries
      .filter((e) => e.kind === 'expense')
      .reduce((s, e) => s + e.amount, 0);
    const inc = accountingEntries
      .filter((e) => e.kind === 'other_income')
      .reduce((s, e) => s + e.amount, 0);
    const banks = bankAccounts.reduce((s, b) => s + b.currentBalance, 0);
    const loanOut = loans
      .filter((l) => l.status === 'active')
      .reduce((s, l) => s + l.outstandingPrincipal, 0);
    return { exp: round2(exp), inc: round2(inc), banks: round2(banks), loanOut: round2(loanOut) };
  }, [accountingEntries, bankAccounts, loans]);

  const qrMatrix = useMemo(() => {
    const targetPayload =
      vyaparSettings.paymentQrValue ||
      bankAccounts.find((b) => b.isDefault)?.upiOrRaastId ||
      bankAccounts[0]?.upiOrRaastId ||
      'MERCHANT-PAY';
    return generateDeterministicQrMatrix(targetPayload, 21);
  }, [vyaparSettings.paymentQrValue, bankAccounts]);

  const previewEmi = useMemo(
    () =>
      calculateMonthlyEmi(
        parseFloat(loanPrincipal) || 0,
        parseFloat(loanInterest) || 0,
        parseInt(loanTenure, 10) || 12
      ),
    [loanPrincipal, loanInterest, loanTenure]
  );

  useEffect(() => {
    const firstId = bankAccounts[0]?.id || '';
    if (!firstId) {
      if (txBankId) setTxBankId('');
      if (txTargetBankId) setTxTargetBankId('');
      if (entryBankId) setEntryBankId('');
      if (chequeBankId) setChequeBankId('');
      if (loanBankId) setLoanBankId('');
      if (txAccountFilter !== 'all') setTxAccountFilter('all');
      if (editingBankId) setEditingBankId(null);
      if (confirmDeleteBankId) setConfirmDeleteBankId(null);
      return;
    }
    if (!txBankId || !bankAccounts.some((b) => b.id === txBankId)) {
      setTxBankId(firstId);
    }
    if (txTargetBankId && !bankAccounts.some((b) => b.id === txTargetBankId)) {
      setTxTargetBankId('');
    }
    if (!entryBankId || !bankAccounts.some((b) => b.id === entryBankId)) {
      setEntryBankId(firstId);
    }
    if (!chequeBankId || !bankAccounts.some((b) => b.id === chequeBankId)) {
      setChequeBankId(firstId);
    }
    if (!loanBankId || !bankAccounts.some((b) => b.id === loanBankId)) {
      setLoanBankId(firstId);
    }
    if (txAccountFilter !== 'all' && !bankAccounts.some((b) => b.id === txAccountFilter)) {
      setTxAccountFilter('all');
    }
    if (editingBankId && !bankAccounts.some((b) => b.id === editingBankId)) {
      setEditingBankId(null);
    }
    if (confirmDeleteBankId && !bankAccounts.some((b) => b.id === confirmDeleteBankId)) {
      setConfirmDeleteBankId(null);
    }
  }, [
    bankAccounts,
    txBankId,
    txTargetBankId,
    entryBankId,
    chequeBankId,
    loanBankId,
    txAccountFilter,
    editingBankId,
    confirmDeleteBankId,
  ]);

  const sortedAndFilteredBankTxs = useMemo(() => {
    const sorted = [...bankTransactions].sort(
      (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)
    );
    return sorted.filter((t) => {
      if (txAccountFilter !== 'all' && t.bankAccountId !== txAccountFilter) return false;
      if (txFilter === 'receipts') {
        return t.txType === 'sale_receipt' || t.txType === 'khata_receipt';
      }
      if (txFilter === 'in') {
        return isBankTxCredit(t.txType);
      }
      if (txFilter === 'out') {
        return !isBankTxCredit(t.txType);
      }
      return true;
    });
  }, [bankTransactions, txFilter, txAccountFilter]);

  const customerReceiptsTotal = useMemo(
    () =>
      round2(
        bankTransactions
          .filter((t) => t.txType === 'sale_receipt' || t.txType === 'khata_receipt')
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
      ),
    [bankTransactions]
  );

  const handleSaveExpenseIncome = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(parseFloat(entryAmount) || 0);
    if (!entryTitle.trim() || amt <= 0) return;
    onAddAccountingEntry({
      id: `ACC-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: entryKind,
      date: new Date().toISOString(),
      category: entryCategory,
      title: entryTitle.trim(),
      amount: amt,
      paymentMode: entryPayMode,
      bankAccountId: entryPayMode === 'Bank' ? entryBankId : '',
      note: entryNote.trim(),
    });
    setEntryTitle('');
    setEntryAmount('');
    setEntryNote('');
  };

  const resetBankForm = (focusName = false) => {
    setEditingBankId(null);
    setBankName('');
    setAccountTitle('');
    setAccountNumber('');
    setIfscOrIban('');
    setUpiOrRaastId('');
    setOpeningBalance('0');
    if (focusName) {
      bankFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      window.setTimeout(() => bankNameInputRef.current?.focus(), 40);
    }
  };

  const handleStartEditBank = (acc: BankAccount) => {
    setConfirmDeleteBankId(null);
    setEditingBankId(acc.id);
    setBankName(acc.bankName);
    setAccountTitle(acc.accountTitle);
    setAccountNumber(acc.accountNumber || '');
    setIfscOrIban(acc.ifscOrIban || '');
    setUpiOrRaastId(acc.upiOrRaastId || '');
    setOpeningBalance(String(acc.openingBalance ?? 0));
    bankFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    window.setTimeout(() => bankNameInputRef.current?.focus(), 40);
  };

  const resetTxForm = (focusAmount = false) => {
    setEditingTxId(null);
    setEditingTxType('deposit');
    setTxType('deposit');
    setTxAmount('');
    setTxParty('Cash Drawer');
    setTxNote('');
    if (focusAmount) {
      txFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      window.setTimeout(() => txAmountInputRef.current?.focus(), 40);
    }
  };

  const handleStartEditTx = (tx: BankTransaction) => {
    setConfirmDeleteTxId(null);
    setEditingTxId(tx.id);
    setEditingTxType(tx.txType);
    setTxBankId(tx.bankAccountId || bankAccounts[0]?.id || '');
    setTxType(isBankTxCredit(tx.txType) ? 'deposit' : 'withdrawal');
    setTxAmount(String(tx.amount));
    setTxParty(tx.counterparty || 'Cash Drawer');
    setTxNote(tx.note || '');
    txFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    window.setTimeout(() => txAmountInputRef.current?.focus(), 40);
  };

  const handleSaveBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankName.trim()) return;
    const openBal = round2(parseFloat(openingBalance) || 0);
    if (editingBankId && onUpdateBankAccount) {
      onUpdateBankAccount(editingBankId, {
        bankName: bankName.trim(),
        accountTitle: accountTitle.trim() || 'Business Account',
        accountNumber: accountNumber.trim(),
        ifscOrIban: ifscOrIban.trim(),
        upiOrRaastId: upiOrRaastId.trim(),
        openingBalance: openBal,
      });
      resetBankForm();
      return;
    }
    onAddBankAccount({
      id: `BNK-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      bankName: bankName.trim(),
      accountTitle: accountTitle.trim() || 'Business Account',
      accountNumber: accountNumber.trim(),
      ifscOrIban: ifscOrIban.trim(),
      upiOrRaastId: upiOrRaastId.trim(),
      openingBalance: openBal,
      currentBalance: openBal,
      isDefault: bankAccounts.length === 0,
    });
    resetBankForm();
  };

  const handleSaveCheque = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(parseFloat(chequeAmount) || 0);
    if (!chequeNo.trim() || !chequeParty.trim() || amt <= 0) return;
    const bnk = bankAccounts.find((b) => b.id === chequeBankId) || bankAccounts[0];
    onAddCheque({
      id: `CHQ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      chequeNumber: chequeNo.trim(),
      direction: chequeDir,
      partyName: chequeParty.trim(),
      bankAccountId: bnk?.id || '',
      bankName: bnk?.bankName || 'Bank',
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: chequeDueDate,
      amount: amt,
      status: 'open',
      note: '',
    });
    setChequeNo('');
    setChequeParty('');
    setChequeAmount('');
  };

  const handleSaveLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const p = round2(parseFloat(loanPrincipal) || 0);
    const rate = round2(parseFloat(loanInterest) || 0);
    const n = Math.max(1, parseInt(loanTenure, 10) || 12);
    if (!lenderName.trim() || p <= 0) return;
    const emi = calculateMonthlyEmi(p, rate, n);
    const nextDue = new Date();
    nextDue.setMonth(nextDue.getMonth() + 1);
    onAddLoan({
      id: `LON-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      lenderName: lenderName.trim(),
      accountNo: loanAccNo.trim(),
      principalAmount: p,
      interestRateAnnual: rate,
      tenureMonths: n,
      emiAmount: emi,
      paidEmis: 0,
      outstandingPrincipal: p,
      startDate: new Date().toISOString().slice(0, 10),
      nextDueDate: nextDue.toISOString().slice(0, 10),
      bankAccountId: loanBankId,
      status: 'active',
      notes: '',
    });
    setLenderName('');
    setLoanAccNo('');
    setLoanPrincipal('');
  };

  const handleSaveJournal = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(parseFloat(jAmount) || 0);
    if (!jTitle.trim() || amt <= 0) return;
    onAddAccountingEntry({
      id: `JRN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'journal' as AccountingEntryKind,
      date: new Date().toISOString(),
      category: 'Journal Voucher',
      title: jTitle.trim(),
      amount: amt,
      paymentMode: 'Bank',
      debitAccount: jDebit.trim(),
      creditAccount: jCredit.trim(),
      referenceNo: jRef.trim(),
      note: jNote.trim(),
    });
    setJTitle('');
    setJAmount('');
    setJRef('');
    setJNote('');
  };

  return (
    <div className="space-y-4">
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Operating Expenses
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(totals.exp, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Other Income
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(totals.inc, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Total Bank Balance
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap truncate">
            {formatMoney(totals.banks, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Active Loans Principal
          </div>
          <div className="mt-1 font-mono text-base sm:text-lg font-extrabold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap truncate">
            {formatMoney(totals.loanOut, currency)}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2 grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-wrap gap-1.5">
        {(
          [
            ['expenses', 'Expenses & Income', ReceiptText],
            ['banks', 'Bank Accounts & QR', Landmark],
            ['cheques', 'Cheques Lifecycle', BookMarked],
            ['loans', 'Loans & EMI', Percent],
            ['journal', 'Journal Vouchers', ArrowLeftRight],
          ] as const
        ).map(([id, label, Icon], idx) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold flex items-center justify-center lg:justify-start gap-1.5 cursor-pointer transition-colors ${
              idx === 4 ? 'col-span-2 sm:col-span-1' : ''
            } ${
              subTab === id
                ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* 1. Expenses & Other Income */}
      {subTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleSaveExpenseIncome}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Record Expense / Other Income
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEntryKind('expense');
                  setEntryCategory(vyaparSettings.expenseCategories[0] || 'Rent');
                }}
                className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                  entryKind === 'expense'
                    ? 'bg-rose-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                Expense (-)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryKind('other_income');
                  setEntryCategory(
                    vyaparSettings.otherIncomeCategories[0] || 'Commission Received'
                  );
                }}
                className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                  entryKind === 'other_income'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                Other Income (+)
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Category
              </label>
              <select
                value={entryCategory}
                onChange={(e) => setEntryCategory(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {(entryKind === 'expense'
                  ? vyaparSettings.expenseCategories
                  : vyaparSettings.otherIncomeCategories
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Description / Title
              </label>
              <input
                type="text"
                value={entryTitle}
                onChange={(e) => setEntryTitle(e.target.value)}
                placeholder={entryKind === 'expense' ? 'e.g. Monthly shop rent' : 'e.g. Distributor rebate'}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Amount
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Payment Mode
                </label>
                <select
                  value={entryPayMode}
                  onChange={(e) =>
                    setEntryPayMode(e.target.value as AccountingEntry['paymentMode'])
                  }
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                  <option value="Wallet">Wallet</option>
                  <option value="Card">Card</option>
                </select>
              </div>
            </div>
            {entryPayMode === 'Bank' && bankAccounts.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Bank Account
                </label>
                <select
                  value={entryBankId}
                  onChange={(e) => setEntryBankId(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Save Entry</span>
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold uppercase text-[11px]">
                  <tr>
                    <th className="p-3.5">Date & Title</th>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Mode</th>
                    <th className="p-3.5 text-right">Amount</th>
                    <th className="p-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {expensesList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        No operating expenses or other income recorded yet.
                      </td>
                    </tr>
                  ) : (
                    expensesList.map((e) => (
                      <tr key={e.id}>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {e.title}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {new Date(e.date).toLocaleDateString()} ·{' '}
                            {e.kind === 'expense' ? 'Expense' : 'Other Income'}
                          </div>
                        </td>
                        <td className="p-3.5 text-slate-700 dark:text-slate-300">{e.category}</td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-400">{e.paymentMode}</td>
                        <td
                          className={`p-3.5 text-right font-mono font-bold tabular-nums ${
                            e.kind === 'expense'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {e.kind === 'expense' ? '-' : '+'}
                          {formatMoney(e.amount, currency)}
                        </td>
                        <td className="p-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteAccountingEntry(e)}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. Bank Accounts, Transfers & Payment QR */}
      {subTab === 'banks' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Add / Edit Bank or Mobile Wallet Account */}
            <form
              ref={bankFormRef}
              onSubmit={handleSaveBank}
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 space-y-2.5 transition-colors ${
                editingBankId
                  ? 'border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/15'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {editingBankId ? 'Edit Bank / Mobile Wallet' : 'Add Bank / Mobile Wallet'}
                </h3>
                {editingBankId ? (
                  <button
                    type="button"
                    onClick={() => resetBankForm(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add New</span>
                  </button>
                ) : (
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                    Manual Ledger
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                {['EasyPaisa', 'JazzCash', 'SadaPay', 'NayaPay'].map((presetName) => (
                  <button
                    key={presetName}
                    type="button"
                    onClick={() => {
                      setBankName(presetName);
                      window.setTimeout(() => accountTitleInputRef.current?.focus(), 20);
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold border text-center transition-colors cursor-pointer ${
                      bankName.trim().toLowerCase() === presetName.toLowerCase()
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    + {presetName}
                  </button>
                ))}
              </div>
              <input
                ref={bankNameInputRef}
                type="text"
                aria-label="Bank or Wallet Name"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Bank or Wallet Name (e.g. EasyPaisa, JazzCash, Meezan Bank)"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                ref={accountTitleInputRef}
                type="text"
                aria-label="Account or Wallet Holder Name"
                value={accountTitle}
                onChange={(e) => setAccountTitle(e.target.value)}
                placeholder="Account / Wallet Holder Name"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Mobile or Account Number"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="Mobile / Account No"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  step="any"
                  aria-label="Opening Balance"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  placeholder="Opening Balance"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <input
                type="text"
                aria-label="Raast, IBAN or Wallet ID"
                value={upiOrRaastId}
                onChange={(e) => setUpiOrRaastId(e.target.value)}
                placeholder="Raast / IBAN / Wallet ID (optional)"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              {editingBankId ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Save Changes
                  </button>
                  <button
                    type="button"
                    onClick={() => resetBankForm()}
                    className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  className="w-full min-h-[38px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  + Add Account / Wallet
                </button>
              )}
            </form>

            {/* Deposit / Withdraw / Transfer (and Edit Transaction) */}
            <div
              ref={txFormRef}
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 space-y-2.5 transition-colors ${
                editingTxId
                  ? 'border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/15'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {editingTxId ? 'Edit Bank Transaction' : 'Deposit, Withdraw or Transfer'}
                </h3>
                {editingTxId && (
                  <button
                    type="button"
                    onClick={() => resetTxForm(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add New</span>
                  </button>
                )}
              </div>
              <div className={`grid gap-1.5 ${editingTxId ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {(editingTxId
                  ? ([
                      ['deposit', 'Credit (+)'],
                      ['withdrawal', 'Debit (-)'],
                    ] as const)
                  : ([
                      ['deposit', 'Deposit'],
                      ['withdrawal', 'Withdraw'],
                      ['transfer_out', 'Transfer'],
                    ] as const)
                ).map(([t, l]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTxType(t);
                      if (editingTxId) {
                        setEditingTxType(t);
                      }
                    }}
                    className={`min-h-[36px] rounded-xl text-xs font-bold cursor-pointer ${
                      txType === t
                        ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <select
                aria-label="Transaction Bank or Wallet Account"
                value={txBankId}
                onChange={(e) => setTxBankId(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} ({formatMoney(b.currentBalance, currency)})
                  </option>
                ))}
              </select>
              {!editingTxId && txType === 'transfer_out' && (
                <select
                  aria-label="Destination Bank Account"
                  value={txTargetBankId}
                  onChange={(e) => setTxTargetBankId(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select destination bank...</option>
                  {bankAccounts
                    .filter((b) => b.id !== txBankId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        To: {b.bankName}
                      </option>
                    ))}
                </select>
              )}
              <div className="grid grid-cols-2 gap-2">
                <input
                  ref={txAmountInputRef}
                  type="number"
                  min="0.01"
                  step="any"
                  aria-label="Transaction Amount"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="Amount"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  aria-label="Transaction Counterparty"
                  value={txParty}
                  onChange={(e) => setTxParty(e.target.value)}
                  placeholder="Counterparty"
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <input
                type="text"
                aria-label="Transaction Note"
                value={txNote}
                onChange={(e) => setTxNote(e.target.value)}
                placeholder="Note / slip ref"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              {editingTxId ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const amt = parseFloat(txAmount) || 0;
                      if (!txBankId || amt <= 0 || !onUpdateBankTransaction) return;
                      onUpdateBankTransaction(editingTxId, {
                        bankAccountId: txBankId,
                        txType: editingTxType,
                        amount: amt,
                        counterparty: txParty || 'Cash Drawer',
                        note: txNote,
                      });
                      resetTxForm();
                    }}
                    className="min-h-[38px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Save Transaction
                  </button>
                  <button
                    type="button"
                    onClick={() => resetTxForm()}
                    className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const amt = parseFloat(txAmount) || 0;
                    if (!txBankId || amt <= 0) return;
                    onBankTransferOrTx({
                      bankAccountId: txBankId,
                      txType,
                      amount: amt,
                      counterparty: txParty || 'Cash Drawer',
                      note: txNote,
                      targetBankAccountId: txType === 'transfer_out' ? txTargetBankId : undefined,
                    });
                    setTxAmount('');
                    setTxNote('');
                  }}
                  className="w-full min-h-[38px] rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Post Bank Entry
                </button>
              )}
            </div>

            {/* Online Payment QR Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col items-center justify-center text-center space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
                <QrCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{vyaparSettings.paymentQrLabel || 'Scan & Pay QR'}</span>
              </div>
              <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                {sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl) ? (
                  <img
                    src={sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl)}
                    alt={vyaparSettings.paymentQrLabel || 'Scan & Pay QR'}
                    className="w-28 h-28 object-contain"
                  />
                ) : (
                  <svg viewBox="0 0 21 21" className="w-28 h-28" shapeRendering="crispEdges">
                    <rect width="21" height="21" fill="#ffffff" />
                    {qrMatrix.map((row, r) =>
                      row.map((on, c) =>
                        on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#0f172a" /> : null
                      )
                    )}
                  </svg>
                )}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                {vyaparSettings.paymentQrValue ||
                  bankAccounts[0]?.upiOrRaastId ||
                  (sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl)
                    ? 'Uploaded store QR active'
                    : 'Configure QR in Settings → Print & QR')}
              </div>
            </div>
          </div>

          {/* Bank & Mobile Wallet Accounts */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Saved Bank &amp; Mobile Wallet Accounts ({bankAccounts.length})
              </h4>
              <button
                type="button"
                onClick={() => resetBankForm(true)}
                className="min-h-[34px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Bank / Wallet</span>
              </button>
            </div>

            {bankAccounts.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No bank or mobile wallet accounts yet. Use the form above to add EasyPaisa, JazzCash, or your Bank account.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {bankAccounts.map((b) => {
                  const isEditingThis = editingBankId === b.id;
                  const isConfirmingDelete = confirmDeleteBankId === b.id;
                  return (
                    <div
                      key={b.id}
                      className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 flex flex-col justify-between transition-colors ${
                        isEditingThis
                          ? 'border-emerald-500 dark:border-emerald-500 ring-2 ring-emerald-500/15'
                          : b.isDefault
                            ? 'border-emerald-300 dark:border-emerald-700'
                            : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            {b.bankName} · {b.accountNumber || 'A/C'}
                          </div>
                          {b.isDefault ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold shrink-0">
                              Default
                            </span>
                          ) : (
                            onSetDefaultBankAccount && (
                              <button
                                type="button"
                                onClick={() => onSetDefaultBankAccount(b.id)}
                                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-300 text-[10px] font-bold shrink-0 cursor-pointer"
                              >
                                Set Default
                              </button>
                            )
                          )}
                        </div>
                        <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                          {b.accountTitle}
                        </div>
                        <div className="mt-2 font-mono text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(b.currentBalance, currency)}
                        </div>
                        {b.upiOrRaastId && (
                          <div className="mt-1 text-[11px] font-mono text-slate-500 break-all">
                            ID: {b.upiOrRaastId}
                          </div>
                        )}
                      </div>

                      {(onUpdateBankAccount || onDeleteBankAccount) && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          {isConfirmingDelete ? (
                            <div className="w-full flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                                Delete this account?
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  aria-label={`Confirm delete ${b.bankName}`}
                                  onClick={() => {
                                    if (editingBankId === b.id) resetBankForm();
                                    setConfirmDeleteBankId(null);
                                    onDeleteBankAccount?.(b.id);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBankId(null)}
                                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {onUpdateBankAccount && (
                                <button
                                  type="button"
                                  aria-label={`Edit ${b.bankName}`}
                                  onClick={() => handleStartEditBank(b)}
                                  className={`flex-1 min-h-[32px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                    isEditingThis
                                      ? 'bg-emerald-700 text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{isEditingThis ? 'Editing...' : 'Edit'}</span>
                                </button>
                              )}
                              {onDeleteBankAccount && (
                                <button
                                  type="button"
                                  aria-label={`Delete ${b.bankName}`}
                                  onClick={() => setConfirmDeleteBankId(b.id)}
                                  className="flex-1 min-h-[32px] px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bank & Wallet Ledger Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Bank & Mobile Wallet Transactions
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  POS sales, Khata recoveries, deposits & transfers · Customer receipts:{' '}
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    +{formatMoney(customerReceiptsTotal, currency)}
                  </span>
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['receipts', 'Customer Receipts'],
                      ['in', 'Deposits & In'],
                      ['out', 'Withdrawals & Out'],
                    ] as const
                  ).map(([fKey, fLabel]) => (
                    <button
                      key={fKey}
                      type="button"
                      onClick={() => setTxFilter(fKey)}
                      className={`min-h-[36px] px-2.5 rounded-xl text-[11px] font-bold text-center cursor-pointer transition-colors ${
                        txFilter === fKey
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {fLabel}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {bankAccounts.length > 1 && (
                    <select
                      aria-label="Filter transactions by account"
                      value={txAccountFilter}
                      onChange={(e) => setTxAccountFilter(e.target.value)}
                      className="flex-1 sm:flex-initial min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-100"
                    >
                      <option value="all">All Accounts</option>
                      {bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bankName}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => resetTxForm(true)}
                    className="flex-1 sm:flex-initial min-h-[36px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Transaction</span>
                  </button>
                </div>
              </div>
            </div>

            {sortedAndFilteredBankTxs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
                {bankTransactions.length === 0
                  ? 'No bank or mobile wallet transactions yet. Select Wallet (EasyPaisa / JazzCash) or Bank when completing a POS bill or receiving Khata payment to log receipts automatically here.'
                  : 'No transactions match this filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="p-3">Date & Account</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">Customer / Counterparty</th>
                      <th className="p-3 text-right">Amount</th>
                      {(onUpdateBankTransaction || onDeleteBankTransaction) && (
                        <th className="p-3 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedAndFilteredBankTxs.slice(0, 100).map((t) => {
                      const credit = isBankTxCredit(t.txType);
                      const isEditingTx = editingTxId === t.id;
                      const isConfirmingTxDelete = confirmDeleteTxId === t.id;
                      const typeLabel =
                        t.txType === 'sale_receipt'
                          ? 'POS Sale (+)'
                          : t.txType === 'khata_receipt'
                          ? 'Khata Receipt (+)'
                          : t.txType === 'cheque_clear'
                          ? 'Cheque Cleared (+)'
                          : t.txType === 'transfer_in'
                          ? 'Transfer In (+)'
                          : t.txType === 'deposit'
                          ? 'Deposit (+)'
                          : t.txType === 'transfer_out'
                          ? 'Transfer Out (-)'
                          : 'Withdrawal (-)';
                      return (
                        <tr
                          key={t.id}
                          className={
                            isEditingTx
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="p-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {t.bankName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {new Date(t.date).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td className="p-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded font-bold text-[11px] ${
                                t.txType === 'sale_receipt' || t.txType === 'khata_receipt'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                                  : credit
                                  ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300'
                                  : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300'
                              }`}
                            >
                              {typeLabel}
                            </span>
                            {t.paymentMethod && (
                              <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                via {t.paymentMethod}
                              </div>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-800 dark:text-slate-200">
                              {t.counterparty}
                            </div>
                            {(t.referenceNo || t.note) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                {[t.referenceNo, t.note].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td
                            className={`p-3 text-right font-mono font-extrabold tabular-nums whitespace-nowrap ${
                              credit
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {credit ? '+' : '-'}
                            {formatMoney(t.amount, currency)}
                          </td>
                          {(onUpdateBankTransaction || onDeleteBankTransaction) && (
                            <td className="p-3 text-right whitespace-nowrap">
                              {isConfirmingTxDelete ? (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    aria-label={`Confirm delete transaction ${t.counterparty}`}
                                    onClick={() => {
                                      if (editingTxId === t.id) resetTxForm();
                                      setConfirmDeleteTxId(null);
                                      onDeleteBankTransaction?.(t);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTxId(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {onUpdateBankTransaction && (
                                    <button
                                      type="button"
                                      aria-label={`Edit transaction ${t.counterparty}`}
                                      onClick={() => handleStartEditTx(t)}
                                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                        isEditingTx
                                          ? 'bg-emerald-700 text-white'
                                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <Pencil className="w-3 h-3" />
                                      <span>{isEditingTx ? 'Editing' : 'Edit'}</span>
                                    </button>
                                  )}
                                  {onDeleteBankTransaction && (
                                    <button
                                      type="button"
                                      aria-label={`Delete transaction ${t.counterparty}`}
                                      onClick={() => setConfirmDeleteTxId(t.id)}
                                      className="min-h-[30px] px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Delete</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Cheques Management */}
      {subTab === 'cheques' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleSaveCheque}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Record Received / Issued Cheque
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setChequeDir('received')}
                className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                  chequeDir === 'received'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                Received (In)
              </button>
              <button
                type="button"
                onClick={() => setChequeDir('issued')}
                className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                  chequeDir === 'issued'
                    ? 'bg-rose-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                Issued (Out)
              </button>
            </div>
            <input
              type="text"
              value={chequeNo}
              onChange={(e) => setChequeNo(e.target.value)}
              placeholder="Cheque Number"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={chequeParty}
              onChange={(e) => setChequeParty(e.target.value)}
              placeholder="Party Name"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <select
              value={chequeBankId}
              onChange={(e) => setChequeBankId(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bankName}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0.01"
                step="any"
                value={chequeAmount}
                onChange={(e) => setChequeAmount(e.target.value)}
                placeholder="Amount"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="date"
                value={chequeDueDate}
                onChange={(e) => setChequeDueDate(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Add Cheque
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="p-3.5">Cheque & Party</th>
                  <th className="p-3.5">Due / Bank</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Amount</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cheques.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-400">
                      No cheques tracked yet.
                    </td>
                  </tr>
                ) : (
                  cheques.map((c) => (
                    <tr key={c.id}>
                      <td className="p-3.5">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          #{c.chequeNumber} · {c.partyName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.direction === 'received' ? 'Received' : 'Issued'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div>{c.bankName}</div>
                        <div className="text-[11px] font-mono text-slate-500">Due: {c.dueDate}</div>
                      </td>
                      <td className="p-3.5 uppercase font-bold text-[11px]">{c.status}</td>
                      <td className="p-3.5 text-right font-mono font-bold tabular-nums">
                        {formatMoney(c.amount, currency)}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {(c.status === 'open' || c.status === 'deposited') && (
                            <>
                              <button
                                type="button"
                                onClick={() => onUpdateChequeStatus(c, 'cleared')}
                                className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Clear</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateChequeStatus(c, 'bounced')}
                                className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Bounce</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteCheque(c)}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Loans & EMI */}
      {subTab === 'loans' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleSaveLoan}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 h-fit"
          >
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Add Business Loan Account
            </h3>
            <input
              type="text"
              value={lenderName}
              onChange={(e) => setLenderName(e.target.value)}
              placeholder="Lender / Bank Name"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={loanAccNo}
              onChange={(e) => setLoanAccNo(e.target.value)}
              placeholder="Loan Account Number"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Principal</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={loanPrincipal}
                  onChange={(e) => setLoanPrincipal(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Rate % / yr</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={loanInterest}
                  onChange={(e) => setLoanInterest(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Months</label>
                <input
                  type="number"
                  min="1"
                  value={loanTenure}
                  onChange={(e) => setLoanTenure(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <select
              value={loanBankId}
              onChange={(e) => setLoanBankId(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  Debit EMI from: {b.bankName}
                </option>
              ))}
            </select>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs font-mono flex justify-between">
              <span>Calculated EMI:</span>
              <strong>{formatMoney(previewEmi, currency)} / mo</strong>
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
            >
              Add Loan Account
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {loans.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-400">
                No business loans or EMIs tracked yet.
              </div>
            ) : (
              loans.map((l) => (
                <div
                  key={l.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {l.lenderName} {l.accountNo ? `· #${l.accountNo}` : ''}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      EMI: {formatMoney(l.emiAmount, currency)} · Paid {l.paidEmis}/{l.tenureMonths} · Next Due: {l.nextDueDate}
                    </div>
                    <div className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
                      Outstanding Principal: {formatMoney(l.outstandingPrincipal, currency)} ({l.status.toUpperCase()})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {l.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onPayLoanEmi(l)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Pay Monthly EMI
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteLoan(l)}
                      className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 5. Double-Entry Journal Vouchers */}
      {subTab === 'journal' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleSaveJournal}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 h-fit"
          >
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              New Journal Entry Voucher
            </h3>
            <input
              type="text"
              value={jTitle}
              onChange={(e) => setJTitle(e.target.value)}
              placeholder="Voucher Narration (e.g. Owner capital infusion)"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={jDebit}
              onChange={(e) => setJDebit(e.target.value)}
              placeholder="Debit Account (Dr.)"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={jCredit}
              onChange={(e) => setJCredit(e.target.value)}
              placeholder="Credit Account (Cr.)"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0.01"
                step="any"
                value={jAmount}
                onChange={(e) => setJAmount(e.target.value)}
                placeholder="Amount"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={jRef}
                onChange={(e) => setJRef(e.target.value)}
                placeholder="Voucher Ref #"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Post Journal Voucher
            </button>
          </form>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="p-3.5">Date & Voucher</th>
                  <th className="p-3.5">Debit (Dr.)</th>
                  <th className="p-3.5">Credit (Cr.)</th>
                  <th className="p-3.5 text-right">Amount</th>
                  <th className="p-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {journalList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-400">
                      No journal adjustment vouchers posted yet.
                    </td>
                  </tr>
                ) : (
                  journalList.map((j) => (
                    <tr key={j.id}>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{j.title}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {new Date(j.date).toLocaleDateString()} {j.referenceNo ? `· ${j.referenceNo}` : ''}
                        </div>
                      </td>
                      <td className="p-3.5 font-semibold text-emerald-700 dark:text-emerald-400">
                        {j.debitAccount}
                      </td>
                      <td className="p-3.5 font-semibold text-indigo-700 dark:text-indigo-400">
                        {j.creditAccount}
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold tabular-nums">
                        {formatMoney(j.amount, currency)}
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteAccountingEntry(j)}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
