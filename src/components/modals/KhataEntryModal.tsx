import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Landmark, Trash2, X } from 'lucide-react';
import type {
  BankAccount,
  CurrencyCode,
  KhataEntry,
  KhataEntryMethod,
  KhataPartyType,
} from '../../types/pos';
import { formatMoney, round2 } from '../../utils/posLogic';
import { resolveDefaultBankAccountId } from '../../utils/vyaparLogic';

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface SaveKhataEntryParams {
  entryId?: string;
  partyKey: string;
  partyName: string;
  partyType: KhataPartyType;
  entryType: 'gave' | 'got';
  amount: number;
  method: KhataEntryMethod;
  bankAccountId?: string;
  bankAccountName?: string;
  note: string;
  dateIso: string;
  dueDate?: string;
  settlePosBillsFifo?: boolean;
}

interface KhataEntryModalProps {
  open: boolean;
  party: {
    key: string;
    displayName: string;
    partyType: KhataPartyType;
    pendingBalance: number;
    payableBalance: number;
    unpaidBillsCount: number;
    dueDate?: string;
  } | null;
  initialEntryType: 'gave' | 'got';
  editingEntry?: KhataEntry | null;
  currency: CurrencyCode;
  bankAccounts?: BankAccount[];
  onClose: () => void;
  onSaveEntry: (params: SaveKhataEntryParams) => void;
  onDeleteEntry?: (entry: KhataEntry) => void;
}

export const KhataEntryModal: React.FC<KhataEntryModalProps> = ({
  open,
  party,
  initialEntryType,
  editingEntry = null,
  currency,
  bankAccounts = [],
  onClose,
  onSaveEntry,
  onDeleteEntry,
}) => {
  const [entryType, setEntryType] = useState<'gave' | 'got'>(initialEntryType);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<KhataEntryMethod>('Cash');
  const [bankAccountId, setBankAccountId] = useState('');
  const [note, setNote] = useState('');
  const [dateInput, setDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [initialDateInput, setInitialDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [dueDate, setDueDate] = useState('');
  const [settlePosBillsFifo, setSettlePosBillsFifo] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !party) return;
    if (editingEntry) {
      setEntryType(editingEntry.entryType);
      setAmount(String(editingEntry.amount));
      const editMethod = editingEntry.method || 'Cash';
      setMethod(editMethod);
      setBankAccountId(
        editingEntry.bankAccountId ||
          (editMethod !== 'Cash' && editMethod !== 'Adjustment'
            ? resolveDefaultBankAccountId(bankAccounts, editMethod)
            : '')
      );
      setNote(editingEntry.note || '');
      const d = new Date(editingEntry.date);
      const localStr = Number.isNaN(d.getTime()) ? toLocalDateTimeInput(new Date()) : toLocalDateTimeInput(d);
      setDateInput(localStr);
      setInitialDateInput(localStr);
      setDueDate(editingEntry.dueDate ?? party.dueDate ?? '');
      setSettlePosBillsFifo(false);
    } else {
      setEntryType(initialEntryType);
      if (party.partyType === 'customer' && initialEntryType === 'got' && party.pendingBalance > 0) {
        setAmount(String(party.pendingBalance));
      } else if (party.partyType === 'supplier' && initialEntryType === 'gave' && party.payableBalance > 0) {
        setAmount(String(party.payableBalance));
      } else {
        setAmount('');
      }
      setMethod('Cash');
      setBankAccountId('');
      setNote('');
      const localStr = toLocalDateTimeInput(new Date());
      setDateInput(localStr);
      setInitialDateInput(localStr);
      setDueDate(party.dueDate || '');
      setSettlePosBillsFifo(true);
    }
    setConfirmDelete(false);
    setError('');
  }, [open, party, initialEntryType, editingEntry]);

  if (!open || !party) return null;

  const isSupplier = party.partyType === 'supplier';
  const isGave = entryType === 'gave';
  const suggestedFull = isSupplier
    ? isGave
      ? party.payableBalance
      : 0
    : !isGave
    ? party.pendingBalance
    : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(amount);
    const cleanAmt = Number.isFinite(parsed) ? round2(parsed) : 0;
    if (cleanAmt <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    let dateIso: string;
    if (!editingEntry && dateInput === initialDateInput) {
      dateIso = new Date().toISOString();
    } else if (editingEntry && dateInput === initialDateInput && editingEntry.date) {
      dateIso = editingEntry.date;
    } else {
      const parsedDate = dateInput ? new Date(dateInput) : new Date();
      dateIso = Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString();
    }

    const selectedBank =
      method !== 'Cash' && method !== 'Adjustment' && bankAccountId
        ? bankAccounts.find((b) => b.id === bankAccountId)
        : undefined;

    onSaveEntry({
      entryId: editingEntry?.id,
      partyKey: party.key,
      partyName: party.displayName,
      partyType: party.partyType,
      entryType,
      amount: cleanAmt,
      method,
      ...(selectedBank
        ? { bankAccountId: selectedBank.id, bankAccountName: selectedBank.bankName }
        : {}),
      note: note.trim(),
      dateIso,
      dueDate: dueDate.trim(),
      settlePosBillsFifo:
        !editingEntry && !isSupplier && entryType === 'got' ? settlePosBillsFifo : false,
    });
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {editingEntry ? 'Edit Khata Entry' : party.displayName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSupplier ? 'Supplier Ledger' : 'Customer Ledger'} · Current:{' '}
              <span className="font-mono font-bold">
                {party.payableBalance > 0.009
                  ? `${formatMoney(party.payableBalance, currency)} Payable`
                  : `${formatMoney(party.pendingBalance, currency)} Receivable`}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entry modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5 text-xs">
          {/* DigiKhata You Gave / You Got Switch */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setEntryType('gave')}
              className={`min-h-[40px] px-2 rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isGave
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
              }`}
            >
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              <span>{isSupplier ? 'You Paid (Diye)' : 'You Gave (Diye)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setEntryType('got')}
              className={`min-h-[40px] px-2 rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                !isGave
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4 shrink-0" />
              <span>{isSupplier ? 'Got Stock (Liye)' : 'You Got (Liye)'}</span>
            </button>
          </div>

          <div
            className={`px-3 py-2 rounded-xl border text-[11px] font-semibold ${
              isGave
                ? 'bg-rose-50/70 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50/70 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {isSupplier
              ? isGave
                ? 'Recording a payment made to this supplier (reduces payable balance).'
                : 'Recording stock/credit received from supplier (increases payable balance).'
              : isGave
              ? 'Recording credit/cash given to this customer (increases Udhaar receivable).'
              : 'Recording payment received from this customer (reduces Udhaar balance).'}
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="khata-entry-amount"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              Amount *
            </label>
            <input
              id="khata-entry-amount"
              type="number"
              step="any"
              min="0.01"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (error) setError('');
              }}
              placeholder="0.00"
              autoFocus
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border bg-white dark:bg-slate-800 font-mono text-base font-extrabold tabular-nums ${
                isGave
                  ? 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              }`}
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {suggestedFull > 0.009 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(suggestedFull))}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white font-bold cursor-pointer"
                >
                  Full ({formatMoney(suggestedFull, currency)})
                </button>
              )}
              {[500, 1000, 2000, 5000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(String(v))}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono font-bold cursor-pointer"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="khata-entry-method"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Payment Mode
              </label>
              <select
                id="khata-entry-method"
                value={method}
                onChange={(e) => {
                  const nextMethod = e.target.value as KhataEntryMethod;
                  setMethod(nextMethod);
                  if (nextMethod === 'Cash' || nextMethod === 'Adjustment') {
                    setBankAccountId('');
                  } else {
                    setBankAccountId(resolveDefaultBankAccountId(bankAccounts, nextMethod));
                  }
                }}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold"
              >
                <option value="Cash">Cash</option>
                <option value="Wallet">EasyPaisa / JazzCash</option>
                <option value="Bank">Bank Transfer</option>
                <option value="Card">Card</option>
                <option value="Adjustment">Goods / Adjustment</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="khata-entry-datetime"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Date &amp; Time
              </label>
              <input
                id="khata-entry-datetime"
                type="datetime-local"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          {method !== 'Cash' && method !== 'Adjustment' && (
            <div>
              <label
                htmlFor="khata-entry-bank-account"
                className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                <Landmark className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>
                  {isSupplier
                    ? isGave
                      ? 'Paid From Business Account'
                      : 'Supplier Account (Optional)'
                    : isGave
                    ? 'Paid From Business Account'
                    : 'Receive Into Business Account'}
                </span>
              </label>
              {bankAccounts.length > 0 ? (
                <select
                  id="khata-entry-bank-account"
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100 font-bold"
                >
                  <option value="">Do not link to Business account</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName}
                      {b.accountTitle ? ` · ${b.accountTitle}` : ''} ({formatMoney(b.currentBalance, currency)})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                  Add EasyPaisa, JazzCash, or Bank accounts under <strong>Business &amp; Sales → Cash, Bank &amp; Loans</strong> to track received balances automatically.
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="khata-entry-note"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Item / Details Note
              </label>
              <input
                id="khata-entry-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={isGave ? 'e.g. Medicine credit / Cash' : 'e.g. Partial payment'}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="khata-entry-due-date"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Update Due Date
              </label>
              <input
                id="khata-entry-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          {!editingEntry && !isSupplier && !isGave && party.unpaidBillsCount > 0 && (
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settlePosBillsFifo}
                onChange={(e) => setSettlePosBillsFifo(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-700"
              />
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Auto-settle {party.unpaidBillsCount} unpaid POS {party.unpaidBillsCount === 1 ? 'bill' : 'bills'} (oldest first FIFO)
              </span>
            </label>
          )}

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            {editingEntry && onDeleteEntry ? (
              !confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[42px] px-3 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onDeleteEntry(editingEntry)}
                  className="min-h-[42px] px-3 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirm Delete</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`min-h-[42px] px-5 rounded-xl text-white font-extrabold cursor-pointer ${
                  isGave
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {editingEntry ? 'Update Entry' : 'Save Entry'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
