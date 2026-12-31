import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Trash2, X } from 'lucide-react';
import type { CashbookEntry, CurrencyCode } from '../../types/pos';
import { round2 } from '../../utils/posLogic';

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const CASH_IN_CATEGORIES = [
  'General',
  'Other Income',
  'Opening Cash',
  'Owner Deposit',
  'Supplier Refund',
];

const CASH_OUT_CATEGORIES = [
  'Stock Purchase',
  'Utility Bill',
  'Shop Rent',
  'Staff Salary',
  'Refreshment / Misc',
  'Owner Withdrawal',
];

export interface SaveCashbookEntryParams {
  entryId?: string;
  entryType: 'in' | 'out';
  amount: number;
  category: string;
  method: CashbookEntry['method'];
  note: string;
  dateIso: string;
}

interface CashbookEntryModalProps {
  open: boolean;
  initialType: 'in' | 'out';
  editingEntry?: CashbookEntry | null;
  currency: CurrencyCode;
  onClose: () => void;
  onSaveEntry: (params: SaveCashbookEntryParams) => void;
  onDeleteEntry?: (entry: CashbookEntry) => void;
}

export const CashbookEntryModal: React.FC<CashbookEntryModalProps> = ({
  open,
  initialType,
  editingEntry = null,
  currency,
  onClose,
  onSaveEntry,
  onDeleteEntry,
}) => {
  const [entryType, setEntryType] = useState<'in' | 'out'>(initialType);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(
    initialType === 'in' ? CASH_IN_CATEGORIES[0] : CASH_OUT_CATEGORIES[0]
  );
  const [method, setMethod] = useState<CashbookEntry['method']>('Cash');
  const [note, setNote] = useState('');
  const [dateInput, setDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [initialDateInput, setInitialDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingEntry) {
      setEntryType(editingEntry.entryType);
      setAmount(String(editingEntry.amount));
      setCategory(editingEntry.category || 'General');
      setMethod(editingEntry.method || 'Cash');
      setNote(editingEntry.note || '');
      const d = new Date(editingEntry.date);
      const localStr = Number.isNaN(d.getTime()) ? toLocalDateTimeInput(new Date()) : toLocalDateTimeInput(d);
      setDateInput(localStr);
      setInitialDateInput(localStr);
    } else {
      setEntryType(initialType);
      setAmount('');
      setCategory(initialType === 'in' ? CASH_IN_CATEGORIES[0] : CASH_OUT_CATEGORIES[0]);
      setMethod('Cash');
      setNote('');
      const localStr = toLocalDateTimeInput(new Date());
      setDateInput(localStr);
      setInitialDateInput(localStr);
    }
    setConfirmDelete(false);
    setError('');
  }, [open, initialType, editingEntry]);

  if (!open) return null;

  const isIn = entryType === 'in';
  const presets = isIn ? CASH_IN_CATEGORIES : CASH_OUT_CATEGORIES;
  const currencyLabel = currency === 'USD' ? '$' : 'Rs.';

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

    onSaveEntry({
      entryId: editingEntry?.id,
      entryType,
      amount: cleanAmt,
      category: category.trim() || (isIn ? 'Cash In' : 'Expense'),
      method,
      note: note.trim(),
      dateIso,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {editingEntry ? 'Edit Cashbook Entry' : 'Cashbook Entry (Roznamcha)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Track daily store cash inflows &amp; expenses
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cashbook modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setEntryType('in');
                if (CASH_OUT_CATEGORIES.includes(category)) {
                  setCategory(CASH_IN_CATEGORIES[0]);
                }
              }}
              className={`min-h-[40px] px-2 rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                isIn
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4 shrink-0" />
              <span>+ Cash In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('out');
                if (CASH_IN_CATEGORIES.includes(category)) {
                  setCategory(CASH_OUT_CATEGORIES[0]);
                }
              }}
              className={`min-h-[40px] px-2 rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                !isIn
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
              }`}
            >
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              <span>- Cash Out</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="cashbook-entry-amount"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              Amount ({currencyLabel}) *
            </label>
            <input
              id="cashbook-entry-amount"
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
                isIn
                  ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            />
          </div>

          <div>
            <label
              htmlFor="cashbook-entry-category"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Category
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {presets.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    category === c
                      ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <input
              id="cashbook-entry-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Custom category..."
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cashbook-entry-method"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Payment Mode
              </label>
              <select
                id="cashbook-entry-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as CashbookEntry['method'])}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold"
              >
                <option value="Cash">Cash</option>
                <option value="Wallet">JazzCash / Easypaisa</option>
                <option value="Bank">Bank</option>
                <option value="Card">Card</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="cashbook-entry-datetime"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Date &amp; Time
              </label>
              <input
                id="cashbook-entry-datetime"
                type="datetime-local"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cashbook-entry-note"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              Details / Note (Optional)
            </label>
            <input
              id="cashbook-entry-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={isIn ? 'e.g. Evening cash deposit' : 'e.g. Paid electric bill / Courier'}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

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
                  isIn ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {editingEntry ? 'Update' : isIn ? 'Save Cash In' : 'Save Cash Out'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
