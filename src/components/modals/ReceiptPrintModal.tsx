import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, Info, Printer, Share2, X } from 'lucide-react';
import type {
  ActivePrintDocument,
  BookshopInvoicePrintPayload,
  DistributorBillPrintPayload,
  GroceryInvoicePrintPayload,
  InvoicePrintTheme,
  KhataStatementPrintPayload,
  PrintLine,
  PrintPaperSetting,
  VyaparSettings,
} from '../../types/pos';
import { generate80mmPdfWithAssets } from '../../utils/pdfGenerator';
import {
  buildDynamicPrintPageCss,
  isDecorativeRuleLine,
  resolveEffectivePrintTheme,
} from '../../utils/pdfLayoutHelpers';
import { sanitizePaymentQrImageUrl } from '../../utils/qrImageHelper';
import { generateDeterministicQrMatrix } from '../../utils/vyaparLogic';

interface ReceiptPrintModalProps {
  doc: ActivePrintDocument | null;
  storeName?: string;
  vyaparSettings?: VyaparSettings;
  getAuthToken?: () => Promise<string | null>;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const PRINT_THEME_OPTIONS: ReadonlyArray<{
  key: InvoicePrintTheme;
  label: string;
  subtitle: string;
}> = [
  { key: 'thermal_80mm', label: '80mm POS', subtitle: '80mm Thermal POS Bill · Full HD JPG & PDF' },
  { key: 'thermal_58mm', label: '58mm POS', subtitle: '58mm Mini POS Bill · Full HD JPG & PDF' },
  { key: 'a4_gst', label: 'A4 Portrait', subtitle: 'A4 Standard Portrait Layout · Print & PDF' },
  { key: 'a4_landscape', label: 'A4 Landscape', subtitle: 'A4 Landscape Boxed Ledger · Print & PDF' },
  { key: 'a5_compact', label: 'A5 Half', subtitle: 'A5 Half-Page Compact Layout · Print & PDF' },
  { key: 'letter_standard', label: 'US Letter', subtitle: 'US Letter (8.5 × 11 in) Layout · Print & PDF' },
];

function fmtStmtRs(val: number): string {
  const clean = Math.round(Math.abs(Number(val) || 0) * 100) / 100;
  return `Rs. ${clean.toLocaleString('en-US', {
    minimumFractionDigits: clean % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function renderBoxedKhataStatement(ks: KhataStatementPrintPayload, compact = false): React.ReactNode {
  const webPhone = [
    ks.storeWeb ? `Web: ${ks.storeWeb}` : '',
    ks.storePhone ? `Cell/WhatsApp: ${ks.storePhone}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  return (
    <div
      className={`border-2 border-slate-900 bg-white text-slate-900 font-sans ${
        compact ? 'p-3.5 text-[10.5px] space-y-3' : 'p-5 sm:p-6 text-xs space-y-4'
      }`}
    >
      {/* Header Band */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b-2 border-slate-900">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div
            className={`${
              compact ? 'text-base' : 'text-xl sm:text-2xl'
            } font-black tracking-tight uppercase text-slate-950 break-words leading-tight`}
          >
            {ks.storeName}
          </div>
          {ks.storeSubtitle && (
            <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold text-slate-800 break-words`}>
              {ks.storeSubtitle}
            </div>
          )}
          {webPhone && (
            <div className={`${compact ? 'text-[9.5px]' : 'text-[11px]'} font-medium text-slate-700 break-words`}>
              {webPhone}
            </div>
          )}
        </div>
        <div className="shrink-0 text-right space-y-1">
          <div
            className={`inline-block border-2 border-slate-900 font-extrabold tracking-wider uppercase text-slate-950 whitespace-nowrap ${
              compact ? 'px-2 py-0.5 text-[9.5px]' : 'px-3 py-1 text-[11px]'
            }`}
          >
            {ks.statementTitle}
          </div>
          <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold text-slate-800`}>
            Date: {ks.dateStr}
          </div>
        </div>
      </div>

      {/* Party & Summary Band */}
      <div className="flex items-end justify-between gap-3 pb-3 border-b-2 border-slate-900">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-600">
            {ks.partySectionTitle}
          </div>
          <div className={`${compact ? 'text-xs' : 'text-sm sm:text-base'} font-extrabold text-slate-950 break-words`}>
            {ks.partyName}
          </div>
          {ks.partyAttnLine && (
            <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-medium text-slate-800 break-words`}>
              {ks.partyAttnLine}
            </div>
          )}
          {ks.partyAddress && (
            <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-slate-700 break-words`}>
              {ks.partyAddress}
            </div>
          )}
        </div>
        <div className={`shrink-0 ${compact ? 'min-w-[165px]' : 'sm:min-w-[230px]'} text-right space-y-1`}>
          <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold text-slate-800 whitespace-nowrap`}>
            Total Billed: <strong className="font-extrabold font-mono">{fmtStmtRs(ks.totalBilled)}</strong>
          </div>
          <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold text-slate-800 whitespace-nowrap`}>
            Total Vasooli: <strong className="font-extrabold font-mono">{fmtStmtRs(ks.totalVasooli)}</strong>
          </div>
          <div
            className={`pt-1.5 border-t border-slate-900 font-black text-slate-950 whitespace-nowrap ${
              compact ? 'text-xs' : 'text-sm sm:text-base'
            }`}
          >
            {ks.netLabel}: <span className="font-mono">{fmtStmtRs(ks.netPending)}</span>
          </div>
        </div>
      </div>

      {/* Statement Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr
              className={`bg-slate-50 border-b-2 border-slate-900 font-extrabold uppercase tracking-wider text-slate-900 ${
                compact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <th className={`py-2 ${compact ? 'pr-2' : 'pr-3'} whitespace-nowrap`}>DATE</th>
              <th className={`py-2 ${compact ? 'pr-2' : 'pr-3'}`}>PARTICULARS</th>
              <th className={`py-2 ${compact ? 'px-1.5' : 'px-2'} text-right whitespace-nowrap`}>BILL (+)</th>
              <th className={`py-2 ${compact ? 'px-1.5' : 'px-2'} text-right whitespace-nowrap`}>PAID (-)</th>
              <th className={`py-2 ${compact ? 'pl-1.5' : 'pl-2'} text-right whitespace-nowrap`}>BALANCE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {ks.rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-500 font-medium">
                  No transactions recorded yet.
                </td>
              </tr>
            ) : (
              ks.rows.map((row, idx) => (
                <tr key={idx} className="align-top">
                  <td
                    className={`py-2 ${compact ? 'pr-2 text-[9.5px]' : 'pr-3 text-[11px]'} font-mono whitespace-nowrap text-slate-800`}
                  >
                    {row.date}
                  </td>
                  <td className={`py-2 ${compact ? 'pr-2' : 'pr-3'} space-y-1 min-w-0`}>
                    <div className={`font-bold ${compact ? 'text-[10.5px]' : 'text-[12px]'} text-slate-950 break-words`}>
                      {row.particulars}
                    </div>
                    {(row.subItems && row.subItems.length > 0) ||
                    (row.discountAmount || 0) > 0.009 ||
                    (row.gstAmount || 0) > 0.009 ||
                    (row.extraCharges || 0) > 0.009 ||
                    Math.abs(row.roundOff || 0) > 0.009 ? (
                      <div
                        className={`pl-2 border-l-2 border-slate-300 space-y-0.5 ${
                          compact ? 'text-[9.5px]' : 'text-[11px]'
                        } text-slate-800`}
                      >
                        {(row.subItems || []).map((sub, sIdx) => (
                          <div key={sIdx} className="break-words">
                            &bull; {sub.name}:{' '}
                            <strong className="font-bold">
                              {sub.qty} &times; {fmtStmtRs(sub.rate)}
                            </strong>{' '}
                            = <strong className="font-bold">{fmtStmtRs(sub.lineTotal)}</strong>
                          </div>
                        ))}
                        {(row.discountAmount || 0) > 0.009 && (
                          <div className="break-words text-emerald-800 font-bold">
                            &bull; Discount: -{fmtStmtRs(row.discountAmount!)}
                          </div>
                        )}
                        {(row.gstAmount || 0) > 0.009 && (
                          <div className="break-words text-slate-700 font-semibold">
                            &bull; GST{row.gstRate ? ` (${row.gstRate}%)` : ''}: +{fmtStmtRs(row.gstAmount!)}
                          </div>
                        )}
                        {(row.extraCharges || 0) > 0.009 && (
                          <div className="break-words text-slate-700 font-semibold">
                            &bull; Charges / Delivery: +{fmtStmtRs(row.extraCharges!)}
                          </div>
                        )}
                        {Math.abs(row.roundOff || 0) > 0.009 && (
                          <div className="break-words text-slate-700 font-semibold">
                            &bull; Round-off: {(row.roundOff || 0) > 0 ? '+' : '-'}
                            {fmtStmtRs(Math.abs(row.roundOff!))}
                          </div>
                        )}
                      </div>
                    ) : (
                      row.subtitle && (
                        <div className={`${compact ? 'text-[9.5px]' : 'text-[11px]'} text-slate-600 break-words`}>
                          {row.subtitle}
                        </div>
                      )
                    )}
                  </td>
                  <td
                    className={`py-2 ${compact ? 'px-1.5 text-[9.5px]' : 'px-2 text-[11px]'} text-right font-mono font-semibold whitespace-nowrap tabular-nums`}
                  >
                    {row.billPlus > 0.009 ? fmtStmtRs(row.billPlus) : '—'}
                  </td>
                  <td
                    className={`py-2 ${compact ? 'px-1.5 text-[9.5px]' : 'px-2 text-[11px]'} text-right font-mono font-semibold whitespace-nowrap tabular-nums`}
                  >
                    {row.paidMinus > 0.009 ? fmtStmtRs(row.paidMinus) : '—'}
                  </td>
                  <td
                    className={`py-2 ${compact ? 'pl-1.5 text-[9.5px]' : 'pl-2 text-[11px]'} text-right font-mono font-extrabold whitespace-nowrap tabular-nums text-slate-950`}
                  >
                    {row.balance < -0.009 ? `${fmtStmtRs(row.balance)} (Give)` : fmtStmtRs(row.balance)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Footer Band */}
      <div className="pt-3.5 border-t-2 border-slate-900 flex items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className={`font-bold ${compact ? 'text-[10px]' : 'text-[11px]'} text-slate-950 break-words`}>
            {ks.footerThankYou}
          </div>
          <div className={`${compact ? 'text-[9.5px]' : 'text-[11px]'} text-slate-700 break-words`}>
            {ks.footerGeneratedNote}
          </div>
        </div>
        <div className={`${compact ? 'w-32' : 'w-48'} shrink-0 pt-4 text-center`}>
          <div className={`border-t border-slate-900 pt-1 ${compact ? 'text-[10px]' : 'text-[11px]'} font-bold text-slate-900 truncate`}>
            {ks.signatureLabel}
          </div>
        </div>
      </div>
    </div>
  );
}

function PadSquareCheckbox({ checked }: { checked: boolean }) {
  return (
    <span className="inline-flex items-center justify-center w-3.5 h-3.5 border-[1.5px] border-slate-900 bg-white shrink-0 leading-none text-[10px] font-black text-slate-950">
      {checked ? '✓' : ''}
    </span>
  );
}

function renderDistributorReceiptPad(
  db: DistributorBillPrintPayload,
  qrMeta?: {
    qrImageUrl: string;
    qrValue: string;
    qrDisplayId: string;
    qrLabel: string;
  },
  compact = false
): React.ReactNode {
  const safeLogoUrl = sanitizePaymentQrImageUrl(db.storeLogoUrl);
  const safeQrUrl = qrMeta?.qrImageUrl ? sanitizePaymentQrImageUrl(qrMeta.qrImageUrl) : '';
  const hasQr = Boolean(safeQrUrl || qrMeta?.qrValue?.trim());
  const minPadRows = compact ? 7 : 10;
  const occupiedCount = db.items.length + db.adjustmentLines.length;
  const blankRowCount = Math.max(0, minPadRows - occupiedCount);

  return (
    <div
      className={`bg-white text-slate-950 font-sans leading-snug ${
        compact ? 'text-[9.5px] space-y-2 p-2' : 'text-[11px] space-y-2.5 p-2 sm:p-3'
      }`}
    >
      {/* 1. Header Band: Circular Logo Left · Centered Company Info · Red Invoice No. Right */}
      <div className="flex items-center justify-between gap-2.5">
        <div
          className={`${
            compact ? 'w-12 h-12' : 'w-16 h-16 sm:w-[74px] sm:h-[74px]'
          } rounded-full border-2 border-slate-900 p-1 shrink-0 flex items-center justify-center bg-white`}
        >
          <div className="w-full h-full rounded-full border border-slate-900 flex flex-col items-center justify-center overflow-hidden text-center">
            {safeLogoUrl ? (
              <img src={safeLogoUrl} alt={db.storeName} className="w-full h-full object-contain" />
            ) : (
              <>
                <span className={`${compact ? 'text-xs' : 'text-sm sm:text-base'} font-black tracking-tight text-slate-950 leading-none`}>
                  {db.storeInitials}
                </span>
                <span className="text-[7.5px] font-bold tracking-widest uppercase text-slate-700 mt-0.5">
                  LOGO
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex-1 min-w-0 text-center space-y-0.5">
          <div className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-black uppercase tracking-tight text-slate-950 leading-tight truncate`}>
            {db.storeName}
          </div>
          {db.storeAddressLine1 && (
            <div className={`${compact ? 'text-[9px]' : 'text-[10.5px]'} font-semibold text-slate-800 truncate`}>
              {db.storeAddressLine1}
            </div>
          )}
          {db.storeAddressLine2 && (
            <div className={`${compact ? 'text-[9px]' : 'text-[10.5px]'} font-semibold text-slate-800 truncate`}>
              {db.storeAddressLine2}
            </div>
          )}
          {db.storePhone && (
            <div className={`${compact ? 'text-[9px]' : 'text-[10.5px]'} font-mono font-semibold text-slate-800 truncate`}>
              {db.storePhone}
            </div>
          )}
          <div className={`${compact ? 'text-[8.5px]' : 'text-[10px]'} font-extrabold uppercase tracking-wider text-slate-600 pt-0.5 truncate`}>
            {db.invoiceHeading}
          </div>
        </div>

        <div className="shrink-0 self-end text-right pb-0.5">
          <span className={`${compact ? 'text-[10px]' : 'text-xs sm:text-sm'} font-extrabold text-slate-950 mr-1`}>No.</span>
          <span className={`${compact ? 'text-[10px]' : 'text-xs sm:text-sm'} font-mono font-extrabold text-red-600 tracking-tight`}>
            {db.invoiceNo}
          </span>
        </div>
      </div>

      {/* 2. Customer / Order Rounded Meta Box */}
      <div className="border-[1.5px] border-slate-900 rounded-lg overflow-hidden divide-y divide-slate-900 text-[10.5px]">
        <div className="grid grid-cols-2 divide-x divide-slate-900">
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">CUSTOMER ORDER NO.</span>
            <span className="font-mono font-semibold text-slate-800 break-all">{db.customerOrderNo}</span>
          </div>
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">DATE</span>
            <span className="font-mono font-semibold text-slate-800">{db.dateStr}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-900">
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">NAME</span>
            <span className="font-semibold text-slate-900 break-words">{db.customerName}</span>
          </div>
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">PHONE</span>
            <span className="font-mono font-semibold text-slate-800 break-all">{db.customerPhone || '—'}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-x divide-slate-900">
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">ADDRESS</span>
            <span className="font-medium text-slate-800 break-words">
              {db.customerAddress || 'Counter Dispatch'}
            </span>
          </div>
          <div className="px-2.5 py-1.5 flex items-baseline gap-1.5 min-w-0">
            <span className="font-extrabold uppercase text-[9.5px] shrink-0">EMAIL / WEB</span>
            <span className="font-medium text-[10px] text-slate-800 break-all">
              {db.storeEmailOrWeb || db.customerEmailOrRef || '—'}
            </span>
          </div>
        </div>

        <div className="px-2.5 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-extrabold uppercase text-[9.5px]">PURPOSE OF PAYMENT</span>
          {db.purposeOptions.map((opt) => (
            <span key={opt.label} className="inline-flex items-center gap-1.5 font-bold text-[10px]">
              <PadSquareCheckbox checked={opt.checked} />
              <span>{opt.label}</span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 font-bold text-[10px] text-slate-900">
            <PadSquareCheckbox checked={true} />
            <span>{db.channelLabel}</span>
          </span>
        </div>
      </div>

      {/* 3. Middle Split Band: Left PAYMENT METHOD · Right AMOUNT DUE / THIS PAYMENT / BALANCE DUE */}
      <div className="grid grid-cols-12 gap-2.5 items-stretch">
        <div className="col-span-7 border-[1.5px] border-slate-900 flex flex-col">
          <div className="border-b border-slate-900 py-1 text-center font-extrabold uppercase text-[10px] tracking-wide">
            PAYMENT METHOD
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 p-2.5 flex-1 items-center">
            {(
              [
                ['CREDITCARD', db.paymentMethod === 'Card'],
                ['BANK / WALLET', db.paymentMethod === 'Wallet' || db.paymentMethod === 'Bank'],
                ['UDHAAR / ACCT', db.paymentMethod === 'Udhaar'],
                ['CASH', db.paymentMethod === 'Cash'],
              ] as const
            ).map(([label, checked]) => (
              <div key={label} className="flex items-center gap-1.5">
                <PadSquareCheckbox checked={checked} />
                <span className={`text-[9.5px] uppercase ${checked ? 'font-black' : 'font-semibold'}`}>
                  {label}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="col-span-5 border-[1.5px] border-slate-900 divide-y divide-slate-900 flex flex-col justify-between text-[10px]">
          {[
            {
              label: 'AMOUNT DUE',
              whole: db.amountDueWhole,
              cents: db.amountDueCents,
              highlight: false,
            },
            {
              label: 'THIS PAYMENT',
              whole: db.thisPaymentWhole,
              cents: db.thisPaymentCents,
              highlight: false,
            },
            {
              label: db.balanceLabel,
              whole: db.isSettled ? 'GOT FULL' : db.balanceDueWhole,
              cents: db.isSettled ? '00' : db.balanceDueCents,
              highlight: !db.isSettled,
            },
          ].map((row) => (
            <div key={row.label} className="grid grid-cols-12 flex-1 items-stretch">
              <div
                className={`col-span-6 px-2 py-1 flex items-center font-extrabold uppercase text-[9px] whitespace-nowrap border-r border-slate-900 ${
                  row.highlight ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {row.label}
              </div>
              <div
                className={`col-span-4 px-1.5 py-1 flex items-center justify-end font-mono font-extrabold whitespace-nowrap tabular-nums border-r border-dashed border-slate-700 ${
                  row.highlight ? 'text-red-700' : 'text-slate-950'
                }`}
              >
                {row.whole}
              </div>
              <div
                className={`col-span-2 px-1 py-1 flex items-center justify-end font-mono font-extrabold whitespace-nowrap tabular-nums ${
                  row.highlight ? 'text-red-700' : 'text-slate-950'
                }`}
              >
                {row.cents}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. SOLD BY / CASH / C.O.D. / CHARGE / ON ACCT. Strip */}
      <div className="border-[1.5px] border-slate-900 grid grid-cols-[2.4fr_1fr_1fr_1fr_1.15fr] divide-x divide-slate-900 text-[10px]">
        <div className="px-2.5 py-1 min-w-0">
          <div className="text-[8.5px] font-extrabold uppercase tracking-wider text-slate-700">
            SOLD BY
          </div>
          <div className="font-bold text-slate-950 truncate">{db.soldBy}</div>
        </div>
        {(
          [
            ['CASH', db.termsFlags.cash],
            ['C.O.D.', db.termsFlags.cod],
            ['CHARGE', db.termsFlags.charge],
            ['ON ACCT.', db.termsFlags.onAcct],
          ] as const
        ).map(([label, active]) => (
          <div key={label} className="px-1 py-1 text-center flex flex-col justify-between">
            <div className="text-[8.5px] font-extrabold uppercase text-slate-900 whitespace-nowrap">{label}</div>
            {active ? (
              <div className="text-[9px] font-black text-emerald-700 whitespace-nowrap">✓ ACTIVE</div>
            ) : (
              <div className="text-[9px] text-transparent">.</div>
            )}
          </div>
        ))}
      </div>

      {/* 5. Grey Header Items Table with Ruled Pad Lines & Dashed Amount Sub-Column */}
      <div className="border-[1.5px] border-slate-900 overflow-hidden">
        <table className="w-full border-collapse table-fixed text-[10.5px]">
          <colgroup>
            <col className={compact ? 'w-[10%]' : 'w-[9%]'} />
            <col className={compact ? 'w-[41%]' : 'w-[47%]'} />
            <col className={compact ? 'w-[19%]' : 'w-[17%]'} />
            <col className={compact ? 'w-[22%]' : 'w-[20%]'} />
            <col className={compact ? 'w-[8%]' : 'w-[7%]'} />
          </colgroup>
          <thead>
            <tr className="bg-slate-400 text-white border-b border-slate-900 text-[9.5px] font-extrabold uppercase tracking-wider">
              <th className="py-1.5 px-1 text-center border-r border-slate-900">QTY</th>
              <th className="py-1.5 px-2 text-center border-r border-slate-900">DESCRIPTION</th>
              <th className="py-1.5 px-1.5 text-center border-r border-slate-900">PRICE</th>
              <th colSpan={2} className="py-1.5 px-1 text-center">
                AMOUNT
              </th>
            </tr>
          </thead>
          <tbody>
            {db.items.map((it, idx) => (
              <tr key={`item-${idx}`} className="border-b border-slate-900 h-[25px]">
                <td className="px-1 text-center font-mono font-bold border-r border-slate-900 tabular-nums whitespace-nowrap">
                  {it.qtyLabel}
                </td>
                <td className="px-2 font-semibold text-slate-950 border-r border-slate-900 truncate">
                  {it.description}
                </td>
                <td className="px-1.5 text-right font-mono text-[10px] border-r border-slate-900 tabular-nums whitespace-nowrap">
                  {it.rateText}
                </td>
                <td className="px-1.5 text-right font-mono font-bold text-[10px] border-r border-dashed border-slate-700 tabular-nums whitespace-nowrap">
                  {it.amountWhole}
                </td>
                <td className="px-1 text-right font-mono font-bold text-[10px] tabular-nums whitespace-nowrap">
                  {it.amountCents}
                </td>
              </tr>
            ))}

            {db.adjustmentLines.map((adj, idx) => (
              <tr key={`adj-${idx}`} className="border-b border-slate-900 h-[25px] text-slate-700">
                <td className="border-r border-slate-900" />
                <td className="px-2 text-right font-bold text-[10px] border-r border-slate-900">
                  {adj.label}
                </td>
                <td className="border-r border-slate-900" />
                <td colSpan={2} className="px-1.5 text-right font-mono font-bold text-[10px] tabular-nums whitespace-nowrap">
                  {adj.amountFormatted}
                </td>
              </tr>
            ))}

            {Array.from({ length: blankRowCount }).map((_, idx) => (
              <tr key={`blank-${idx}`} className="border-b border-slate-900 h-[24px]">
                <td className="border-r border-slate-900">&nbsp;</td>
                <td className="border-r border-slate-900">&nbsp;</td>
                <td className="border-r border-slate-900">&nbsp;</td>
                <td className="border-r border-dashed border-slate-700">&nbsp;</td>
                <td>&nbsp;</td>
              </tr>
            ))}

            <tr className="h-[28px] bg-slate-50/70">
              <td colSpan={3} className="px-3 text-right font-black text-xs tracking-wide border-r border-slate-900">
                TOTAL
              </td>
              <td className="px-1.5 text-right font-mono font-black text-xs border-r border-dashed border-slate-700 tabular-nums whitespace-nowrap">
                {db.totalWhole}
              </td>
              <td className="px-1 text-right font-mono font-black text-xs tabular-nums whitespace-nowrap">
                {db.totalCents}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 6. Footer: Date-wise Gave / Got Log, Terms, QR & Authorized Signature */}
      <div className="pt-1 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          {db.paymentLogLines.length > 0 && (
            <div className="space-y-0.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-700">
                Date-Wise Gave / Got Log:
              </div>
              {db.paymentLogLines.map((pl, idx) => (
                <div
                  key={idx}
                  className={`text-[10px] font-mono font-semibold ${
                    pl.verb === 'Gave' ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {pl.dateStr} &middot; {pl.verb}
                  {pl.note ? ` (${pl.note})` : ''}: {pl.amountFormatted}
                </div>
              ))}
            </div>
          )}
          {db.termsText && <div className="text-[9.5px] text-slate-600">{db.termsText}</div>}
          <div className="text-[10px] font-bold text-slate-900">{db.footerNote}</div>
        </div>

        <div className="flex items-end gap-4 shrink-0 self-end">
          {hasQr && qrMeta && (
            <div className="flex flex-col items-center text-center gap-0.5">
              <div className="border border-slate-900 p-1 bg-white">
                {safeQrUrl ? (
                  <img src={safeQrUrl} alt={qrMeta.qrLabel} className="w-16 h-16 object-contain block" />
                ) : (
                  (() => {
                    const matrix = generateDeterministicQrMatrix(qrMeta.qrValue, 21);
                    const cell = 2.6;
                    const dim = matrix.length * cell;
                    return (
                      <svg width={dim} height={dim} viewBox={`0 0 ${dim} ${dim}`} aria-label={qrMeta.qrLabel}>
                        {matrix.map((row, r) =>
                          row.map((on, c) =>
                            on ? (
                              <rect
                                key={`${r}-${c}`}
                                x={c * cell}
                                y={r * cell}
                                width={cell}
                                height={cell}
                                fill="#000000"
                              />
                            ) : null
                          )
                        )}
                      </svg>
                    );
                  })()
                )}
              </div>
              <div className="text-[8.5px] font-extrabold text-slate-800 max-w-[84px] truncate">
                {qrMeta.qrLabel}
              </div>
            </div>
          )}

          <div className="w-36 pt-6 text-center">
            <div className="border-t border-slate-900 pt-1 text-[9.5px] font-bold text-slate-900">
              {db.signatureName}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function GroceryHexInvoiceIcon({ type }: { type: 'phone' | 'mail' | 'globe' | 'pin' }) {
  if (type === 'phone') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.3" className="w-2.5 h-2.5">
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
    );
  }
  if (type === 'mail') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.3" className="w-2.5 h-2.5">
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
      </svg>
    );
  }
  if (type === 'pin') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.3" className="w-2.5 h-2.5">
        <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.3" className="w-2.5 h-2.5">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function renderGroceryHexInvoice(
  inv: GroceryInvoicePrintPayload,
  qrMeta?: {
    qrImageUrl: string;
    qrValue: string;
    qrDisplayId: string;
    qrLabel: string;
  },
  compact = false
): React.ReactNode {
  const orange = inv.accentHex || '#F5821F';
  const charcoal = inv.darkHex || '#1F242B';
  const safeLogoUrl = sanitizePaymentQrImageUrl(inv.storeLogoUrl);
  const safeQrUrl = qrMeta?.qrImageUrl ? sanitizePaymentQrImageUrl(qrMeta.qrImageUrl) : '';
  const hasQr = Boolean(safeQrUrl || qrMeta?.qrValue?.trim());
  const blankRowCount = Math.max(0, (compact ? 4 : 6) - inv.items.length);

  const contactRows: Array<{ icon: 'phone' | 'mail' | 'globe' | 'pin'; val: string }> = [
    { icon: 'phone' as const, val: inv.storePhone },
    { icon: 'mail' as const, val: inv.storeEmail },
    { icon: 'globe' as const, val: inv.storeWebsite },
    { icon: 'pin' as const, val: inv.storeAddress },
  ].filter((r) => Boolean(r.val));

  return (
    <div
      className={`relative bg-white text-slate-900 font-sans leading-snug overflow-hidden flex flex-col justify-between ${
        compact ? 'text-[10px] min-h-[580px]' : 'text-[11px] min-h-[760px]'
      }`}
    >
      {/* Top Geometric Header Band */}
      <div className={`relative ${compact ? 'pt-4 pb-2 px-4' : 'pt-5 pb-3 px-6'}`}>
        {/* Top SVG Geometric Accents */}
        <svg
          viewBox="0 0 800 185"
          preserveAspectRatio="none"
          className={`absolute top-0 left-0 w-full ${compact ? 'h-[115px]' : 'h-[145px]'} pointer-events-none`}
          aria-hidden="true"
        >
          {/* Left short orange + charcoal bar */}
          <rect x="0" y="42" width="34" height="28" fill={orange} />
          <rect x="0" y="76" width="34" height="6" fill={charcoal} />
          {/* Middle-right horizontal orange + charcoal bar */}
          <polygon points="274,42 612,42 638,70 274,70" fill={orange} />
          <polygon points="274,76 644,76 650,82 274,82" fill={charcoal} />
          {/* Top-right charcoal diagonal stripe */}
          <polygon points="602,0 624,0 800,178 800,200" fill={charcoal} />
          {/* Top-right orange triangle */}
          <polygon points="636,0 800,0 800,166" fill={orange} />
        </svg>

        {/* Brand Mark & Stacked Company Name */}
        <div className="relative z-10 flex items-start justify-between gap-4 pt-1">
          <div className={`${compact ? 'w-[120px] ml-2' : 'w-[170px] ml-4'} flex flex-col items-center text-center`}>
            {safeLogoUrl ? (
              <img
                src={safeLogoUrl}
                alt={inv.storeName}
                className={`${compact ? 'w-10 h-10' : 'w-14 h-14'} object-contain mb-1`}
              />
            ) : (
              <svg viewBox="0 0 120 120" className={`${compact ? 'w-10 h-10' : 'w-14 h-14'} mb-1`} aria-hidden="true">
                <polygon
                  points="60,8 106,34 106,86 60,112 14,86 14,34"
                  fill="none"
                  stroke={orange}
                  strokeWidth="8"
                />
                <polygon points="60,25 89,42 89,78 60,95 31,78 31,42" fill={charcoal} />
                <line x1="60" y1="60" x2="29" y2="41" stroke="#FFFFFF" strokeWidth="6" />
                <line x1="60" y1="60" x2="91" y2="41" stroke="#FFFFFF" strokeWidth="6" />
                <line x1="60" y1="60" x2="60" y2="97" stroke="#FFFFFF" strokeWidth="6" />
              </svg>
            )}
            <div
              className={`${compact ? 'text-xs' : 'text-sm'} font-black uppercase tracking-[0.06em] leading-none max-w-full truncate`}
              style={{ color: orange }}
            >
              {inv.storeFirstPart}
            </div>
            <div
              className={`${compact ? 'text-[8px] tracking-[0.22em]' : 'text-[9.5px] tracking-[0.32em]'} font-extrabold uppercase mt-1 leading-none max-w-full truncate`}
              style={{ color: charcoal }}
            >
              {inv.storeSecondPart}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className={`${compact ? 'px-4 gap-3.5' : 'px-6 gap-5'} flex-1 flex flex-col justify-between`}>
        <div className={compact ? 'space-y-3' : 'space-y-4'}>
          {/* Bill To + INVOICE Title & Bordered Invoice#/Date Box */}
          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                Bill To
              </div>
              <div className={`${compact ? 'text-xs' : 'text-sm'} font-extrabold text-slate-900 truncate`}>
                {inv.customerName}
              </div>
              {inv.customerPhone && (
                <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-medium text-slate-600`}>
                  {inv.customerPhone}
                </div>
              )}
              {(inv.storeNtn || inv.storeLicense) && (
                <div className="text-[9.5px] font-semibold text-slate-500 pt-0.5 truncate">
                  {[
                    inv.storeNtn ? `NTN/GSTIN: ${inv.storeNtn}` : '',
                    inv.storeLicense ? `Lic: ${inv.storeLicense}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>

            <div className={`${compact ? 'w-[172px]' : 'w-[215px]'} shrink-0`}>
              <div
                className={`${compact ? 'text-xl' : 'text-2xl'} font-black uppercase tracking-[0.04em] text-center leading-none mb-2`}
                style={{ color: charcoal }}
              >
                {inv.invoiceHeading}
              </div>
              <div className={`border border-slate-500 divide-y divide-slate-500 ${compact ? 'text-[9.5px]' : 'text-[10.5px]'}`}>
                <div className="flex items-center justify-between gap-1.5 px-2 py-1">
                  <span className="font-bold text-slate-700 shrink-0">Invoice:</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums truncate">#{inv.invoiceNo}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5 px-2 py-1">
                  <span className="font-bold text-slate-700 shrink-0">Date:</span>
                  <span className="font-semibold text-slate-900 truncate">{inv.dateStr}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Items Table with Solid Orange Header Bar */}
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr style={{ backgroundColor: orange, color: charcoal }}>
                <th className="py-2 px-2.5 text-left font-extrabold uppercase tracking-wide text-[10.5px]">
                  Product Description
                </th>
                <th className="py-2 px-2 text-right font-extrabold uppercase tracking-wide text-[10.5px] w-24">
                  Price
                </th>
                <th className="py-2 px-2 text-center font-extrabold uppercase tracking-wide text-[10.5px] w-16">
                  Qty.
                </th>
                <th className="py-2 px-2.5 text-right font-extrabold uppercase tracking-wide text-[10.5px] w-24">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400">
              {inv.items.map((item, idx) => (
                <tr key={idx} className="border-b border-slate-400">
                  <td className="py-2 px-2.5 font-semibold text-slate-900">{item.description}</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    {item.priceFormatted}
                  </td>
                  <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    {item.qtyText}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                    {item.totalFormatted}
                  </td>
                </tr>
              ))}
              {Array.from({ length: blankRowCount }).map((_, idx) => (
                <tr key={`blank-${idx}`} className="border-b border-slate-400 h-8">
                  <td colSpan={4}>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Summary Split: Payment Info Left + Totals & Orange TOTAL Bar Right */}
          <div className="grid grid-cols-12 gap-4 pt-2 items-start">
            <div className="col-span-6 space-y-1 text-[10.5px]">
              <div className="text-xs font-extrabold mb-1.5" style={{ color: charcoal }}>
                Payment Info :
              </div>
              <div className="flex gap-1.5">
                <span className="font-bold text-slate-700 shrink-0 w-20">Account :</span>
                <span className="text-slate-900 font-medium break-words">
                  {inv.paymentAccount || inv.paymentMode}
                </span>
              </div>
              <div className="flex gap-1.5">
                <span className="font-bold text-slate-700 shrink-0 w-20">A/C Name :</span>
                <span className="text-slate-900 font-medium break-words">
                  {inv.paymentAccountName || inv.storeName}
                </span>
              </div>
              <div className="flex gap-1.5">
                <span className="font-bold text-slate-700 shrink-0 w-20">Bank Details :</span>
                <span className="text-slate-900 font-medium break-words">
                  {inv.paymentBankDetails || inv.paymentStatus}
                </span>
              </div>
              {inv.paymentStatus && (
                <div className="flex gap-1.5 pt-0.5">
                  <span className="font-bold text-slate-700 shrink-0 w-20">Status :</span>
                  <span className="text-slate-900 font-semibold">{inv.paymentStatus}</span>
                </div>
              )}
              {inv.termsText && (
                <div className="text-[9.5px] text-slate-500 pt-1.5 leading-snug">{inv.termsText}</div>
              )}
            </div>

            <div className="col-span-6 flex flex-col items-end gap-2">
              <div className="w-full max-w-[230px] space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between border-b border-slate-300 pb-0.5">
                  <span className="font-semibold text-slate-700">Subtotal :</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {inv.subtotalFormatted}
                  </span>
                </div>
                {inv.discountFormatted && (
                  <div className="flex items-center justify-between border-b border-slate-300 pb-0.5">
                    <span className="font-semibold text-slate-700">Discount :</span>
                    <span className="font-mono font-bold tabular-nums text-emerald-700">
                      {inv.discountFormatted}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-b border-slate-300 pb-0.5">
                  <span className="font-semibold text-slate-700">Shipping :</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {inv.shippingFormatted}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-slate-300 pb-0.5">
                  <span className="font-semibold text-slate-700">{inv.taxLabel} :</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {inv.taxFormatted}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between px-2.5 py-2 mt-1.5 font-black text-xs"
                  style={{ backgroundColor: orange, color: charcoal }}
                >
                  <span>TOTAL:</span>
                  <span className="font-mono tabular-nums">{inv.grandTotalFormatted}</span>
                </div>
              </div>

              {hasQr && qrMeta && (
                <div className="flex flex-col items-center text-center gap-0.5 pt-1">
                  <div className="border border-slate-800 p-1 bg-white">
                    {safeQrUrl ? (
                      <img src={safeQrUrl} alt={qrMeta.qrLabel} className="w-14 h-14 object-contain block" />
                    ) : (
                      (() => {
                        const matrix = generateDeterministicQrMatrix(qrMeta.qrValue, 21);
                        const cell = 2.4;
                        const dim = matrix.length * cell;
                        return (
                          <svg width={dim} height={dim} viewBox={`0 0 ${dim} ${dim}`} aria-label={qrMeta.qrLabel}>
                            {matrix.map((row, r) =>
                              row.map((on, c) =>
                                on ? (
                                  <rect
                                    key={`${r}-${c}`}
                                    x={c * cell}
                                    y={r * cell}
                                    width={cell}
                                    height={cell}
                                    fill="#000000"
                                  />
                                ) : null
                              )
                            )}
                          </svg>
                        );
                      })()
                    )}
                  </div>
                  <div className="text-[8px] font-extrabold text-slate-700 max-w-[90px] truncate">
                    {qrMeta.qrLabel}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Footer Band + Bottom-Right Geometric Accent */}
      <div className="relative mt-6 pt-3 pb-4 px-6">
        <div className="relative z-10 flex items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-[56%]">
            {contactRows.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span
                  className="w-4 h-4 rounded-[3px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: orange }}
                >
                  <GroceryHexInvoiceIcon type={row.icon} />
                </span>
                <span className="text-[10px] font-semibold text-slate-700 truncate">{row.val}</span>
              </div>
            ))}
          </div>

          <div className="w-40 pb-10 text-center shrink-0">
            <div className="border-t border-slate-800 pt-1 text-[9px] font-extrabold uppercase tracking-wider text-slate-800">
              {inv.signatureName || inv.signatureTitle || 'AUTHORIZED SIGNATURE'}
            </div>
          </div>
        </div>

        {/* Bottom-right angled charcoal line + orange trapezoid */}
        <svg
          viewBox="0 0 800 84"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 w-full h-[54px] pointer-events-none"
          aria-hidden="true"
        >
          <polyline
            points="448,84 502,16 800,16"
            fill="none"
            stroke={charcoal}
            strokeWidth="8"
          />
          <polygon points="514,28 800,28 800,84 466,84" fill={orange} />
        </svg>
      </div>
    </div>
  );
}

function fmtBookInvoiceNum(val: number, decimals = 2): string {
  const clean = Math.round((Number(val) || 0) * 100) / 100;
  if (decimals === 0) return String(Math.round(clean));
  return clean.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtBookInvoicePlain(val: number): string {
  return (Math.round((Number(val) || 0) * 100) / 100).toFixed(2);
}

function renderBookshopSaleInvoice(
  inv: BookshopInvoicePrintPayload,
  compact = false
): React.ReactNode {
  const addrPhoneLine = [inv.storeAddress, inv.storePhone].filter(Boolean).join(', ');
  const textSize = compact ? 'text-[9.5px]' : 'text-[11px]';

  return (
    <div
      className={`bg-white text-black font-serif leading-snug flex flex-col justify-between ${
        compact ? 'min-h-[460px] px-4 py-3' : 'min-h-[760px] px-6 py-5'
      }`}
    >
      <div>
        {/* 1. Store Header */}
        <div className="mb-1">
          <div
            className={`font-bold underline decoration-[1.5px] underline-offset-2 text-black ${
              compact ? 'text-[15px]' : 'text-[19px]'
            }`}
          >
            {inv.storeName}
          </div>
          {addrPhoneLine && (
            <div className={`${compact ? 'text-[8.5px]' : 'text-[10px]'} text-black mt-0.5`}>
              {addrPhoneLine}
            </div>
          )}
          {inv.storeEmail && (
            <div className={`${compact ? 'text-[8.5px]' : 'text-[10px]'} text-black`}>
              <span className="font-bold">Email</span> {inv.storeEmail}
            </div>
          )}
        </div>

        {/* Centered Sale Invoice Heading */}
        <div
          className={`text-center font-bold text-black mt-1 pb-1 border-b-[1.5px] border-black ${
            compact ? 'text-[12.5px]' : 'text-[15px]'
          }`}
        >
          {inv.invoiceHeading || 'Sale Invoice'}
        </div>

        {/* 2. Two-Column Meta Block */}
        <div
          className={`grid grid-cols-12 gap-3 py-1.5 border-b-[1.5px] border-black ${textSize}`}
        >
          <div className="col-span-7 space-y-0.5 min-w-0">
            <div className="flex items-baseline gap-3">
              <span className="font-bold w-10 shrink-0">Code</span>
              <span className="truncate">{inv.customerCode || '-'}</span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="font-bold w-10 shrink-0">M/S:</span>
              <span className="truncate">{inv.customerName}</span>
            </div>
            {inv.customerCityOrAddress && (
              <div className="flex items-baseline gap-3">
                <span className="w-10 shrink-0" />
                <span className="italic text-[10px] truncate">{inv.customerCityOrAddress}</span>
              </div>
            )}
          </div>
          <div className="col-span-5 space-y-0.5 min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="font-bold w-[78px] shrink-0">Invoice No:</span>
              <span className="truncate">{inv.invoiceNo}</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-bold w-[78px] shrink-0">Invoice Date:</span>
              <span className="truncate">{inv.invoiceDateStr}</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-bold w-[78px] shrink-0">User:</span>
              <span className="truncate">{inv.userName || 'Administrator'}</span>
            </div>
          </div>
        </div>

        {/* 3. Classic 9-Column Items Table */}
        <table className={`w-full border-collapse mt-1 ${compact ? 'text-[8.5px]' : 'text-[10.5px]'}`}>
          <thead>
            <tr className="border-b border-black font-bold text-black align-bottom">
              <th className="py-1.5 pr-1 text-left w-[30px]">Sr.#</th>
              <th className="py-1.5 pr-2 text-left">Items Name</th>
              <th className="py-1.5 px-1 text-center w-[44px]">Packing</th>
              <th className="py-1.5 px-1 text-right w-[52px]">Rate</th>
              <th className="py-1.5 px-1 text-right w-[46px]">QTY</th>
              <th className="py-1.5 px-1 text-right w-[40px] leading-tight">
                Disc
                <br />%
              </th>
              <th className="py-1.5 px-1 text-right w-[50px] leading-tight">
                Disc
                <br />Value
              </th>
              <th className="py-1.5 px-1 text-right w-[32px]">BNS</th>
              <th className="py-1.5 pl-1 text-right w-[64px]">Total</th>
            </tr>
          </thead>
          <tbody>
            {inv.items.map((it) => (
              <tr key={it.srNo} className="align-top text-black">
                <td className="py-1 pr-1 text-left tabular-nums">{it.srNo}</td>
                <td className="py-1 pr-2 text-left break-words">{it.name}</td>
                <td className="py-1 px-1 text-center">{it.packing}</td>
                <td className="py-1 px-1 text-right tabular-nums">{fmtBookInvoicePlain(it.rate)}</td>
                <td className="py-1 px-1 text-right tabular-nums">{fmtBookInvoicePlain(it.qty)}</td>
                <td className="py-1 px-1 text-right tabular-nums">{fmtBookInvoicePlain(it.discPct)}</td>
                <td className="py-1 px-1 text-right tabular-nums">{fmtBookInvoicePlain(it.discValue)}</td>
                <td className="py-1 px-1 text-right tabular-nums">{fmtBookInvoiceNum(it.bns, 0)}</td>
                <td className="py-1 pl-1 text-right tabular-nums">{fmtBookInvoicePlain(it.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 4. Bottom Summary & Footer */}
      <div className="mt-8">
        <div className={`border-t border-slate-400 pt-2 pb-4 grid grid-cols-12 gap-2 ${textSize}`}>
          <div className="col-span-6 pl-1 text-black">
            <span>Total Items</span>
            <span className="ml-4 tabular-nums">{inv.totalItemsCount}</span>
          </div>
          <div className="col-span-6 text-black">
            <div className="grid grid-cols-12 items-baseline py-0.5">
              <span className="col-span-6 font-bold">Total Amount</span>
              <span className="col-span-2" />
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.totalAmount, 2)}
              </span>
            </div>
            <div className="grid grid-cols-12 items-baseline py-0.5">
              <span className="col-span-5 font-bold">Disc</span>
              <span className="col-span-3 text-right text-[9.5px] tabular-nums pr-1">
                {inv.discPct.toFixed(2)}%
              </span>
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.discAmount, 2)}
              </span>
            </div>
            {Math.abs(inv.taxOrChargesAmount) > 0.009 && (
              <div className="grid grid-cols-12 items-baseline py-0.5">
                <span className="col-span-8 font-bold">{inv.taxOrChargesLabel || 'Tax / Charges'}</span>
                <span className="col-span-4 text-right tabular-nums">
                  {fmtBookInvoiceNum(inv.taxOrChargesAmount, 2)}
                </span>
              </div>
            )}
            {inv.returnedAmount > 0.009 && (
              <div className="grid grid-cols-12 items-baseline py-0.5">
                <span className="col-span-8 font-bold">Less Returned</span>
                <span className="col-span-4 text-right tabular-nums">
                  -{fmtBookInvoiceNum(inv.returnedAmount, 2)}
                </span>
              </div>
            )}
            <div className="grid grid-cols-12 items-baseline py-0.5">
              <span className="col-span-8 font-bold">Previous Balance</span>
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.previousBalance, 2)}
              </span>
            </div>
            <div className="grid grid-cols-12 items-baseline py-0.5 mt-0.5 border-t border-black">
              <span className="col-span-8 font-bold">Balance</span>
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.balance, 2)}
              </span>
            </div>
            <div className="grid grid-cols-12 items-baseline py-0.5">
              <span className="col-span-8 font-bold">Cash Received</span>
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.cashReceived, 2)}
              </span>
            </div>
            <div className="grid grid-cols-12 items-baseline py-1 mt-0.5 border-t-[1.8px] border-b-[1.4px] border-black font-bold">
              <span className="col-span-8">Net Balance</span>
              <span className="col-span-4 text-right tabular-nums">
                {fmtBookInvoiceNum(inv.netBalance, 2)}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Rule */}
        <div
          className={`border-t border-black pt-1.5 flex items-start justify-between gap-4 ${
            compact ? 'text-[8.5px]' : 'text-[9.5px]'
          } text-black`}
        >
          <div className="min-w-0 break-words">{inv.storeFooter}</div>
          <div className="shrink-0 whitespace-nowrap">Page 1 of 1</div>
        </div>
      </div>
    </div>
  );
}

function renderThermalLines(lines: PrintLine[], compact58 = false): React.ReactNode {
  return lines.map((line, idx) => {
    if (line.hr) {
      return <div key={idx} className="border-t border-dashed border-black my-1.5" />;
    }
    if (line.left === undefined && line.text && isDecorativeRuleLine(line.text)) {
      return <div key={idx} className="border-y border-black h-[3px] my-1.5" />;
    }
    const isBig = (line.size || 15) >= 19;
    const isMed = (line.size || 15) >= 16;
    const sizeClass = compact58
      ? isBig
        ? 'text-xs'
        : isMed
        ? 'text-[11px]'
        : 'text-[10px]'
      : isBig
      ? 'text-sm'
      : isMed
      ? 'text-xs'
      : 'text-[11px]';

    if (line.left !== undefined) {
      return (
        <div
          key={idx}
          className={`flex items-baseline justify-between gap-2 ${sizeClass} ${line.bold ? 'font-bold' : ''}`}
        >
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{line.left}</span>
          {line.right ? (
            <span className="shrink-0 max-w-[54%] text-right tabular-nums break-words">
              {line.right}
            </span>
          ) : null}
        </div>
      );
    }
    return (
      <div
        key={idx}
        className={`${sizeClass} ${line.bold ? 'font-bold' : ''} ${
          line.align === 'center' ? 'text-center' : 'text-left'
        } break-words [overflow-wrap:anywhere] whitespace-pre-wrap`}
      >
        {line.text}
      </div>
    );
  });
}

function renderQrBlock(params: {
  qrImageUrl: string;
  qrValue: string;
  qrDisplayId: string;
  qrLabel: string;
  compact: boolean;
}) {
  const { qrImageUrl, qrValue, qrDisplayId, qrLabel, compact } = params;
  const safeImgUrl = sanitizePaymentQrImageUrl(qrImageUrl);

  if (safeImgUrl) {
    return (
      <div className="pt-2 mt-2 border-t border-dashed border-black flex flex-col items-center gap-1 text-center">
        <div className="bg-white border border-black p-1">
          <img
            src={safeImgUrl}
            alt={qrLabel}
            className={`${compact ? 'w-28 h-28' : 'w-36 h-36'} object-contain block bg-white`}
          />
        </div>
        <div className="text-[10px] font-bold">{qrLabel}</div>
        {qrDisplayId && (
          <div className="text-[9px] text-slate-600 break-all max-w-[240px]">{qrDisplayId}</div>
        )}
      </div>
    );
  }

  const matrix = generateDeterministicQrMatrix(qrValue, 21);
  const cell = compact ? 3 : 3.5;
  const dim = matrix.length * cell;
  return (
    <div className="pt-2 mt-2 border-t border-dashed border-black flex flex-col items-center gap-1 text-center">
      <svg
        width={dim}
        height={dim}
        viewBox={`0 0 ${dim} ${dim}`}
        aria-label={qrLabel}
        className="border border-black bg-white p-0.5"
      >
        {matrix.map((row, r) =>
          row.map((on, c) =>
            on ? (
              <rect
                key={`${r}-${c}`}
                x={c * cell}
                y={r * cell}
                width={cell}
                height={cell}
                fill="#000000"
              />
            ) : null
          )
        )}
      </svg>
      <div className="text-[10px] font-bold">{qrLabel}</div>
      <div className="text-[9px] text-slate-600 break-all max-w-[240px]">{qrValue}</div>
    </div>
  );
}

export const ReceiptPrintModal: React.FC<ReceiptPrintModalProps> = ({
  doc,
  storeName = 'Medi Solution POS',
  vyaparSettings,
  getAuthToken,
  onClose,
  onNotify,
}) => {
  const [selectedMode, setSelectedMode] = useState<PrintPaperSetting>('auto');
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [printBlocked, setPrintBlocked] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const cleanupPrintRef = useRef<(() => void) | null>(null);

  const resolveInitialMode = (): PrintPaperSetting => {
    if (!doc) return 'auto';
    if (doc.preferredPrintMode) return doc.preferredPrintMode;
    if (vyaparSettings?.printPaperMode) return vyaparSettings.printPaperMode;
    if (doc.defaultTheme) return doc.defaultTheme;
    return 'auto';
  };

  useEffect(() => {
    setBusy(false);
    setPrintBlocked(false);
    setPrinting(false);
    setSelectedMode(resolveInitialMode());
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (cleanupPrintRef.current) {
        cleanupPrintRef.current();
        cleanupPrintRef.current = null;
      }
    };
  }, [doc, vyaparSettings?.invoicePrintTheme, vyaparSettings?.printPaperMode]);

  const printTheme: InvoicePrintTheme = resolveEffectivePrintTheme(selectedMode, {
    defaultTheme: doc?.defaultTheme,
    hasKhataStatement: Boolean(doc?.khataStatement),
    hasDistributorBill: Boolean(doc?.distributorBill),
    hasGroceryInvoice: Boolean(doc?.groceryInvoice),
    hasBookshopInvoice: Boolean(doc?.bookshopInvoice),
    khataPrintTheme: vyaparSettings?.khataPrintTheme,
    fallbackTheme: vyaparSettings?.invoicePrintTheme || 'thermal_80mm',
  });

  const autoResolvedTheme: InvoicePrintTheme = resolveEffectivePrintTheme('auto', {
    defaultTheme: doc?.defaultTheme,
    hasKhataStatement: Boolean(doc?.khataStatement),
    hasDistributorBill: Boolean(doc?.distributorBill),
    hasGroceryInvoice: Boolean(doc?.groceryInvoice),
    hasBookshopInvoice: Boolean(doc?.bookshopInvoice),
    khataPrintTheme: vyaparSettings?.khataPrintTheme,
    fallbackTheme: 'thermal_80mm',
  });

  const resolvedQrImageUrl = useMemo(() => {
    if (!doc) return '';
    if (doc.paymentQrImageUrl) {
      const safe = sanitizePaymentQrImageUrl(doc.paymentQrImageUrl);
      if (safe) return safe;
    }
    if ((doc.type === 'receipt' || doc.type === 'vyapar_doc') && vyaparSettings?.paymentQrImageUrl) {
      return sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl);
    }
    return '';
  }, [doc, vyaparSettings?.paymentQrImageUrl]);

  const resolvedQrValue = useMemo(() => {
    if (!doc) return '';
    if (doc.paymentQrValue) return doc.paymentQrValue;
    if ((doc.type === 'receipt' || doc.type === 'vyapar_doc') && vyaparSettings?.paymentQrValue?.trim()) {
      return vyaparSettings.paymentQrValue.trim();
    }
    return '';
  }, [doc, vyaparSettings?.paymentQrValue]);

  const resolvedQrLabel =
    doc?.paymentQrLabel || vyaparSettings?.paymentQrLabel || 'Scan & Pay (Raast / UPI / Wallet)';

  const resolvedQrDisplayId = vyaparSettings?.paymentQrValue?.trim() || '';

  if (!doc) return null;

  const isThermal = printTheme === 'thermal_80mm' || printTheme === 'thermal_58mm';
  const showBoxedKhata = Boolean(doc.khataStatement && !isThermal);
  const showDistributorPad = Boolean(doc.distributorBill && !isThermal);
  const showGroceryInvoice = Boolean(doc.groceryInvoice && !isThermal);
  const showBookshopInvoice = Boolean(doc.bookshopInvoice && !isThermal);
  const activeOption =
    PRINT_THEME_OPTIONS.find((opt) => opt.key === printTheme) || PRINT_THEME_OPTIONS[0];

  const buildExportDoc = (): ActivePrintDocument => ({
    ...doc,
    defaultTheme: printTheme,
    ...(resolvedQrImageUrl ? { paymentQrImageUrl: resolvedQrImageUrl } : {}),
    ...(resolvedQrValue ? { paymentQrValue: resolvedQrValue } : {}),
    ...(resolvedQrImageUrl || resolvedQrValue ? { paymentQrLabel: resolvedQrLabel } : {}),
  });

  const downloadPdfFile = async (customMessage?: string) => {
    setBusy(true);
    try {
      const pdfData = await generate80mmPdfWithAssets(buildExportDoc(), printTheme);
      const bytes = new Uint8Array(pdfData.pdfBytes);
      const blob = new Blob([bytes.buffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfData.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify(
        customMessage || `${activeOption.label} PDF (${pdfData.filename}) downloaded!`,
        customMessage ? 'info' : 'success'
      );
      return true;
    } catch {
      onNotify('Could not generate PDF.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = () => {
    void downloadPdfFile();
  };

  const applyDynamicPageStyle = () => {
    document.documentElement.dataset.printSize = printTheme;
    let styleEl = document.getElementById('dynamic-thermal-page-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-thermal-page-style';
      document.head.appendChild(styleEl);
    }
    const pxHeight = Math.max(
      240,
      portalRef.current?.scrollHeight ||
        previewRef.current?.scrollHeight ||
        previewRef.current?.offsetHeight ||
        480
    );
    styleEl.textContent = buildDynamicPrintPageCss(printTheme, pxHeight);
  };

  const handlePrint = () => {
    if (cleanupPrintRef.current) {
      cleanupPrintRef.current();
      cleanupPrintRef.current = null;
    }
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }

    setPrinting(true);
    setPrintBlocked(false);
    applyDynamicPageStyle();

    let didOpenPrint = false;
    let safetyResetTimer: number | null = null;
    const printMedia = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;

    const markOpened = () => {
      didOpenPrint = true;
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
      }
      safetyResetTimer = window.setTimeout(() => {
        safetyResetTimer = null;
        setPrinting(false);
      }, 1500);
    };

    const onBeforePrint = () => markOpened();
    const onAfterPrint = () => {
      didOpenPrint = true;
      setPrinting(false);
      cleanup();
    };
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        markOpened();
      }
    };

    const cleanup = () => {
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
      }
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      if (printMedia?.removeEventListener) {
        printMedia.removeEventListener('change', onMediaChange);
      }
      delete document.documentElement.dataset.printSize;
      const styleEl = document.getElementById('dynamic-thermal-page-style');
      if (styleEl) styleEl.remove();
    };

    cleanupPrintRef.current = cleanup;
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    if (printMedia?.addEventListener) {
      printMedia.addEventListener('change', onMediaChange);
    }

    let threwError = false;
    try {
      window.print();
    } catch {
      threwError = true;
    }

    if (threwError) {
      cleanup();
      cleanupPrintRef.current = null;
      setPrinting(false);
      setPrintBlocked(true);
      void downloadPdfFile(`Direct print unavailable — ${activeOption.label} PDF downloaded.`);
      return;
    }

    fallbackTimerRef.current = window.setTimeout(() => {
      fallbackTimerRef.current = null;
      setPrinting(false);
      if (!didOpenPrint) {
        cleanup();
        cleanupPrintRef.current = null;
        setPrintBlocked(true);
        void downloadPdfFile(`Embedded preview blocked print dialog — ${activeOption.label} PDF downloaded.`);
      }
    }, 550);
  };

  const downloadJpgFile = async (customMessage?: string) => {
    setBusy(true);
    try {
      const media = await generate80mmPdfWithAssets(buildExportDoc(), printTheme);
      const bytes = new Uint8Array(media.jpegBytes);
      const blob = new Blob([bytes.buffer], { type: 'image/jpeg' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = media.jpgFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify(
        customMessage || `${activeOption.label} JPG (${media.jpgFilename}) saved!`,
        customMessage ? 'info' : 'success'
      );
      return true;
    } catch {
      onNotify('Could not generate JPG image.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleShareJpg = async () => {
    setBusy(true);
    try {
      const media = await generate80mmPdfWithAssets(buildExportDoc(), printTheme);
      const bytes = new Uint8Array(media.jpegBytes);
      const blob = new Blob([bytes.buffer], { type: 'image/jpeg' });
      const file = new File([blob], media.jpgFilename, { type: 'image/jpeg' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: doc.title,
          text: `${doc.title} — ${storeName}`,
        });
        return;
      }

      await downloadJpgFile(`Direct share unavailable — ${activeOption.label} JPG downloaded for WhatsApp.`);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        await downloadJpgFile(`${activeOption.label} JPG downloaded for sharing.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSharePdf = async () => {
    setBusy(true);
    try {
      const pdfData = await generate80mmPdfWithAssets(buildExportDoc(), printTheme);
      const bytes = new Uint8Array(pdfData.pdfBytes);
      const blob = new Blob([bytes.buffer], { type: 'application/pdf' });
      const file = new File([blob], pdfData.filename, { type: 'application/pdf' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: pdfData.filename });
        return;
      }

      const token = getAuthToken ? await getAuthToken() : null;
      if (token && navigator.onLine) {
        const res = await fetch('/api/pdf/save', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Pos-Session-Token': token,
          },
          credentials: 'same-origin',
          body: JSON.stringify({
            filename: pdfData.filenameBase,
            pdfBase64: pdfData.pdfBase64,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; downloadUrl?: string };
        if (res.ok && data.ok && data.downloadUrl) {
          onNotify(`${activeOption.label} PDF saved on server & ready to download.`, 'success');
          const a = document.createElement('a');
          a.href = data.downloadUrl;
          a.download = pdfData.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          return;
        }
      }

      await downloadPdfFile();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        await downloadPdfFile();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = () => {
    const plain = doc.lines
      .map((line) => {
        if (line.hr) return '----------------------------------------';
        if (line.left !== undefined) return `${line.left}  ${line.right || ''}`;
        return line.text || '';
      })
      .join('\n');
    navigator.clipboard
      ?.writeText(plain)
      .then(() => onNotify('Receipt text copied!', 'success'))
      .catch(() => onNotify('Clipboard unavailable.', 'warning'));
  };

  const previewWidthClass =
    printTheme === 'a4_landscape'
      ? 'w-[780px]'
      : printTheme === 'a4_gst' || printTheme === 'letter_standard'
      ? 'w-[580px]'
      : printTheme === 'a5_compact'
      ? 'w-[430px]'
      : printTheme === 'thermal_58mm'
      ? 'w-[250px]'
      : 'w-[320px]';

  const modalWidthClass =
    printTheme === 'a4_landscape'
      ? 'sm:max-w-4xl'
      : isThermal
      ? 'sm:max-w-[610px]'
      : 'sm:max-w-2xl';

  return (
    <>
      {createPortal(
        <div
          ref={portalRef}
          id="thermal-print-portal"
          data-print-theme={printTheme}
          aria-hidden="true"
          className={`hidden print:block bg-white text-black ${
            showBoxedKhata || showDistributorPad || showGroceryInvoice || showBookshopInvoice
              ? showBookshopInvoice
                ? 'p-0 font-serif'
                : 'p-2'
              : isThermal
              ? 'font-mono text-[11px] leading-snug space-y-1'
              : 'font-sans text-xs leading-relaxed space-y-1.5 p-2'
          }`}
        >
          {showBoxedKhata && doc.khataStatement ? (
            renderBoxedKhataStatement(doc.khataStatement, printTheme === 'a5_compact')
          ) : showDistributorPad && doc.distributorBill ? (
            renderDistributorReceiptPad(
              doc.distributorBill,
              resolvedQrImageUrl || resolvedQrValue
                ? {
                    qrImageUrl: resolvedQrImageUrl,
                    qrValue: resolvedQrValue,
                    qrDisplayId: resolvedQrDisplayId,
                    qrLabel: resolvedQrLabel,
                  }
                : undefined,
              printTheme === 'a5_compact'
            )
          ) : showGroceryInvoice && doc.groceryInvoice ? (
            renderGroceryHexInvoice(
              doc.groceryInvoice,
              resolvedQrImageUrl || resolvedQrValue
                ? {
                    qrImageUrl: resolvedQrImageUrl,
                    qrValue: resolvedQrValue,
                    qrDisplayId: resolvedQrDisplayId,
                    qrLabel: resolvedQrLabel,
                  }
                : undefined,
              printTheme === 'a5_compact'
            )
          ) : showBookshopInvoice && doc.bookshopInvoice ? (
            renderBookshopSaleInvoice(doc.bookshopInvoice, printTheme === 'a5_compact')
          ) : (
            <>
              {renderThermalLines(doc.lines, printTheme === 'thermal_58mm')}
              {(resolvedQrImageUrl || resolvedQrValue) &&
                renderQrBlock({
                  qrImageUrl: resolvedQrImageUrl,
                  qrValue: resolvedQrValue,
                  qrDisplayId: resolvedQrDisplayId,
                  qrLabel: resolvedQrLabel,
                  compact: isThermal,
                })}
            </>
          )}
        </div>,
        document.body
      )}

      <div className="fixed inset-0 z-[80] bg-slate-900/65 dark:bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className={`w-full ${modalWidthClass} bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden`}>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">{doc.title}</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedMode === 'auto' ? `Auto (${activeOption.label}) · ` : ''}
                {activeOption.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt modal"
              className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
              Paper / PDF Size
            </span>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5">
              <button
                type="button"
                onClick={() => setSelectedMode('auto')}
                className={`px-2 py-1 rounded-md text-[10.5px] font-extrabold cursor-pointer transition-colors ${
                  selectedMode === 'auto'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Auto ({autoResolvedTheme === 'thermal_80mm' ? '80mm' : autoResolvedTheme === 'a4_gst' ? 'A4' : 'A4 Land.'})
              </button>
              {PRINT_THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSelectedMode(opt.key)}
                  className={`px-2 py-1 rounded-md text-[10.5px] font-extrabold cursor-pointer transition-colors ${
                    selectedMode === opt.key
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Paper Preview — crisp black ink on white paper */}
          <div className="p-2.5 sm:p-4 bg-slate-100 dark:bg-slate-950 overflow-auto flex-1 min-h-0">
            <div
              className={`${
                showDistributorPad || showBoxedKhata || showGroceryInvoice || showBookshopInvoice
                  ? 'w-fit min-w-full '
                  : ''
              }flex justify-start sm:justify-center items-start pb-1`}
            >
              <div
                ref={previewRef}
                id="thermal-print-root"
                data-testid="pdf-preview-sheet"
                data-print-theme={printTheme}
                className={`${previewWidthClass} ${
                  showDistributorPad || showBoxedKhata || showGroceryInvoice || showBookshopInvoice
                    ? ''
                    : 'max-w-full'
                } shrink-0 h-fit bg-white text-black shadow-sm ${
                  showGroceryInvoice || showBookshopInvoice
                    ? 'p-0 border border-slate-200 dark:border-slate-700'
                    : showBoxedKhata || showDistributorPad
                    ? 'p-2 border border-slate-200 dark:border-slate-700'
                    : isThermal
                    ? 'px-4 py-4 border border-slate-200 dark:border-slate-700 font-mono text-[11px] leading-snug space-y-1'
                    : 'px-5 py-5 border border-slate-200 dark:border-slate-700 font-sans text-xs leading-relaxed space-y-1.5'
                }`}
              >
                {showBoxedKhata && doc.khataStatement ? (
                  renderBoxedKhataStatement(doc.khataStatement, printTheme === 'a5_compact')
                ) : showDistributorPad && doc.distributorBill ? (
                  renderDistributorReceiptPad(
                    doc.distributorBill,
                    resolvedQrImageUrl || resolvedQrValue
                      ? {
                          qrImageUrl: resolvedQrImageUrl,
                          qrValue: resolvedQrValue,
                          qrDisplayId: resolvedQrDisplayId,
                          qrLabel: resolvedQrLabel,
                        }
                      : undefined,
                    printTheme === 'a5_compact'
                  )
                ) : showGroceryInvoice && doc.groceryInvoice ? (
                  renderGroceryHexInvoice(
                    doc.groceryInvoice,
                    resolvedQrImageUrl || resolvedQrValue
                      ? {
                          qrImageUrl: resolvedQrImageUrl,
                          qrValue: resolvedQrValue,
                          qrDisplayId: resolvedQrDisplayId,
                          qrLabel: resolvedQrLabel,
                        }
                      : undefined,
                    printTheme === 'a5_compact'
                  )
                ) : showBookshopInvoice && doc.bookshopInvoice ? (
                  renderBookshopSaleInvoice(doc.bookshopInvoice, printTheme === 'a5_compact')
                ) : (
                  <>
                    {renderThermalLines(doc.lines, printTheme === 'thermal_58mm')}
                    {(resolvedQrImageUrl || resolvedQrValue) &&
                      renderQrBlock({
                        qrImageUrl: resolvedQrImageUrl,
                        qrValue: resolvedQrValue,
                        qrDisplayId: resolvedQrDisplayId,
                        qrLabel: resolvedQrLabel,
                        compact: isThermal,
                      })}
                  </>
                )}
              </div>
            </div>
          </div>

          {printBlocked && (
            <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/50 border-t border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-[11px] font-medium flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Browser print dialog is restricted in embedded preview — your {activeOption.label} PDF was downloaded. Open the PDF to print, or open the app in its own browser tab for direct printing.
              </span>
            </div>
          )}

          {/* Actions */}
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleShareJpg}
                className="min-h-[42px] px-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-70 text-white text-xs font-extrabold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share JPG (WhatsApp)</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSharePdf}
                className="min-h-[42px] px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-70 text-white text-xs font-extrabold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share PDF</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                disabled={printing}
                onClick={handlePrint}
                className="min-h-[40px] px-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-70 text-white text-[11px] sm:text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>{printing ? 'Printing...' : 'Print'}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadJpgFile()}
                className="min-h-[40px] px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] sm:text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Save JPG</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="min-h-[40px] px-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200 text-[11px] sm:text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Save PDF</span>
              </button>
              <button
                type="button"
                onClick={handleCopyText}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] sm:text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-4 h-4 shrink-0" />
                <span>Copy</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
