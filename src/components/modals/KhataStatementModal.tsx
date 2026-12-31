import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  Layers,
  MessageCircle,
  MessageSquare,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Share2,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CurrencyCode,
  GroupedKhataAccount,
  KhataEntry,
  KhataPayment,
  Sale,
  StoreSettings,
  VyaparSettings,
} from '../../types/pos';
import {
  buildDigiKhataReminderText,
  buildPartyStatementLedger,
  buildWhatsAppShareUrl,
  formatMoney,
  getSaleEffectiveBalanceStatus,
  groupStatementRowsByDate,
  isDateDueToday,
  isDateOverdue,
} from '../../utils/posLogic';
import { buildKhataStatementPrintDoc, generate80mmPdf } from '../../utils/pdfGenerator';

interface KhataStatementModalProps {
  account: GroupedKhataAccount | null;
  khataPayments: KhataPayment[];
  store: StoreSettings;
  currency: CurrencyCode;
  vyaparSettings?: VyaparSettings;
  posCart?: CartItem[];
  posCartGrandTotal?: number;
  onClose: () => void;
  onPrintStatement: (acc: GroupedKhataAccount) => void;
  onInspectBill?: (sale: Sale) => void;
  onViewBill?: (sale: Sale) => void;
  onEditBill: (sale: Sale) => void;
  onEditDiscount: (sale: Sale) => void;
  onReturnBill?: (sale: Sale) => void;
  onAddBill?: (acc: GroupedKhataAccount) => void;
  onAddItemsToBill?: (acc: GroupedKhataAccount, sale: Sale) => void;
  onAddPosBillToKhata?: (acc: GroupedKhataAccount, mode: 'new' | 'append') => void;
  onQuickEntry?: (acc: GroupedKhataAccount, type: 'gave' | 'got') => void;
  onSetDueDate?: (acc: GroupedKhataAccount, dueDate: string) => void;
  onEditManualEntry?: (acc: GroupedKhataAccount, entry: KhataEntry) => void;
  onDeleteManualEntry?: (entry: KhataEntry) => void;
  onDeleteBill?: (sale: Sale) => void;
  onDeletePayment?: (payment: KhataPayment) => void;
  onDeleteAccount?: (acc: GroupedKhataAccount) => void;
  onEditParty?: (acc: GroupedKhataAccount) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const KhataStatementModal: React.FC<KhataStatementModalProps> = ({
  account,
  khataPayments,
  store,
  currency,
  vyaparSettings,
  posCart = [],
  posCartGrandTotal = 0,
  onClose,
  onPrintStatement,
  onInspectBill,
  onViewBill,
  onEditBill,
  onEditDiscount,
  onReturnBill,
  onAddBill,
  onAddItemsToBill,
  onAddPosBillToKhata,
  onQuickEntry,
  onSetDueDate,
  onEditManualEntry,
  onDeleteManualEntry,
  onDeleteBill,
  onDeletePayment,
  onDeleteAccount,
  onEditParty,
  onNotify,
}) => {
  const [sharing, setSharing] = useState(false);
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [dueDateDraft, setDueDateDraft] = useState('');

  useEffect(() => {
    setDatePickerOpen(false);
    setDueDateDraft(account?.dueDate || '');
  }, [account?.key, account?.dueDate]);

  const ledgerRows = useMemo(() => {
    if (!account) return [];
    return buildPartyStatementLedger(account, khataPayments, sortOrder);
  }, [account, khataPayments, sortOrder]);

  const dateGroups = useMemo(() => groupStatementRowsByDate(ledgerRows), [ledgerRows]);

  if (!account) return null;

  const isSupplier = account.partyType === 'supplier';
  const overdue = isDateOverdue(account.dueDate) && (account.pendingBalance > 0.009 || account.payableBalance > 0.009);
  const dueToday = !overdue && isDateDueToday(account.dueDate) && (account.pendingBalance > 0.009 || account.payableBalance > 0.009);

  const reminderText = buildDigiKhataReminderText({ account, store, currency });
  const whatsappUrl = buildWhatsAppShareUrl(account.phone, reminderText);
  const cleanPhoneForSms = (account.phone || '').replace(/[^\d+]/g, '');
  const smsUrl = cleanPhoneForSms
    ? `sms:${cleanPhoneForSms}?body=${encodeURIComponent(reminderText)}`
    : `sms:?body=${encodeURIComponent(reminderText)}`;

  const handleCopyReminder = () => {
    navigator.clipboard
      ?.writeText(reminderText)
      .then(() => onNotify?.('Payment reminder copied to clipboard!', 'success'))
      .catch(() => onNotify?.('Could not copy reminder automatically.', 'error'));
  };

  const handleSaveInlineDueDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSetDueDate) return;
    onSetDueDate(account, dueDateDraft.trim());
    setDatePickerOpen(false);
  };

  const handleShareMedia = async (format: 'jpg' | 'pdf') => {
    setSharing(true);
    try {
      const printDoc = buildKhataStatementPrintDoc(
        account,
        store,
        currency,
        khataPayments,
        vyaparSettings
      );
      const media = generate80mmPdf(printDoc);
      const isJpg = format === 'jpg';
      const bytes = new Uint8Array(isJpg ? media.jpegBytes : media.pdfBytes);
      const mime = isJpg ? 'image/jpeg' : 'application/pdf';
      const filename = isJpg ? media.jpgFilename : media.filename;
      const blob = new Blob([bytes.buffer], { type: mime });
      const file = new File([blob], filename, { type: mime });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: printDoc.title,
          text: `Khata Statement — ${account.displayName}`,
        });
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify?.(`Khata Statement ${format.toUpperCase()} (${filename}) saved!`, 'success');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onNotify?.(`Could not share Khata ${format.toUpperCase()}.`, 'error');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/65 dark:bg-slate-950/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[95vh] sm:max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              title="Back to Khata"
              aria-label="Back to Khata list"
              className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {account.displayName}
                </h2>
                <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                  {isSupplier ? 'Supplier' : 'Customer'}
                </span>
                {account.dueDate && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10.5px] font-bold font-mono ${
                      overdue
                        ? 'text-rose-700 dark:text-rose-400'
                        : dueToday
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <CalendarClock className="w-3 h-3" />
                    <span>{overdue ? `Overdue (${account.dueDate})` : dueToday ? 'Due Today' : `Due ${account.dueDate}`}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {account.phone || 'No phone saved'}
                {account.address ? ` · ${account.address}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onEditParty && (
              <button
                type="button"
                onClick={() => onEditParty(account)}
                aria-label={`Edit Contact ${account.displayName}`}
                className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Edit Contact</span>
              </button>
            )}
            {onDeleteAccount && (
              <button
                type="button"
                onClick={() => onDeleteAccount(account)}
                aria-label={`Delete Khata for ${account.displayName}`}
                className="h-8 px-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Delete Khata</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close statement modal"
              className="w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary & Quick DigiKhata Action Strip (Ordered Compact Grid) */}
        <div className="px-3.5 sm:px-5 py-2 sm:py-2.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-xs">
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-1.5 sm:p-2">
              <div className="text-[9.5px] font-bold uppercase text-slate-500 dark:text-slate-400">You Gave</div>
              <div className="font-mono font-extrabold text-[11.5px] sm:text-xs text-rose-700 dark:text-rose-400 tabular-nums mt-0.5 truncate">
                {formatMoney(account.totalBilled, currency)}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-1.5 sm:p-2">
              <div className="text-[9.5px] font-bold uppercase text-slate-500 dark:text-slate-400">You Got</div>
              <div className="font-mono font-extrabold text-[11.5px] sm:text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5 truncate">
                {formatMoney(account.totalPaidOnBills, currency)}
              </div>
            </div>
            <div
              className={`rounded-lg border px-2 py-1.5 sm:p-2 ${
                account.payableBalance > 0.009
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800'
                  : account.pendingBalance > 0.009
                  ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                  : 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
              }`}
            >
              <div className="text-[9.5px] font-bold uppercase text-slate-600 dark:text-slate-300 truncate">
                {account.payableBalance > 0.009
                  ? 'Left to Give'
                  : account.pendingBalance > 0.009
                  ? 'You Will Get'
                  : 'Settled'}
              </div>
              <div className="font-mono font-extrabold text-[11.5px] sm:text-xs text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 truncate">
                {formatMoney(
                  account.payableBalance > 0.009 ? account.payableBalance : account.pendingBalance,
                  currency
                )}
              </div>
            </div>
          </div>

          <div className={`grid gap-1.5 ${onSetDueDate ? 'grid-cols-5' : 'grid-cols-4'}`}>
            <button
              type="button"
              onClick={() => onPrintStatement(account)}
              className="min-h-[30px] px-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3 h-3 text-slate-600 dark:text-slate-300 shrink-0" />
              <span>Report</span>
            </button>
            {onSetDueDate && (
              <button
                type="button"
                onClick={() => setDatePickerOpen((prev) => !prev)}
                title={account.dueDate ? `Due Date: ${account.dueDate}` : 'Set Collection Due Date'}
                className={`min-h-[30px] px-1.5 rounded-lg border text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                  datePickerOpen
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                }`}
              >
                <CalendarClock className="w-3 h-3 shrink-0" />
                <span>{account.dueDate ? account.dueDate.slice(5) : 'Date'}</span>
              </button>
            )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[30px] px-1.5 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-white text-[10.5px] font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <MessageCircle className="w-3 h-3 shrink-0" />
              <span>Remind</span>
            </a>
            <a
              href={smsUrl}
              className="min-h-[30px] px-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <MessageSquare className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>SMS</span>
            </a>
            <button
              type="button"
              onClick={handleCopyReminder}
              className="min-h-[30px] px-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3 h-3 shrink-0" />
              <span>Copy</span>
            </button>
          </div>

          {/* Inline Due Date Picker */}
          {datePickerOpen && onSetDueDate && (
            <form
              onSubmit={handleSaveInlineDueDate}
              className="rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 p-2.5 flex flex-wrap items-center gap-2 text-xs"
            >
              <label htmlFor="ledger-due-date-input" className="font-bold text-slate-700 dark:text-slate-200">
                Collection Due Date:
              </label>
              <input
                id="ledger-due-date-input"
                type="date"
                value={dueDateDraft}
                onChange={(e) => setDueDateDraft(e.target.value)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
              <button
                type="submit"
                className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Date</span>
              </button>
              {account.dueDate && (
                <button
                  type="button"
                  onClick={() => {
                    onSetDueDate(account, '');
                    setDueDateDraft('');
                    setDatePickerOpen(false);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </form>
          )}
        </div>

        {/* Active POS Bill Ready Banner inside Customer Ledger */}
        {!isSupplier && posCart.length > 0 && onAddPosBillToKhata && (
          <div className="px-4 sm:px-5 py-2.5 bg-emerald-50/90 dark:bg-emerald-950/45 border-b border-emerald-200 dark:border-emerald-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <div className="font-extrabold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>
                  Current POS Bill Ready ({posCart.length} {posCart.length === 1 ? 'item' : 'items'} ·{' '}
                  {formatMoney(posCartGrandTotal, currency)})
                </span>
              </div>
              <div className="text-[11px] text-emerald-800 dark:text-emerald-300 truncate mt-0.5">
                {posCart.map((c) => `${c.name} ×${c.qty}`).join(', ')}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => onAddPosBillToKhata(account, 'new')}
                className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add as New Bill</span>
              </button>
              {account.bills.some((b) => b.status !== 'Voided') && (
                <button
                  type="button"
                  onClick={() => onAddPosBillToKhata(account, 'append')}
                  className="min-h-[32px] px-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                >
                  <Layers className="w-3 h-3" />
                  <span>Add to Existing Bill</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Ledger Column Header */}
        <div className="px-3.5 sm:px-5 py-1.5 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span>Entries</span>
            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold normal-case tracking-normal inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <ArrowDownUp className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
              <span>{sortOrder === 'newest' ? 'Newest' : 'Oldest'}</span>
            </button>
          </div>
          <div className="flex items-center gap-4 sm:gap-7 shrink-0">
            <span className="text-rose-700 dark:text-rose-400">You Gave</span>
            <span className="text-emerald-700 dark:text-emerald-400">You Got</span>
          </div>
        </div>

        {/* Unified DigiKhata Date-Wise Running Balance Ledger */}
        <div className="p-2.5 sm:p-4 overflow-y-auto flex-1 min-h-[240px] sm:min-h-[260px] space-y-2.5 text-xs">
          {ledgerRows.length === 0 ? (
            <div className="py-10 text-center text-slate-400 dark:text-slate-500 font-semibold">
              No transactions recorded yet for {account.displayName}. Use &ldquo;+ Add Bill&rdquo;, &ldquo;You Gave&rdquo;, or &ldquo;You Got&rdquo; below to start the ledger.
            </div>
          ) : (
            dateGroups.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                {/* Date Separator Header with Daily Totals */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80">
                  <div className="flex items-center gap-1.5 font-extrabold text-[11px] text-slate-800 dark:text-slate-100">
                    <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{group.dateLabel}</span>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      · {group.rows.length} {group.rows.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10.5px] font-bold tabular-nums">
                    {group.dayGave > 0 && (
                      <span className="text-rose-700 dark:text-rose-400">
                        Gave {formatMoney(group.dayGave, currency)}
                      </span>
                    )}
                    {group.dayGot > 0 && (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Got {formatMoney(group.dayGot, currency)}
                      </span>
                    )}
                  </div>
                </div>

                {group.rows.map((row) => {
                  const billStatus =
                    row.source === 'bill' && row.sale
                      ? getSaleEffectiveBalanceStatus(row.sale)
                      : null;
                  const canInspectBill = row.source === 'bill' && Boolean(row.sale) && Boolean(onInspectBill || onViewBill);

                  return (
                    <div
                      key={row.id}
                      className="p-2.5 sm:p-3 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                          {canInspectBill && row.sale ? (
                            <button
                              type="button"
                              onClick={() => (onInspectBill ? onInspectBill(row.sale!) : onViewBill?.(row.sale!))}
                              className="font-extrabold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 underline-offset-2 hover:underline text-left cursor-pointer"
                            >
                              Bill No. {row.sale.id}
                            </button>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-slate-100">{row.title}</span>
                          )}
                          <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                            {new Date(row.date).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {row.source === 'bill' && row.sale && (
                            <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                              · {row.sale.items?.length || 0} {(row.sale.items?.length || 0) === 1 ? 'item' : 'items'}
                            </span>
                          )}
                          {billStatus && row.sale?.status !== 'Voided' && (
                            billStatus.remainingToGet > 0.009 ? (
                              <span className="text-[10.5px] font-extrabold font-mono text-rose-700 dark:text-rose-400">
                                · Due {formatMoney(billStatus.remainingToGet, currency)}
                              </span>
                            ) : billStatus.leftToGive > 0.009 ? (
                              <span className="text-[10.5px] font-extrabold font-mono text-indigo-700 dark:text-indigo-300">
                                · Left to Give {formatMoney(billStatus.leftToGive, currency)}
                              </span>
                            ) : (
                              <span className="text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-400">
                                ·{' '}
                                {row.sale?.paymentMethod === 'Bank'
                                  ? 'Paid (Online)'
                                  : row.sale?.paymentMethod === 'Udhaar'
                                  ? 'Settled'
                                  : `Paid (${row.sale?.paymentMethod || 'Cash'})`}
                              </span>
                            )
                          )}
                        </div>
                        {row.subtitle && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                            {row.subtitle}
                          </div>
                        )}
                        {row.source === 'bill' && row.sale && ((row.sale.totalDiscount || 0) > 0.009 || (row.sale.gstAmount || 0) > 0.009 || (row.sale.serviceFee || 0) + (row.sale.deliveryFee || 0) > 0.009 || (row.sale.returnedAmount || 0) > 0.009) && (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[10.5px] font-mono font-bold">
                            {(row.sale.totalDiscount || 0) > 0.009 && (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Discount: -{formatMoney(row.sale.totalDiscount, currency)}
                              </span>
                            )}
                            {(row.sale.gstAmount || 0) > 0.009 && (
                              <span className="text-slate-600 dark:text-slate-300">
                                GST: +{formatMoney(row.sale.gstAmount, currency)}
                              </span>
                            )}
                            {(row.sale.serviceFee || 0) + (row.sale.deliveryFee || 0) > 0.009 && (
                              <span className="text-slate-600 dark:text-slate-300">
                                Charges: +{formatMoney((row.sale.serviceFee || 0) + (row.sale.deliveryFee || 0), currency)}
                              </span>
                            )}
                            {(row.sale.returnedAmount || 0) > 0.009 && (
                              <span className="text-amber-700 dark:text-amber-400">
                                Returned: {formatMoney(row.sale.returnedAmount || 0, currency)}
                              </span>
                            )}
                          </div>
                        )}
                        {billStatus && billStatus.paymentLog.length > 0 && (
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                            {billStatus.paymentLog.map((lg) => (
                              <span
                                key={lg.id}
                                className={
                                  lg.type === 'gave'
                                    ? 'text-indigo-700 dark:text-indigo-300'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }
                              >
                                {lg.type === 'gave' ? 'Gave Chg' : 'Got'}{' '}
                                {formatMoney(lg.amount, currency)} ({lg.date.slice(0, 10)})
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                          {row.source === 'bill' && row.sale && row.sale.status !== 'Voided' && (() => {
                            const saleReturnedAmt = Math.max(0, Number(row.sale!.returnedAmount) || 0);
                            const saleGt = Math.max(0, Number(row.sale!.grandTotal) || 0);
                            const isFullyReturned = saleGt > 0.009 && saleReturnedAmt >= saleGt - 0.01;
                            const hasActiveReturn = saleReturnedAmt > 0.009;
                            return (
                              <>
                                {(onInspectBill || onViewBill) && (
                                  <button
                                    type="button"
                                    onClick={() => (onInspectBill ? onInspectBill(row.sale!) : onViewBill?.(row.sale!))}
                                    aria-label="View Bill"
                                    className="h-[25px] px-1.5 rounded-md bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                  >
                                    <Receipt className="w-2.5 h-2.5 shrink-0" />
                                    <span>View</span>
                                  </button>
                                )}
                                {!hasActiveReturn && onAddItemsToBill && (
                                  <button
                                    type="button"
                                    onClick={() => onAddItemsToBill(account, row.sale!)}
                                    aria-label={`Add items to ${row.sale!.id}`}
                                    className="h-[25px] px-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                                  >
                                    <Plus className="w-2.5 h-2.5 shrink-0" />
                                    <span>Items</span>
                                  </button>
                                )}
                                {!hasActiveReturn && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onEditBill(row.sale!)}
                                      aria-label={`Edit Bill ${row.sale!.id}`}
                                      className="h-[25px] px-1.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold whitespace-nowrap cursor-pointer"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onEditDiscount(row.sale!)}
                                      aria-label={`Edit discount for ${row.sale!.id}`}
                                      className="h-[25px] px-1.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold whitespace-nowrap cursor-pointer"
                                    >
                                      Discount
                                    </button>
                                  </>
                                )}
                                {isFullyReturned ? (
                                  <span className="h-[25px] px-1.5 rounded-md bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-flex items-center whitespace-nowrap">
                                    Fully Returned
                                  </span>
                                ) : (
                                  !isSupplier &&
                                  onReturnBill && (
                                    <button
                                      type="button"
                                      onClick={() => onReturnBill(row.sale!)}
                                      aria-label={`Return items for ${row.sale!.id}`}
                                      className="h-[25px] px-1.5 rounded-md bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                                      <span>Return</span>
                                    </button>
                                  )
                                )}
                                {!hasActiveReturn && onDeleteBill && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteBill(row.sale!)}
                                    aria-label={`Delete Bill ${row.sale!.id}`}
                                    className="h-[25px] px-1.5 rounded-md bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                                  >
                                    <Trash2 className="w-2.5 h-2.5 shrink-0" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </>
                            );
                          })()}
                          {row.source === 'manual_entry' && row.manualEntry && (
                            <>
                              {onEditManualEntry && (
                                <button
                                  type="button"
                                  onClick={() => onEditManualEntry(account, row.manualEntry!)}
                                  className="h-[25px] px-1.5 rounded-md bg-slate-200/80 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                >
                                  <Edit3 className="w-2.5 h-2.5" />
                                  <span>Edit</span>
                                </button>
                              )}
                              {onDeleteManualEntry && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteManualEntry(row.manualEntry!)}
                                  aria-label={`Delete entry ${row.id}`}
                                  className="h-[25px] px-1.5 rounded-md bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </>
                          )}
                          {row.source === 'fifo_payment' && row.payment && onDeletePayment && (
                            <button
                              type="button"
                              onClick={() => onDeletePayment(row.payment!)}
                              aria-label={`Delete payment ${row.payment.id}`}
                              className="h-[25px] px-1.5 rounded-md bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              <span>Delete Payment</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 text-right">
                        <div className="flex items-center gap-3 font-mono font-extrabold tabular-nums">
                          {row.gaveAmount > 0 && (
                            <span className="text-rose-700 dark:text-rose-400">
                              {formatMoney(row.gaveAmount, currency)}
                            </span>
                          )}
                          {row.gotAmount > 0 && (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {formatMoney(row.gotAmount, currency)}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                          Bal: {formatMoney(Math.abs(row.runningBalance), currency)}{' '}
                          {row.runningBalance > 0.009 ? '(Dr)' : row.runningBalance < -0.009 ? '(Cr)' : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Sticky DigiKhata Action Footer — Compact 2-Row Ordered Grid */}
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
          {onQuickEntry && (
            <div className={`grid gap-1.5 ${!isSupplier && onAddBill ? 'grid-cols-3' : 'grid-cols-2'}`}>
              <button
                type="button"
                onClick={() => onQuickEntry(account, 'gave')}
                className="min-h-[36px] px-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                <span>{isSupplier ? 'You Paid' : 'You Gave'}</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickEntry(account, 'got')}
                className="min-h-[36px] px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{isSupplier ? 'Got Stock' : 'You Got'}</span>
              </button>
              {!isSupplier && onAddBill && (
                <button
                  type="button"
                  onClick={() => onAddBill(account)}
                  className="min-h-[36px] px-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                  <span>+ Add Bill</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={sharing}
              onClick={() => handleShareMedia('jpg')}
              className="min-h-[30px] px-2 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-white text-[10.5px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3 h-3 shrink-0" />
              <span>Share JPG</span>
            </button>
            <button
              type="button"
              disabled={sharing}
              onClick={() => handleShareMedia('pdf')}
              className="min-h-[30px] px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3 h-3 shrink-0" />
              <span>Share PDF</span>
            </button>
            <button
              type="button"
              onClick={() => onPrintStatement(account)}
              className="min-h-[30px] px-2 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3 h-3 shrink-0" />
              <span>Ledger PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

