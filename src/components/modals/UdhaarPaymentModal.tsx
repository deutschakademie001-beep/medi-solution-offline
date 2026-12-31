import React, { useEffect, useState } from 'react';
import { Landmark, X } from 'lucide-react';
import type { BankAccount, CurrencyCode, GroupedKhataAccount } from '../../types/pos';
import { formatMoney, round2 } from '../../utils/posLogic';
import { resolveDefaultBankAccountId } from '../../utils/vyaparLogic';

interface UdhaarPaymentModalProps {
  account: GroupedKhataAccount | null;
  currency: CurrencyCode;
  bankAccounts?: BankAccount[];
  onClose: () => void;
  onConfirmPayment: (params: {
    customerKey: string;
    amount: number;
    method: 'Cash' | 'Card' | 'Wallet' | 'Bank';
    bankAccountId?: string;
    bankAccountName?: string;
    note: string;
  }) => void;
}

export const UdhaarPaymentModal: React.FC<UdhaarPaymentModalProps> = ({
  account,
  currency,
  bankAccounts = [],
  onClose,
  onConfirmPayment,
}) => {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'Cash' | 'Card' | 'Wallet' | 'Bank'>('Cash');
  const [bankAccountId, setBankAccountId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!account) return;
    setAmount(String(account.pendingBalance));
    setMethod('Cash');
    setBankAccountId('');
    setNote('');
    setError('');
  }, [account?.key]);

  if (!account) return null;

  const pendingBillCount = account.bills.filter((b) => (Number(b.pendingBalance) || 0) > 0.009).length;

  const handleMethodChange = (nextMethod: 'Cash' | 'Card' | 'Wallet' | 'Bank') => {
    setMethod(nextMethod);
    if (nextMethod === 'Cash') {
      setBankAccountId('');
    } else {
      setBankAccountId(resolveDefaultBankAccountId(bankAccounts, nextMethod));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(amount);
    const num = Number.isFinite(parsed) ? round2(parsed) : 0;
    if (num <= 0) {
      setError('Enter a valid payment amount.');
      return;
    }
    if (num > account.pendingBalance + 0.01) {
      setError(`Amount exceeds pending balance (${formatMoney(account.pendingBalance, currency)}).`);
      return;
    }
    const selectedBank =
      method !== 'Cash' && bankAccountId
        ? bankAccounts.find((b) => b.id === bankAccountId)
        : undefined;
    onConfirmPayment({
      customerKey: account.key,
      amount: num,
      method,
      ...(selectedBank
        ? { bankAccountId: selectedBank.id, bankAccountName: selectedBank.bankName }
        : {}),
      note: note.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">Receive Khata Payment</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {account.displayName} · {pendingBillCount} unpaid {pendingBillCount === 1 ? 'bill' : 'bills'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 flex items-center justify-between">
            <span className="font-bold text-amber-900 dark:text-amber-200">Total Pending Baqaya:</span>
            <span className="font-mono text-base font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
              {formatMoney(account.pendingBalance, currency)}
            </span>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Amount Received (FIFO oldest bills first)</label>
            <input
              type="number"
              step="any"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm font-bold"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => setAmount(String(account.pendingBalance))}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
              >
                Full
              </button>
              <button
                type="button"
                onClick={() => setAmount(String(round2(account.pendingBalance / 2)))}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
              >
                50%
              </button>
              {[500, 1000, 2000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(String(Math.min(account.pendingBalance, v)))}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono font-bold cursor-pointer"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="udhaar-pay-method" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
              Payment Method
            </label>
            <select
              id="udhaar-pay-method"
              value={method}
              onChange={(e) => handleMethodChange(e.target.value as 'Cash' | 'Card' | 'Wallet' | 'Bank')}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold"
            >
              <option value="Cash">Cash</option>
              <option value="Wallet">Wallet (EasyPaisa / JazzCash)</option>
              <option value="Bank">Bank Transfer</option>
              <option value="Card">Card</option>
            </select>
          </div>

          {method !== 'Cash' && (
            <div>
              <label
                htmlFor="udhaar-pay-bank-account"
                className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                <Landmark className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>Receive Into Business Account</span>
              </label>
              {bankAccounts.length > 0 ? (
                <select
                  id="udhaar-pay-bank-account"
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
                  Add EasyPaisa, JazzCash, or Bank accounts under <strong>Business &amp; Sales → Cash, Bank &amp; Loans</strong> to record received balances automatically.
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Note (Optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Partial settlement"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer"
            >
              Record Payment
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
