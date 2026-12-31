import type {
  ActivePrintDocument,
  BillingDoc,
  BookshopInvoicePrintItem,
  BookshopInvoicePrintPayload,
  CashbookSummary,
  CurrencyCode,
  DistributorBillPrintItem,
  DistributorBillPrintPayload,
  GroceryInvoicePrintItem,
  GroceryInvoicePrintPayload,
  GroupedKhataAccount,
  InvoicePrintTheme,
  KhataPayment,
  KhataStatementPrintPayload,
  KhataStatementPrintRow,
  Medicine,
  PrintLine,
  PurchaseDoc,
  Sale,
  SalesPeriod,
  ShiftInfo,
  ShiftStats,
  StoreSettings,
  VyaparSettings,
} from '../types/pos';
import type { VyaparReportTable } from './vyaparLogic';
import { splitCompanyNameParts } from './businessCardTemplates';
import {
  buildKhataRecoveryAllocationMap,
  buildPartyStatementLedger,
  computeSalesSummary,
  formatMoney,
  getExpiryStatus,
  getSaleCostAndProfit,
  getSaleEffectiveBalanceStatus,
  isDateInPeriod,
  round2,
} from './posLogic';

import { getBusinessProfile, resolveBusinessType } from './businessProfiles';
import { sanitizeDriveFilenamePart } from './googleDriveHelpers';
import {
  computeBookshopTableColumns,
  computeDistributorTableColumns,
  computeGroceryTableColumns,
  computeKhataStatementColumns,
  computeSinglePageFitScale,
  fitTextEllipsis,
  formatBookshopInvoiceDate,
  isDecorativeRuleLine,
  layoutTwoColumnRow,
  resolveEffectivePrintTheme,
  wrapTextToWidth,
} from './pdfLayoutHelpers';
import { sanitizePaymentQrImageUrl } from './qrImageHelper';
import { generateDeterministicQrMatrix } from './vyaparLogic';

export interface GeneratedPdfData {
  pdfBytes: Uint8Array;
  pdfBase64: string;
  jpegBytes: Uint8Array;
  jpegBase64: string;
  width: number;
  height: number;
  filenameBase: string;
  filename: string;
  jpgFilename: string;
}

export const FULL_HD_CANVAS_SCALE = 2.5;
export const LOGICAL_THERMAL_WIDTH = 576;

export function buildSalePrintDoc(
  sale: Sale,
  store: StoreSettings,
  allSales: Sale[],
  currency: CurrencyCode,
  vyaparSettings?: VyaparSettings
): ActivePrintDocument {
  const lines: PrintLine[] = [];
  const profile = getBusinessProfile(store);
  const isGstBill = (sale.invoiceType || vyaparSettings?.defaultInvoiceType || 'gst') !== 'non_gst';
  lines.push({
    text: (store.name || profile.defaultStoreName).toUpperCase(),
    bold: true,
    align: 'center',
    size: 22,
  });
  if (store.tagline) lines.push({ text: store.tagline, align: 'center', size: 15 });
  if (store.address) lines.push({ text: store.address, align: 'center', size: 14 });
  if (store.website) lines.push({ text: `Web: ${store.website}`, align: 'center', size: 13 });
  if (store.phone) lines.push({ text: `Tel: ${store.phone}`, align: 'center', size: 14 });
  if (store.license || store.ntn) {
    lines.push({
      text: `${store.license ? `${profile.labels.licenseField}: ${store.license}` : ''} ${store.ntn ? `| NTN/GSTIN: ${store.ntn}` : ''}`.trim(),
      align: 'center',
      size: 13,
    });
  }
  const channelPrefix =
    sale.saleChannel === 'b2b' || sale.priceTier === 'wholesale'
      ? 'B2B WHOLESALE '
      : sale.saleChannel === 'b2c' || profile.id === 'distributor'
      ? 'B2C RETAIL '
      : '';
  const returnedAmt = round2(Math.max(0, Number(sale.returnedAmount) || 0));
  const isFullyReturned =
    returnedAmt > 0.009 &&
    returnedAmt >= round2(Math.max(0, Number(sale.grandTotal) || 0)) - 0.01;

  lines.push({
    text: isGstBill ? `${channelPrefix}TAX INVOICE (GST)` : `${channelPrefix}BILL OF SUPPLY (NON-GST)`,
    bold: true,
    align: 'center',
    size: 14,
  });
  if (isFullyReturned) {
    lines.push({
      text: `*** RETURNED IN FULL (${formatMoney(returnedAmt, currency)}) ***`,
      bold: true,
      align: 'center',
      size: 15,
    });
  } else if (returnedAmt > 0.009) {
    lines.push({
      text: `*** PARTIALLY RETURNED (${formatMoney(returnedAmt, currency)}) ***`,
      bold: true,
      align: 'center',
      size: 14,
    });
  }
  lines.push({ hr: true });

  const saleDate = new Date(sale.date);
  lines.push({ left: `Inv: ${sale.id}`, right: saleDate.toLocaleDateString(), bold: true, size: 15 });
  lines.push({
    left: `Time: ${saleDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    right: `By: ${sale.pharmacist || ''}`,
    size: 14,
  });
  const customerPrintLabel = profile.id === 'distributor' ? 'Party' : 'Customer';
  lines.push({ text: `${customerPrintLabel}: ${sale.customerName}`, bold: true, size: 15 });
  if (sale.customerPhone) lines.push({ text: `Phone: ${sale.customerPhone}`, size: 13 });
  if (sale.doctorName) {
    const extraLabel =
      profile.id === 'pharmacy'
        ? 'Doctor'
        : profile.id === 'distributor'
        ? 'Salesman'
        : 'Ref';
    lines.push({ text: `${extraLabel}: ${sale.doctorName}`, size: 14 });
  }
  if (sale.routeArea || (sale.salesmanName && sale.salesmanName !== sale.doctorName)) {
    lines.push({
      left: sale.routeArea ? `Route: ${sale.routeArea}` : '',
      right: sale.salesmanName && sale.salesmanName !== sale.doctorName ? `Salesman: ${sale.salesmanName}` : '',
      size: 13,
    });
  }
  if (sale.ewayBillNo || sale.vehicleNo) {
    lines.push({
      left: sale.ewayBillNo ? `E-Way: ${sale.ewayBillNo}` : '',
      right: sale.vehicleNo ? `Veh: ${sale.vehicleNo}` : '',
      size: 13,
    });
  }
  lines.push({ hr: true });

  (sale.items || []).forEach((it, idx) => {
    const lineNet = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
    const hsnTag = it.hsnCode ? ` [HSN ${it.hsnCode}]` : '';
    const bonusQty = Number(it.bonusQty) || 0;
    const bonusTag = bonusQty > 0 ? ` (+${bonusQty} Free)` : '';
    lines.push({
      text: `${idx + 1}. ${it.name}${it.rx && profile.showRx ? ' [Rx]' : ''}${hsnTag}`,
      bold: true,
      size: 15,
    });
    lines.push({
      left: `   ${it.qty} x ${formatMoney(it.price, currency)}${bonusTag}${it.discPct ? ` (-${it.discPct}%)` : ''}${isGstBill && it.taxRate ? ` +${it.taxRate}% GST` : ''}`,
      right: formatMoney(lineNet, currency),
      bold: true,
      size: 14,
    });
  });

  lines.push({ hr: true });
  lines.push({ left: 'Subtotal:', right: formatMoney(sale.subtotal, currency), size: 15 });
  if (sale.totalDiscount > 0) {
    lines.push({ left: 'Discount:', right: `-${formatMoney(sale.totalDiscount, currency)}`, size: 15 });
  }
  if (sale.gstAmount > 0 && isGstBill) {
    lines.push({ left: `GST (${sale.gstRate}%):`, right: formatMoney(sale.gstAmount, currency), size: 15 });
  }
  if ((Number(sale.serviceFee) || 0) > 0) {
    lines.push({
      left: `${sale.serviceFeeNote || profile.labels.serviceFeeDefaultNote}:`,
      right: `+${formatMoney(Number(sale.serviceFee) || 0, currency)}`,
      bold: true,
      size: 15,
    });
  }
  if ((Number(sale.deliveryFee) || 0) > 0) {
    lines.push({
      left: 'Delivery Charges:',
      right: `+${formatMoney(Number(sale.deliveryFee) || 0, currency)}`,
      bold: true,
      size: 15,
    });
  }
  if (sale.roundOff !== 0) {
    const sign = sale.roundOff > 0 ? '+' : '';
    lines.push({ left: 'Round Off:', right: `${sign}${formatMoney(sale.roundOff, currency)}`, size: 15 });
  }
  lines.push({ hr: true });
  lines.push({ left: 'GRAND TOTAL:', right: formatMoney(sale.grandTotal, currency), bold: true, size: 19 });
  if (returnedAmt > 0.009) {
    lines.push({
      left: isFullyReturned ? 'RETURNED (FULL):' : 'RETURNED / CREDIT:',
      right: `-${formatMoney(returnedAmt, currency)}`,
      bold: true,
      size: 15,
    });
    lines.push({
      left: 'NET AFTER RETURN:',
      right: formatMoney(Math.max(0, round2((Number(sale.grandTotal) || 0) - returnedAmt)), currency),
      bold: true,
      size: 16,
    });
  }
  lines.push({ left: 'Payment Mode:', right: sale.paymentMethod, bold: true, size: 15 });

  const bal = getSaleEffectiveBalanceStatus(sale);
  if (bal.remainingToGet > 0.009) {
    if (bal.totalGot > 0.009) {
      lines.push({ left: 'Received (Got):', right: formatMoney(bal.totalGot, currency), size: 15 });
    }
    lines.push({
      left: 'REMAINING TO GET:',
      right: formatMoney(bal.remainingToGet, currency),
      bold: true,
      size: 17,
    });
  } else if (bal.leftToGive > 0.009) {
    lines.push({ left: 'Cash Given (Got):', right: formatMoney(bal.totalGot, currency), size: 15 });
    lines.push({
      left: 'LEFT TO GIVE (CHANGE):',
      right: formatMoney(bal.leftToGive, currency),
      bold: true,
      size: 17,
    });
  } else {
    if (sale.paymentMethod === 'Cash' && (Number(sale.changeLeftToGive) || 0) <= 0.009) {
      lines.push({ left: 'Cash Tendered (Got):', right: formatMoney(sale.amountPaid, currency), size: 15 });
      if ((Number(sale.changeDue) || 0) > 0.009) {
        lines.push({ left: 'Change Returned:', right: formatMoney(sale.changeDue, currency), size: 15 });
      }
    } else {
      lines.push({ left: 'Total Received (Got):', right: formatMoney(bal.totalGot, currency), size: 15 });
      if (bal.totalChangeGave > 0.009) {
        lines.push({ left: 'Change Returned (Gave):', right: formatMoney(bal.totalChangeGave, currency), size: 15 });
      }
    }
    lines.push({
      left: 'PAYMENT STATUS:',
      right: isFullyReturned
        ? 'RETURNED IN FULL'
        : returnedAmt > 0.009
        ? 'PARTIAL RETURN'
        : 'GOT FULL (SETTLED)',
      bold: true,
      size: 16,
    });
  }

  const showDetailedLog =
    bal.paymentLog.length > 0 &&
    (sale.paymentMethod === 'Udhaar' ||
      bal.leftToGive > 0.009 ||
      bal.totalChangeGave > 0.009 ||
      bal.paymentLog.length > 1 ||
      (Number(sale.changeLeftToGive) || 0) > 0.009);
  if (showDetailedLog) {
    lines.push({ hr: true });
    lines.push({ text: 'DATE-WISE GAVE / GOT LOG:', bold: true, size: 13 });
    for (const entry of bal.paymentLog) {
      const dStr = entry.date ? new Date(entry.date).toISOString().slice(0, 10) : '';
      const verb = entry.type === 'gave' ? 'Gave' : 'Got';
      const rawNote = (entry.note || '').trim();
      const compactNote =
        /^paid at bill$/i.test(rawNote)
          ? 'At Bill'
          : /^khata payment received$/i.test(rawNote)
          ? 'Khata'
          : /^change returned$/i.test(rawNote)
          ? 'Returned'
          : rawNote.length > 16
          ? `${rawNote.slice(0, 14)}..`
          : rawNote;
      const noteTag = compactNote ? ` (${compactNote})` : '';
      lines.push({
        left: `${dStr} · ${verb}${noteTag}`,
        right: formatMoney(entry.amount, currency),
        size: 13,
        bold: entry.type === 'gave',
      });
    }
  }

  if (vyaparSettings?.termsAndConditions?.trim()) {
    lines.push({ hr: true });
    lines.push({ text: 'Terms & Conditions:', bold: true, size: 12 });
    lines.push({ text: vyaparSettings.termsAndConditions.trim(), size: 12 });
  }
  if (vyaparSettings?.signatureName?.trim()) {
    lines.push({
      left: 'Authorized Signatory:',
      right: vyaparSettings.signatureName.trim(),
      bold: true,
      size: 13,
    });
  }
  lines.push({ hr: true });
  lines.push({ text: store.footer || 'Thank you for your visit!', align: 'center', size: 13 });

  const qrRaw = vyaparSettings?.paymentQrValue?.trim() || '';
  const qrImg = sanitizePaymentQrImageUrl(vyaparSettings?.paymentQrImageUrl);
  const paymentQrValue = qrRaw ? `${qrRaw} | INV:${sale.id} | AMT:${sale.grandTotal}` : undefined;
  const hasAnyQr = Boolean(qrImg || paymentQrValue);

  const distributorBill: DistributorBillPrintPayload | undefined =
    profile.id === 'distributor'
      ? buildDistributorBillPayload({
          sale,
          store,
          currency,
          vyaparSettings,
          isGstBill,
          bal,
        })
      : undefined;

  const isGroceryHexInvoice =
    !distributorBill && vyaparSettings?.invoiceHeaderStyle === 'grocery_hex_orange';

  const isBookshopSaleInvoice =
    !distributorBill &&
    !isGroceryHexInvoice &&
    vyaparSettings?.invoiceHeaderStyle === 'bookshop_sale_invoice';

  const groceryInvoice: GroceryInvoicePrintPayload | undefined = isGroceryHexInvoice
    ? buildGroceryInvoicePayload({
        sale,
        store,
        currency,
        vyaparSettings,
        isGstBill,
        bal,
      })
    : undefined;

  const bookshopInvoice: BookshopInvoicePrintPayload | undefined = isBookshopSaleInvoice
    ? buildBookshopInvoicePayload({
        sale,
        store,
        allSales,
        currency,
        vyaparSettings,
        isGstBill,
        bal,
      })
    : undefined;

  const explicitPrintMode =
    vyaparSettings?.printPaperMode &&
    !(
      vyaparSettings.printPaperMode === 'auto' &&
      vyaparSettings.invoicePrintTheme &&
      vyaparSettings.invoicePrintTheme !== 'thermal_80mm'
    )
      ? vyaparSettings.printPaperMode
      : vyaparSettings?.invoicePrintTheme && vyaparSettings.invoicePrintTheme !== 'thermal_80mm'
      ? vyaparSettings.invoicePrintTheme
      : 'auto';

  const resolvedDefaultTheme: InvoicePrintTheme = resolveEffectivePrintTheme(explicitPrintMode, {
    hasDistributorBill: Boolean(distributorBill),
    hasGroceryInvoice: Boolean(groceryInvoice),
    hasBookshopInvoice: Boolean(bookshopInvoice),
    defaultTheme:
      profile.id === 'distributor' || isGroceryHexInvoice || isBookshopSaleInvoice
        ? 'a4_gst'
        : vyaparSettings?.invoicePrintTheme || 'thermal_80mm',
    fallbackTheme: 'thermal_80mm',
  });

  const storePrefix = sanitizeDriveFilenamePart(store.name || profile.defaultStoreName);
  return {
    type: 'receipt',
    title: `Invoice ${sale.id}`,
    filenameBase: `${
      profile.id === 'distributor'
        ? `${storePrefix}_BillPad`
        : isGroceryHexInvoice
        ? `${storePrefix}_Invoice`
        : isBookshopSaleInvoice
        ? `${storePrefix}_Sale_Invoice`
        : `${storePrefix}_Receipt`
    }_${sale.id}`,
    lines,
    ...(qrImg ? { paymentQrImageUrl: qrImg } : {}),
    ...(paymentQrValue ? { paymentQrValue } : {}),
    ...(hasAnyQr ? { paymentQrLabel: vyaparSettings?.paymentQrLabel || 'Scan & Pay' } : {}),
    defaultTheme: resolvedDefaultTheme,
    ...(vyaparSettings?.printPaperMode ? { preferredPrintMode: vyaparSettings.printPaperMode } : {}),
    ...(distributorBill ? { distributorBill } : {}),
    ...(groceryInvoice ? { groceryInvoice } : {}),
    ...(bookshopInvoice ? { bookshopInvoice } : {}),
  };
}

function splitMoneyPartsForPad(
  amount: number,
  currency: CurrencyCode
): { whole: string; cents: string; formatted: string } {
  const clean = round2(Math.abs(Number(amount) || 0));
  const fixed = clean.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const intFormatted = Number(intPart || '0').toLocaleString('en-US');
  const prefix = currency === 'USD' ? '$' : 'Rs. ';
  return {
    whole: `${prefix}${intFormatted}`,
    cents: decPart || '00',
    formatted: formatMoney(clean, currency),
  };
}

function buildDistributorBillPayload(params: {
  sale: Sale;
  store: StoreSettings;
  currency: CurrencyCode;
  vyaparSettings?: VyaparSettings;
  isGstBill: boolean;
  bal: ReturnType<typeof getSaleEffectiveBalanceStatus>;
}): DistributorBillPrintPayload {
  const { sale, store, currency, vyaparSettings, isGstBill, bal } = params;
  const storeUpper = (store.name || 'MY DISTRIBUTION HOUSE').toUpperCase();
  const initials = storeUpper
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || 'CO';

  const cleanAddr = (store.address || '').trim();
  const cleanTag = (store.tagline || '').trim();
  const addrParts = cleanAddr
    .split(/\s*[\n,]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const storeAddressLine1 =
    addrParts.length > 1
      ? addrParts.slice(0, Math.ceil(addrParts.length / 2)).join(', ')
      : cleanAddr || cleanTag || 'Wholesale Supply & Distribution';
  const storeAddressLine2 =
    addrParts.length > 1
      ? addrParts.slice(Math.ceil(addrParts.length / 2)).join(', ')
      : cleanAddr && cleanTag && !cleanTag.toLowerCase().includes(cleanAddr.toLowerCase())
      ? cleanTag
      : '';

  const storeEmailOrWeb = [store.email?.trim() || '', store.website?.trim() || '']
    .filter(Boolean)
    .join(' | ');

  const channelLabel =
    sale.saleChannel === 'b2b' || sale.priceTier === 'wholesale' ? 'B2B WHOLESALE' : 'B2C RETAIL';
  const returnedAmt = round2(Math.max(0, Number(sale.returnedAmount) || 0));
  const isFullyReturned =
    returnedAmt > 0.009 &&
    returnedAmt >= round2(Math.max(0, Number(sale.grandTotal) || 0)) - 0.01;
  const baseHeading = isGstBill ? `${channelLabel} TAX INVOICE` : `${channelLabel} BILL OF SUPPLY`;
  const invoiceHeading = isFullyReturned
    ? `${baseHeading} — RETURNED`
    : returnedAmt > 0.009
    ? `${baseHeading} — PARTIAL RETURN`
    : baseHeading;

  const dueParts = splitMoneyPartsForPad(sale.grandTotal, currency);
  const paidParts = splitMoneyPartsForPad(bal.totalGot, currency);
  const balAmount = isFullyReturned
    ? returnedAmt
    : bal.remainingToGet > 0.009
    ? bal.remainingToGet
    : bal.leftToGive > 0.009
    ? bal.leftToGive
    : 0;
  const balParts = splitMoneyPartsForPad(balAmount, currency);
  const balanceLabel = isFullyReturned
    ? 'RETURNED'
    : bal.leftToGive > 0.009
    ? 'LEFT TO GIVE'
    : 'BALANCE DUE';

  const items: DistributorBillPrintItem[] = (sale.items || []).map((it) => {
    const lineNet = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
    const amtParts = splitMoneyPartsForPad(lineNet, currency);
    const bonusQty = Number(it.bonusQty) || 0;
    const qtyLabel = bonusQty > 0 ? `${it.qty} (+${bonusQty})` : String(it.qty);
    const metaParts: string[] = [];
    if (it.hsnCode) metaParts.push(`HSN ${it.hsnCode}`);
    if (it.batch) metaParts.push(`Lot ${it.batch}`);
    if (it.discPct) metaParts.push(`-${it.discPct}%`);
    if (isGstBill && it.taxRate) metaParts.push(`+${it.taxRate}% GST`);
    const description =
      metaParts.length > 0 ? `${it.name} (${metaParts.join(' · ')})` : it.name;
    return {
      qtyLabel,
      description,
      rateText: formatMoney(it.price, currency),
      amountWhole: amtParts.whole,
      amountCents: amtParts.cents,
      amountFormatted: amtParts.formatted,
    };
  });

  const adjustmentLines: Array<{ label: string; amountFormatted: string }> = [];
  if (sale.totalDiscount > 0.009) {
    adjustmentLines.push({ label: 'Discount', amountFormatted: `-${formatMoney(sale.totalDiscount, currency)}` });
  }
  if (sale.gstAmount > 0.009 && isGstBill) {
    adjustmentLines.push({ label: `GST (${sale.gstRate}%)`, amountFormatted: formatMoney(sale.gstAmount, currency) });
  }
  if ((Number(sale.serviceFee) || 0) > 0.009) {
    adjustmentLines.push({
      label: sale.serviceFeeNote || 'Loading / Freight Charges',
      amountFormatted: `+${formatMoney(Number(sale.serviceFee) || 0, currency)}`,
    });
  }
  if ((Number(sale.deliveryFee) || 0) > 0.009) {
    adjustmentLines.push({
      label: 'Delivery Charges',
      amountFormatted: `+${formatMoney(Number(sale.deliveryFee) || 0, currency)}`,
    });
  }
  if (Math.abs(sale.roundOff) > 0.001) {
    adjustmentLines.push({
      label: 'Round Off',
      amountFormatted: `${sale.roundOff > 0 ? '+' : ''}${formatMoney(sale.roundOff, currency)}`,
    });
  }
  if (returnedAmt > 0.009) {
    adjustmentLines.push({
      label: isFullyReturned ? 'Returned (Full)' : 'Returned / Credit',
      amountFormatted: `-${formatMoney(returnedAmt, currency)}`,
    });
  }

  const paymentLogLines = bal.paymentLog.map((entry) => {
    const dStr = entry.date ? new Date(entry.date).toISOString().slice(0, 10) : '';
    const rawNote = (entry.note || '').trim();
    const compactNote = /^paid at bill$/i.test(rawNote)
      ? 'At Bill'
      : /^khata payment received$/i.test(rawNote)
      ? 'Khata'
      : /^change returned$/i.test(rawNote)
      ? 'Returned'
      : rawNote.length > 18
      ? `${rawNote.slice(0, 16)}..`
      : rawNote;
    return {
      dateStr: dStr,
      verb: (entry.type === 'gave' ? 'Gave' : 'Got') as 'Gave' | 'Got',
      note: compactNote,
      amountFormatted: formatMoney(entry.amount, currency),
    };
  });

  const customerAddr = [sale.routeArea ? `Route: ${sale.routeArea}` : '', sale.ewayBillNo ? `E-Way: ${sale.ewayBillNo}` : '']
    .filter(Boolean)
    .join(' · ');

  const totalParts = splitMoneyPartsForPad(sale.grandTotal, currency);
  const saleDateObj = new Date(sale.date);
  const formattedDate = Number.isNaN(saleDateObj.getTime())
    ? String(sale.date || '').slice(0, 10)
    : saleDateObj.toISOString().slice(0, 10);

  return {
    invoiceNo: sale.id,
    dateStr: formattedDate,
    storeName: storeUpper,
    storeAddressLine1,
    storeAddressLine2,
    storePhone: (store.phone || '').trim(),
    storeEmailOrWeb,
    ...(sanitizePaymentQrImageUrl(store.logoImageUrl)
      ? { storeLogoUrl: sanitizePaymentQrImageUrl(store.logoImageUrl) }
      : {}),
    storeInitials: initials,
    channelLabel,
    invoiceHeading,
    customerOrderNo: sale.id,
    customerName: sale.customerName || 'Cash Counter Party',
    customerPhone: (sale.customerPhone || '').trim(),
    customerAddress: customerAddr,
    customerEmailOrRef: [
      sale.vehicleNo ? `Veh: ${sale.vehicleNo}` : '',
      store.ntn ? `NTN: ${store.ntn}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    purposeOptions: [
      { label: 'RENT', checked: false },
      { label: 'GOODS', checked: true },
    ],
    otherPurposeText: channelLabel,
    paymentMethod: sale.paymentMethod,
    amountDueWhole: dueParts.whole,
    amountDueCents: dueParts.cents,
    thisPaymentWhole: paidParts.whole,
    thisPaymentCents: paidParts.cents,
    balanceLabel,
    balanceDueWhole: balParts.whole,
    balanceDueCents: balParts.cents,
    isSettled: isFullyReturned ? false : bal.isSettled,
    soldBy: sale.salesmanName || sale.doctorName || sale.pharmacist || 'Counter',
    termsFlags: {
      cash: sale.paymentMethod === 'Cash' && bal.remainingToGet <= 0.009,
      cod: (Number(sale.deliveryFee) || 0) > 0.009,
      charge: sale.paymentMethod === 'Card' || sale.paymentMethod === 'Wallet' || sale.paymentMethod === 'Bank',
      onAcct: sale.paymentMethod === 'Udhaar' || bal.remainingToGet > 0.009,
    },
    items,
    adjustmentLines,
    totalWhole: totalParts.whole,
    totalCents: totalParts.cents,
    totalFormatted: totalParts.formatted,
    currency,
    paymentLogLines,
    termsText: (vyaparSettings?.termsAndConditions || '').trim(),
    signatureName: (vyaparSettings?.signatureName || '').trim() || 'Authorized Signature',
    footerNote: (store.footer || 'Thank you for your business!').trim(),
  };
}

function resolveGroceryAccentHex(vyaparSettings?: VyaparSettings): string {
  const map: Record<string, string> = {
    orange: '#F5821F',
    emerald: '#047857',
    navy: '#1E3A8A',
    slate: '#334155',
    crimson: '#BE123C',
    indigo: '#4338CA',
  };
  return map[vyaparSettings?.invoiceAccentColor || 'orange'] || '#F5821F';
}

function formatGroceryInvoiceDate(rawDate: string): string {
  const dt = new Date(rawDate);
  if (Number.isNaN(dt.getTime())) return String(rawDate || '').slice(0, 10);
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

function buildGroceryInvoicePayload(params: {
  sale: Sale;
  store: StoreSettings;
  currency: CurrencyCode;
  vyaparSettings?: VyaparSettings;
  isGstBill: boolean;
  bal: ReturnType<typeof getSaleEffectiveBalanceStatus>;
}): GroceryInvoicePrintPayload {
  const { sale, store, currency, vyaparSettings, isGstBill, bal } = params;
  const storeName = (store.name || 'GROCERY SUPER MART').trim();
  const { firstPart, secondPart } = splitCompanyNameParts(storeName);

  const items: GroceryInvoicePrintItem[] = (sale.items || []).map((it) => {
    const lineNet = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
    const meta: string[] = [];
    if (it.discPct) meta.push(`-${it.discPct}%`);
    if (isGstBill && it.taxRate) meta.push(`+${it.taxRate}% GST`);
    const bonusQty = Number(it.bonusQty) || 0;
    const qtyText = bonusQty > 0 ? `${it.qty} (+${bonusQty})` : String(it.qty);
    return {
      description: meta.length > 0 ? `${it.name} (${meta.join(' · ')})` : it.name,
      priceFormatted: formatMoney(it.price, currency),
      qtyText,
      totalFormatted: formatMoney(lineNet, currency),
    };
  });

  const shippingTotal = round2((Number(sale.deliveryFee) || 0) + (Number(sale.serviceFee) || 0));
  const taxVal = isGstBill ? round2(Number(sale.gstAmount) || 0) : 0;
  const taxLabel = isGstBill && sale.gstRate > 0 ? `Tax Rate (${sale.gstRate}%)` : 'Tax Rate';
  const returnedAmt = round2(Math.max(0, Number(sale.returnedAmount) || 0));
  const isFullyReturned =
    returnedAmt > 0.009 &&
    returnedAmt >= round2(Math.max(0, Number(sale.grandTotal) || 0)) - 0.01;
  const basePaymentStatus = bal.isSettled
    ? 'Paid'
    : bal.remainingToGet > 0.009
    ? `Balance Due: ${formatMoney(bal.remainingToGet, currency)}`
    : `Change Due: ${formatMoney(bal.leftToGive, currency)}`;
  const paymentStatus = isFullyReturned
    ? `Returned in Full (-${formatMoney(returnedAmt, currency)})`
    : returnedAmt > 0.009
    ? `${basePaymentStatus} · Returned ${formatMoney(returnedAmt, currency)}`
    : basePaymentStatus;

  return {
    storeName,
    storeFirstPart: firstPart,
    storeSecondPart: secondPart,
    storeTagline: (store.tagline || 'Fresh Groceries & Daily Essentials').trim(),
    ...(sanitizePaymentQrImageUrl(store.logoImageUrl)
      ? { storeLogoUrl: sanitizePaymentQrImageUrl(store.logoImageUrl) }
      : {}),
    storePhone: (store.phone || '+92 300 1234567').trim(),
    storeEmail: (store.email || 'info@grocerymart.com').trim(),
    storeWebsite: (store.website || 'www.grocerymart.com').trim(),
    storeAddress: (store.address || 'Main Market, Commercial Area').trim(),
    storeNtn: (store.ntn || '').trim(),
    storeLicense: (store.license || '').trim(),
    invoiceNo: sale.id,
    dateStr: formatGroceryInvoiceDate(sale.date),
    customerName: (sale.customerName || 'Walk-in Customer').trim(),
    customerPhone: (sale.customerPhone || '').trim(),
    invoiceHeading: isFullyReturned
      ? 'INVOICE (RETURNED)'
      : returnedAmt > 0.009
      ? 'INVOICE (PARTIAL RETURN)'
      : 'INVOICE',
    items,
    subtotalFormatted: formatMoney(sale.subtotal, currency),
    discountFormatted:
      sale.totalDiscount > 0.009 ? `-${formatMoney(sale.totalDiscount, currency)}` : '',
    shippingFormatted: shippingTotal > 0.009 ? formatMoney(shippingTotal, currency) : formatMoney(0, currency),
    taxLabel,
    taxFormatted: formatMoney(taxVal, currency),
    grandTotalFormatted: formatMoney(sale.grandTotal, currency),
    paymentMode: sale.bankAccountName
      ? `${sale.paymentMethod || 'Cash'} (${sale.bankAccountName})`
      : sale.paymentMethod || 'Cash',
    paymentStatus,
    paymentAccount: (vyaparSettings?.invoiceBankAccount || '').trim(),
    paymentAccountName: (vyaparSettings?.invoiceBankAccountName || storeName).trim(),
    paymentBankDetails: (vyaparSettings?.invoiceBankDetails || sale.bankAccountName || sale.paymentMethod || 'Cash Counter').trim(),
    signatureName: (vyaparSettings?.signatureName || '').trim(),
    signatureTitle: 'AUTHORIZED SIGNATURE',
    termsText: (vyaparSettings?.termsAndConditions || store.footer || '').trim(),
    accentHex: resolveGroceryAccentHex(vyaparSettings),
    darkHex: '#1F242B',
  };
}

function isWalkInCustomerName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return !n || n === 'walk-in' || n === 'walk-in customer' || n === 'cash customer';
}

function computePreviousBalanceForSale(sale: Sale, allSales: Sale[]): number {
  const rawName = (sale.customerName || '').trim().toLowerCase();
  const rawPhone = (sale.customerPhone || '').replace(/\D+/g, '');
  if (isWalkInCustomerName(rawName) && !rawPhone) return 0;

  const saleTime = new Date(sale.date).getTime();
  let prevBal = 0;

  for (const s of allSales || []) {
    if (!s || s.status === 'Voided' || s.id === sale.id) continue;
    const sTime = new Date(s.date).getTime();
    if (Number.isFinite(saleTime) && Number.isFinite(sTime) && sTime > saleTime) {
      continue;
    }
    const sName = (s.customerName || '').trim().toLowerCase();
    const sPhone = (s.customerPhone || '').replace(/\D+/g, '');
    const sameParty =
      (rawPhone && sPhone && rawPhone === sPhone) ||
      (!isWalkInCustomerName(rawName) && sName === rawName);
    if (!sameParty) continue;
    const status = getSaleEffectiveBalanceStatus(s);
    if (status.remainingToGet > 0.009) {
      prevBal = round2(prevBal + status.remainingToGet);
    }
  }
  return round2(prevBal);
}

function deriveBookshopCustomerCode(sale: Sale, allSales: Sale[]): string {
  const phone = (sale.customerPhone || '').trim();
  if (phone) return phone;
  const rawName = (sale.customerName || '').trim().toLowerCase();
  if (isWalkInCustomerName(rawName)) return '';
  const distinct = new Set<string>();
  for (const s of allSales || []) {
    const n = (s.customerName || '').trim().toLowerCase();
    if (n && !isWalkInCustomerName(n)) distinct.add(n);
  }
  const idx = Array.from(distinct).sort().indexOf(rawName);
  return idx >= 0 ? String(idx + 1) : '';
}

function buildBookshopInvoicePayload(params: {
  sale: Sale;
  store: StoreSettings;
  allSales: Sale[];
  currency: CurrencyCode;
  vyaparSettings?: VyaparSettings;
  isGstBill: boolean;
  bal: ReturnType<typeof getSaleEffectiveBalanceStatus>;
}): BookshopInvoicePrintPayload {
  const { sale, store, allSales, currency, vyaparSettings, isGstBill, bal } = params;
  const items: BookshopInvoicePrintItem[] = (sale.items || []).map((it, idx) => {
    const rate = round2(Number(it.price) || 0);
    const qty = Number(it.qty) || 0;
    const lineGross = round2(rate * qty);
    const discPct = round2(Math.max(0, Number(it.discPct) || 0));
    const discValue = round2(lineGross * (discPct / 100));
    const total = round2(Math.max(0, lineGross - discValue));
    const rawPacking = (it as { sellingUnit?: string; pack?: string }).sellingUnit || (it as { pack?: string }).pack || '';
    return {
      srNo: idx + 1,
      name: String(it.name || '').trim() || 'Item',
      packing: String(rawPacking || '').trim() || '1',
      rate,
      qty,
      discPct,
      discValue,
      bns: Math.max(0, Math.round(Number(it.bonusQty) || 0)),
      total,
    };
  });

  const sumLineTotals = round2(items.reduce((acc, it) => acc + it.total, 0));
  const sumLineDiscs = round2(items.reduce((acc, it) => acc + it.discValue, 0));
  const billDiscAmount = round2(
    Math.max(0, (Number(sale.totalDiscount) || 0) - sumLineDiscs)
  );
  const billDiscPct =
    sumLineTotals > 0 && billDiscAmount > 0
      ? round2((billDiscAmount / sumLineTotals) * 100)
      : 0;

  const gstVal = isGstBill ? round2(Number(sale.gstAmount) || 0) : 0;
  const feeVal = round2((Number(sale.serviceFee) || 0) + (Number(sale.deliveryFee) || 0));
  const roundVal = round2(Number(sale.roundOff) || 0);
  const taxOrChargesAmount = round2(gstVal + feeVal + roundVal);
  const taxOrChargesLabel =
    gstVal > 0 && feeVal > 0
      ? 'Tax & Charges'
      : gstVal > 0
      ? `GST${sale.gstRate ? ` (${sale.gstRate}%)` : ''}`
      : feeVal > 0
      ? 'Delivery / Charges'
      : roundVal !== 0
      ? 'Round Off'
      : undefined;

  const returnedAmount = round2(Math.max(0, Number(sale.returnedAmount) || 0));
  const isFullyReturned =
    returnedAmount > 0.009 &&
    returnedAmount >= round2(Math.max(0, Number(sale.grandTotal) || 0)) - 0.01;
  const previousBalance = computePreviousBalanceForSale(sale, allSales);

  const computedBillTotal = round2(
    Math.max(0, sumLineTotals - billDiscAmount + taxOrChargesAmount)
  );
  const effectiveBillNet = round2(Math.max(0, computedBillTotal - returnedAmount));
  const balance = round2(previousBalance + effectiveBillNet);

  // Net cash received against this invoice (excluding change handed back)
  const rawCashReceived = round2(Math.max(0, bal.totalGot - bal.totalChangeGave));
  const cashReceived =
    sale.paymentMethod === 'Cash' && bal.isSettled && returnedAmount <= 0.009
      ? round2(Math.min(rawCashReceived || effectiveBillNet, effectiveBillNet))
      : rawCashReceived;
  const netBalance = round2(Math.max(0, balance - cashReceived));

  const cityParts = [sale.routeArea, sale.doctorName].map((v) => String(v || '').trim()).filter(Boolean);
  const defaultFooter = [
    (store.footer || '').trim(),
    (vyaparSettings?.customBillFooterMessage || '').trim(),
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    storeName: (store.name || 'BOOK SHOP').trim(),
    storeAddress: (store.address || '').trim(),
    storePhone: (store.phone || '').trim(),
    storeEmail: (store.email || '').trim(),
    storeFooter:
      defaultFooter ||
      [store.phone ? `Tel: ${store.phone}` : '', store.email ? `Email: ${store.email}` : '']
        .filter(Boolean)
        .join(' · ') ||
      'Thank you for your business!',
    invoiceHeading: isFullyReturned
      ? 'Sale Invoice (Returned)'
      : returnedAmount > 0.009
      ? 'Sale Invoice (Partial Return)'
      : 'Sale Invoice',
    customerCode: deriveBookshopCustomerCode(sale, allSales),
    customerName: (sale.customerName || 'Walk-in Customer').trim(),
    customerCityOrAddress: cityParts.join(' · '),
    invoiceNo: String(sale.id || '').trim(),
    invoiceDateStr: formatBookshopInvoiceDate(sale.date),
    userName: (sale.pharmacist || vyaparSettings?.signatureName || 'Administrator').trim(),
    currency,
    items,
    totalItemsCount: items.length,
    totalAmount: sumLineTotals,
    discPct: billDiscPct,
    discAmount: billDiscAmount,
    ...(taxOrChargesLabel ? { taxOrChargesLabel } : {}),
    taxOrChargesAmount,
    returnedAmount,
    previousBalance,
    balance,
    cashReceived,
    netBalance,
  };
}

export function buildSalesReportPrintDoc(
  sales: Sale[],
  khataPayments: KhataPayment[],
  period: SalesPeriod,
  store: StoreSettings,
  hideProfit: boolean,
  currency: CurrencyCode,
  refDate: Date = new Date(),
  saleReturns: BillingDoc[] = []
): ActivePrintDocument {
  const summary = computeSalesSummary(sales, khataPayments, period, refDate, saleReturns);
  const alloc = buildKhataRecoveryAllocationMap(sales, khataPayments);
  const periodRecoveries = summary.periodKhataPayments || [];
  const periodTitles: Record<SalesPeriod, string> = {
    daily: 'DAILY SALES & PROFIT REPORT',
    weekly: 'WEEKLY SALES & PROFIT REPORT (7 DAYS)',
    monthly: 'MONTHLY SALES & PROFIT REPORT',
    all: 'ALL-TIME SALES & PROFIT REPORT',
  };
  const titleText = periodTitles[period];

  let periodSub = `Period: ${refDate.toLocaleDateString('en-US')}`;
  if (period === 'weekly') {
    const start = new Date(refDate);
    start.setDate(start.getDate() - 7);
    periodSub = `Period: Last 7 Days (${start.toLocaleDateString('en-US')} - ${refDate.toLocaleDateString('en-US')})`;
  } else if (period === 'monthly') {
    const monthStart = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
    const monthName = refDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    periodSub = `Period: ${monthName} (${monthStart.toLocaleDateString('en-US')} - ${refDate.toLocaleDateString('en-US')})`;
  } else if (period === 'all') {
    periodSub = 'Period: All-Time Complete Ledger';
  }

  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 14 }] : []),
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    { text: titleText, bold: true, align: 'center', size: 15 },
    { text: periodSub, align: 'center', size: 13 },
    { text: `Generated: ${refDate.toLocaleString('en-US')}`, align: 'center', size: 12 },
    { hr: true },
    {
      left: 'Active Invoices:',
      right: summary.voidedCount > 0 ? `${summary.activeSales.length} (Void: ${summary.voidedCount})` : String(summary.activeSales.length),
      bold: true,
      size: 15,
    },
    { left: 'Gross Subtotal:', right: formatMoney(summary.grossSubtotal, currency), size: 14 },
    { left: 'Total Discounts:', right: `-${formatMoney(summary.totalDiscounts, currency)}`, size: 14 },
    ...(summary.totalRoundOff !== 0
      ? [
          {
            left: 'Round-Off Adj.:',
            right: `${summary.totalRoundOff > 0 ? '+' : ''}${formatMoney(summary.totalRoundOff, currency)}`,
            size: 14,
          },
        ]
      : []),
    ...((summary.udhaarExcluded || 0) > 0.009
      ? [
          {
            left: 'Less Unpaid Udhaar:',
            right: `-${formatMoney(summary.udhaarExcluded || 0, currency)}`,
            size: 14,
          },
        ]
      : []),
    ...(summary.khataRecoveries > 0.009
      ? [
          {
            left: 'Add Udhaar Received:',
            right: `+${formatMoney(summary.khataRecoveries, currency)}`,
            size: 14,
          },
        ]
      : []),
    { left: 'TOTAL NET SALES:', right: formatMoney(summary.totalSales, currency), bold: true, size: 17 },
    ...(!hideProfit
      ? [
          { left: 'Purchase Cost (COGS):', right: formatMoney(summary.totalCost, currency), size: 14 },
          { left: 'NET PROFIT (BACHAT):', right: formatMoney(summary.totalProfit, currency), bold: true, size: 17 },
          { left: 'Profit Margin:', right: `${summary.marginPct.toFixed(1)}%`, bold: true, size: 14 },
          { left: 'Avg Profit / Bill:', right: formatMoney(summary.avgProfitPerBill, currency), size: 14 },
        ]
      : []),
    { hr: true },
    { text: 'PAYMENT BREAKDOWN (BANK + CASH)', bold: true, size: 14 },
    { left: 'Total Cash Received:', right: formatMoney(summary.totalCashReceived, currency), bold: true, size: 14 },
    { left: 'Total Bank / Wallet:', right: formatMoney(summary.totalBankReceived, currency), bold: true, size: 14 },
    { left: 'Cash Sales:', right: formatMoney(summary.cashSales, currency), size: 14 },
    { left: 'Card Sales:', right: formatMoney(summary.cardSales, currency), size: 14 },
    { left: 'Wallet Sales:', right: formatMoney(summary.walletSales, currency), size: 14 },
    ...((summary.bankSales || 0) > 0.009
      ? [{ left: 'Bank Sales:', right: formatMoney(summary.bankSales || 0, currency), size: 14 }]
      : []),
    { left: 'Udhaar Paid at Bill:', right: formatMoney(summary.udhaarRecvAtSale, currency), size: 14 },
    { left: 'Udhaar Recv. (In Sale):', right: formatMoney(summary.khataRecoveries, currency), bold: true, size: 14 },
    { left: 'Udhaar Billed (Total):', right: formatMoney(summary.udhaarBilled, currency), size: 14 },
    { left: 'Udhaar Pending (Excl.):', right: formatMoney(summary.udhaarPending, currency), size: 14 },
  ];

  if (summary.dayByDay.length > 0) {
    lines.push({ hr: true });
    lines.push({ text: 'DAY-BY-DAY SUMMARY', bold: true, size: 14 });
    summary.dayByDay.forEach((d) => {
      lines.push({
        text: `${d.dateLabel} (${d.count} ${d.count === 1 ? 'bill' : 'bills'})`,
        bold: true,
        size: 13,
      });
      lines.push({
        left: `Cash: ${formatMoney(d.cash, currency)}`,
        right: `Bank: ${formatMoney(d.bank, currency)}`,
        size: 13,
      });
      lines.push({
        left: `Bank+Cash: ${formatMoney(d.sales, currency)}`,
        right: hideProfit ? '' : `Profit: ${formatMoney(d.profit, currency)}`,
        size: 13,
      });
    });
  }

  if (periodRecoveries.length > 0) {
    lines.push({ hr: true });
    lines.push({ text: `UDHAAR RECEIVED IN SALES (${periodRecoveries.length})`, bold: true, size: 14 });
    periodRecoveries.forEach((kp, idx) => {
      const rec = alloc.getRecoveryRealization(kp);
      lines.push({
        text: `${idx + 1}. ${kp.customerName} (${new Date(kp.date).toLocaleDateString('en-US')})`,
        bold: true,
        size: 13,
      });
      lines.push({
        left: `  Recv: +${formatMoney(rec.revenue, currency)} (${kp.method})`,
        right: hideProfit ? '' : `Profit: ${formatMoney(rec.profit, currency)}`,
        size: 13,
      });
    });
  }

  const voidedSaleIds = new Set(sales.filter((s) => s && s.status === 'Voided').map((s) => s.id));
  const periodReturns = saleReturns.filter(
    (ret) =>
      ret &&
      ret.docType === 'sale_return' &&
      isDateInPeriod(ret.date, period, refDate) &&
      (!ret.linkedSaleId || !voidedSaleIds.has(ret.linkedSaleId))
  );

  const returnsBySaleId = new Map<string, BillingDoc[]>();
  for (const ret of saleReturns) {
    if (ret && ret.docType === 'sale_return' && ret.linkedSaleId) {
      const list = returnsBySaleId.get(ret.linkedSaleId) || [];
      list.push(ret);
      returnsBySaleId.set(ret.linkedSaleId, list);
    }
  }

  if (periodReturns.length > 0) {
    lines.push({ hr: true });
    lines.push({ text: `SALE RETURNS / CREDIT NOTES (${periodReturns.length})`, bold: true, size: 14 });
    periodReturns.forEach((ret, idx) => {
      const refAmt = Math.max(
        0,
        Number(ret.cashRefundAmount) || Number(ret.bankRefundAmount) || Number(ret.grandTotal) || 0
      );
      lines.push({
        text: `${idx + 1}. ${ret.docNumber || ret.id} - ${ret.partyName || 'Customer'} (Linked: ${ret.linkedSaleId || 'N/A'})`,
        bold: true,
        size: 13,
      });
      lines.push({
        left: `  Returned (${ret.refundMethod || 'cash'}): -${formatMoney(refAmt, currency)}`,
        right: ret.notes ? `Note: ${ret.notes}` : '',
        size: 13,
      });
    });
  }

  lines.push({ hr: true });
  lines.push({ text: `INVOICE DETAILS (${summary.activeSales.length})`, bold: true, size: 14 });

  if (summary.activeSales.length === 0) {
    lines.push({ text: 'No invoices recorded in this period.', align: 'center', size: 13 });
  } else {
    summary.activeSales.forEach((s, idx) => {
      const real = alloc.getSaleInitialRealization(s);
      const saleRets = returnsBySaleId.get(s.id) || [];
      const totalRefunded = round2(
        saleRets.reduce(
          (sum, r) =>
            sum +
            Math.max(
              0,
              Number(r.cashRefundAmount) || Number(r.bankRefundAmount) || Number(r.grandTotal) || 0
            ),
          0
        )
      );

      const netSaleAmt = Math.max(0, round2(real.initialReceived - totalRefunded));
      const isFullyRet = totalRefunded >= real.initialReceived - 0.009 && real.initialReceived > 0.009;
      const isPartRet = totalRefunded > 0.009 && !isFullyRet;

      const titleSuffix = isFullyRet
        ? ' [RETURNED IN FULL]'
        : isPartRet
        ? ' [PARTIAL RETURN]'
        : '';

      lines.push({
        text: `${idx + 1}. ${s.id} - ${s.customerName} (${new Date(s.date).toLocaleDateString('en-US')})${titleSuffix}`,
        bold: true,
        size: 13,
      });

      let saleText = '';
      if (isFullyRet) {
        saleText = `  Sale: ${formatMoney(0, currency)} (Returned: -${formatMoney(totalRefunded, currency)})`;
      } else if (isPartRet) {
        saleText = `  Sale: ${formatMoney(netSaleAmt, currency)} (Orig: ${formatMoney(real.initialReceived, currency)}, Ret: -${formatMoney(totalRefunded, currency)})`;
      } else {
        saleText =
          real.udhaarDeferred > 0.009
            ? `  Sale: ${formatMoney(real.initialReceived, currency)} (Udhaar Excl: ${formatMoney(real.udhaarDeferred, currency)})`
            : `  Sale: ${formatMoney(real.initialReceived, currency)} (${s.paymentMethod})`;
      }

      const ratio = real.initialReceived > 0 ? Math.min(1, netSaleAmt / real.initialReceived) : (isFullyRet ? 0 : 1);
      const netProfit = round2(real.profit * ratio);

      lines.push({
        left: saleText,
        right: hideProfit ? '' : `Profit: ${formatMoney(netProfit, currency)}`,
        size: 13,
      });
    });
  }

  lines.push({ hr: true });
  lines.push({ text: 'End of Sales & Profit Report', align: 'center', size: 13 });

  const filePeriod =
    period === 'daily'
      ? 'Daily'
      : period === 'weekly'
      ? 'Weekly'
      : period === 'monthly'
      ? 'Monthly'
      : 'AllTime';

  return {
    type: 'sales_report',
    title: titleText,
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_${filePeriod}_Sales_Profit_${refDate.toISOString().slice(0, 10)}`,
    lines,
  };
}

export function buildInventoryAllPrintDoc(
  medicines: Medicine[],
  store: StoreSettings,
  hideProfit: boolean,
  currency: CurrencyCode,
  refDate: Date = new Date()
): ActivePrintDocument {
  const sorted = [...medicines].sort((a, b) => a.name.localeCompare(b.name));
  const totalUnits = round2(sorted.reduce((sum, m) => sum + (Number(m.stock) || 0), 0));
  const totalRetailVal = round2(sorted.reduce((sum, m) => sum + (Number(m.stock) || 0) * (Number(m.price) || 0), 0));
  const totalCostVal = round2(sorted.reduce((sum, m) => sum + (Number(m.stock) || 0) * (Number(m.cost) || 0), 0));

  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 14 }] : []),
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    { text: 'COMPLETE INVENTORY ITEMS LIST', bold: true, align: 'center', size: 15 },
    { text: `Generated: ${refDate.toLocaleString('en-US')}`, align: 'center', size: 12 },
    { hr: true },
    { left: 'Total Items (Products):', right: String(sorted.length), bold: true, size: 14 },
    { left: 'Total Units in Stock:', right: String(totalUnits), bold: true, size: 14 },
    ...(!hideProfit ? [{ left: 'Total Cost Value:', right: formatMoney(totalCostVal, currency), size: 14 }] : []),
    { left: 'Total Retail Value:', right: formatMoney(totalRetailVal, currency), bold: true, size: 14 },
    { hr: true },
    { text: `ITEMS CATALOG (${sorted.length})`, bold: true, size: 14 },
  ];

  if (sorted.length === 0) {
    lines.push({ text: 'No medicines in inventory.', align: 'center', size: 13 });
  } else {
    sorted.forEach((m, idx) => {
      const isService = m.itemType === 'service';
      const exp = isService ? { status: 'ok' as const, days: 999 } : getExpiryStatus(m.expiry, refDate);
      const tag = isService
        ? ' [SERVICE]'
        : exp.status === 'expired'
        ? ' [EXPIRED]'
        : exp.status === 'near'
        ? ` [Exp ${exp.days}d]`
        : '';
      lines.push({
        text: `${idx + 1}. ${m.name}${m.generic ? ` (${m.generic})` : ''}${tag}`,
        bold: true,
        size: 13,
      });
      lines.push({
        left: isService
          ? `  Service Rate: ${formatMoney(m.price, currency)}${m.hsnCode ? ` | SAC: ${m.hsnCode}` : ''}`
          : `  Retail: ${formatMoney(m.price, currency)} | Exp: ${m.expiry || 'N/A'}`,
        right: isService ? 'Service' : `Qty: ${m.stock}`,
        size: 13,
      });
    });
  }

  lines.push({ hr: true });
  lines.push({ text: 'End of Inventory Items List', align: 'center', size: 13 });

  return {
    type: 'inventory_all',
    title: 'Complete Inventory Items List',
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_Inventory_Items_${refDate.toISOString().slice(0, 10)}`,
    lines,
  };
}

export function buildInventoryAlertsPrintDoc(
  medicines: Medicine[],
  filterType: 'all' | 'expired' | 'expiring' | 'low',
  store: StoreSettings,
  currency: CurrencyCode,
  refDate: Date = new Date()
): ActivePrintDocument {
  const productMeds = medicines.filter((m) => m.itemType !== 'service');
  const expired = productMeds.filter((m) => getExpiryStatus(m.expiry, refDate).status === 'expired');
  const near = productMeds.filter((m) => getExpiryStatus(m.expiry, refDate).status === 'near');
  const low = productMeds
    .filter((m) => (Number(m.stock) || 0) <= (Number(m.lowThreshold) || 10))
    .sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));

  const expiredVal = round2(expired.reduce((sum, m) => sum + (Number(m.stock) || 0) * (Number(m.price) || 0), 0));
  const nearVal = round2(near.reduce((sum, m) => sum + (Number(m.stock) || 0) * (Number(m.price) || 0), 0));

  const titles = {
    all: 'INVENTORY STOCK & EXPIRY REPORT',
    expired: 'EXPIRED MEDICINES (BLOCKED) REPORT',
    expiring: 'EXPIRING SOON REPORT (<=60D)',
    low: 'LOW & OUT OF STOCK REPORT',
  };

  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 14 }] : []),
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    { text: titles[filterType], bold: true, align: 'center', size: 15 },
    { text: `Generated: ${refDate.toLocaleString('en-US')}`, align: 'center', size: 12 },
    { hr: true },
    { left: 'Total Catalog Items:', right: String(medicines.length), size: 14 },
  ];

  if (filterType === 'all' || filterType === 'expired') {
    lines.push({
      left: 'Expired Batches:',
      right: `${expired.length} (${formatMoney(expiredVal, currency)})`,
      bold: true,
      size: 14,
    });
  }
  if (filterType === 'all' || filterType === 'expiring') {
    lines.push({
      left: 'Expiring Soon (<=60d):',
      right: `${near.length} (${formatMoney(nearVal, currency)})`,
      bold: true,
      size: 14,
    });
  }
  if (filterType === 'all' || filterType === 'low') {
    lines.push({
      left: 'Low / Out of Stock:',
      right: `${low.length} items`,
      bold: true,
      size: 14,
    });
  }

  if (filterType === 'all' || filterType === 'expired') {
    lines.push({ hr: true });
    lines.push({ text: `1. EXPIRED BATCHES (BLOCKED) (${expired.length})`, bold: true, size: 14 });
    if (expired.length === 0) {
      lines.push({ text: 'None - all items clear.', size: 13 });
    } else {
      expired.forEach((m, idx) => {
        lines.push({ text: `${idx + 1}. ${m.name}${m.generic ? ` (${m.generic})` : ''}`, bold: true, size: 13 });
        lines.push({
          left: `  Exp: ${m.expiry || 'N/A'} | Retail: ${formatMoney(m.price, currency)}`,
          right: `Qty: ${m.stock}`,
          size: 13,
        });
      });
    }
  }

  if (filterType === 'all' || filterType === 'expiring') {
    lines.push({ hr: true });
    lines.push({ text: `2. EXPIRING SOON (<= 60 DAYS) (${near.length})`, bold: true, size: 14 });
    if (near.length === 0) {
      lines.push({ text: 'None - all items clear.', size: 13 });
    } else {
      near.forEach((m, idx) => {
        const exp = getExpiryStatus(m.expiry, refDate);
        lines.push({ text: `${idx + 1}. ${m.name}${m.generic ? ` (${m.generic})` : ''}`, bold: true, size: 13 });
        lines.push({
          left: `  Exp: ${m.expiry} (${exp.days}d) | Qty: ${m.stock}`,
          right: formatMoney(m.price, currency),
          size: 13,
        });
      });
    }
  }

  if (filterType === 'all' || filterType === 'low') {
    lines.push({ hr: true });
    lines.push({ text: `3. LOW / OUT OF STOCK ITEMS (${low.length})`, bold: true, size: 14 });
    if (low.length === 0) {
      lines.push({ text: 'None - all items well stocked.', size: 13 });
    } else {
      low.forEach((m, idx) => {
        lines.push({ text: `${idx + 1}. ${m.name}${m.generic ? ` (${m.generic})` : ''}`, bold: true, size: 13 });
        lines.push({
          left: `  Min Alert: ${m.lowThreshold || 10} | Retail: ${formatMoney(m.price, currency)}`,
          right: m.stock <= 0 ? 'OUT (0)' : `Left: ${m.stock}`,
          size: 13,
        });
      });
    }
  }

  lines.push({ hr: true });
  lines.push({ text: 'End of Inventory Report', align: 'center', size: 13 });

  const fileSuffix =
    filterType === 'all'
      ? 'Inventory_Alerts_Report'
      : filterType === 'expired'
      ? 'Expired_Medicines_Report'
      : filterType === 'expiring'
      ? 'Expiring_Soon_Report'
      : 'Low_Stock_Report';

  return {
    type: 'inventory_alert',
    title: titles[filterType],
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_${fileSuffix}_${refDate.toISOString().slice(0, 10)}`,
    lines,
  };
}

export function buildKhataStatementPrintDoc(
  acc: GroupedKhataAccount,
  store: StoreSettings,
  currency: CurrencyCode,
  khataPayments: KhataPayment[] = [],
  vyaparSettings?: VyaparSettings
): ActivePrintDocument {
  const isSupplier = acc.partyType === 'supplier';
  const profile = getBusinessProfile(store);
  const ledgerRows = buildPartyStatementLedger(acc, khataPayments, 'newest');
  const chronologicalRows = buildPartyStatementLedger(acc, khataPayments, 'oldest');
  const todayIso = new Date().toISOString().slice(0, 10);

  const storeUpper = (store.name || profile.defaultStoreName).toUpperCase();
  const lines: PrintLine[] = [
    { text: storeUpper, bold: true, align: 'center', size: 22 },
    ...(store.tagline ? [{ text: store.tagline, align: 'center' as const, size: 13 }] : []),
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 13 }] : []),
    ...(store.website ? [{ text: `Web: ${store.website}`, align: 'center' as const, size: 12 }] : []),
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 13 }] : []),
    {
      text: isSupplier ? 'SUPPLIER KHATA STATEMENT' : 'PARTY KHATA STATEMENT',
      bold: true,
      align: 'center',
      size: 15,
    },
    { text: acc.displayName + (acc.phone ? ` (${acc.phone})` : ''), bold: true, align: 'center', size: 15 },
    ...(acc.address ? [{ text: acc.address, align: 'center' as const, size: 12 }] : []),
    ...(acc.dueDate ? [{ text: `Due Date: ${acc.dueDate}`, align: 'center' as const, size: 13 }] : []),
    { hr: true },
  ];

  if (ledgerRows.length === 0) {
    lines.push({ text: 'No transactions recorded yet.', align: 'center', size: 13 });
  } else {
    ledgerRows.slice(0, 40).forEach((row) => {
      const dateStr = new Date(row.date).toISOString().slice(0, 10);
      const badge =
        row.gaveAmount > 0
          ? `Gave ${formatMoney(row.gaveAmount, currency)}`
          : `Got ${formatMoney(row.gotAmount, currency)}`;
      const retAmt =
        row.source === 'bill' && row.sale
          ? round2(Math.max(0, Number(row.sale.returnedAmount) || 0))
          : 0;
      const isFullRet =
        row.source === 'bill' &&
        row.sale &&
        (Number(row.sale.grandTotal) || 0) > 0.009 &&
        retAmt >= (Number(row.sale.grandTotal) || 0) - 0.01;
      const retTag = isFullRet ? ' [Returned]' : retAmt > 0.009 ? ' [Part Return]' : '';
      lines.push({
        left: `${dateStr} · ${row.title.slice(0, retTag ? 18 : 24)}${retTag}`,
        right: badge,
        bold: true,
        size: 13,
      });
      if (row.source === 'bill' && row.gaveAmount > 0 && row.gotAmount > 0.009) {
        lines.push({
          left: '  Paid at bill:',
          right: `Got ${formatMoney(row.gotAmount, currency)}`,
          size: 12,
        });
      }
      lines.push({
        left: row.subtitle ? `  ${row.subtitle.slice(0, 32)}` : `  ${row.method || ''}`,
        right: `Bal: ${formatMoney(Math.abs(row.runningBalance), currency)}${row.runningBalance < -0.009 ? ' (Give)' : ''}`,
        size: 12,
      });
      if (row.source === 'bill' && row.sale) {
        const disc = round2(Number(row.sale.totalDiscount) || 0);
        const gst = round2(Number(row.sale.gstAmount) || 0);
        const extra = round2((Number(row.sale.serviceFee) || 0) + (Number(row.sale.deliveryFee) || 0));
        if (disc > 0.009) {
          lines.push({ left: '  Discount:', right: `-${formatMoney(disc, currency)}`, size: 12 });
        }
        if (gst > 0.009) {
          lines.push({ left: `  GST${row.sale.gstRate ? ` (${row.sale.gstRate}%)` : ''}:`, right: `+${formatMoney(gst, currency)}`, size: 12 });
        }
        if (extra > 0.009) {
          lines.push({ left: '  Charges / Delivery:', right: `+${formatMoney(extra, currency)}`, size: 12 });
        }
        if (retAmt > 0.009) {
          lines.push({
            left: isFullRet ? '  Returned (Full):' : '  Returned:',
            right: `-${formatMoney(retAmt, currency)}`,
            bold: true,
            size: 12,
          });
        }
      }
    });
  }

  lines.push({ hr: true });
  lines.push({ left: 'Total Billed:', right: formatMoney(acc.totalBilled, currency), size: 14 });
  lines.push({ left: 'Total Vasooli:', right: formatMoney(acc.totalPaidOnBills, currency), size: 14 });
  if (acc.payableBalance > 0.009) {
    lines.push({
      left: 'LEFT TO GIVE (DENE HAIN):',
      right: formatMoney(acc.payableBalance, currency),
      bold: true,
      size: 17,
    });
  } else if (acc.pendingBalance > 0.009) {
    lines.push({
      left: 'NET PENDING UDHAR:',
      right: formatMoney(acc.pendingBalance, currency),
      bold: true,
      size: 17,
    });
  } else {
    lines.push({ left: 'NET BALANCE:', right: 'SETTLED (0.00)', bold: true, size: 17 });
  }
  lines.push({ hr: true });
  lines.push({
    text: `Generated via ${store.name || profile.defaultStoreName} Digital Khata`,
    align: 'center',
    size: 12,
  });

  // Build structured KhataStatementPrintPayload for Boxed Landscape / A4 Statement PDF & Preview
  const statementRows: KhataStatementPrintRow[] = chronologicalRows.map((r) => {
    const dStr = new Date(r.date).toISOString().slice(0, 10);
    if (r.source === 'bill' && r.sale) {
      const items = r.sale.items || [];
      const retAmt = round2(Math.max(0, Number(r.sale.returnedAmount) || 0));
      const isFullRet =
        (Number(r.sale.grandTotal) || 0) > 0.009 &&
        retAmt >= (Number(r.sale.grandTotal) || 0) - 0.01;
      const retLabel = isFullRet
        ? ' [RETURNED]'
        : retAmt > 0.009
        ? ' [PARTIAL RETURN]'
        : '';
      const baseParticulars =
        items.length === 1
          ? `${items[0].name} × ${items[0].qty}`
          : items.length > 1
          ? `Invoice ${r.sale.id} (${items.length} items)`
          : `Invoice ${r.sale.id}`;
      const particulars = `${baseParticulars}${retLabel}`;
      const subItems = items.map((it) => ({
        name: it.name,
        qty: it.qty,
        rate: it.price,
        lineTotal: round2(it.price * it.qty * (1 - (it.discPct || 0) / 100)),
      }));
      const discountAmount = round2(Math.max(0, Number(r.sale.totalDiscount) || 0));
      const gstAmount = round2(Math.max(0, Number(r.sale.gstAmount) || 0));
      const gstRate = round2(Math.max(0, Number(r.sale.gstRate) || 0));
      const extraCharges = round2(
        Math.max(0, Number(r.sale.serviceFee) || 0) + Math.max(0, Number(r.sale.deliveryFee) || 0)
      );
      const roundOff = round2(Number(r.sale.roundOff) || 0);
      const combinedSubtitle = [
        retAmt > 0.009 ? `Returned: -${formatMoney(retAmt, currency)}` : '',
        r.sale.notes ? r.sale.notes.trim() : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        date: dStr,
        particulars,
        ...(subItems.length > 0 ? { subItems } : {}),
        ...(discountAmount > 0.009 ? { discountAmount } : {}),
        ...(gstAmount > 0.009 ? { gstAmount, ...(gstRate > 0 ? { gstRate } : {}) } : {}),
        ...(extraCharges > 0.009 ? { extraCharges } : {}),
        ...(Math.abs(roundOff) > 0.009 ? { roundOff } : {}),
        ...(combinedSubtitle ? { subtitle: combinedSubtitle } : {}),
        billPlus: r.gaveAmount,
        paidMinus: r.gotAmount,
        balance: r.runningBalance,
      };
    }

    return {
      date: dStr,
      particulars: r.title,
      ...(r.subtitle ? { subtitle: r.subtitle } : {}),
      billPlus: r.gaveAmount,
      paidMinus: r.gotAmount,
      balance: r.runningBalance,
    };
  });

  const netVal = acc.payableBalance > 0.009 ? acc.payableBalance : acc.pendingBalance;
  const netLabel =
    acc.payableBalance > 0.009
      ? 'Left to Give (Payable)'
      : acc.pendingBalance > 0.009
      ? 'Net Pending Udhar'
      : 'Net Balance (Settled)';

  const cleanTag = store.tagline?.trim() || '';
  const cleanAddr = store.address?.trim() || '';
  const storeSubtitle =
    cleanTag && cleanAddr && cleanTag.toLowerCase().includes(cleanAddr.toLowerCase())
      ? cleanTag
      : [cleanTag, cleanAddr].filter(Boolean).join(' • ');

  const khataStatement: KhataStatementPrintPayload = {
    statementTitle: isSupplier ? 'SUPPLIER KHATA STATEMENT' : 'PARTY KHATA STATEMENT',
    dateStr: todayIso,
    storeName: storeUpper,
    storeSubtitle,
    ...(store.website?.trim() ? { storeWeb: store.website.trim() } : {}),
    ...(store.phone?.trim() ? { storePhone: store.phone.trim() } : {}),
    partySectionTitle: isSupplier ? 'SUPPLIER / VENDOR DETAILS:' : 'PARTY / CLIENT DETAILS:',
    partyName: acc.displayName,
    partyAttnLine: [
      acc.salesmanName ? `Attn: ${acc.salesmanName}` : acc.partyGroup ? `Attn: ${acc.partyGroup}` : '',
      acc.phone || '',
    ]
      .filter(Boolean)
      .join(' • '),
    ...(acc.address || acc.routeArea || acc.dueDate
      ? {
          partyAddress: [
            acc.address || '',
            acc.routeArea ? `Route: ${acc.routeArea}` : '',
            acc.dueDate ? `Due: ${acc.dueDate}` : '',
          ]
            .filter(Boolean)
            .join(' • '),
        }
      : {}),
    totalBilled: acc.totalBilled,
    totalVasooli: acc.totalPaidOnBills,
    netPending: netVal,
    netLabel,
    rows: statementRows,
    footerThankYou:
      vyaparSettings?.khataStatementFooterNote?.trim() ||
      `Thank you for choosing ${store.name || profile.defaultStoreName}!`,
    footerGeneratedNote: `Generated via ${store.name || profile.defaultStoreName} Digital Khata`,
    signatureLabel: vyaparSettings?.signatureName?.trim() || 'Authorized Signature',
  };

  const defaultTheme: InvoicePrintTheme =
    vyaparSettings?.khataPrintTheme ||
    (resolveBusinessType(store) === 'distributor'
      ? 'a4_landscape'
      : vyaparSettings?.invoicePrintTheme || 'a4_landscape');

  return {
    type: 'khata',
    title: `Khata Statement • ${acc.displayName}`,
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_Khata_${sanitizeDriveFilenamePart(acc.displayName)}`,
    lines,
    defaultTheme,
    khataStatement,
  };
}

export function buildCashbookPrintDoc(
  summary: CashbookSummary,
  store: StoreSettings,
  currency: CurrencyCode,
  periodLabel: string
): ActivePrintDocument {
  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 13 }] : []),
    { text: 'DIGIKHATA CASHBOOK (ROZNAMCHA)', bold: true, align: 'center', size: 15 },
    { text: `Filter: ${periodLabel} · ${new Date().toLocaleDateString()}`, align: 'center', size: 13 },
    { hr: true },
    { left: 'Cash In (+):', right: formatMoney(summary.periodIn, currency), bold: true, size: 15 },
    { left: 'Cash Out (-):', right: formatMoney(summary.periodOut, currency), bold: true, size: 15 },
    { left: 'Period Net:', right: formatMoney(summary.periodNet, currency), bold: true, size: 16 },
    { left: 'Total Cash in Hand:', right: formatMoney(summary.totalCashInHand, currency), bold: true, size: 17 },
    { hr: true },
    { text: `ENTRIES (${summary.transactions.length})`, bold: true, size: 14 },
  ];

  if (summary.transactions.length === 0) {
    lines.push({ text: 'No cashbook entries for this period.', align: 'center', size: 13 });
  } else {
    summary.transactions.slice(0, 60).forEach((t, idx) => {
      const sign = t.entryType === 'in' ? '+' : '-';
      lines.push({
        left: `${idx + 1}. ${t.title.slice(0, 26)}`,
        right: `${sign}${formatMoney(t.amount, currency)}`,
        bold: true,
        size: 13,
      });
      lines.push({
        left: `  ${new Date(t.date).toLocaleDateString()} · ${t.method}`,
        right: t.subtitle.slice(0, 22),
        size: 12,
      });
    });
  }

  lines.push({ hr: true });
  lines.push({ text: 'End of Cashbook Report', align: 'center', size: 12 });

  return {
    type: 'cashbook',
    title: `Cashbook Report • ${periodLabel}`,
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_Cashbook_${new Date().toISOString().slice(0, 10)}`,
    lines,
  };
}

export function buildBusinessCardPrintDoc(
  store: StoreSettings,
  ownerName?: string,
  customFields?: {
    storeName?: string;
    tagline?: string;
    personName?: string;
    jobTitle?: string;
    phone?: string;
    email?: string;
    website?: string;
    address?: string;
    license?: string;
    ntn?: string;
  }
): ActivePrintDocument {
  const displayStoreName = customFields?.storeName || store.name || 'MEDICAL STORE';
  const displayTagline = customFields?.tagline ?? store.tagline;
  const displayPerson = customFields?.personName || ownerName;
  const displayTitle = customFields?.jobTitle || 'Proprietor';
  const displayPhone = customFields?.phone || store.phone;
  const displayEmail = customFields?.email || '';
  const displayWebsite = customFields?.website || '';
  const displayAddress = customFields?.address || store.address;
  const displayLicense = customFields?.license ?? store.license;
  const displayNtn = customFields?.ntn ?? store.ntn;

  const lines: PrintLine[] = [
    { text: '================================', align: 'center', size: 13 },
    { text: displayStoreName.toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(displayTagline ? [{ text: displayTagline, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    ...(displayPerson
      ? [{ left: `${displayTitle}:`, right: displayPerson, bold: true, size: 14 }]
      : []),
    ...(displayPhone
      ? [{ left: 'Phone / WhatsApp:', right: displayPhone, bold: true, size: 14 }]
      : []),
    ...(displayEmail ? [{ left: 'Email:', right: displayEmail, size: 13 }] : []),
    ...(displayWebsite ? [{ left: 'Website:', right: displayWebsite, size: 13 }] : []),
    ...(displayAddress
      ? [{ text: `Address: ${displayAddress}`, align: 'center' as const, size: 13 }]
      : []),
    ...(displayLicense && getBusinessProfile(store).showLicenseField
      ? [{ left: `${getBusinessProfile(store).labels.licenseField}:`, right: displayLicense, size: 13 }]
      : []),
    ...(displayNtn ? [{ left: 'NTN:', right: displayNtn, size: 13 }] : []),
    { hr: true },
    { text: `Digital Khata & ${getBusinessProfile(store).shortLabel} Receipts`, align: 'center', bold: true, size: 13 },
    { text: 'Thank you for your business!', align: 'center', size: 13 },
    { text: '================================', align: 'center', size: 13 },
  ];

  return {
    type: 'business_card',
    title: `Business Card • ${displayStoreName}`,
    filenameBase: `Business_Card_${displayStoreName}`,
    lines,
  };
}

export function buildShiftZReportPrintDoc(
  shift: ShiftInfo,
  stats: ShiftStats,
  store: StoreSettings,
  hideProfit: boolean,
  currency: CurrencyCode
): ActivePrintDocument {
  const shiftProfile = getBusinessProfile(store);
  const lines: PrintLine[] = [
    { text: (store.name || shiftProfile.defaultStoreName).toUpperCase(), bold: true, align: 'center', size: 22 },
    { text: 'SHIFT Z-REPORT', bold: true, align: 'center', size: 16 },
    { hr: true },
    { text: `${shiftProfile.labels.staffFallback}: ${shift.pharmacist}`, bold: true, size: 15 },
    { left: `Shift: ${shift.shiftName}`, right: `Invoices: ${stats.count}`, size: 15 },
    { hr: true },
    { left: 'Opening Float:', right: formatMoney(stats.openingFloat, currency), size: 15 },
    { left: 'Cash Sales + Khata:', right: formatMoney(stats.cashIn, currency), size: 15 },
    { left: 'Card / Wallet:', right: formatMoney(stats.digitalIn, currency), size: 15 },
    { hr: true },
    { left: 'EXPECTED DRAWER:', right: formatMoney(stats.expectedDrawer, currency), bold: true, size: 18 },
    { hr: true },
    { left: 'Total Sales:', right: formatMoney(stats.totalSales, currency), size: 15 },
    ...(!hideProfit
      ? [
          { left: 'Total Cost:', right: formatMoney(stats.totalCost, currency), size: 15 },
          { left: 'Net Bachat:', right: formatMoney(stats.totalProfit, currency), bold: true, size: 16 },
        ]
      : []),
  ];

  return {
    type: 'shift',
    title: `Shift Z-Report • ${shift.shiftName}`,
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_ZReport_${sanitizeDriveFilenamePart(shift.shiftName)}`,
    lines,
  };
}

interface WrappedEntry {
  hr?: boolean;
  doubleHr?: boolean;
  text?: string;
  left?: string;
  right?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  size: number;
  h: number;
}

export interface PdfAssetOptions {
  qrImage?: HTMLImageElement | null;
  logoImage?: HTMLImageElement | null;
}

interface PaperSpec {
  pdfW: number;
  pdfH: number;
  fixedHeight: boolean;
  logicalW: number;
  padX: number;
  fontScale: number;
  hdScale: number;
}

export function getPaperSpec(theme: InvoicePrintTheme = 'thermal_80mm'): PaperSpec {
  switch (theme) {
    case 'thermal_58mm':
      return {
        pdfW: 164.41,
        pdfH: 1700,
        fixedHeight: false,
        logicalW: 418,
        padX: 16,
        fontScale: 0.78,
        hdScale: 2.5,
      };
    case 'a4_gst':
      return {
        pdfW: 595.28,
        pdfH: 841.89,
        fixedHeight: true,
        logicalW: 960,
        padX: 50,
        fontScale: 1.12,
        hdScale: 2,
      };
    case 'a4_landscape':
      return {
        pdfW: 841.89,
        pdfH: 595.28,
        fixedHeight: true,
        logicalW: 1360,
        padX: 56,
        fontScale: 1.08,
        hdScale: 1.8,
      };
    case 'a5_compact':
      return {
        pdfW: 419.53,
        pdfH: 595.28,
        fixedHeight: true,
        logicalW: 720,
        padX: 34,
        fontScale: 0.96,
        hdScale: 2.2,
      };
    case 'letter_standard':
      return {
        pdfW: 612,
        pdfH: 792,
        fixedHeight: true,
        logicalW: 980,
        padX: 50,
        fontScale: 1.12,
        hdScale: 2,
      };
    case 'thermal_80mm':
    default:
      return {
        pdfW: 226.77,
        pdfH: 1700,
        fixedHeight: false,
        logicalW: LOGICAL_THERMAL_WIDTH,
        padX: 24,
        fontScale: 0.98,
        hdScale: FULL_HD_CANVAS_SCALE,
      };
  }
}

function packCanvasesToPdfData(
  pageArtifacts: Array<{
    canvas: HTMLCanvasElement;
    width: number;
    height: number;
    jpegBytes: Uint8Array;
    jpegBase64: string;
    pdfW: number;
    pdfH: number;
  }>,
  hdCanvasW: number,
  filenameBase: string
): GeneratedPdfData {
  let combinedJpegBytes = pageArtifacts[0].jpegBytes;
  let combinedJpegBase64 = pageArtifacts[0].jpegBase64;
  let combinedJpgWidth = pageArtifacts[0].width;
  let combinedJpgHeight = pageArtifacts[0].height;
  if (pageArtifacts.length > 1) {
    const MAX_STITCH_H = 16000;
    const rawStitchH = pageArtifacts.reduce((acc, p) => acc + p.height, 0);
    const fitRatio = rawStitchH > MAX_STITCH_H ? MAX_STITCH_H / rawStitchH : 1;
    const stitchW = Math.max(1080, Math.round(hdCanvasW * fitRatio));
    const stitchH = Math.min(MAX_STITCH_H, Math.round(rawStitchH * fitRatio));
    const stitchCanvas = document.createElement('canvas');
    stitchCanvas.width = stitchW;
    stitchCanvas.height = stitchH;
    const sCtx = stitchCanvas.getContext('2d');
    if (sCtx) {
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, stitchW, stitchH);
      let drawY = 0;
      for (const art of pageArtifacts) {
        if (drawY >= stitchH) break;
        const drawH = art.height * fitRatio;
        sCtx.drawImage(art.canvas, 0, drawY, stitchW, drawH);
        drawY += drawH;
      }
      const stitchUrl = stitchCanvas.toDataURL('image/jpeg', 0.96);
      combinedJpegBase64 = stitchUrl.split(',')[1];
      const bin = atob(combinedJpegBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      combinedJpegBytes = bytes;
      combinedJpgWidth = stitchW;
      combinedJpgHeight = stitchH;
    }
  }

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n');
  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjIds = pageArtifacts.map((_, idx) => 3 + idx * 3);
  offsets.push(byteLen);
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`
  );

  pageArtifacts.forEach((art, idx) => {
    const pageId = 3 + idx * 3;
    const imgId = pageId + 1;
    const contentId = pageId + 2;

    offsets.push(byteLen);
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${art.pdfW} ${art.pdfH}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    offsets.push(byteLen);
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${art.width} /Height ${art.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${art.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(art.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const contentStream = `q\n${art.pdfW} 0 0 ${art.pdfH} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets.push(byteLen);
    pushStr(`${contentId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
  });

  const xrefStart = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const pdfBytes = new Uint8Array(byteLen);
  let pos = 0;
  for (const c of chunks) {
    pdfBytes.set(c, pos);
    pos += c.length;
  }

  let binOut = '';
  for (let i = 0; i < pdfBytes.length; i++) {
    binOut += String.fromCharCode(pdfBytes[i]);
  }
  const pdfBase64 = btoa(binOut);

  return {
    pdfBytes,
    pdfBase64,
    jpegBytes: combinedJpegBytes,
    jpegBase64: combinedJpegBase64,
    width: combinedJpgWidth,
    height: combinedJpgHeight,
    filenameBase,
    filename: `${filenameBase}.pdf`,
    jpgFilename: `${filenameBase}.jpg`,
  };
}

function fmtStatementAmount(val: number): string {
  const clean = round2(Math.abs(Number(val) || 0));
  return `Rs. ${clean.toLocaleString('en-US', {
    minimumFractionDigits: clean % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function generateBoxedKhataStatementPdf(
  payload: KhataStatementPrintPayload,
  spec: PaperSpec,
  filenameBase: string
): GeneratedPdfData {
  const logicalW = spec.logicalW;
  const pageLogicalH = Math.round(logicalW * (spec.pdfH / spec.pdfW));
  const margin = Math.round(Math.max(16, Math.min(24, logicalW * 0.022)));
  const cardX = margin;
  const cardY = margin;
  const cardW = logicalW - margin * 2;
  const cardH = pageLogicalH - margin * 2;
  const innerPad = Math.round(Math.max(20, spec.padX * 0.72));
  const innerLeft = cardX + innerPad;
  const innerRight = cardX + cardW - innerPad;
  const innerW = innerRight - innerLeft;

  const cols = computeKhataStatementColumns(innerLeft, innerRight, logicalW);
  const s = cols.scale;
  const fontPx = (base: number) => Math.max(9.5, Math.round(base * s * 10) / 10);

  const hdScale = spec.hdScale;
  const hdCanvasW = Math.round(logicalW * hdScale);

  // Offscreen measurement canvas for pixel-accurate wrapping and pagination
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  const measureWithFont = (font: string) => {
    mCtx.font = font;
    return (txt: string) => mCtx.measureText(txt).width;
  };

  // Pre-compute responsive header & summary layouts so heights never collide
  const titleBoxW = Math.round(Math.min(300, Math.max(188, innerW * 0.34)));
  const titleBoxH = Math.round(36 * s);
  const titleBoxX = innerRight - titleBoxW;
  const leftHeaderMaxW = Math.max(180, titleBoxX - innerLeft - Math.round(16 * s));

  const storeNameFont = `800 ${fontPx(28)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const storeSubFont = `600 ${fontPx(14)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const storeContactFont = `500 ${fontPx(13.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;

  const storeNameLines = wrapTextToWidth(payload.storeName, leftHeaderMaxW, measureWithFont(storeNameFont), {
    maxLines: 2,
  });
  const storeSubLines = payload.storeSubtitle
    ? wrapTextToWidth(payload.storeSubtitle, leftHeaderMaxW, measureWithFont(storeSubFont), { maxLines: 2 })
    : [];
  const webPhoneRaw = [
    payload.storeWeb ? `Web: ${payload.storeWeb}` : '',
    payload.storePhone ? `Cell/WhatsApp: ${payload.storePhone}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const webPhoneLines = webPhoneRaw
    ? wrapTextToWidth(webPhoneRaw, leftHeaderMaxW, measureWithFont(storeContactFont), { maxLines: 2 })
    : [];

  const storeNameLineH = Math.round(fontPx(28) + 5);
  const storeSubLineH = Math.round(fontPx(14) + 5);
  const storeContactLineH = Math.round(fontPx(13.5) + 5);
  const leftHeaderContentH =
    storeNameLines.length * storeNameLineH +
    (storeSubLines.length > 0 ? 4 + storeSubLines.length * storeSubLineH : 0) +
    (webPhoneLines.length > 0 ? 4 + webPhoneLines.length * storeContactLineH : 0);
  const rightHeaderContentH = titleBoxH + Math.round(10 * s) + Math.round(fontPx(14) + 4);
  const headerBandH = Math.max(leftHeaderContentH, rightHeaderContentH) + Math.round(16 * s);

  // Summary band (Party left + Totals right)
  const rightTotalsW = Math.round(Math.min(340, Math.max(210, innerW * 0.43)));
  const rightMidX = innerRight - rightTotalsW;
  const partyLeftMaxW = Math.max(160, rightMidX - innerLeft - Math.round(16 * s));

  const partyNameFont = `800 ${fontPx(18)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const partyMetaFont = `500 ${fontPx(14)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const partyAddrFont = `500 ${fontPx(13)}px "Plus Jakarta Sans", system-ui, sans-serif`;

  const partyNameLines = wrapTextToWidth(payload.partyName, partyLeftMaxW, measureWithFont(partyNameFont), {
    maxLines: 2,
  });
  const partyAttnLines = payload.partyAttnLine
    ? wrapTextToWidth(payload.partyAttnLine, partyLeftMaxW, measureWithFont(partyMetaFont), { maxLines: 2 })
    : [];
  const partyAddrLines = payload.partyAddress
    ? wrapTextToWidth(payload.partyAddress, partyLeftMaxW, measureWithFont(partyAddrFont), { maxLines: 2 })
    : [];

  const partySectionTitleH = Math.round(fontPx(11.5) + 6);
  const partyNameLineH = Math.round(fontPx(18) + 4);
  const partyMetaLineH = Math.round(fontPx(14) + 4);
  const partyAddrLineH = Math.round(fontPx(13) + 4);
  const leftPartyH =
    partySectionTitleH +
    partyNameLines.length * partyNameLineH +
    partyAttnLines.length * partyMetaLineH +
    partyAddrLines.length * partyAddrLineH;
  const rightTotalsH = Math.round(fontPx(14) * 2 + 22 * s + fontPx(18) + 12);
  const summaryBandH = Math.max(leftPartyH, rightTotalsH) + Math.round(16 * s);

  const tableHeaderH = Math.round(38 * s);
  const footerBandH = Math.round(80 * s);
  const topCardPad = Math.round(20 * s);

  const partFont = `700 ${fontPx(14.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const subItemFont = `500 ${fontPx(13)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const subtitleFont = `500 ${fontPx(12.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const partLineH = Math.round(fontPx(14.5) + 5);
  const subLineH = Math.round(fontPx(13) + 5);
  const subIndent = Math.round(16 * s);
  const subMaxW = Math.max(100, cols.partMaxW - subIndent);

  interface PreparedKhataRow {
    row: KhataStatementPrintRow;
    partLines: string[];
    subItemLineGroups: string[][];
    subtitleLines: string[];
    rowH: number;
  }

  let rowPadScale = 1;
  const buildPreparedRows = (padScale: number) => {
    const rPartLineH = Math.max(Math.round(fontPx(14.5) + 2), Math.round(partLineH * padScale));
    const rSubLineH = Math.max(Math.round(fontPx(13) + 2), Math.round(subLineH * padScale));
    const rTopPad = Math.max(4, Math.round(11 * s * padScale));
    const rBotPad = Math.max(4, Math.round(10 * s * padScale));
    const rGapExtra = Math.max(2, Math.round(4 * s * padScale));
    return {
      rPartLineH,
      rSubLineH,
      rTopPad,
      rBotPad,
      rows: payload.rows.map((row) => {
        const partLines = wrapTextToWidth(row.particulars, cols.partMaxW, measureWithFont(partFont), {
          maxLines: 3,
        });
        const safePartLines = partLines.length > 0 ? partLines : [row.particulars || '—'];
        const subItemLineGroups: string[][] = [];
        let subTotalLines = 0;
        const mSub = measureWithFont(subItemFont);
        if (row.subItems && row.subItems.length > 0) {
          for (const sub of row.subItems) {
            const lineTxt = `• ${sub.name}: ${sub.qty} × ${fmtStatementAmount(sub.rate)} = ${fmtStatementAmount(sub.lineTotal)}`;
            const wrapped = wrapTextToWidth(lineTxt, subMaxW, mSub, { maxLines: 2 });
            const grp = wrapped.length > 0 ? wrapped : [lineTxt];
            subItemLineGroups.push(grp);
            subTotalLines += grp.length;
          }
        }
        const adjDetailTexts: string[] = [];
        if ((row.discountAmount || 0) > 0.009) {
          adjDetailTexts.push(`• Discount: -${fmtStatementAmount(row.discountAmount!)}`);
        }
        if ((row.gstAmount || 0) > 0.009) {
          adjDetailTexts.push(`• GST${row.gstRate ? ` (${row.gstRate}%)` : ''}: +${fmtStatementAmount(row.gstAmount!)}`);
        }
        if ((row.extraCharges || 0) > 0.009) {
          adjDetailTexts.push(`• Charges / Delivery: +${fmtStatementAmount(row.extraCharges!)}`);
        }
        if (Math.abs(row.roundOff || 0) > 0.009) {
          const sign = (row.roundOff || 0) > 0 ? '+' : '-';
          adjDetailTexts.push(`• Round-off: ${sign}${fmtStatementAmount(Math.abs(row.roundOff!))}`);
        }
        for (const adjTxt of adjDetailTexts) {
          const wrapped = wrapTextToWidth(adjTxt, subMaxW, mSub, { maxLines: 2 });
          const grp = wrapped.length > 0 ? wrapped : [adjTxt];
          subItemLineGroups.push(grp);
          subTotalLines += grp.length;
        }
        const subtitleLines =
          subItemLineGroups.length === 0 && row.subtitle
            ? wrapTextToWidth(row.subtitle, Math.max(100, cols.partMaxW - Math.round(10 * s)), measureWithFont(subtitleFont), {
                maxLines: 2,
              })
            : [];

        const mainH = Math.max(rPartLineH, safePartLines.length * rPartLineH);
        const extraH =
          subTotalLines > 0
            ? rGapExtra + subTotalLines * rSubLineH
            : subtitleLines.length > 0
            ? Math.max(2, Math.round(3 * s * padScale)) + subtitleLines.length * rSubLineH
            : 0;

        return {
          row,
          partLines: safePartLines,
          subItemLineGroups,
          subtitleLines,
          rowH: rTopPad + mainH + extraH + rBotPad,
        };
      }),
    };
  };

  // Paginate statement rows cleanly within card boundaries
  const firstPageHeaderTotal = topCardPad + headerBandH + Math.round(14 * s) + summaryBandH + Math.round(12 * s) + tableHeaderH;
  const nextPageHeaderTotal = topCardPad + Math.round(36 * s) + tableHeaderH;
  const maxBodyPerFirstPage = Math.max(140, cardH - firstPageHeaderTotal - footerBandH - 12);
  const maxBodyPerNextPage = Math.max(200, cardH - nextPageHeaderTotal - footerBandH - 12);

  let built = buildPreparedRows(1);
  const totalUncompactedH = built.rows.reduce((sum, pr) => sum + pr.rowH, 0);
  if (totalUncompactedH > maxBodyPerFirstPage) {
    const fitScale = computeSinglePageFitScale(totalUncompactedH, maxBodyPerFirstPage, {
      minScale: 0.62,
      maxExpandRatio: 1.48,
    });
    if (fitScale !== null && fitScale < 1) {
      rowPadScale = fitScale;
      built = buildPreparedRows(rowPadScale);
    }
  }

  const preparedRows: PreparedKhataRow[] = built.rows;
  const effPartLineH = built.rPartLineH;
  const effSubLineH = built.rSubLineH;
  const effTopPad = built.rTopPad;
  const effBotPad = built.rBotPad;

  const pageBuckets: PreparedKhataRow[][] = [];
  let bucket: PreparedKhataRow[] = [];
  let usedH = 0;

  for (const pr of preparedRows) {
    const limit = pageBuckets.length === 0 ? maxBodyPerFirstPage : maxBodyPerNextPage;
    if (bucket.length > 0 && usedH + pr.rowH > limit) {
      pageBuckets.push(bucket);
      bucket = [pr];
      usedH = pr.rowH;
    } else {
      bucket.push(pr);
      usedH += pr.rowH;
    }
  }
  if (bucket.length > 0 || pageBuckets.length === 0) {
    pageBuckets.push(bucket);
  }

  const pageArtifacts = pageBuckets.map((pageRows, pageIdx) => {
    const isFirstPage = pageIdx === 0;
    const isLastPage = pageIdx === pageBuckets.length - 1;

    const canvas = document.createElement('canvas');
    canvas.width = hdCanvasW;
    canvas.height = Math.round(pageLogicalH * hdScale);
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(hdScale, hdScale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Page white background + outer rectangular black card frame
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, logicalW, pageLogicalH);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';

    let y = cardY + topCardPad;

    if (isFirstPage) {
      // Store header left (strictly constrained inside leftHeaderMaxW)
      let ly = y;
      ctx.textAlign = 'left';
      ctx.font = storeNameFont;
      for (const ln of storeNameLines) {
        ctx.fillText(ln, innerLeft, ly, leftHeaderMaxW);
        ly += storeNameLineH;
      }
      if (storeSubLines.length > 0) {
        ly += 4;
        ctx.font = storeSubFont;
        ctx.fillStyle = '#1e293b';
        for (const ln of storeSubLines) {
          ctx.fillText(ln, innerLeft, ly, leftHeaderMaxW);
          ly += storeSubLineH;
        }
      }
      if (webPhoneLines.length > 0) {
        ly += 4;
        ctx.font = storeContactFont;
        ctx.fillStyle = '#334155';
        for (const ln of webPhoneLines) {
          ctx.fillText(ln, innerLeft, ly, leftHeaderMaxW);
          ly += storeContactLineH;
        }
      }

      // Boxed title on right
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(titleBoxX, y, titleBoxW, titleBoxH);
      ctx.font = `800 ${fontPx(15.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(payload.statementTitle, titleBoxX + titleBoxW / 2, y + titleBoxH / 2, titleBoxW - 14);
      ctx.textBaseline = 'top';

      ctx.font = `600 ${fontPx(14)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(`Date: ${payload.dateStr}`, innerRight, y + titleBoxH + Math.round(10 * s), titleBoxW);

      y += headerBandH;

      // Thick horizontal rule below header
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(innerLeft, y);
      ctx.lineTo(innerRight, y);
      ctx.stroke();

      y += Math.round(14 * s);

      // Summary band: Party details left + totals right
      let py = y;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = `800 ${fontPx(11.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(payload.partySectionTitle, innerLeft, py, partyLeftMaxW);
      py += partySectionTitleH;

      ctx.fillStyle = '#0f172a';
      ctx.font = partyNameFont;
      for (const ln of partyNameLines) {
        ctx.fillText(ln, innerLeft, py, partyLeftMaxW);
        py += partyNameLineH;
      }
      ctx.fillStyle = '#1e293b';
      ctx.font = partyMetaFont;
      for (const ln of partyAttnLines) {
        ctx.fillText(ln, innerLeft, py, partyLeftMaxW);
        py += partyMetaLineH;
      }
      ctx.fillStyle = '#334155';
      ctx.font = partyAddrFont;
      for (const ln of partyAddrLines) {
        ctx.fillText(ln, innerLeft, py, partyLeftMaxW);
        py += partyAddrLineH;
      }

      // Totals right (strictly constrained inside rightTotalsW)
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'right';
      const totFontPx = fontPx(14);
      ctx.font = `600 ${totFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(`Total Billed: ${fmtStatementAmount(payload.totalBilled)}`, innerRight, y, rightTotalsW);
      ctx.fillText(
        `Total Vasooli: ${fmtStatementAmount(payload.totalVasooli)}`,
        innerRight,
        y + Math.round(totFontPx + 8),
        rightTotalsW
      );

      const ruleTotY = y + Math.round(totFontPx * 2 + 16);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(rightMidX, ruleTotY);
      ctx.lineTo(innerRight, ruleTotY);
      ctx.stroke();

      ctx.font = `800 ${fontPx(18)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(
        `${payload.netLabel}: ${fmtStatementAmount(payload.netPending)}`,
        innerRight,
        ruleTotY + Math.round(9 * s),
        rightTotalsW
      );

      y += summaryBandH;

      // Rule above table
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(innerLeft, y);
      ctx.lineTo(innerRight, y);
      ctx.stroke();
      y += Math.round(12 * s);
    } else {
      const pageLabel = `Page ${pageIdx + 1} of ${pageBuckets.length}`;
      ctx.textAlign = 'right';
      ctx.font = `600 ${fontPx(13.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const pageLabelW = ctx.measureText(pageLabel).width;
      ctx.fillText(pageLabel, innerRight, y + 2);
      ctx.textAlign = 'left';
      ctx.font = `800 ${fontPx(16.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(
        fitTextEllipsis(`${payload.storeName} — ${payload.partyName}`, innerW - pageLabelW - 18, (t) => ctx.measureText(t).width),
        innerLeft,
        y
      );
      y += Math.round(36 * s);
    }

    // Table header bar with clean subtle tint for column alignment clarity
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(innerLeft, y, innerW, tableHeaderH);

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${fontPx(12.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    const thMidY = y + tableHeaderH / 2;
    ctx.textAlign = 'left';
    ctx.fillText('DATE', cols.colDateX, thMidY, cols.dateMaxW);
    ctx.fillText('PARTICULARS', cols.colPartX, thMidY, cols.partMaxW);
    ctx.textAlign = 'right';
    ctx.fillText('BILL (+)', cols.colBillX, thMidY, cols.billMaxW);
    ctx.fillText('PAID (-)', cols.colPaidX, thMidY, cols.paidMaxW);
    ctx.fillText('BALANCE', cols.colBalX, thMidY, cols.balMaxW);
    ctx.textBaseline = 'top';

    y += tableHeaderH;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(innerLeft, y);
    ctx.lineTo(innerRight, y);
    ctx.stroke();

    // Rows
    if (pageRows.length === 0) {
      ctx.textAlign = 'center';
      ctx.font = `500 ${fontPx(14.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = '#64748b';
      ctx.fillText('No transactions recorded yet.', innerLeft + innerW / 2, y + Math.round(28 * s));
      ctx.fillStyle = '#0f172a';
    } else {
      const topPad = effTopPad;
      const botPad = effBotPad;
      for (const pr of pageRows) {
        const r = pr.row;
        const rowStartY = y + topPad;

        ctx.fillStyle = '#0f172a';
        ctx.font = `500 ${fontPx(13.5)}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'left';
        ctx.fillText(r.date, cols.colDateX, rowStartY, cols.dateMaxW);

        ctx.font = partFont;
        let partY = rowStartY;
        for (const pLine of pr.partLines) {
          ctx.fillText(pLine, cols.colPartX, partY, cols.partMaxW);
          partY += effPartLineH;
        }

        ctx.textAlign = 'right';
        ctx.font = `500 ${fontPx(14)}px "IBM Plex Mono", monospace`;
        ctx.fillText(r.billPlus > 0.009 ? fmtStatementAmount(r.billPlus) : '—', cols.colBillX, rowStartY, cols.billMaxW);
        ctx.fillText(r.paidMinus > 0.009 ? fmtStatementAmount(r.paidMinus) : '—', cols.colPaidX, rowStartY, cols.paidMaxW);

        ctx.font = `800 ${fontPx(14)}px "IBM Plex Mono", monospace`;
        const balStr =
          r.balance < -0.009
            ? `${fmtStatementAmount(r.balance)} (Give)`
            : fmtStatementAmount(r.balance);
        ctx.fillText(balStr, cols.colBalX, rowStartY, cols.balMaxW);

        let subY = partY;
        if (pr.subItemLineGroups.length > 0) {
          subY += Math.max(2, Math.round(4 * s * rowPadScale));
          for (const grp of pr.subItemLineGroups) {
            const grpStartY = subY;
            const grpEndY = subY + grp.length * effSubLineH - Math.max(2, Math.round(4 * s * rowPadScale));
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cols.colPartX + Math.round(6 * s), grpStartY);
            ctx.lineTo(cols.colPartX + Math.round(6 * s), grpEndY);
            ctx.stroke();

            ctx.textAlign = 'left';
            ctx.fillStyle = '#1e293b';
            ctx.font = subItemFont;
            for (const subLine of grp) {
              ctx.fillText(subLine, cols.colPartX + subIndent, subY, subMaxW);
              subY += effSubLineH;
            }
          }
        } else if (pr.subtitleLines.length > 0) {
          subY += Math.max(2, Math.round(3 * s * rowPadScale));
          ctx.textAlign = 'left';
          ctx.fillStyle = '#475569';
          ctx.font = subtitleFont;
          for (const sLine of pr.subtitleLines) {
            ctx.fillText(sLine, cols.colPartX + Math.round(10 * s), subY, cols.partMaxW - Math.round(10 * s));
            subY += effSubLineH;
          }
        }

        y = subY + botPad;
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(innerLeft, y);
        ctx.lineTo(innerRight, y);
        ctx.stroke();
      }
    }

    // Bottom footer pinned cleanly inside card
    const footerTopY = cardY + cardH - footerBandH;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerLeft, footerTopY);
    ctx.lineTo(innerRight, footerTopY);
    ctx.stroke();

    const sigLineW = Math.round(Math.min(220, Math.max(140, innerW * 0.25)));
    const sigX = innerRight - sigLineW;
    const footerLeftMaxW = Math.max(150, sigX - innerLeft - Math.round(18 * s));

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.font = `700 ${fontPx(13.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(
      fitTextEllipsis(payload.footerThankYou, footerLeftMaxW, (t) => ctx.measureText(t).width),
      innerLeft,
      footerTopY + Math.round(16 * s)
    );
    ctx.fillStyle = '#334155';
    ctx.font = `500 ${fontPx(12.5)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(
      fitTextEllipsis(payload.footerGeneratedNote, footerLeftMaxW, (t) => ctx.measureText(t).width),
      innerLeft,
      footerTopY + Math.round(38 * s)
    );

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sigX, footerTopY + Math.round(32 * s));
    ctx.lineTo(innerRight, footerTopY + Math.round(32 * s));
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.font = `700 ${fontPx(13)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(
      fitTextEllipsis(payload.signatureLabel, sigLineW - 8, (t) => ctx.measureText(t).width),
      sigX + sigLineW / 2,
      footerTopY + Math.round(39 * s)
    );
    if (!isLastPage) {
      ctx.textAlign = 'right';
      ctx.font = `500 ${fontPx(11)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(`Continued on Page ${pageIdx + 2}...`, innerRight, footerTopY + Math.round(58 * s));
    }

    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
    const jpegBase64 = jpegDataUrl.split(',')[1];
    const jpegBin = atob(jpegBase64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      jpegBytes,
      jpegBase64,
      pdfW: spec.pdfW,
      pdfH: spec.pdfH,
    };
  });

  return packCanvasesToPdfData(pageArtifacts, hdCanvasW, filenameBase);
}

function drawPadCheckbox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  checked: boolean
) {
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x, y, size, size);
  if (checked) {
    ctx.beginPath();
    ctx.moveTo(x + size * 0.2, y + size * 0.54);
    ctx.lineTo(x + size * 0.44, y + size * 0.78);
    ctx.lineTo(x + size * 0.82, y + size * 0.24);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function generateDistributorReceiptPadPdf(
  payload: DistributorBillPrintPayload,
  spec: PaperSpec,
  filenameBase: string,
  assets?: PdfAssetOptions,
  qrMeta?: { qrValue?: string; qrLabel?: string }
): GeneratedPdfData {
  const logicalW = spec.logicalW;
  const pageLogicalH = Math.round(logicalW * (spec.pdfH / spec.pdfW));
  const margin = Math.round(Math.max(16, spec.padX * 0.45));
  const frameX = margin;
  const frameY = margin;
  const frameW = logicalW - margin * 2;
  const innerPad = Math.round(Math.max(10, Math.min(14, logicalW * 0.015)));
  const contentL = frameX + innerPad;
  const contentR = frameX + frameW - innerPad;
  const contentW = contentR - contentL;

  const isLandscape = spec.pdfW > spec.pdfH;
  const cols = computeDistributorTableColumns(contentL, contentR, logicalW);
  const s = cols.scale;
  const hdScale = spec.hdScale;
  const hdCanvasW = Math.round(logicalW * hdScale);

  const baseRowH = Math.round((isLandscape ? 25 : 27) * s);
  const headerTopH = Math.round((isLandscape ? 88 : 104) * s);
  const metaBoxH = Math.round((isLandscape ? 86 : 98) * s);
  const midBandH = Math.round((isLandscape ? 78 : 88) * s);
  const soldByH = Math.round(34 * s);
  const tableHeaderH = Math.round(26 * s);
  const totalRowH = Math.round(28 * s);
  const hasQr = Boolean(assets?.qrImage || qrMeta?.qrValue?.trim());
  const footerBandH =
    hasQr || payload.paymentLogLines.length > 0
      ? Math.round((isLandscape ? 112 : 126) * s)
      : Math.round(78 * s);

  const allTableEntries: Array<
    | { kind: 'item'; item: DistributorBillPrintItem }
    | { kind: 'adj'; label: string; amountFormatted: string }
    | { kind: 'blank' }
  > = [
    ...payload.items.map((item) => ({ kind: 'item' as const, item })),
    ...payload.adjustmentLines.map((adj) => ({ kind: 'adj' as const, ...adj })),
  ];

  const firstPageBodyAvail =
    pageLogicalH -
    margin * 2 -
    innerPad * 2 -
    headerTopH -
    metaBoxH -
    midBandH -
    soldByH -
    tableHeaderH -
    totalRowH -
    footerBandH -
    34;
  const nextPageBodyAvail =
    pageLogicalH - margin * 2 - innerPad * 2 - 48 - tableHeaderH - totalRowH - footerBandH - 22;

  const baseRowsPerFirstPage = Math.max(4, Math.floor(firstPageBodyAvail / baseRowH));
  const minCompactRowH = Math.round((isLandscape ? 16 : 17) * s);
  const maxSinglePageRows = Math.max(
    baseRowsPerFirstPage,
    Math.floor(firstPageBodyAvail / minCompactRowH)
  );

  let rowH = baseRowH;
  const pageBuckets: typeof allTableEntries[] = [];
  if (allTableEntries.length <= baseRowsPerFirstPage) {
    const padded = [...allTableEntries];
    while (padded.length < baseRowsPerFirstPage) {
      padded.push({ kind: 'blank' });
    }
    pageBuckets.push(padded);
  } else if (allTableEntries.length <= maxSinglePageRows) {
    rowH = Math.max(minCompactRowH, Math.floor(firstPageBodyAvail / allTableEntries.length));
    pageBuckets.push([...allTableEntries]);
  } else {
    const rowsPerNextPage = Math.max(7, Math.floor(nextPageBodyAvail / baseRowH));
    pageBuckets.push(allTableEntries.slice(0, baseRowsPerFirstPage));
    let cursor = baseRowsPerFirstPage;
    while (cursor < allTableEntries.length) {
      const slice = allTableEntries.slice(cursor, cursor + rowsPerNextPage);
      cursor += rowsPerNextPage;
      if (cursor >= allTableEntries.length) {
        while (slice.length < rowsPerNextPage) slice.push({ kind: 'blank' });
      }
      pageBuckets.push(slice);
    }
  }

  const pageArtifacts = pageBuckets.map((pageRows, pageIdx) => {
    const isFirstPage = pageIdx === 0;
    const isLastPage = pageIdx === pageBuckets.length - 1;
    const canvas = document.createElement('canvas');
    canvas.width = hdCanvasW;
    canvas.height = Math.round(pageLogicalH * hdScale);
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(hdScale, hdScale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, logicalW, pageLogicalH);
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';

    let y = frameY + innerPad;

    if (isFirstPage) {
      // 1. TOP HEADER: Circular logo left, centered store info (non-overlapping), red invoice No. right
      const logoR = Math.round((isLandscape ? 34 : 38) * s);
      const logoCx = contentL + logoR + 4;
      const logoCy = y + logoR + 2;

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR - 5, 0, Math.PI * 2);
      ctx.stroke();

      if (assets?.logoImage && (assets.logoImage.naturalWidth || assets.logoImage.width) > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(logoCx, logoCy, logoR - 7, 0, Math.PI * 2);
        ctx.clip();
        const iw = assets.logoImage.naturalWidth || assets.logoImage.width;
        const ih = assets.logoImage.naturalHeight || assets.logoImage.height;
        const box = (logoR - 7) * 2;
        const sc = Math.min(box / iw, box / ih);
        const dw = iw * sc;
        const dh = ih * sc;
        ctx.drawImage(assets.logoImage, logoCx - dw / 2, logoCy - dh / 2, dw, dh);
        ctx.restore();
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `800 ${Math.round(17 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText(payload.storeInitials, logoCx, logoCy - Math.round(5 * s));
        ctx.font = `700 ${Math.round(8.5 * s)}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText('LOGO', logoCx, logoCy + Math.round(11 * s));
        ctx.textBaseline = 'top';
      }

      // Measure right red Invoice No. first so center store text never collides with it or the logo
      const noLabel = 'No.';
      const invTxt = payload.invoiceNo;
      const invFontSz = Math.max(11, Math.round(14 * s));
      ctx.font = `800 ${invFontSz}px "IBM Plex Mono", monospace`;
      const invW = Math.min(Math.round(contentW * 0.24), ctx.measureText(invTxt).width);
      ctx.font = `800 ${invFontSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const noLabelW = ctx.measureText(noLabel).width;
      const rightInvBlockW = invW + noLabelW + 10;

      const centerLeftBound = logoCx + logoR + 12;
      const centerRightBound = contentR - rightInvBlockW - 10;
      const centerMaxW = Math.max(140, centerRightBound - centerLeftBound);
      const centerX = centerLeftBound + centerMaxW / 2;

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${Math.max(14, Math.round(18 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(
        fitTextEllipsis(payload.storeName, centerMaxW, (t) => ctx.measureText(t).width),
        centerX,
        y + 2,
        centerMaxW
      );

      const subSz = Math.max(9.5, Math.round(11 * s));
      ctx.font = `600 ${subSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(
        fitTextEllipsis(payload.storeAddressLine1, centerMaxW, (t) => ctx.measureText(t).width),
        centerX,
        y + Math.round(24 * s),
        centerMaxW
      );
      if (payload.storeAddressLine2) {
        ctx.fillText(
          fitTextEllipsis(payload.storeAddressLine2, centerMaxW, (t) => ctx.measureText(t).width),
          centerX,
          y + Math.round(38 * s),
          centerMaxW
        );
      }
      if (payload.storePhone) {
        ctx.font = `600 ${subSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(
          fitTextEllipsis(payload.storePhone, centerMaxW, (t) => ctx.measureText(t).width),
          centerX,
          y + Math.round((payload.storeAddressLine2 ? 52 : 40) * s),
          centerMaxW
        );
      }
      ctx.font = `800 ${Math.max(9, Math.round(10 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = '#334155';
      ctx.fillText(
        fitTextEllipsis(payload.invoiceHeading, centerMaxW, (t) => ctx.measureText(t).width),
        centerX,
        y + Math.round((payload.storeAddressLine2 ? 68 : 56) * s),
        centerMaxW
      );

      // Draw right red Invoice No.
      ctx.textAlign = 'right';
      ctx.font = `800 ${invFontSz}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = '#dc2626';
      ctx.fillText(invTxt, contentR, y + headerTopH - Math.round(26 * s), invW);
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${invFontSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(noLabel, contentR - invW - 5, y + headerTopH - Math.round(26 * s));

      y += headerTopH;

      // 2. CUSTOMER / ORDER ROUNDED BOX (4 rows x 2 cols)
      const rowMetaH = metaBoxH / 4;
      const colSplitX = contentL + Math.round(contentW * 0.52);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(contentL, y, contentW, metaBoxH, 10);
      } else {
        ctx.rect(contentL, y, contentW, metaBoxH);
      }
      ctx.stroke();

      ctx.lineWidth = 1.1;
      for (let r = 1; r < 4; r++) {
        ctx.beginPath();
        ctx.moveTo(contentL, y + rowMetaH * r);
        ctx.lineTo(contentR, y + rowMetaH * r);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(colSplitX, y);
      ctx.lineTo(colSplitX, y + rowMetaH * 3);
      ctx.stroke();

      const lblMetaSz = Math.max(8, Math.round(9 * s * 10) / 10);
      const valMetaSz = Math.max(9, Math.round(10 * s * 10) / 10);
      const drawKvCell = (
        cx: number,
        cy: number,
        maxRight: number,
        label: string,
        val: string
      ) => {
        ctx.textAlign = 'left';
        ctx.font = `800 ${lblMetaSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(label, cx, cy);
        const lw = ctx.measureText(label).width;
        const valX = cx + lw + 6;
        const maxValW = Math.max(36, maxRight - valX - 8);
        ctx.font = `600 ${valMetaSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = '#1e293b';
        const fitted = fitTextEllipsis(val || '—', maxValW, (t) => ctx.measureText(t).width);
        ctx.fillText(fitted, valX, cy - 0.5, maxValW);
      };

      const cellPadY = Math.round((rowMetaH - valMetaSz) / 2);
      drawKvCell(contentL + 10, y + cellPadY, colSplitX, 'CUSTOMER ORDER NO.', payload.customerOrderNo);
      drawKvCell(colSplitX + 10, y + cellPadY, contentR, 'DATE', payload.dateStr);

      drawKvCell(contentL + 10, y + rowMetaH + cellPadY, colSplitX, 'NAME', payload.customerName);
      drawKvCell(colSplitX + 10, y + rowMetaH + cellPadY, contentR, 'PHONE', payload.customerPhone || '—');

      drawKvCell(
        contentL + 10,
        y + rowMetaH * 2 + cellPadY,
        colSplitX,
        'ADDRESS',
        payload.customerAddress || 'Counter Dispatch'
      );
      drawKvCell(
        colSplitX + 10,
        y + rowMetaH * 2 + cellPadY,
        contentR,
        'EMAIL / WEB',
        payload.storeEmailOrWeb || payload.customerEmailOrRef || '—'
      );

      // Row 4: PURPOSE OF PAYMENT (measured dynamically so checkboxes never collide or overflow)
      const p4y = y + rowMetaH * 3 + cellPadY;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${lblMetaSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const purposeTitle = 'PURPOSE OF PAYMENT';
      ctx.fillText(purposeTitle, contentL + 10, p4y);
      let pxCursor = contentL + 10 + ctx.measureText(purposeTitle).width + Math.round(16 * s);
      const cbSz = Math.max(9, Math.round(10.5 * s));
      const allPurposeItems = [
        ...payload.purposeOptions,
        { label: payload.channelLabel, checked: true },
      ];
      for (const opt of allPurposeItems) {
        if (pxCursor + cbSz + 24 >= contentR - 8) break;
        drawPadCheckbox(ctx, pxCursor, p4y - 0.5, cbSz, opt.checked);
        ctx.font = `700 ${valMetaSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = '#0f172a';
        const availLblW = Math.max(24, contentR - 10 - (pxCursor + cbSz + 5));
        const lblText = fitTextEllipsis(opt.label, availLblW, (t) => ctx.measureText(t).width);
        ctx.fillText(lblText, pxCursor + cbSz + 5, p4y, availLblW);
        pxCursor += cbSz + 5 + ctx.measureText(lblText).width + Math.round(16 * s);
      }

      y += metaBoxH + 8;

      // 3. MIDDLE SPLIT BAND: Left PAYMENT METHOD box + Right 3-Row Amount Summary Box
      const leftBoxW = Math.round(contentW * 0.53);
      const midGap = 10;
      const rightBoxX = contentL + leftBoxW + midGap;
      const rightBoxW = contentR - rightBoxX;

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(contentL, y, leftBoxW, midBandH);
      ctx.strokeRect(rightBoxX, y, rightBoxW, midBandH);

      const pmHeadH = Math.round(21 * s);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(contentL, y + pmHeadH);
      ctx.lineTo(contentL + leftBoxW, y + pmHeadH);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.max(9, Math.round(10 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText('PAYMENT METHOD', contentL + leftBoxW / 2, y + pmHeadH / 2);
      ctx.textBaseline = 'top';

      const pmChecks: Array<{ label: string; checked: boolean; col: number; row: number }> = [
        { label: 'CREDITCARD', checked: payload.paymentMethod === 'Card', col: 0, row: 0 },
        { label: 'BANK / WALLET', checked: payload.paymentMethod === 'Wallet' || payload.paymentMethod === 'Bank', col: 1, row: 0 },
        { label: 'UDHAAR / ACCT', checked: payload.paymentMethod === 'Udhaar', col: 0, row: 1 },
        { label: 'CASH', checked: payload.paymentMethod === 'Cash', col: 1, row: 1 },
      ];
      const pmColW = leftBoxW / 2;
      const pmRowH = (midBandH - pmHeadH) / 2;
      const pmBoxSz = Math.max(10, Math.round(11.5 * s));
      for (const pm of pmChecks) {
        const cx = contentL + Math.round(11 * s) + pm.col * pmColW;
        const cy = y + pmHeadH + pm.row * pmRowH + Math.round((pmRowH - pmBoxSz) / 2);
        drawPadCheckbox(ctx, cx, cy, pmBoxSz, pm.checked);
        ctx.textAlign = 'left';
        ctx.font = pm.checked
          ? `800 ${Math.max(8.5, Math.round(9.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`
          : `600 ${Math.max(8.5, Math.round(9.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(pm.label, cx + pmBoxSz + 6, cy + 1, pmColW - pmBoxSz - 18);
      }

      // Right box: 3 rows (AMOUNT DUE / THIS PAYMENT / BALANCE DUE)
      const sumCentsW = Math.round(Math.max(28, 34 * s));
      const sumCentsDashX = contentR - sumCentsW;
      const sumLabelSplitX = rightBoxX + Math.round((sumCentsDashX - rightBoxX) * 0.48);
      const sumRowH = midBandH / 3;
      ctx.lineWidth = 1.1;
      for (let r = 1; r < 3; r++) {
        ctx.beginPath();
        ctx.moveTo(rightBoxX, y + sumRowH * r);
        ctx.lineTo(contentR, y + sumRowH * r);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(sumLabelSplitX, y);
      ctx.lineTo(sumLabelSplitX, y + midBandH);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(sumCentsDashX, y);
      ctx.lineTo(sumCentsDashX, y + midBandH);
      ctx.stroke();
      ctx.restore();

      const sumRows = [
        { label: 'AMOUNT DUE', whole: payload.amountDueWhole, cents: payload.amountDueCents, highlight: false },
        { label: 'THIS PAYMENT', whole: payload.thisPaymentWhole, cents: payload.thisPaymentCents, highlight: false },
        {
          label: payload.balanceLabel,
          whole: payload.isSettled ? 'GOT FULL' : payload.balanceDueWhole,
          cents: payload.isSettled ? '00' : payload.balanceDueCents,
          highlight: !payload.isSettled,
        },
      ];
      const sumLblMaxW = Math.max(40, sumLabelSplitX - rightBoxX - 10);
      const sumWholeMaxW = Math.max(48, sumCentsDashX - sumLabelSplitX - 10);
      const sumCentsMaxW = Math.max(18, sumCentsW - 8);
      ctx.textBaseline = 'middle';
      sumRows.forEach((sr, idx) => {
        const ry = y + sumRowH * idx + sumRowH / 2;
        ctx.textAlign = 'left';
        ctx.fillStyle = sr.highlight ? '#b91c1c' : '#0f172a';
        ctx.font = `800 ${Math.max(8, Math.round(9 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText(sr.label, rightBoxX + 6, ry, sumLblMaxW);
        ctx.textAlign = 'right';
        ctx.font = `800 ${Math.max(9.5, Math.round(10.5 * s))}px "IBM Plex Mono", monospace`;
        ctx.fillText(sr.whole, sumCentsDashX - 5, ry, sumWholeMaxW);
        ctx.fillText(sr.cents, contentR - 5, ry, sumCentsMaxW);
      });
      ctx.textBaseline = 'top';

      y += midBandH + 8;

      // 4. SOLD BY / TERMS STRIP
      const sbColW = contentW * 0.44;
      const flagColW = (contentW - sbColW) / 4;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(contentL, y, contentW, soldByH);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(contentL + sbColW, y);
      ctx.lineTo(contentL + sbColW, y + soldByH);
      for (let i = 1; i < 4; i++) {
        const fx = contentL + sbColW + flagColW * i;
        ctx.moveTo(fx, y);
        ctx.lineTo(fx, y + soldByH);
      }
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${Math.max(8, Math.round(8.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText('SOLD BY', contentL + 8, y + Math.round(4 * s));
      ctx.font = `700 ${Math.max(9.5, Math.round(10.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(
        fitTextEllipsis(payload.soldBy, sbColW - 16, (t) => ctx.measureText(t).width),
        contentL + 8,
        y + Math.round(16 * s),
        sbColW - 16
      );

      const termBoxes: Array<{ label: string; active: boolean }> = [
        { label: 'CASH', active: payload.termsFlags.cash },
        { label: 'C.O.D.', active: payload.termsFlags.cod },
        { label: 'CHARGE', active: payload.termsFlags.charge },
        { label: 'ON ACCT.', active: payload.termsFlags.onAcct },
      ];
      termBoxes.forEach((tb, idx) => {
        const bx = contentL + sbColW + flagColW * idx;
        ctx.textAlign = 'center';
        ctx.font = `800 ${Math.max(8, Math.round(9 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(tb.label, bx + flagColW / 2, y + Math.round(4 * s), flagColW - 6);
        if (tb.active) {
          ctx.font = `800 ${Math.max(9, Math.round(10 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
          ctx.fillStyle = '#047857';
          ctx.fillText('✓ ACTIVE', bx + flagColW / 2, y + Math.round(17 * s), flagColW - 6);
        }
      });

      y += soldByH + 6;
    } else {
      const pageTxt = `Page ${pageIdx + 1} of ${pageBuckets.length}`;
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.max(10, Math.round(11.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const pageTxtW = ctx.measureText(pageTxt).width;
      ctx.fillText(pageTxt, contentR, y + 6);
      ctx.textAlign = 'left';
      ctx.font = `800 ${Math.max(12, Math.round(14.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(
        fitTextEllipsis(
          `${payload.storeName} — Invoice No. ${payload.invoiceNo}`,
          contentW - pageTxtW - 16,
          (t) => ctx.measureText(t).width
        ),
        contentL,
        y + 4
      );
      y += 38;
    }

    // 5. MAIN ITEMS TABLE WITH GREY HEADER + RULED ROWS + DASHED AMOUNT SUB-COLUMN
    const { colQtyR, colDescR, colPriceR, colAmtDashX, descMaxW, priceMaxW, amtWholeMaxW, amtCentsMaxW } = cols;
    const tableBodyH = pageRows.length * rowH;
    const totalTableH = tableHeaderH + tableBodyH + totalRowH;

    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(contentL, y, contentW, tableHeaderH);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(contentL, y, contentW, totalTableH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(9, Math.round(10.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const thY = y + tableHeaderH / 2;
    ctx.fillText('QTY', contentL + (colQtyR - contentL) / 2, thY);
    ctx.fillText('DESCRIPTION', colQtyR + (colDescR - colQtyR) / 2, thY);
    ctx.fillText('PRICE', colDescR + (colPriceR - colDescR) / 2, thY);
    ctx.fillText('AMOUNT', colPriceR + (contentR - colPriceR) / 2, thY);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(contentL, y + tableHeaderH);
    ctx.lineTo(contentR, y + tableHeaderH);
    for (let r = 1; r <= pageRows.length; r++) {
      const ry = y + tableHeaderH + r * rowH;
      ctx.moveTo(contentL, ry);
      ctx.lineTo(contentR, ry);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(colQtyR, y);
    ctx.lineTo(colQtyR, y + tableHeaderH + tableBodyH);
    ctx.moveTo(colDescR, y);
    ctx.lineTo(colDescR, y + tableHeaderH + tableBodyH);
    ctx.moveTo(colPriceR, y);
    ctx.lineTo(colPriceR, y + totalTableH);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(colAmtDashX, y + tableHeaderH);
    ctx.lineTo(colAmtDashX, y + totalTableH);
    ctx.stroke();
    ctx.restore();

    const rowFontScale = Math.min(1, Math.max(0.78, rowH / baseRowH));
    const itemFontSz = Math.max(8, Math.round(11 * s * rowFontScale * 10) / 10);
    const monoFontSz = Math.max(7.8, Math.round(10.5 * s * rowFontScale * 10) / 10);

    pageRows.forEach((entry, rIdx) => {
      const ry = y + tableHeaderH + rIdx * rowH + rowH / 2;
      if (entry.kind === 'item') {
        const it = entry.item;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.font = `700 ${monoFontSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(it.qtyLabel, contentL + (colQtyR - contentL) / 2, ry, colQtyR - contentL - 8);

        ctx.textAlign = 'left';
        ctx.font = `600 ${itemFontSz}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText(
          fitTextEllipsis(it.description, descMaxW, (t) => ctx.measureText(t).width),
          colQtyR + 7,
          ry,
          descMaxW
        );

        ctx.textAlign = 'right';
        ctx.font = `500 ${monoFontSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(it.rateText, colPriceR - 7, ry, priceMaxW);

        ctx.font = `700 ${monoFontSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(it.amountWhole, colAmtDashX - 5, ry, amtWholeMaxW);
        ctx.fillText(it.amountCents, contentR - 5, ry, amtCentsMaxW);
      } else if (entry.kind === 'adj') {
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'right';
        ctx.font = `700 ${Math.max(9, Math.round(10 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.fillText(
          fitTextEllipsis(entry.label, descMaxW, (t) => ctx.measureText(t).width),
          colDescR - 8,
          ry,
          descMaxW
        );
        ctx.font = `700 ${monoFontSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(entry.amountFormatted, contentR - 6, ry, contentR - colPriceR - 12);
      }
    });

    // Bottom TOTAL row inside table
    const totY = y + tableHeaderH + tableBodyH;
    const totTextY = totY + totalRowH / 2;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'right';
    ctx.font = `800 ${Math.max(10.5, Math.round(12 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(isLastPage ? 'TOTAL' : 'SUBTOTAL', colPriceR - 10, totTextY);
    if (isLastPage) {
      ctx.font = `800 ${Math.max(10.5, Math.round(12 * s))}px "IBM Plex Mono", monospace`;
      ctx.fillText(payload.totalWhole, colAmtDashX - 5, totTextY, amtWholeMaxW);
      ctx.fillText(payload.totalCents, contentR - 5, totTextY, amtCentsMaxW);
    }
    ctx.textBaseline = 'top';

    y += totalTableH + 10;

    // 6. FOOTER BAND: Date-wise Gave/Got Log + Terms/Policy + Signature + Payment QR (non-overlapping)
    const qrBox = Math.round(Math.min(72, Math.max(58, 70 * s)));
    const qrShown = hasQr && isLastPage;
    const footerMaxR = qrShown ? contentR - qrBox - 16 : contentR;
    const sigLineW = Math.round(Math.min(156, Math.max(118, contentW * 0.2)));
    const sigRight = footerMaxR;
    const leftFooterMaxW = Math.max(140, sigRight - sigLineW - contentL - 16);
    const footerBottomLimit = pageLogicalH - margin - 10;

    let fy = y;
    const logLineH = Math.round(12 * s);
    if (payload.paymentLogLines.length > 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${Math.max(8.5, Math.round(9.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText('DATE-WISE GAVE / GOT LOG:', contentL, fy, leftFooterMaxW);
      fy += logLineH + 1;
      for (const pl of payload.paymentLogLines.slice(0, 3)) {
        if (fy + logLineH > footerBottomLimit - 28) break;
        ctx.font = `600 ${Math.max(8.5, Math.round(9.5 * s))}px "IBM Plex Mono", monospace`;
        ctx.fillStyle = pl.verb === 'Gave' ? '#b91c1c' : '#0f172a';
        const lineStr = `${pl.dateStr} · ${pl.verb}${pl.note ? ` (${pl.note})` : ''}: ${pl.amountFormatted}`;
        ctx.fillText(
          fitTextEllipsis(lineStr, leftFooterMaxW, (t) => ctx.measureText(t).width),
          contentL,
          fy,
          leftFooterMaxW
        );
        fy += logLineH;
      }
      fy += 2;
    }

    if (payload.termsText && fy + 24 < footerBottomLimit) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = `500 ${Math.max(8, Math.round(9 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const termLines = wrapTextToWidth(payload.termsText, leftFooterMaxW, (t) => ctx.measureText(t).width, {
        maxLines: 2,
      });
      for (const tl of termLines) {
        if (fy + 11 > footerBottomLimit - 18) break;
        ctx.fillText(tl, contentL, fy, leftFooterMaxW);
        fy += 11;
      }
    }

    // Bottom footer policy + Authorized Signature line
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.max(8.5, Math.round(9.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const policyLines = wrapTextToWidth(payload.footerNote, leftFooterMaxW, (t) => ctx.measureText(t).width, {
      maxLines: 2,
    });
    const sigBottomY = pageLogicalH - margin - 20;
    const policyStartY = Math.max(fy + 2, policyLines.length > 1 ? sigBottomY - 10 : sigBottomY - 2);
    policyLines.forEach((pl, idx) => {
      if (policyStartY + idx * 11 <= footerBottomLimit) {
        ctx.fillText(pl, contentL, policyStartY + idx * 11, leftFooterMaxW);
      }
    });

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sigRight - sigLineW, sigBottomY - 4);
    ctx.lineTo(sigRight, sigBottomY - 4);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.max(8.5, Math.round(9.5 * s))}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(
      fitTextEllipsis(payload.signatureName, sigLineW - 6, (t) => ctx.measureText(t).width),
      sigRight - sigLineW / 2,
      sigBottomY + 2
    );

    if (qrShown) {
      const qrX = contentR - qrBox;
      const qrY = Math.max(y, Math.min(y + 2, pageLogicalH - margin - qrBox - 16));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qrX, qrY, qrBox, qrBox);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(qrX, qrY, qrBox, qrBox);
      const innerPadQr = 4;
      const innerSzQr = qrBox - innerPadQr * 2;
      if (assets?.qrImage && (assets.qrImage.naturalWidth || assets.qrImage.width) > 0) {
        const iw = assets.qrImage.naturalWidth || assets.qrImage.width;
        const ih = assets.qrImage.naturalHeight || assets.qrImage.height;
        const sc = Math.min(innerSzQr / iw, innerSzQr / ih);
        const dw = iw * sc;
        const dh = ih * sc;
        ctx.drawImage(assets.qrImage, qrX + (qrBox - dw) / 2, qrY + (qrBox - dh) / 2, dw, dh);
      } else if (qrMeta?.qrValue?.trim()) {
        const matrix = generateDeterministicQrMatrix(qrMeta.qrValue.trim(), 21);
        const cellSz = innerSzQr / matrix.length;
        ctx.fillStyle = '#000000';
        for (let r = 0; r < matrix.length; r++) {
          for (let c = 0; c < matrix[r].length; c++) {
            if (matrix[r][c]) {
              ctx.fillRect(qrX + innerPadQr + c * cellSz, qrY + innerPadQr + r * cellSz, cellSz, cellSz);
            }
          }
        }
      }
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 8px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        fitTextEllipsis(qrMeta?.qrLabel || 'Scan & Pay', qrBox + 8, (t) => ctx.measureText(t).width),
        qrX + qrBox / 2,
        qrY + qrBox + 3
      );
    }

    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
    const jpegBase64 = jpegDataUrl.split(',')[1];
    const jpegBin = atob(jpegBase64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      jpegBytes,
      jpegBase64,
      pdfW: spec.pdfW,
      pdfH: spec.pdfH,
    };
  });

  return packCanvasesToPdfData(pageArtifacts, hdCanvasW, filenameBase);
}

function generateGroceryHexInvoicePdf(
  payload: GroceryInvoicePrintPayload,
  spec: PaperSpec,
  filenameBase: string,
  assets?: PdfAssetOptions,
  qrMeta?: { qrValue?: string; qrLabel?: string }
): GeneratedPdfData {
  const logicalW = spec.logicalW;
  const pageLogicalH = spec.fixedHeight
    ? Math.round(logicalW * (spec.pdfH / spec.pdfW))
    : Math.max(1060, Math.round(logicalW * 1.414));
  const hdScale = spec.hdScale;
  const hdCanvasW = Math.round(logicalW * hdScale);
  const orange = payload.accentHex || '#F5821F';
  const charcoal = payload.darkHex || '#1F242B';

  const drawHexCubeLogo = (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) => {
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    const s = size / 120;
    ctx.scale(s, s);

    ctx.strokeStyle = orange;
    ctx.lineWidth = 8;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(60, 8);
    ctx.lineTo(106, 34);
    ctx.lineTo(106, 86);
    ctx.lineTo(60, 112);
    ctx.lineTo(14, 86);
    ctx.lineTo(14, 34);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = charcoal;
    ctx.beginPath();
    ctx.moveTo(60, 25);
    ctx.lineTo(89, 42);
    ctx.lineTo(89, 78);
    ctx.lineTo(60, 95);
    ctx.lineTo(31, 78);
    ctx.lineTo(31, 42);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(60, 60);
    ctx.lineTo(29, 41);
    ctx.moveTo(60, 60);
    ctx.lineTo(91, 41);
    ctx.moveTo(60, 60);
    ctx.lineTo(60, 97);
    ctx.stroke();
    ctx.restore();
  };

  const drawMiniIcon = (
    ctx: CanvasRenderingContext2D,
    type: 'phone' | 'mail' | 'globe' | 'pin',
    cx: number,
    cy: number,
    size: number
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 24;
    ctx.scale(s, s);
    ctx.translate(-12, -12);
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (type === 'phone') {
      ctx.beginPath();
      ctx.moveTo(6.5, 4);
      ctx.lineTo(9.2, 4);
      ctx.lineTo(10.5, 8.2);
      ctx.lineTo(8.3, 10.1);
      ctx.quadraticCurveTo(10.2, 13.8, 13.9, 15.7);
      ctx.lineTo(15.8, 13.5);
      ctx.lineTo(20, 14.8);
      ctx.lineTo(20, 17.5);
      ctx.quadraticCurveTo(20, 20, 17.2, 20);
      ctx.bezierCurveTo(10.2, 19.6, 4.4, 13.8, 4, 6.8);
      ctx.quadraticCurveTo(4, 4, 6.5, 4);
      ctx.stroke();
    } else if (type === 'mail') {
      ctx.beginPath();
      ctx.roundRect(2.5, 5, 19, 14, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(3, 6.2);
      ctx.lineTo(12, 13.2);
      ctx.lineTo(21, 6.2);
      ctx.stroke();
    } else if (type === 'pin') {
      ctx.beginPath();
      ctx.arc(12, 10, 6.8, Math.PI * 0.85, Math.PI * 0.15, false);
      ctx.lineTo(12, 21.2);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(12, 10, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(12, 12, 9.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(3, 12);
      ctx.lineTo(21, 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(12, 12, 4.2, 9.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  const padX = Math.round(logicalW * 0.062);
  const contentW = logicalW - padX * 2;
  const cols = computeGroceryTableColumns(padX, contentW, logicalW);
  const s = cols.scale;
  const isCompactH = pageLogicalH < 1060;

  // Compute exact vertical geometry BEFORE chunking so table rows NEVER collide with summary or footer
  const metaTopY = isCompactH ? 124 : 164;
  const metaRowH = isCompactH ? 20 : 22;
  const metaBoxY = metaTopY + (isCompactH ? 28 : 36);
  const tableTopY = metaBoxY + metaRowH * 2 + (isCompactH ? 16 : 24);
  const headerBarH = isCompactH ? 28 : 34;
  const baseRowH = isCompactH ? 26 : 33;
  const footerBandH = isCompactH ? 118 : 154;
  const footerAreaTop = pageLogicalH - footerBandH;
  const summaryBlockH = isCompactH ? 132 : 156;
  const summaryAreaTop = footerAreaTop - summaryBlockH - 8;

  const availTableHWithSummary = Math.max(baseRowH * 4, summaryAreaTop - (tableTopY + headerBarH) - 10);
  const availTableHNoSummary = Math.max(baseRowH * 5, footerAreaTop - (tableTopY + headerBarH) - 14);
  const rowsOnLastPageMax = Math.max(4, Math.floor(availTableHWithSummary / baseRowH));
  const rowsOnRegularPageMax = Math.max(rowsOnLastPageMax, Math.floor(availTableHNoSummary / baseRowH));
  const minCompactRowH = isCompactH ? 17 : 20;
  const singlePageMaxRows = Math.max(
    rowsOnLastPageMax,
    Math.floor(availTableHWithSummary / minCompactRowH)
  );

  let rowH = baseRowH;
  const allItems = payload.items;
  const pageChunks: GroceryInvoicePrintItem[][] = [];
  if (allItems.length === 0) {
    pageChunks.push([]);
  } else if (allItems.length <= rowsOnLastPageMax) {
    pageChunks.push(allItems);
  } else if (allItems.length <= singlePageMaxRows) {
    rowH = Math.max(minCompactRowH, Math.floor(availTableHWithSummary / allItems.length));
    pageChunks.push(allItems);
  } else {
    let cursor = 0;
    while (cursor < allItems.length) {
      const remaining = allItems.length - cursor;
      if (remaining <= singlePageMaxRows) {
        if (remaining > rowsOnLastPageMax) {
          rowH = Math.max(minCompactRowH, Math.floor(availTableHWithSummary / remaining));
        }
        pageChunks.push(allItems.slice(cursor));
        break;
      }
      const take = Math.min(rowsOnRegularPageMax, remaining);
      pageChunks.push(allItems.slice(cursor, cursor + take));
      cursor += take;
      if (cursor >= allItems.length) {
        pageChunks.push([]);
      }
    }
  }

  const pageArtifacts = pageChunks.map((chunk, pageIdx) => {
    const isLastPage = pageIdx === pageChunks.length - 1;
    const canvas = document.createElement('canvas');
    canvas.width = hdCanvasW;
    canvas.height = Math.round(pageLogicalH * hdScale);
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(hdScale, hdScale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, logicalW, pageLogicalH);

    // 1. Top Geometric Header Accents
    const barTop = isCompactH ? 30 : 44;
    const barH = isCompactH ? 22 : 28;
    const darkBarY = barTop + barH + 6;
    const darkBarH = 6;
    const diagW = Math.round(Math.min(logicalW * 0.24, pageLogicalH * 0.22));

    const leftBarW = Math.round(padX * 0.7);
    ctx.fillStyle = orange;
    ctx.fillRect(0, barTop, leftBarW, barH);
    ctx.fillStyle = charcoal;
    ctx.fillRect(0, darkBarY, leftBarW, darkBarH);

    const midBarStartX = Math.round(logicalW * 0.34);
    const diagTopLeftX = logicalW - diagW;
    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.moveTo(midBarStartX, barTop);
    ctx.lineTo(diagTopLeftX + Math.round(barTop * 0.85) - 18, barTop);
    ctx.lineTo(diagTopLeftX + Math.round((barTop + barH) * 0.85) - 18, barTop + barH);
    ctx.lineTo(midBarStartX, barTop + barH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = charcoal;
    ctx.beginPath();
    ctx.moveTo(midBarStartX, darkBarY);
    ctx.lineTo(diagTopLeftX + Math.round(darkBarY * 0.85) - 12, darkBarY);
    ctx.lineTo(diagTopLeftX + Math.round((darkBarY + darkBarH) * 0.85) - 12, darkBarY + darkBarH);
    ctx.lineTo(midBarStartX, darkBarY + darkBarH);
    ctx.closePath();
    ctx.fill();

    const stripeThick = isCompactH ? 16 : 22;
    ctx.fillStyle = charcoal;
    ctx.beginPath();
    ctx.moveTo(diagTopLeftX, 0);
    ctx.lineTo(diagTopLeftX + stripeThick, 0);
    ctx.lineTo(logicalW, Math.round((diagW - stripeThick) * 1.02));
    ctx.lineTo(logicalW, Math.round(diagW * 1.02));
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.moveTo(diagTopLeftX + stripeThick + 12, 0);
    ctx.lineTo(logicalW, 0);
    ctx.lineTo(logicalW, Math.round((diagW - stripeThick - 12) * 1.02));
    ctx.closePath();
    ctx.fill();

    // Brand Logo & Stacked Store Name strictly constrained between left bar and mid bar
    const brandSlotLeft = leftBarW + 8;
    const brandSlotRight = midBarStartX - 10;
    const brandCenterX = Math.round((brandSlotLeft + brandSlotRight) / 2);
    const brandMaxW = Math.max(120, brandSlotRight - brandSlotLeft);
    const logoSize = isCompactH ? 48 : 64;
    const logoCenterY = isCompactH ? 42 : 60;
    if (assets?.logoImage && (assets.logoImage.naturalWidth || assets.logoImage.width) > 0) {
      const iw = assets.logoImage.naturalWidth || assets.logoImage.width;
      const ih = assets.logoImage.naturalHeight || assets.logoImage.height;
      const sc = Math.min(logoSize / iw, logoSize / ih);
      ctx.drawImage(
        assets.logoImage,
        brandCenterX - (iw * sc) / 2,
        logoCenterY - (ih * sc) / 2,
        iw * sc,
        ih * sc
      );
    } else {
      drawHexCubeLogo(ctx, brandCenterX, logoCenterY, logoSize);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = orange;
    ctx.font = `900 ${Math.round((isCompactH ? 14 : 17) * s)}px "Outfit", "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(payload.storeFirstPart.toUpperCase(), brandCenterX, logoCenterY + logoSize / 2 + 5, brandMaxW);
    ctx.fillStyle = charcoal;
    ctx.font = `800 ${Math.round((isCompactH ? 9.5 : 11.5) * s)}px "Outfit", "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      payload.storeSecondPart.toUpperCase().split('').join(' '),
      brandCenterX,
      logoCenterY + logoSize / 2 + (isCompactH ? 22 : 27),
      brandMaxW
    );

    // 2. Invoice Heading & Meta Box (Right) + Customer Info (Left)
    const boxW = Math.min(264, Math.max(198, Math.round(contentW * 0.38)));
    const boxX = logicalW - padX - boxW;
    const billToMaxW = Math.max(140, boxX - padX - 18);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('BILL TO:', padX, metaTopY + 8);
    ctx.fillStyle = charcoal;
    ctx.font = `800 ${Math.round(13.5 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      fitTextEllipsis(payload.customerName, billToMaxW, (t) => ctx.measureText(t).width),
      padX,
      metaTopY + 23,
      billToMaxW
    );
    if (payload.customerPhone) {
      ctx.fillStyle = '#475569';
      ctx.font = `600 ${Math.round(11 * s)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(payload.customerPhone, padX, metaTopY + 41, billToMaxW);
    }
    if (payload.storeNtn || payload.storeLicense) {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      const regText = [
        payload.storeNtn ? `NTN/GSTIN: ${payload.storeNtn}` : '',
        payload.storeLicense ? `Lic: ${payload.storeLicense}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      ctx.fillText(regText, padX, metaTopY + (payload.customerPhone ? 57 : 41), billToMaxW);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = charcoal;
    ctx.font = `900 ${Math.round((isCompactH ? 26 : 32) * s)}px "Outfit", "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(payload.invoiceHeading, boxX + boxW / 2, metaTopY - 4, boxW);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(boxX, metaBoxY, boxW, metaRowH * 2);
    ctx.beginPath();
    ctx.moveTo(boxX, metaBoxY + metaRowH);
    ctx.lineTo(boxX + boxW, metaBoxY + metaRowH);
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 ${Math.round(10.5 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('Invoice:', boxX + 8, metaBoxY + metaRowH / 2);
    ctx.fillText('Date:', boxX + 8, metaBoxY + metaRowH + metaRowH / 2);

    const metaValMaxW = Math.max(80, boxW - 64);
    ctx.textAlign = 'right';
    ctx.fillStyle = charcoal;
    ctx.font = `700 ${Math.round(10.5 * s)}px "IBM Plex Mono", monospace`;
    ctx.fillText(
      `#${payload.invoiceNo}${pageChunks.length > 1 ? ` (${pageIdx + 1}/${pageChunks.length})` : ''}`,
      boxX + boxW - 8,
      metaBoxY + metaRowH / 2,
      metaValMaxW
    );
    ctx.font = `600 ${Math.round(10.5 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(payload.dateStr, boxX + boxW - 8, metaBoxY + metaRowH + metaRowH / 2, metaValMaxW);

    // 3. Orange Table Header Bar + Ruled Item Rows
    ctx.fillStyle = orange;
    ctx.fillRect(padX, tableTopY, contentW, headerBarH);

    ctx.fillStyle = charcoal;
    ctx.font = `800 ${Math.round((isCompactH ? 10.5 : 11.5) * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('PRODUCT DESCRIPTION', cols.colDescX, tableTopY + headerBarH / 2, cols.descMaxW);
    ctx.textAlign = 'right';
    ctx.fillText('PRICE', cols.colPriceX, tableTopY + headerBarH / 2, cols.priceMaxW);
    ctx.textAlign = 'center';
    ctx.fillText('QTY.', cols.colQtyX, tableTopY + headerBarH / 2, cols.qtyMaxW);
    ctx.textAlign = 'right';
    ctx.fillText('TOTAL', cols.colTotalX, tableTopY + headerBarH / 2, cols.totalMaxW);

    const minDisplayRows = Math.min(isLastPage ? rowsOnLastPageMax : rowsOnRegularPageMax, isCompactH ? 4 : 6);
    const displayRows = Math.max(minDisplayRows, chunk.length);
    let y = tableTopY + headerBarH;

    for (let r = 0; r < displayRows; r++) {
      const rowItem = chunk[r];
      if (rowItem) {
        ctx.fillStyle = '#0F172A';
        ctx.font = `600 ${Math.round((isCompactH ? 10.5 : 11.5) * s)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(
          fitTextEllipsis(rowItem.description, cols.descMaxW, (t) => ctx.measureText(t).width),
          cols.colDescX,
          y + rowH / 2,
          cols.descMaxW
        );

        ctx.font = `600 ${Math.round((isCompactH ? 10 : 11) * s)}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(rowItem.priceFormatted, cols.colPriceX, y + rowH / 2, cols.priceMaxW);

        ctx.textAlign = 'center';
        ctx.fillText(rowItem.qtyText, cols.colQtyX, y + rowH / 2, cols.qtyMaxW);

        ctx.font = `700 ${Math.round((isCompactH ? 10 : 11) * s)}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.fillText(rowItem.totalFormatted, cols.colTotalX, y + rowH / 2, cols.totalMaxW);
      }
      y += rowH;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + contentW, y);
      ctx.stroke();
    }

    // 4. Summary & Payment Info Split (Last Page — guaranteed below table & above footer)
    if (isLastPage) {
      const sumTopY = Math.min(Math.max(y + 14, summaryAreaTop), footerAreaTop - summaryBlockH);

      const totW = Math.round(Math.min(320, Math.max(205, contentW * 0.4)));
      const totX = padX + contentW - totW;

      const hasQr = Boolean(
        (assets?.qrImage && (assets.qrImage.naturalWidth || assets.qrImage.width) > 0) ||
          qrMeta?.qrValue?.trim()
      );
      const qrSz = isCompactH ? 56 : 68;
      const qrX = totX - qrSz - 18;
      const drawQrHere = hasQr && qrX > padX + 210;

      const payRightBound = drawQrHere ? qrX - 14 : totX - 16;
      const payLabelW = Math.round(78 * s);
      const payValX = padX + payLabelW;
      const payValMaxW = Math.max(90, payRightBound - payValX);

      // Left: Payment Info
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = charcoal;
      ctx.font = `800 ${Math.round((isCompactH ? 12.5 : 14.5) * s)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('Payment Info :', padX, sumTopY);

      let py = sumTopY + (isCompactH ? 20 : 24);
      const payRows: Array<[string, string]> = [
        ['Account :', payload.paymentAccount || payload.paymentMode],
        ['A/C Name :', payload.paymentAccountName || payload.storeName],
        ['Bank Details :', payload.paymentBankDetails || payload.paymentStatus],
      ];
      if (payload.paymentStatus) {
        payRows.push(['Status :', payload.paymentStatus]);
      }
      const payFontSz = Math.round((isCompactH ? 10 : 11) * s);
      payRows.forEach(([lbl, val]) => {
        ctx.fillStyle = '#334155';
        ctx.font = `700 ${payFontSz}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(lbl, padX, py, payLabelW - 4);
        ctx.fillStyle = '#0F172A';
        ctx.font = `500 ${payFontSz}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(
          fitTextEllipsis(val, payValMaxW, (t) => ctx.measureText(t).width),
          payValX,
          py,
          payValMaxW
        );
        py += isCompactH ? 16 : 19;
      });

      // Right: Subtotal / Discount / Shipping / Tax Rate + Solid Orange TOTAL bar
      let ty = sumTopY;
      const totLines: Array<[string, string]> = [
        ['Subtotal :', payload.subtotalFormatted],
        ...(payload.discountFormatted ? ([['Discount :', payload.discountFormatted]] as Array<[string, string]>) : []),
        ['Shipping :', payload.shippingFormatted],
        [`${payload.taxLabel} :`, payload.taxFormatted],
      ];

      const totFontSz = Math.round((isCompactH ? 10.5 : 11.5) * s);
      const totStepY = isCompactH ? 19 : 23;
      totLines.forEach(([lbl, val]) => {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#334155';
        ctx.font = `600 ${totFontSz}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(lbl, totX + 4, ty, totW * 0.48);

        ctx.textAlign = 'right';
        ctx.fillStyle = charcoal;
        ctx.font = `700 ${totFontSz}px "IBM Plex Mono", monospace`;
        ctx.fillText(val, totX + totW - 4, ty, totW * 0.48);

        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(totX + 4, ty + totStepY - 5);
        ctx.lineTo(totX + totW, ty + totStepY - 5);
        ctx.stroke();

        ty += totStepY;
      });

      const totalBarH = isCompactH ? 26 : 32;
      const totalBarY = ty + 4;
      ctx.fillStyle = orange;
      ctx.fillRect(totX, totalBarY, totW, totalBarH);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = charcoal;
      ctx.font = `900 ${Math.round((isCompactH ? 12.5 : 14.5) * s)}px "Outfit", "Plus Jakarta Sans", sans-serif`;
      ctx.fillText('TOTAL:', totX + 10, totalBarY + totalBarH / 2, totW * 0.36);
      ctx.textAlign = 'right';
      ctx.font = `900 ${Math.round((isCompactH ? 12.5 : 14.5) * s)}px "IBM Plex Mono", monospace`;
      ctx.fillText(payload.grandTotalFormatted, totX + totW - 10, totalBarY + totalBarH / 2, totW * 0.58);

      if (drawQrHere) {
        const qrY = sumTopY + 4;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(qrX, qrY, qrSz, qrSz);
        ctx.strokeStyle = charcoal;
        ctx.lineWidth = 1;
        ctx.strokeRect(qrX, qrY, qrSz, qrSz);
        const innerPad = 4;
        const innerSz = qrSz - innerPad * 2;
        if (assets?.qrImage && (assets.qrImage.naturalWidth || assets.qrImage.width) > 0) {
          ctx.drawImage(assets.qrImage, qrX + innerPad, qrY + innerPad, innerSz, innerSz);
        } else if (qrMeta?.qrValue?.trim()) {
          const matrix = generateDeterministicQrMatrix(qrMeta.qrValue.trim(), 21);
          const cell = innerSz / matrix.length;
          ctx.fillStyle = '#000000';
          for (let mr = 0; mr < matrix.length; mr++) {
            for (let mc = 0; mc < matrix[mr].length; mc++) {
              if (matrix[mr][mc]) {
                ctx.fillRect(qrX + innerPad + mc * cell, qrY + innerPad + mr * cell, cell, cell);
              }
            }
          }
        }
        ctx.textBaseline = 'top';
        ctx.textAlign = 'center';
        ctx.fillStyle = charcoal;
        ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(
          fitTextEllipsis(qrMeta?.qrLabel || 'Scan & Pay', qrSz + 10, (t) => ctx.measureText(t).width),
          qrX + qrSz / 2,
          qrY + qrSz + 3
        );
      }
    }

    // 5. Footer Band: Left 4 Orange Contact Icons + Right Authorized Signature + Bottom-Right Geometric Accent
    const trapH = isCompactH ? 38 : 50;
    const trapTopY = pageLogicalH - trapH;
    const trapLeftTopX = Math.round(logicalW * 0.65);
    const trapLeftBotX = trapLeftTopX - Math.round(trapH * 0.92);

    const sigW = Math.round(Math.min(165, contentW * 0.28));
    const sigRightX = padX + contentW;
    const contactRows: Array<{ icon: 'phone' | 'mail' | 'globe' | 'pin'; val: string }> = [
      { icon: 'phone' as const, val: payload.storePhone },
      { icon: 'mail' as const, val: payload.storeEmail },
      { icon: 'globe' as const, val: payload.storeWebsite },
      { icon: 'pin' as const, val: payload.storeAddress },
    ].filter((r) => Boolean(r.val));

    let cy = footerAreaTop + (isCompactH ? 8 : 14);
    const iconBox = isCompactH ? 16 : 20;
    const contactStepY = isCompactH ? 22 : 28;
    const contactMaxW = Math.max(
      140,
      Math.min(sigRightX - sigW - 18, trapLeftBotX - 24) - (padX + iconBox + 10)
    );
    contactRows.forEach((row) => {
      if (cy + iconBox > pageLogicalH - 6) return;
      ctx.fillStyle = orange;
      ctx.beginPath();
      ctx.roundRect(padX, cy, iconBox, iconBox, 4);
      ctx.fill();
      drawMiniIcon(ctx, row.icon, padX + iconBox / 2, cy + iconBox / 2, iconBox * 0.62);

      ctx.fillStyle = '#334155';
      ctx.font = `600 ${Math.round((isCompactH ? 10 : 11.5) * s)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        fitTextEllipsis(row.val, contactMaxW, (t) => ctx.measureText(t).width),
        padX + iconBox + 10,
        cy + iconBox / 2,
        contactMaxW
      );
      cy += contactStepY;
    });

    // Authorized Signature safely above bottom-right charcoal diagonal line
    const sigLineY = Math.min(footerAreaTop + (isCompactH ? 24 : 36), trapTopY - 30);
    ctx.strokeStyle = charcoal;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sigRightX - sigW, sigLineY);
    ctx.lineTo(sigRightX, sigLineY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = charcoal;
    ctx.font = '800 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      fitTextEllipsis(
        (payload.signatureName || payload.signatureTitle || 'AUTHORIZED SIGNATURE').toUpperCase(),
        sigW,
        (t) => ctx.measureText(t).width
      ),
      sigRightX - sigW / 2,
      sigLineY + 5
    );

    ctx.strokeStyle = charcoal;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(trapLeftBotX - 18, pageLogicalH);
    ctx.lineTo(trapLeftTopX - 10, trapTopY - 10);
    ctx.lineTo(logicalW, trapTopY - 10);
    ctx.stroke();

    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.moveTo(trapLeftTopX, trapTopY);
    ctx.lineTo(logicalW, trapTopY);
    ctx.lineTo(logicalW, pageLogicalH);
    ctx.lineTo(trapLeftBotX, pageLogicalH);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
    const jpegBase64 = jpegDataUrl.split(',')[1];
    const jpegBin = atob(jpegBase64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      jpegBytes,
      jpegBase64,
      pdfW: spec.pdfW,
      pdfH: spec.pdfH,
    };
  });

  return packCanvasesToPdfData(pageArtifacts, hdCanvasW, filenameBase);
}

function fmtBookNum(val: number, decimals = 2): string {
  const clean = round2(Number(val) || 0);
  if (decimals === 0) return String(Math.round(clean));
  return clean.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtBookPlainNum(val: number): string {
  const clean = round2(Number(val) || 0);
  return clean.toFixed(2);
}

function generateBookshopSaleInvoicePdf(
  payload: BookshopInvoicePrintPayload,
  spec: PaperSpec,
  filenameBase: string
): GeneratedPdfData {
  const logicalW = spec.logicalW;
  const pageLogicalH = spec.fixedHeight
    ? Math.round(logicalW * (spec.pdfH / spec.pdfW))
    : Math.max(1060, Math.round(logicalW * 1.414));
  const hdScale = spec.hdScale;
  const hdCanvasW = Math.round(logicalW * hdScale);
  const padX = Math.round(logicalW * 0.045);
  const contentW = logicalW - padX * 2;
  const s = Math.max(0.76, Math.min(1, logicalW / 960));
  const serif = 'Georgia, "Times New Roman", Times, serif';
  const isCompactH = pageLogicalH < 1080;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  const cols = computeBookshopTableColumns(padX, contentW, logicalW);
  const itemFontSz = Math.round((isCompactH ? 11.5 : 13.5) * s);
  const headerFontSz = Math.round((isCompactH ? 11.5 : 13) * s);
  const lineStep = Math.round(itemFontSz * 1.32);

  interface PreparedBookRow {
    item: BookshopInvoicePrintItem;
    nameLines: string[];
    rowH: number;
  }

  mCtx.font = `400 ${itemFontSz}px ${serif}`;
  const preparedRows: PreparedBookRow[] = payload.items.map((item) => {
    const nameLines = wrapTextToWidth(
      item.name,
      cols.nameMaxW,
      (t) => mCtx.measureText(t).width,
      { maxLines: 4 }
    );
    const linesCount = Math.max(1, nameLines.length);
    const rowH = Math.max(lineStep + 7, linesCount * lineStep + 6);
    return { item, nameLines: nameLines.length ? nameLines : [item.name], rowH };
  });

  // Measure header / meta / summary / footer heights cleanly
  const headerStoreH = Math.round((isCompactH ? 24 : 30) * s);
  const headerAddrH = payload.storeAddress || payload.storePhone ? Math.round((isCompactH ? 16 : 19) * s) : 0;
  const headerEmailH = payload.storeEmail ? Math.round((isCompactH ? 16 : 19) * s) : 0;
  const headerTitleH = Math.round((isCompactH ? 26 : 32) * s);
  const metaLineH = Math.round((isCompactH ? 17 : 21) * s);
  const metaLinesCount = Math.max(3, payload.customerCityOrAddress ? 3 : 2);
  const metaBlockH = metaLinesCount * metaLineH + Math.round(12 * s);
  const tableHeaderH = Math.round((isCompactH ? 28 : 34) * s);

  const summaryRows: Array<{
    label: string;
    mid?: string;
    value: string;
    dividerAbove?: 'thin' | 'thick';
    dividerBelow?: 'thin';
    boldValue?: boolean;
  }> = [
    { label: 'Total Amount', value: fmtBookNum(payload.totalAmount, 2) },
    {
      label: 'Disc',
      mid: `${payload.discPct.toFixed(2)}%`,
      value: fmtBookNum(payload.discAmount, 2),
    },
  ];
  if (Math.abs(payload.taxOrChargesAmount) > 0.009) {
    summaryRows.push({
      label: payload.taxOrChargesLabel || 'Tax / Charges',
      value: fmtBookNum(payload.taxOrChargesAmount, 2),
    });
  }
  if (payload.returnedAmount > 0.009) {
    summaryRows.push({
      label: 'Less Returned',
      value: `-${fmtBookNum(payload.returnedAmount, 2)}`,
    });
  }
  summaryRows.push({
    label: 'Previous Balance',
    value: fmtBookNum(payload.previousBalance, 2),
  });
  summaryRows.push({
    label: 'Balance',
    value: fmtBookNum(payload.balance, 2),
    dividerAbove: 'thin',
  });
  summaryRows.push({
    label: 'Cash Received',
    value: fmtBookNum(payload.cashReceived, 2),
  });
  summaryRows.push({
    label: 'Net Balance',
    value: fmtBookNum(payload.netBalance, 2),
    dividerAbove: 'thick',
    dividerBelow: 'thin',
    boldValue: true,
  });

  const sumLineH = Math.round((isCompactH ? 18 : 22) * s);
  const summaryBlockH =
    Math.round(14 * s) +
    summaryRows.length * sumLineH +
    Math.round(22 * s);
  const footerBlockH = Math.round((isCompactH ? 34 : 42) * s);

  const topPadY = Math.round((isCompactH ? 22 : 30) * s);
  const bottomPadY = Math.round((isCompactH ? 18 : 24) * s);
  const tableTopStartY =
    topPadY +
    headerStoreH +
    headerAddrH +
    headerEmailH +
    Math.round(6 * s) +
    headerTitleH +
    Math.round(6 * s) +
    metaBlockH +
    Math.round(8 * s);

  const bodyMaxYLastPage = pageLogicalH - bottomPadY - footerBlockH - summaryBlockH - Math.round(16 * s);
  const bodyMaxYContPage = pageLogicalH - bottomPadY - footerBlockH - Math.round(14 * s);
  const totalRowsH = preparedRows.reduce((sum, r) => sum + r.rowH, 0);

  // Paginate cleanly: if everything fits on 1 page, stay strictly 1 page!
  const pages: PreparedBookRow[][] = [];
  if (tableTopStartY + tableHeaderH + totalRowsH <= bodyMaxYLastPage || preparedRows.length === 0) {
    pages.push(preparedRows);
  } else {
    let idx = 0;
    while (idx < preparedRows.length) {
      const bucket: PreparedBookRow[] = [];
      let usedH = tableTopStartY + tableHeaderH;
      const limit = bodyMaxYContPage;
      while (idx < preparedRows.length) {
        const nextRow = preparedRows[idx];
        if (bucket.length > 0 && usedH + nextRow.rowH > limit) break;
        bucket.push(nextRow);
        usedH += nextRow.rowH;
        idx++;
      }
      pages.push(bucket);
    }
    // Check if last page's rows + summary fit above footer; if not, push an empty summary page
    const lastBucket = pages[pages.length - 1];
    const lastUsedH =
      tableTopStartY + tableHeaderH + lastBucket.reduce((acc, r) => acc + r.rowH, 0);
    if (lastUsedH > bodyMaxYLastPage) {
      pages.push([]);
    }
  }

  const totalPages = pages.length;

  const pageArtifacts = pages.map((pageRows, pageIdx) => {
    const isLastPage = pageIdx === totalPages - 1;
    const canvas = document.createElement('canvas');
    canvas.width = hdCanvasW;
    canvas.height = Math.round(pageLogicalH * hdScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(hdScale, hdScale);
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';

    let y = topPadY;

    // 1. Store Header (left-aligned bold underlined name, address+phone, Email)
    const storeFontSz = Math.round((isCompactH ? 21 : 25) * s);
    ctx.font = `700 ${storeFontSz}px ${serif}`;
    ctx.textAlign = 'left';
    const cleanStoreName = fitTextEllipsis(
      payload.storeName,
      contentW,
      (t) => ctx.measureText(t).width
    );
    ctx.fillText(cleanStoreName, padX, y);
    const storeNameW = Math.min(contentW, ctx.measureText(cleanStoreName).width);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(padX, y + storeFontSz + 2);
    ctx.lineTo(padX + storeNameW, y + storeFontSz + 2);
    ctx.stroke();
    y += headerStoreH;

    const subFontSz = Math.round((isCompactH ? 11 : 12.5) * s);
    const addrPhoneLine = [payload.storeAddress, payload.storePhone].filter(Boolean).join(', ');
    if (addrPhoneLine) {
      ctx.font = `400 ${subFontSz}px ${serif}`;
      ctx.fillText(
        fitTextEllipsis(addrPhoneLine, contentW, (t) => ctx.measureText(t).width),
        padX,
        y
      );
      y += headerAddrH;
    }

    if (payload.storeEmail) {
      ctx.font = `700 ${subFontSz}px ${serif}`;
      const lbl = 'Email ';
      ctx.fillText(lbl, padX, y);
      const lblW = ctx.measureText(lbl).width;
      ctx.font = `400 ${subFontSz}px ${serif}`;
      ctx.fillText(
        fitTextEllipsis(payload.storeEmail, Math.max(80, contentW - lblW), (t) =>
          ctx.measureText(t).width
        ),
        padX + lblW,
        y
      );
      y += headerEmailH;
    }

    y += Math.round(4 * s);

    // Centered bold "Sale Invoice" heading + full-width solid rule
    const titleFontSz = Math.round((isCompactH ? 17 : 20) * s);
    ctx.font = `700 ${titleFontSz}px ${serif}`;
    ctx.textAlign = 'center';
    ctx.fillText(payload.invoiceHeading || 'Sale Invoice', padX + contentW / 2, y);
    y += headerTitleH - Math.round(4 * s);

    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + contentW, y);
    ctx.stroke();
    y += Math.round(8 * s);

    // 2. Two-column Meta Block
    const metaStartY = y;
    const rightColX = padX + Math.round(contentW * 0.56);
    const leftLabelW = Math.round(52 * s);
    const rightLabelW = Math.round(108 * s);
    const metaFontSz = Math.round((isCompactH ? 12 : 14) * s);

    // Left: Code, M/S:, italic city/address
    let ly = metaStartY;
    ctx.textAlign = 'left';
    ctx.font = `700 ${metaFontSz}px ${serif}`;
    ctx.fillText('Code', padX, ly);
    ctx.font = `400 ${metaFontSz}px ${serif}`;
    ctx.fillText(
      payload.customerCode || '-',
      padX + leftLabelW,
      ly,
      Math.max(60, rightColX - padX - leftLabelW - 16)
    );
    ly += metaLineH;

    ctx.font = `700 ${metaFontSz}px ${serif}`;
    ctx.fillText('M/S:', padX, ly);
    ctx.font = `400 ${metaFontSz + 1}px ${serif}`;
    ctx.fillText(
      fitTextEllipsis(
        payload.customerName,
        Math.max(100, rightColX - padX - leftLabelW - 16),
        (t) => ctx.measureText(t).width
      ),
      padX + leftLabelW,
      ly
    );
    ly += metaLineH;

    if (payload.customerCityOrAddress) {
      ctx.font = `italic 400 ${Math.round(metaFontSz * 0.92)}px ${serif}`;
      ctx.fillText(
        fitTextEllipsis(
          payload.customerCityOrAddress,
          Math.max(100, rightColX - padX - leftLabelW - 16),
          (t) => ctx.measureText(t).width
        ),
        padX + leftLabelW,
        ly
      );
      ly += metaLineH;
    }

    // Right: Invoice No:, Invoice Date:, User:
    let ry = metaStartY;
    const rightMetaRows: Array<[string, string]> = [
      ['Invoice No:', payload.invoiceNo],
      ['Invoice Date:', payload.invoiceDateStr],
      ['User:', payload.userName || 'Administrator'],
    ];
    for (const [k, v] of rightMetaRows) {
      ctx.font = `700 ${metaFontSz}px ${serif}`;
      ctx.fillText(k, rightColX, ry);
      ctx.font = `400 ${metaFontSz}px ${serif}`;
      ctx.fillText(
        fitTextEllipsis(
          v,
          Math.max(80, padX + contentW - rightColX - rightLabelW),
          (t) => ctx.measureText(t).width
        ),
        rightColX + rightLabelW,
        ry
      );
      ry += metaLineH;
    }

    y = Math.max(ly, ry) + Math.round(5 * s);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + contentW, y);
    ctx.stroke();
    y += Math.round(4 * s);

    // 3. Nine-Column Table Header (no background fill, bottom border only)
    const headerTopY = y;
    const headerBotY = headerTopY + tableHeaderH;
    ctx.font = `700 ${headerFontSz}px ${serif}`;
    ctx.textBaseline = 'middle';
    const headerMidY = headerTopY + tableHeaderH / 2;

    ctx.textAlign = 'left';
    ctx.fillText('Sr.#', cols.srX, headerMidY, cols.srMaxW);
    ctx.fillText('Items Name', cols.nameX, headerMidY, cols.nameMaxW);

    ctx.textAlign = 'center';
    ctx.fillText('Packing', cols.packingX - cols.packingMaxW / 2, headerMidY, cols.packingMaxW);

    ctx.textAlign = 'right';
    ctx.fillText('Rate', cols.rateX, headerMidY, cols.rateMaxW);
    ctx.fillText('QTY', cols.qtyX, headerMidY, cols.qtyMaxW);

    // Stacked 2-line headers for Disc % and Disc Value just like reference PDF
    const lineOff = Math.round(headerFontSz * 0.56);
    ctx.fillText('Disc', cols.discPctX, headerMidY - lineOff, cols.discPctMaxW);
    ctx.fillText('%', cols.discPctX, headerMidY + lineOff, cols.discPctMaxW);
    ctx.fillText('Disc', cols.discValX, headerMidY - lineOff, cols.discValMaxW);
    ctx.fillText('Value', cols.discValX, headerMidY + lineOff, cols.discValMaxW);

    ctx.fillText('BNS', cols.bnsX, headerMidY, cols.bnsMaxW);
    ctx.fillText('Total', cols.totalX, headerMidY, cols.totalMaxW);

    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(padX, headerBotY);
    ctx.lineTo(padX + contentW, headerBotY);
    ctx.stroke();

    // Table Rows
    y = headerBotY + Math.round(5 * s);
    ctx.textBaseline = 'top';
    ctx.font = `400 ${itemFontSz}px ${serif}`;
    for (const row of pageRows) {
      const it = row.item;
      ctx.textAlign = 'left';
      ctx.fillText(String(it.srNo), cols.srX, y, cols.srMaxW);
      row.nameLines.forEach((ln, li) => {
        ctx.fillText(ln, cols.nameX, y + li * lineStep, cols.nameMaxW);
      });

      ctx.textAlign = 'center';
      ctx.fillText(
        fitTextEllipsis(it.packing, cols.packingMaxW, (t) => ctx.measureText(t).width),
        cols.packingX - cols.packingMaxW / 2,
        y
      );

      ctx.textAlign = 'right';
      ctx.fillText(fmtBookPlainNum(it.rate), cols.rateX, y, cols.rateMaxW);
      ctx.fillText(fmtBookPlainNum(it.qty), cols.qtyX, y, cols.qtyMaxW);
      ctx.fillText(fmtBookPlainNum(it.discPct), cols.discPctX, y, cols.discPctMaxW);
      ctx.fillText(fmtBookPlainNum(it.discValue), cols.discValX, y, cols.discValMaxW);
      ctx.fillText(fmtBookNum(it.bns, 0), cols.bnsX, y, cols.bnsMaxW);
      ctx.fillText(fmtBookPlainNum(it.total), cols.totalX, y, cols.totalMaxW);

      y += row.rowH;
    }

    // 4. Bottom Summary Block (anchored above footer on last page)
    const footerRuleY = pageLogicalH - bottomPadY - footerBlockH + Math.round(6 * s);
    if (isLastPage) {
      const summaryTopY = footerRuleY - summaryBlockH;
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(padX, summaryTopY);
      ctx.lineTo(padX + contentW, summaryTopY);
      ctx.stroke();

      ctx.strokeStyle = '#000000';
      let sy = summaryTopY + Math.round(10 * s);
      const sumFontSz = Math.round((isCompactH ? 12 : 14) * s);
      ctx.font = `400 ${sumFontSz}px ${serif}`;
      ctx.textAlign = 'left';
      ctx.fillText(`Total Items    ${payload.totalItemsCount}`, padX + Math.round(8 * s), sy);

      const sumBoxL = padX + Math.round(contentW * 0.52);
      const sumBoxR = padX + contentW - Math.round(8 * s);
      const sumMidR = sumBoxL + Math.round((sumBoxR - sumBoxL) * 0.62);

      for (const sr of summaryRows) {
        if (sr.dividerAbove) {
          ctx.lineWidth = sr.dividerAbove === 'thick' ? 1.8 : 0.9;
          ctx.beginPath();
          ctx.moveTo(sumBoxL - Math.round(10 * s), sy - 2);
          ctx.lineTo(sumBoxR + Math.round(6 * s), sy - 2);
          ctx.stroke();
          sy += Math.round(3 * s);
        }

        ctx.textAlign = 'left';
        ctx.font = `700 ${sumFontSz}px ${serif}`;
        ctx.fillText(sr.label, sumBoxL, sy);

        if (sr.mid) {
          ctx.textAlign = 'right';
          ctx.font = `400 ${Math.round(sumFontSz * 0.85)}px ${serif}`;
          ctx.fillText(sr.mid, sumMidR, sy + 1);
        }

        ctx.textAlign = 'right';
        ctx.font = `${sr.boldValue ? 700 : 400} ${sumFontSz}px ${serif}`;
        ctx.fillText(sr.value, sumBoxR, sy);

        sy += sumLineH;

        if (sr.dividerBelow) {
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sumBoxL - Math.round(10 * s), sy - 2);
          ctx.lineTo(sumBoxR + Math.round(6 * s), sy - 2);
          ctx.stroke();
        }
      }
    }

    // 5. Footer Rule + Store Footer + Page X of Y (no third-party vendor branding)
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(padX, footerRuleY);
    ctx.lineTo(padX + contentW, footerRuleY);
    ctx.stroke();

    const footFontSz = Math.round((isCompactH ? 10 : 11.5) * s);
    ctx.font = `400 ${footFontSz}px ${serif}`;
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'left';
    const pageText = `Page ${pageIdx + 1} of ${totalPages}`;
    const pageTextW = ctx.measureText(pageText).width;
    const footerMaxW = Math.max(120, contentW - pageTextW - 24);
    const footLines = wrapTextToWidth(
      payload.storeFooter,
      footerMaxW,
      (t) => ctx.measureText(t).width,
      { maxLines: 2 }
    );
    footLines.forEach((ln, li) => {
      ctx.fillText(ln, padX, footerRuleY + Math.round(7 * s) + li * Math.round(footFontSz * 1.25));
    });
    ctx.textAlign = 'right';
    ctx.fillText(pageText, padX + contentW, footerRuleY + Math.round(7 * s));

    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
    const jpegBase64 = jpegDataUrl.split(',')[1];
    const jpegBin = atob(jpegBase64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      jpegBytes,
      jpegBase64,
      pdfW: spec.pdfW,
      pdfH: spec.pdfH,
    };
  });

  return packCanvasesToPdfData(pageArtifacts, hdCanvasW, filenameBase);
}

export function generate80mmPdf(
  doc: ActivePrintDocument,
  assets?: PdfAssetOptions,
  themeOverride?: InvoicePrintTheme
): GeneratedPdfData {
  const effectiveTheme: InvoicePrintTheme = themeOverride || doc.defaultTheme || 'thermal_80mm';
  const spec = getPaperSpec(effectiveTheme);
  const filenameBase = (doc.filenameBase || 'Store_Receipt').replace(/[^A-Za-z0-9_-]/g, '_');

  if (
    doc.khataStatement &&
    effectiveTheme !== 'thermal_80mm' &&
    effectiveTheme !== 'thermal_58mm'
  ) {
    return generateBoxedKhataStatementPdf(doc.khataStatement, spec, filenameBase);
  }

  if (
    doc.distributorBill &&
    effectiveTheme !== 'thermal_80mm' &&
    effectiveTheme !== 'thermal_58mm'
  ) {
    return generateDistributorReceiptPadPdf(doc.distributorBill, spec, filenameBase, assets, {
      qrValue: doc.paymentQrValue,
      qrLabel: doc.paymentQrLabel,
    });
  }

  if (
    doc.groceryInvoice &&
    effectiveTheme !== 'thermal_80mm' &&
    effectiveTheme !== 'thermal_58mm'
  ) {
    return generateGroceryHexInvoicePdf(doc.groceryInvoice, spec, filenameBase, assets, {
      qrValue: doc.paymentQrValue,
      qrLabel: doc.paymentQrLabel,
    });
  }

  if (
    doc.bookshopInvoice &&
    effectiveTheme !== 'thermal_80mm' &&
    effectiveTheme !== 'thermal_58mm'
  ) {
    return generateBookshopSaleInvoicePdf(doc.bookshopInvoice, spec, filenameBase);
  }

  const logicalW = spec.logicalW;
  const hdScale = spec.hdScale;
  const hdCanvasW = Math.round(logicalW * hdScale);
  const padX = spec.padX;
  const maxTextW = logicalW - padX * 2;
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  const isThermal = effectiveTheme === 'thermal_80mm' || effectiveTheme === 'thermal_58mm';
  const fontFamily = isThermal ? '"IBM Plex Mono", monospace' : '"Plus Jakarta Sans", system-ui, sans-serif';
  const minColGap = Math.max(10, Math.round(14 * spec.fontScale));
  const measureWidth = (text: string) => mCtx.measureText(text).width;

  const buildLayoutAtScale = (fitScale: number) => {
    const effFontScale = spec.fontScale * fitScale;
    const effMinColGap = Math.max(8, Math.round(14 * effFontScale));
    const entries: WrappedEntry[] = [];

    for (const item of doc.lines) {
      if (item.hr) {
        entries.push({
          hr: true,
          size: Math.max(9, Math.round(12 * effFontScale)),
          h: Math.max(9, Math.round(16 * effFontScale)),
        });
        continue;
      }

      const sz = Math.max(7.5, Math.round((item.size || 15) * effFontScale * 10) / 10);
      mCtx.font = `${item.bold ? 'bold ' : ''}${sz}px ${fontFamily}`;

      if (item.left !== undefined) {
        const pairRows = layoutTwoColumnRow(
          item.left,
          item.right || '',
          maxTextW,
          effMinColGap,
          measureWidth
        );
        pairRows.forEach((row, rIdx) => {
          const isLast = rIdx === pairRows.length - 1;
          entries.push({
            left: row.left,
            right: row.right,
            bold: item.bold,
            size: sz,
            h: sz + Math.max(3, Math.round((isLast ? 9 : 6) * effFontScale)),
          });
        });
      } else {
        const rawText = String(item.text || '');
        if (isDecorativeRuleLine(rawText)) {
          entries.push({
            doubleHr: true,
            size: Math.max(9, Math.round(12 * effFontScale)),
            h: Math.max(9, Math.round(16 * effFontScale)),
          });
          continue;
        }

        const wrappedLines = wrapTextToWidth(rawText, maxTextW, measureWidth, {
          preserveIndent: item.align !== 'center',
        });
        wrappedLines.forEach((lineTxt, lIdx) => {
          const isLast = lIdx === wrappedLines.length - 1;
          entries.push({
            text: lineTxt,
            align: item.align || 'left',
            bold: item.bold,
            size: sz,
            h: sz + Math.max(3, Math.round((isLast ? 9 : 6) * effFontScale)),
          });
        });
      }
    }

    const preloadedQrImg =
      assets?.qrImage && (assets.qrImage.naturalWidth || assets.qrImage.width) > 0
        ? assets.qrImage
        : null;
    const qrText = doc.paymentQrValue?.trim() || '';
    const shouldDrawQr = Boolean(preloadedQrImg || qrText);
    const qrLabel = (doc.paymentQrLabel || 'Scan & Pay').trim();
    const qrBoxSize = Math.round(
      Math.min(maxTextW * 0.62, 188 * Math.min(1.15, spec.fontScale) * Math.max(0.74, fitScale))
    );
    const qrLabelFontSz = Math.max(9, Math.round(13.5 * effFontScale));
    const qrValueFontSz = Math.max(8, Math.round(10.5 * effFontScale));
    mCtx.font = `bold ${qrLabelFontSz}px ${fontFamily}`;
    const qrLabelLines = shouldDrawQr
      ? wrapTextToWidth(qrLabel, maxTextW, measureWidth, { maxLines: 2 })
      : [];
    mCtx.font = `${qrValueFontSz}px ${fontFamily}`;
    const qrValueLines =
      shouldDrawQr && !preloadedQrImg && qrText
        ? wrapTextToWidth(qrText, maxTextW, measureWidth, { maxLines: 2 })
        : [];

    const qrBlockH = shouldDrawQr
      ? 18 +
        qrBoxSize +
        8 +
        qrLabelLines.length * (qrLabelFontSz + 4) +
        (qrValueLines.length > 0 ? 4 + qrValueLines.length * (qrValueFontSz + 3) : 0) +
        6
      : 0;

    return {
      entries,
      preloadedQrImg,
      qrText,
      shouldDrawQr,
      qrBoxSize,
      qrLabelFontSz,
      qrValueFontSz,
      qrLabelLines,
      qrValueLines,
      qrBlockH,
    };
  };

  const fixedLogicalH = spec.fixedHeight
    ? Math.round(logicalW * (spec.pdfH / spec.pdfW))
    : Math.floor(14000 / hdScale);
  const MAX_PAGE_H = fixedLogicalH;
  const topMargin = isThermal ? 22 : 34;
  const bottomMargin = isThermal ? 22 : 40;

  let layout = buildLayoutAtScale(1);

  if (spec.fixedHeight) {
    const availBodyH = MAX_PAGE_H - topMargin - bottomMargin;
    const rawEntriesH = layout.entries.reduce((sum, e) => sum + e.h, 0);
    const rawNeededH = rawEntriesH + (layout.shouldDrawQr ? 4 + layout.qrBlockH : 0);
    const singlePageScale = computeSinglePageFitScale(rawNeededH, availBodyH, {
      minScale: effectiveTheme === 'a4_landscape' ? 0.54 : 0.58,
      maxExpandRatio: effectiveTheme === 'a4_landscape' ? 1.98 : 1.76,
    });
    if (singlePageScale !== null && singlePageScale < 1) {
      layout = buildLayoutAtScale(singlePageScale);
      // Guarantee exact 1-page fit if word-wrapping changed line count slightly
      const postEntriesH = layout.entries.reduce((sum, e) => sum + e.h, 0);
      const postQrH = layout.shouldDrawQr ? 4 + layout.qrBlockH : 0;
      const maxEntriesTarget = availBodyH - postQrH;
      if (postEntriesH > maxEntriesTarget && postEntriesH > 0) {
        const tighten = (maxEntriesTarget / postEntriesH) * 0.985;
        layout.entries.forEach((e) => {
          e.h = Math.max(e.size + 1.5, e.h * tighten);
        });
      }
    }
  }

  const {
    entries: wrappedEntries,
    preloadedQrImg,
    qrText,
    shouldDrawQr,
    qrBoxSize,
    qrLabelFontSz,
    qrValueFontSz,
    qrLabelLines,
    qrValueLines,
    qrBlockH,
  } = layout;

  const pages: Array<{
    entries: WrappedEntry[];
    totalH: number;
    hasQrFooter?: boolean;
    qrStartY?: number;
  }> = [];
  let currentEntries: WrappedEntry[] = [];
  let currentH = topMargin;

  for (const entry of wrappedEntries) {
    if (currentEntries.length > 0 && currentH + entry.h + bottomMargin > MAX_PAGE_H) {
      pages.push({
        entries: currentEntries,
        totalH: spec.fixedHeight ? fixedLogicalH : currentH + bottomMargin,
      });
      currentEntries = [entry];
      currentH = topMargin + entry.h;
    } else {
      currentEntries.push(entry);
      currentH += entry.h;
    }
  }
  if (currentEntries.length > 0 || pages.length === 0) {
    pages.push({
      entries: currentEntries,
      totalH: spec.fixedHeight ? fixedLogicalH : Math.max(240, currentH + bottomMargin),
    });
  }

  if (shouldDrawQr) {
    const lastPage = pages[pages.length - 1];
    const qrStartY = currentH + 4;
    if (qrStartY + qrBlockH + bottomMargin <= MAX_PAGE_H || !spec.fixedHeight) {
      lastPage.hasQrFooter = true;
      lastPage.qrStartY = qrStartY;
      lastPage.totalH = spec.fixedHeight
        ? fixedLogicalH
        : Math.max(240, Math.min(MAX_PAGE_H, qrStartY + qrBlockH + bottomMargin));
    } else {
      // Slightly tighten last page spacing so QR stays on the same page instead of making an empty QR-only page
      const extraNeeded = qrStartY + qrBlockH + bottomMargin - MAX_PAGE_H;
      const lastEntriesH = lastPage.entries.reduce((s, e) => s + e.h, 0);
      if (lastPage.entries.length > 0 && extraNeeded <= lastEntriesH * 0.25) {
        const tighten = Math.max(0.75, (lastEntriesH - extraNeeded - 4) / lastEntriesH);
        let newY = topMargin;
        lastPage.entries.forEach((e) => {
          e.h = Math.max(e.size + 1.5, e.h * tighten);
          newY += e.h;
        });
        lastPage.hasQrFooter = true;
        lastPage.qrStartY = newY + 4;
      } else {
        pages.push({
          entries: [],
          totalH: spec.fixedHeight ? fixedLogicalH : Math.max(300, topMargin + qrBlockH + bottomMargin),
          hasQrFooter: true,
          qrStartY: topMargin,
        });
      }
    }
  }

  const pageArtifacts = pages.map((page, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = hdCanvasW;
    canvas.height = Math.round(page.totalH * hdScale);
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.scale(hdScale, hdScale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, logicalW, page.totalH);

    if (!isThermal) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(18, 18, logicalW - 36, page.totalH - 36);
    }

    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    let y = topMargin;
    for (const entry of page.entries) {
      if (entry.hr || entry.doubleHr) {
        ctx.save();
        if (isThermal && !entry.doubleHr) ctx.setLineDash([6, 4]);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = isThermal ? 1.4 : 1.2;
        const midY = y + Math.round(entry.h / 2);
        ctx.beginPath();
        if (entry.doubleHr) {
          ctx.moveTo(padX, midY - 2);
          ctx.lineTo(logicalW - padX, midY - 2);
          ctx.moveTo(padX, midY + 2);
          ctx.lineTo(logicalW - padX, midY + 2);
        } else {
          ctx.moveTo(padX, midY);
          ctx.lineTo(logicalW - padX, midY);
        }
        ctx.stroke();
        ctx.restore();
        y += entry.h;
        continue;
      }

      ctx.font = `${entry.bold ? 'bold ' : ''}${entry.size}px ${fontFamily}`;
      if (entry.left !== undefined) {
        if (entry.left) {
          ctx.textAlign = 'left';
          const rightW = entry.right ? ctx.measureText(entry.right).width : 0;
          const leftMaxW = entry.right
            ? Math.max(40, maxTextW - rightW - minColGap)
            : maxTextW;
          ctx.fillText(entry.left, padX, y, leftMaxW);
        }
        if (entry.right) {
          ctx.textAlign = 'right';
          ctx.fillText(entry.right, logicalW - padX, y, maxTextW);
        }
      } else if (entry.align === 'center') {
        ctx.textAlign = 'center';
        ctx.fillText(entry.text || '', logicalW / 2, y, maxTextW);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(entry.text || '', padX, y, maxTextW);
      }
      y += entry.h;
    }

    if (page.hasQrFooter) {
      const qrY = page.qrStartY ?? y + 4;
      ctx.save();
      if (isThermal) ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(padX, qrY + 8);
      ctx.lineTo(logicalW - padX, qrY + 8);
      ctx.stroke();
      ctx.restore();

      const boxX = (logicalW - qrBoxSize) / 2;
      const boxY = qrY + 20;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(boxX, boxY, qrBoxSize, qrBoxSize);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(boxX, boxY, qrBoxSize, qrBoxSize);

      const innerPad = 8;
      const innerSize = qrBoxSize - innerPad * 2;
      if (preloadedQrImg) {
        const iw = preloadedQrImg.naturalWidth || preloadedQrImg.width;
        const ih = preloadedQrImg.naturalHeight || preloadedQrImg.height;
        const fitScale = Math.min(innerSize / iw, innerSize / ih);
        const dw = iw * fitScale;
        const dh = ih * fitScale;
        const dx = boxX + (qrBoxSize - dw) / 2;
        const dy = boxY + (qrBoxSize - dh) / 2;
        ctx.drawImage(preloadedQrImg, dx, dy, dw, dh);
      } else if (qrText) {
        const matrix = generateDeterministicQrMatrix(qrText, 21);
        const cellSize = innerSize / matrix.length;
        ctx.fillStyle = '#000000';
        for (let r = 0; r < matrix.length; r++) {
          for (let c = 0; c < matrix[r].length; c++) {
            if (matrix[r][c]) {
              ctx.fillRect(
                boxX + innerPad + c * cellSize,
                boxY + innerPad + r * cellSize,
                cellSize,
                cellSize
              );
            }
          }
        }
      }

      let labelY = boxY + qrBoxSize + 10;
      ctx.fillStyle = '#000000';
      ctx.font = `bold ${qrLabelFontSz}px ${fontFamily}`;
      ctx.textAlign = 'center';
      for (const ln of qrLabelLines) {
        ctx.fillText(ln, logicalW / 2, labelY, maxTextW);
        labelY += qrLabelFontSz + 5;
      }

      if (qrValueLines.length > 0) {
        labelY += 4;
        ctx.fillStyle = '#334155';
        ctx.font = `${qrValueFontSz}px ${fontFamily}`;
        for (const vln of qrValueLines) {
          ctx.fillText(vln, logicalW / 2, labelY, maxTextW);
          labelY += qrValueFontSz + 4;
        }
      }
    }

    if (!isThermal && pages.length > 1) {
      ctx.fillStyle = '#64748b';
      ctx.font = `600 ${Math.max(10, Math.round(10.5 * spec.fontScale))}px ${fontFamily}`;
      ctx.textAlign = 'right';
      ctx.fillText(`Page ${pageIdx + 1} of ${pages.length}`, logicalW - padX, page.totalH - 34);
    }

    ctx.restore();

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.97);
    const jpegBase64 = jpegDataUrl.split(',')[1];
    const jpegBin = atob(jpegBase64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    const pdfW = spec.pdfW;
    const pdfH = spec.fixedHeight
      ? spec.pdfH
      : Math.max(180, round2(pdfW * (page.totalH / logicalW)));
    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      jpegBytes,
      jpegBase64,
      pdfW,
      pdfH,
    };
  });

  return packCanvasesToPdfData(pageArtifacts, hdCanvasW, filenameBase);
}

function loadQrImageForCanvas(safeUrl: string): Promise<HTMLImageElement | null> {
  if (!safeUrl || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), 2500);
    const img = new Image();
    img.onload = () => finish((img.naturalWidth || img.width) > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = safeUrl;
  });
}

export async function generate80mmPdfWithAssets(
  doc: ActivePrintDocument,
  themeOverride?: InvoicePrintTheme
): Promise<GeneratedPdfData> {
  const safeQrUrl = sanitizePaymentQrImageUrl(doc.paymentQrImageUrl);
  const safeLogoUrl = sanitizePaymentQrImageUrl(
    doc.distributorBill?.storeLogoUrl || doc.groceryInvoice?.storeLogoUrl
  );
  const [qrImage, logoImage] = await Promise.all([
    safeQrUrl ? loadQrImageForCanvas(safeQrUrl) : Promise.resolve(null),
    safeLogoUrl ? loadQrImageForCanvas(safeLogoUrl) : Promise.resolve(null),
  ]);
  return generate80mmPdf(doc, { qrImage, logoImage }, themeOverride);
}

export const generatePrintMedia = generate80mmPdf;
export const generatePrintMediaWithAssets = generate80mmPdfWithAssets;

export function buildVyaparDocPrintDoc(
  doc: BillingDoc | PurchaseDoc,
  store: StoreSettings,
  currency: CurrencyCode,
  vyaparSettings?: VyaparSettings
): ActivePrintDocument {
  const isPurchase =
    doc.docType === 'purchase_bill' ||
    doc.docType === 'purchase_order' ||
    doc.docType === 'purchase_return' ||
    doc.docType === 'payment_out';

  const typeTitles: Record<string, string> = {
    estimate: 'ESTIMATE / QUOTATION',
    proforma: 'PROFORMA INVOICE',
    sale_order: 'SALE ORDER',
    delivery_challan: 'DELIVERY CHALLAN',
    sale_return: 'SALE RETURN / CREDIT NOTE',
    purchase_bill: 'PURCHASE BILL',
    purchase_order: 'PURCHASE ORDER',
    purchase_return: 'PURCHASE RETURN / DEBIT NOTE',
    payment_out: 'SUPPLIER PAYMENT VOUCHER',
  };

  const titleLabel = typeTitles[doc.docType] || doc.docType.toUpperCase();
  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 14 }] : []),
    ...(store.phone ? [{ text: `Tel: ${store.phone}`, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    { text: titleLabel, bold: true, align: 'center', size: 16 },
    { left: `Doc No: ${doc.docNumber}`, right: `Date: ${doc.date.slice(0, 10)}`, bold: true, size: 14 },
    ...(doc.dueDate ? [{ left: `Due Date: ${doc.dueDate}`, right: `Status: ${doc.status.toUpperCase()}`, size: 13 }] : []),
    ...(!isPurchase && (doc as BillingDoc).linkedSaleId
      ? [{ left: 'Original Invoice:', right: (doc as BillingDoc).linkedSaleId!, bold: true, size: 13 }]
      : !isPurchase && doc.docType === 'sale_return'
      ? [{ left: 'Return Type:', right: 'Direct Item Return (No Invoice)', bold: true, size: 13 }]
      : []),
    ...(!isPurchase && doc.docType === 'sale_return' && (doc as BillingDoc).refundMethod
      ? [
          {
            left: 'Refund Mode:',
            right:
              (doc as BillingDoc).refundMethod === 'khata'
                ? 'Khata Credit'
                : (doc as BillingDoc).refundMethod === 'bank'
                ? `Bank (${(doc as BillingDoc).bankAccountName || 'Account'})`
                : 'Cash Refund',
            bold: true,
            size: 13,
          },
        ]
      : []),
    ...(isPurchase && doc.docType === 'purchase_return' && (doc as PurchaseDoc).linkedBillId
      ? [{ left: 'Original Bill:', right: (doc as PurchaseDoc).linkedBillId!, bold: true, size: 13 }]
      : []),
    ...(isPurchase && doc.docType === 'purchase_return' && (doc as PurchaseDoc).refundSettlement
      ? [
          {
            left: 'Settlement:',
            right:
              (doc as PurchaseDoc).refundSettlement === 'credit'
                ? 'Supplier Payable / Khata'
                : (doc as PurchaseDoc).refundSettlement === 'bank'
                ? 'Bank Refund'
                : 'Cash Refund',
            bold: true,
            size: 13,
          },
        ]
      : []),
    {
      text: `${isPurchase ? 'Supplier' : 'Party'}: ${isPurchase ? (doc as PurchaseDoc).supplierName : (doc as BillingDoc).partyName}`,
      bold: true,
      size: 15,
    },
    ...(isPurchase
      ? (doc as PurchaseDoc).supplierPhone
        ? [{ text: `Phone: ${(doc as PurchaseDoc).supplierPhone}`, size: 13 }]
        : []
      : (doc as BillingDoc).partyPhone
      ? [{ text: `Phone: ${(doc as BillingDoc).partyPhone}`, size: 13 }]
      : []),
    ...(!isPurchase && ((doc as BillingDoc).ewayBillNo || (doc as BillingDoc).vehicleNo)
      ? [
          {
            left: (doc as BillingDoc).ewayBillNo ? `E-Way: ${(doc as BillingDoc).ewayBillNo}` : '',
            right: (doc as BillingDoc).vehicleNo ? `Vehicle: ${(doc as BillingDoc).vehicleNo}` : '',
            size: 13,
          },
        ]
      : []),
    { hr: true },
  ];

  if (doc.docType === 'payment_out') {
    const p = doc as PurchaseDoc;
    lines.push({ left: 'Payment Mode:', right: p.paymentMode, bold: true, size: 15 });
    if (p.linkedBillId) lines.push({ left: 'Linked Bill:', right: p.linkedBillId, size: 14 });
    lines.push({ left: 'AMOUNT PAID:', right: formatMoney(p.amountPaid || p.grandTotal, currency), bold: true, size: 18 });
  } else {
    (doc.items || []).forEach((it, idx) => {
      const unitRate = isPurchase ? it.cost : it.price;
      const lineTotal = round2(unitRate * it.qty * (1 - (('discPct' in it ? it.discPct : 0) || 0) / 100));
      lines.push({
        text: `${idx + 1}. ${it.name}${it.hsnCode ? ` [HSN ${it.hsnCode}]` : ''}`,
        bold: true,
        size: 14,
      });
      lines.push({
        left: `  ${it.qty} x ${formatMoney(unitRate, currency)}${it.taxRate ? ` (+${it.taxRate}% GST)` : ''}`,
        right: formatMoney(lineTotal, currency),
        size: 13,
      });
    });
    lines.push({ hr: true });
    lines.push({ left: 'Subtotal:', right: formatMoney(doc.subtotal, currency), size: 14 });
    if (doc.discountAmount > 0) {
      lines.push({ left: 'Discount:', right: `-${formatMoney(doc.discountAmount, currency)}`, size: 14 });
    }
    if (doc.taxAmount > 0) {
      lines.push({ left: 'GST / Tax:', right: formatMoney(doc.taxAmount, currency), size: 14 });
    }
    lines.push({ hr: true });
    lines.push({ left: 'GRAND TOTAL:', right: formatMoney(doc.grandTotal, currency), bold: true, size: 18 });
    if (isPurchase && doc.docType !== 'purchase_order') {
      const p = doc as PurchaseDoc;
      lines.push({ left: 'Amount Paid:', right: formatMoney(p.amountPaid, currency), size: 14 });
      lines.push({ left: 'Balance Due:', right: formatMoney(p.balanceDue, currency), bold: true, size: 15 });
    }
  }

  if (doc.notes) {
    lines.push({ hr: true });
    lines.push({ text: `Notes: ${doc.notes}`, size: 13 });
  }
  if (!isPurchase && vyaparSettings?.termsAndConditions?.trim()) {
    lines.push({ hr: true });
    lines.push({ text: vyaparSettings.termsAndConditions.trim(), size: 12 });
  }
  if (vyaparSettings?.signatureName?.trim()) {
    lines.push({
      left: 'Authorized Signatory:',
      right: vyaparSettings.signatureName.trim(),
      bold: true,
      size: 13,
    });
  }
  lines.push({ hr: true });
  lines.push({ text: store.footer || 'Thank you!', align: 'center', size: 13 });

  const qrRaw = !isPurchase ? vyaparSettings?.paymentQrValue?.trim() || '' : '';
  const qrImg = !isPurchase ? sanitizePaymentQrImageUrl(vyaparSettings?.paymentQrImageUrl) : '';
  const hasAnyQr = Boolean(qrImg || qrRaw);

  const isGroceryHexBillingDoc =
    !isPurchase && vyaparSettings?.invoiceHeaderStyle === 'grocery_hex_orange';

  const isBookshopBillingDoc =
    !isPurchase && vyaparSettings?.invoiceHeaderStyle === 'bookshop_sale_invoice';

  const groceryInvoice: GroceryInvoicePrintPayload | undefined = isGroceryHexBillingDoc
    ? (() => {
        const b = doc as BillingDoc;
        const storeName = (store.name || 'GROCERY SUPER MART').trim();
        const { firstPart, secondPart } = splitCompanyNameParts(storeName);
        return {
          storeName,
          storeFirstPart: firstPart,
          storeSecondPart: secondPart,
          storeTagline: (store.tagline || 'Fresh Groceries & Daily Essentials').trim(),
          ...(sanitizePaymentQrImageUrl(store.logoImageUrl)
            ? { storeLogoUrl: sanitizePaymentQrImageUrl(store.logoImageUrl) }
            : {}),
          storePhone: (store.phone || '+92 300 1234567').trim(),
          storeEmail: (store.email || 'info@grocerymart.com').trim(),
          storeWebsite: (store.website || 'www.grocerymart.com').trim(),
          storeAddress: (store.address || 'Main Market, Commercial Area').trim(),
          storeNtn: (store.ntn || '').trim(),
          storeLicense: (store.license || '').trim(),
          invoiceNo: b.docNumber,
          dateStr: formatGroceryInvoiceDate(b.date),
          customerName: b.partyName || 'Customer',
          customerPhone: (b.partyPhone || '').trim(),
          invoiceHeading:
            b.docType === 'estimate'
              ? 'ESTIMATE'
              : b.docType === 'proforma'
              ? 'PROFORMA'
              : b.docType === 'delivery_challan'
              ? 'CHALLAN'
              : b.docType === 'sale_return'
              ? 'SALE RETURN / CREDIT NOTE'
              : 'INVOICE',
          items: (b.items || []).map((it) => {
            const lineNet = round2(it.price * it.qty * (1 - (it.discPct || 0) / 100));
            return {
              description: it.name,
              priceFormatted: formatMoney(it.price, currency),
              qtyText: String(it.qty),
              totalFormatted: formatMoney(lineNet, currency),
            };
          }),
          subtotalFormatted: formatMoney(b.subtotal, currency),
          discountFormatted:
            b.discountAmount > 0.009 ? `-${formatMoney(b.discountAmount, currency)}` : '',
          shippingFormatted: formatMoney(0, currency),
          taxLabel: 'Tax Rate',
          taxFormatted: formatMoney(b.taxAmount, currency),
          grandTotalFormatted: formatMoney(b.grandTotal, currency),
          paymentMode: b.status ? b.status.toUpperCase() : 'INVOICE',
          paymentStatus: b.dueDate ? `Due: ${b.dueDate}` : b.status.toUpperCase(),
          paymentAccount: (vyaparSettings?.invoiceBankAccount || '').trim(),
          paymentAccountName: (vyaparSettings?.invoiceBankAccountName || storeName).trim(),
          paymentBankDetails: (vyaparSettings?.invoiceBankDetails || 'Bank / Cash Counter').trim(),
          signatureName: (vyaparSettings?.signatureName || '').trim(),
          signatureTitle: 'AUTHORIZED SIGNATURE',
          termsText: (vyaparSettings?.termsAndConditions || b.notes || store.footer || '').trim(),
          accentHex: resolveGroceryAccentHex(vyaparSettings),
          darkHex: '#1F242B',
        };
      })()
    : undefined;

  const bookshopInvoice: BookshopInvoicePrintPayload | undefined = isBookshopBillingDoc
    ? (() => {
        const b = doc as BillingDoc;
        const items: BookshopInvoicePrintItem[] = (b.items || []).map((it, idx) => {
          const rate = round2(Number(it.price) || 0);
          const qty = Number(it.qty) || 0;
          const lineGross = round2(rate * qty);
          const discPct = round2(Math.max(0, Number(it.discPct) || 0));
          const discValue = round2(lineGross * (discPct / 100));
          const total = round2(Math.max(0, lineGross - discValue));
          return {
            srNo: idx + 1,
            name: String(it.name || '').trim() || 'Item',
            packing: '1',
            rate,
            qty,
            discPct,
            discValue,
            bns: 0,
            total,
          };
        });
        const sumLineTotals = round2(items.reduce((acc, it) => acc + it.total, 0));
        const discAmount = round2(Math.max(0, Number(b.discountAmount) || 0));
        const discPct = sumLineTotals > 0 && discAmount > 0 ? round2((discAmount / sumLineTotals) * 100) : 0;
        const taxAmt = round2(Number(b.taxAmount) || 0);
        const balance = round2(Math.max(0, sumLineTotals - discAmount + taxAmt));
        const headingMap: Record<string, string> = {
          estimate: 'Estimate / Quotation',
          proforma: 'Proforma Invoice',
          sale_order: 'Sale Order',
          delivery_challan: 'Delivery Challan',
          sale_return: 'Sale Return',
        };
        return {
          storeName: (store.name || 'BOOK SHOP').trim(),
          storeAddress: (store.address || '').trim(),
          storePhone: (store.phone || '').trim(),
          storeEmail: (store.email || '').trim(),
          storeFooter:
            [store.footer, vyaparSettings?.customBillFooterMessage]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
              .join(' · ') || 'Thank you for your business!',
          invoiceHeading: headingMap[b.docType] || 'Sale Invoice',
          customerCode: (b.partyPhone || '').trim(),
          customerName: (b.partyName || 'Customer').trim(),
          customerCityOrAddress: (b.notes || '').trim(),
          invoiceNo: b.docNumber,
          invoiceDateStr: formatBookshopInvoiceDate(b.date),
          userName: (vyaparSettings?.signatureName || 'Administrator').trim(),
          currency,
          items,
          totalItemsCount: items.length,
          totalAmount: sumLineTotals,
          discPct,
          discAmount,
          ...(taxAmt > 0.009 ? { taxOrChargesLabel: 'GST / Tax' } : {}),
          taxOrChargesAmount: taxAmt,
          returnedAmount: 0,
          previousBalance: 0,
          balance,
          cashReceived: 0,
          netBalance: balance,
        };
      })()
    : undefined;

  const resolvedTheme = resolveEffectivePrintTheme(
    vyaparSettings?.printPaperMode ??
      (vyaparSettings?.invoicePrintTheme && vyaparSettings.invoicePrintTheme !== 'thermal_80mm'
        ? vyaparSettings.invoicePrintTheme
        : 'auto'),
    {
      hasGroceryInvoice: isGroceryHexBillingDoc,
      hasBookshopInvoice: isBookshopBillingDoc,
      defaultTheme:
        isGroceryHexBillingDoc || isBookshopBillingDoc
          ? 'a4_gst'
          : vyaparSettings?.invoicePrintTheme || 'thermal_80mm',
      fallbackTheme: 'thermal_80mm',
    }
  );

  return {
    type: 'vyapar_doc',
    title: `${titleLabel} — ${doc.docNumber}`,
    filenameBase: `${
      isGroceryHexBillingDoc
        ? `${sanitizeDriveFilenamePart(store.name || 'Store')}_Invoice`
        : isBookshopBillingDoc
        ? `${sanitizeDriveFilenamePart(store.name || 'Store')}_Sale_Invoice`
        : sanitizeDriveFilenamePart(store.name || 'Store')
    }_${doc.docNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    lines,
    ...(qrImg ? { paymentQrImageUrl: qrImg } : {}),
    ...(qrRaw ? { paymentQrValue: `${qrRaw} | DOC:${doc.docNumber} | AMT:${doc.grandTotal}` } : {}),
    ...(hasAnyQr ? { paymentQrLabel: vyaparSettings?.paymentQrLabel || 'Scan & Pay' } : {}),
    defaultTheme: resolvedTheme,
    ...(vyaparSettings?.printPaperMode ? { preferredPrintMode: vyaparSettings.printPaperMode } : {}),
    ...(groceryInvoice ? { groceryInvoice } : {}),
    ...(bookshopInvoice ? { bookshopInvoice } : {}),
  };
}

export function buildVyaparReportPrintDoc(
  report: VyaparReportTable,
  store: StoreSettings,
  currency: CurrencyCode
): ActivePrintDocument {
  const lines: PrintLine[] = [
    { text: (store.name || 'MEDICAL STORE').toUpperCase(), bold: true, align: 'center', size: 22 },
    ...(store.address ? [{ text: store.address, align: 'center' as const, size: 14 }] : []),
    { hr: true },
    { text: report.title.toUpperCase(), bold: true, align: 'center', size: 16 },
    { text: report.subtitle || `Generated: ${new Date().toLocaleDateString()}`, align: 'center', size: 13 },
    { hr: true },
  ];

  if (report.summaryCards.length > 0) {
    report.summaryCards.forEach((s) => {
      lines.push({ left: `${s.label}:`, right: s.value, bold: true, size: 14 });
    });
    lines.push({ hr: true });
  }

  if (report.rows.length === 0) {
    lines.push({ text: 'No records found for this report.', align: 'center', size: 13 });
  } else {
    report.rows.forEach((row, idx) => {
      const head = `${idx + 1}. ${String(row[0] ?? '')}${row[1] !== undefined ? ` — ${String(row[1])}` : ''}`;
      lines.push({ text: head, bold: true, size: 13 });
      if (row.length > 2) {
        const rest = row.slice(2).map((c, i) => `${report.headers[i + 2] || ''}: ${String(c ?? '')}`).join(' · ');
        lines.push({ text: `   ${rest}`, size: 12 });
      }
    });
  }

  lines.push({ hr: true });
  lines.push({ text: `End of ${report.title} (${currency})`, align: 'center', size: 12 });

  return {
    type: 'vyapar_report',
    title: report.title,
    filenameBase: `${sanitizeDriveFilenamePart(store.name || 'Store')}_${report.key}_${new Date().toISOString().slice(0, 10)}`,
    lines,
  };
}

