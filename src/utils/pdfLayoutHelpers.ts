export type MeasureTextFn = (text: string) => number;

export interface TwoColumnRowLine {
  left: string;
  right: string;
}

/**
 * Splits a single token that exceeds `maxWidth` into character chunks that each fit.
 */
function splitOversizedToken(
  token: string,
  maxWidth: number,
  measureWidth: MeasureTextFn
): string[] {
  if (!token) return [];
  if (maxWidth <= 0 || measureWidth(token) <= maxWidth) return [token];

  const chunks: string[] = [];
  let current = '';
  for (const ch of Array.from(token)) {
    const next = current + ch;
    if (current && measureWidth(next) > maxWidth) {
      chunks.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Wraps plain text cleanly within `maxWidth` pixels, preserving explicit newlines,
 * optional leading indentation on wrapped lines, and breaking overly long unbroken tokens
 * (such as URLs, invoice codes, or repeated separator lines) so text never overflows borders.
 */
export function wrapTextToWidth(
  text: string,
  maxWidth: number,
  measureWidth: MeasureTextFn,
  options?: { preserveIndent?: boolean; maxLines?: number }
): string[] {
  const raw = String(text ?? '');
  if (!raw.trim()) return [];
  if (maxWidth <= 0) return [raw.trim()];

  const preserveIndent = options?.preserveIndent ?? false;
  const maxLines = options?.maxLines;
  const paragraphs = raw.split(/\r?\n/);
  const result: string[] = [];

  for (const para of paragraphs) {
    const leadingMatch = preserveIndent ? para.match(/^(\s+)/) : null;
    const rawIndent = leadingMatch ? leadingMatch[1] : '';
    // Cap preserved indent so narrow 58mm paper always keeps generous text room
    const indent =
      rawIndent && measureWidth(rawIndent) <= maxWidth * 0.2 ? rawIndent : '';
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let current = indent;
    let hasWordsOnLine = false;

    for (const word of words) {
      const candidate = hasWordsOnLine ? `${current} ${word}` : `${indent}${word}`;
      if (measureWidth(candidate) <= maxWidth) {
        current = candidate;
        hasWordsOnLine = true;
        continue;
      }

      if (hasWordsOnLine) {
        result.push(current);
        if (maxLines && result.length >= maxLines) {
          return applyEllipsisToLastLine(result, maxWidth, measureWidth);
        }
        current = indent;
        hasWordsOnLine = false;
      }

      const freshCandidate = `${indent}${word}`;
      if (measureWidth(freshCandidate) <= maxWidth) {
        current = freshCandidate;
        hasWordsOnLine = true;
      } else {
        const availForToken = Math.max(8, maxWidth - measureWidth(indent));
        const pieces = splitOversizedToken(word, availForToken, measureWidth);
        for (let i = 0; i < pieces.length; i++) {
          const pieceLine = `${indent}${pieces[i]}`;
          if (i < pieces.length - 1) {
            result.push(pieceLine);
            if (maxLines && result.length >= maxLines) {
              return applyEllipsisToLastLine(result, maxWidth, measureWidth);
            }
          } else {
            current = pieceLine;
            hasWordsOnLine = true;
          }
        }
      }
    }

    if (hasWordsOnLine) {
      result.push(current);
      if (maxLines && result.length >= maxLines) {
        return result.slice(0, maxLines);
      }
    }
  }

  return maxLines ? result.slice(0, maxLines) : result;
}

function applyEllipsisToLastLine(
  lines: string[],
  maxWidth: number,
  measureWidth: MeasureTextFn
): string[] {
  if (lines.length === 0) return lines;
  const copy = [...lines];
  const last = copy[copy.length - 1];
  copy[copy.length - 1] = fitTextEllipsis(last.endsWith('…') ? last : `${last}…`, maxWidth, measureWidth);
  return copy;
}

/**
 * Truncates text with an ellipsis (`…`) so its rendered pixel width never exceeds `maxWidth`.
 */
export function fitTextEllipsis(
  text: string,
  maxWidth: number,
  measureWidth: MeasureTextFn
): string {
  const clean = String(text ?? '');
  if (!clean || maxWidth <= 0) return '';
  if (measureWidth(clean) <= maxWidth) return clean;

  const chars = Array.from(clean);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}…`;
    if (measureWidth(candidate) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo <= 0) return '…';
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
}

/**
 * Computes guaranteed non-overlapping left/right rows for any PDF/paper width
 * (from 58mm thermal receipts up to A4 Landscape).
 *
 * - If `left` + `gap` + `right` fits on one line, returns a single aligned row.
 * - If `left` is too long while `right` leaves reasonable room (`>= 38%` of `maxWidth`),
 *   wraps `left` cleanly into multiple lines and pins `right` on the first line (or last line?
 *   First line aligns right next to the primary label/item, matching standard POS & financial ledgers).
 * - If `right` itself is very wide (taking > 58% of `maxWidth`), wraps `left` across full width
 *   and puts `right` cleanly right-aligned on the following line so they NEVER collide.
 */
export function layoutTwoColumnRow(
  leftRaw: string,
  rightRaw: string,
  maxWidth: number,
  gap: number,
  measureWidth: MeasureTextFn
): TwoColumnRowLine[] {
  const left = String(leftRaw ?? '');
  const right = String(rightRaw ?? '').trim();

  if (!right) {
    const wrappedLeft = wrapTextToWidth(left, maxWidth, measureWidth, { preserveIndent: true });
    if (wrappedLeft.length === 0) return [{ left: '', right: '' }];
    return wrappedLeft.map((line) => ({ left: line, right: '' }));
  }

  if (!left.trim()) {
    const wrappedRight = wrapTextToWidth(right, maxWidth, measureWidth);
    if (wrappedRight.length === 0) return [{ left: '', right: '' }];
    return wrappedRight.map((line) => ({ left: '', right: line }));
  }

  const leftW = measureWidth(left);
  const rightW = measureWidth(right);
  const safeGap = Math.max(8, gap);

  if (leftW + safeGap + rightW <= maxWidth) {
    return [{ left, right }];
  }

  const availLeftW = maxWidth - rightW - safeGap;
  const minUsableLeftW = Math.max(64, maxWidth * 0.36);

  if (availLeftW >= minUsableLeftW) {
    const wrappedLeft = wrapTextToWidth(left, availLeftW, measureWidth, { preserveIndent: true });
    if (wrappedLeft.length === 0) {
      return [{ left: '', right: fitTextEllipsis(right, maxWidth, measureWidth) }];
    }
    return wrappedLeft.map((line, idx) => ({
      left: line,
      right: idx === 0 ? right : '',
    }));
  }

  // Right value itself is too wide to share a line cleanly on this paper size:
  // place wrapped `left` above and right-aligned `right` cleanly below so nothing collides.
  const wrappedLeft = wrapTextToWidth(left, maxWidth, measureWidth, { preserveIndent: true });
  const wrappedRight = wrapTextToWidth(right, maxWidth, measureWidth);
  const rows: TwoColumnRowLine[] = wrappedLeft.map((line) => ({ left: line, right: '' }));
  for (const rLine of wrappedRight) {
    rows.push({ left: '', right: rLine });
  }
  return rows;
}

/**
 * Returns true if a line is a decorative ASCII separator like `================================`
 * so PDF renderers can draw a crisp full-width double horizontal rule that adapts to any paper size.
 */
export function isDecorativeRuleLine(text: string): boolean {
  const trimmed = String(text ?? '').trim();
  return trimmed.length >= 12 && /^[=\-_*~]+$/.test(trimmed);
}

export interface KhataStatementColumns {
  scale: number;
  colDateX: number;
  dateMaxW: number;
  colPartX: number;
  partMaxW: number;
  colBillX: number;
  billMaxW: number;
  colPaidX: number;
  paidMaxW: number;
  colBalX: number;
  balMaxW: number;
}

/**
 * Computes responsive, guaranteed non-overlapping column bounds for the Boxed Khata Statement
 * across A5 (`logicalW: 720`), A4 Portrait (`960`), US Letter (`980`), and A4 Landscape (`1360`).
 */
export function computeKhataStatementColumns(
  innerLeft: number,
  innerRight: number,
  logicalW: number
): KhataStatementColumns {
  const innerW = Math.max(320, innerRight - innerLeft);
  const scale = Math.max(0.68, Math.min(1, logicalW / 1120));
  const colGap = Math.round(12 * scale);

  // Allocate realistic pixel widths for Date + 3 right-aligned money columns (including "(Give)" suffix)
  const dateW = Math.round(Math.max(76, Math.min(118, innerW * 0.135)));
  const balW = Math.round(Math.max(114, Math.min(188, innerW * 0.2)));
  const paidW = Math.round(Math.max(84, Math.min(146, innerW * 0.145)));
  const billW = Math.round(Math.max(84, Math.min(146, innerW * 0.145)));

  const colBalX = innerRight;
  const colPaidX = colBalX - balW - colGap;
  const colBillX = colPaidX - paidW - colGap;
  const colDateX = innerLeft;
  const colPartX = colDateX + dateW + colGap;

  // Left boundary of the BILL (+) column text (right-aligned at colBillX)
  const billLeftEdge = colBillX - billW;
  const partMaxW = Math.max(120, billLeftEdge - colPartX - colGap);

  return {
    scale,
    colDateX,
    dateMaxW: dateW,
    colPartX,
    partMaxW,
    colBillX,
    billMaxW: billW,
    colPaidX,
    paidMaxW: paidW,
    colBalX,
    balMaxW: balW,
  };
}

export interface DistributorTableColumns {
  scale: number;
  colQtyR: number;
  colDescR: number;
  colPriceR: number;
  colAmtDashX: number;
  descMaxW: number;
  priceMaxW: number;
  amtWholeMaxW: number;
  amtCentsMaxW: number;
}

/**
 * Computes non-overlapping table column boundaries for the Distributor Receipt Pad
 * across A5, A4 Portrait, US Letter, and A4 Landscape.
 */
export function computeDistributorTableColumns(
  contentL: number,
  contentR: number,
  logicalW: number
): DistributorTableColumns {
  const contentW = Math.max(320, contentR - contentL);
  const scale = Math.max(0.76, Math.min(1, logicalW / 960));

  const qtyW = Math.round(Math.max(58, Math.min(96, contentW * 0.1)));
  const centsW = Math.round(Math.max(30, Math.min(42, 38 * scale)));
  const amtWholeW = Math.round(Math.max(92, Math.min(150, contentW * 0.165)));
  const priceW = Math.round(Math.max(88, Math.min(144, contentW * 0.16)));

  const colAmtDashX = contentR - centsW;
  const colPriceR = colAmtDashX - amtWholeW;
  const colDescR = colPriceR - priceW;
  const colQtyR = contentL + qtyW;

  return {
    scale,
    colQtyR,
    colDescR,
    colPriceR,
    colAmtDashX,
    descMaxW: Math.max(120, colDescR - colQtyR - 14),
    priceMaxW: Math.max(60, priceW - 14),
    amtWholeMaxW: Math.max(64, amtWholeW - 12),
    amtCentsMaxW: Math.max(20, centsW - 10),
  };
}

export interface GroceryTableColumns {
  scale: number;
  colDescX: number;
  descMaxW: number;
  colPriceX: number;
  priceMaxW: number;
  colQtyX: number;
  qtyMaxW: number;
  colTotalX: number;
  totalMaxW: number;
}

/**
 * Computes non-overlapping table columns for the Grocery Hex Invoice across all paper sizes.
 */
export function computeGroceryTableColumns(
  padX: number,
  contentW: number,
  logicalW: number
): GroceryTableColumns {
  const scale = Math.max(0.78, Math.min(1, logicalW / 960));
  const innerPad = Math.round(12 * scale);
  const colGap = Math.round(14 * scale);

  const totalW = Math.round(Math.max(96, Math.min(150, contentW * 0.18)));
  const qtyW = Math.round(Math.max(54, Math.min(86, contentW * 0.11)));
  const priceW = Math.round(Math.max(94, Math.min(148, contentW * 0.175)));

  const colTotalX = padX + contentW - innerPad;
  const totalLeftEdge = colTotalX - totalW;
  const colQtyX = Math.round(totalLeftEdge - colGap - qtyW / 2);
  const qtyLeftEdge = colQtyX - qtyW / 2;
  const colPriceX = Math.round(qtyLeftEdge - colGap);
  const priceLeftEdge = colPriceX - priceW;
  const colDescX = padX + innerPad;
  const descMaxW = Math.max(120, priceLeftEdge - colDescX - colGap);

  return {
    scale,
    colDescX,
    descMaxW,
    colPriceX,
    priceMaxW: priceW,
    colQtyX,
    qtyMaxW: qtyW,
    colTotalX,
    totalMaxW: totalW,
  };
}

export interface BookshopTableColumns {
  scale: number;
  srX: number;
  srMaxW: number;
  nameX: number;
  nameMaxW: number;
  packingX: number;
  packingMaxW: number;
  rateX: number;
  rateMaxW: number;
  qtyX: number;
  qtyMaxW: number;
  discPctX: number;
  discPctMaxW: number;
  discValX: number;
  discValMaxW: number;
  bnsX: number;
  bnsMaxW: number;
  totalX: number;
  totalMaxW: number;
}

/**
 * Computes guaranteed non-overlapping column geometry for the classic 9-column
 * Bookshop Sale Invoice across A5, A4 Portrait, US Letter, and A4 Landscape.
 */
export function computeBookshopTableColumns(
  padX: number,
  contentW: number,
  logicalW: number
): BookshopTableColumns {
  const scale = Math.max(0.76, Math.min(1, logicalW / 960));
  const gap = Math.round(Math.max(6, Math.round(8 * scale)));

  // Fixed proportional widths allocated right-to-left so numeric columns stay aligned & never collide
  const totalW = Math.round(Math.max(68, Math.min(118, contentW * 0.118)));
  const bnsW = Math.round(Math.max(30, Math.min(48, contentW * 0.048)));
  const discValW = Math.round(Math.max(54, Math.min(92, contentW * 0.088)));
  const discPctW = Math.round(Math.max(40, Math.min(64, contentW * 0.062)));
  const qtyW = Math.round(Math.max(48, Math.min(78, contentW * 0.075)));
  const rateW = Math.round(Math.max(56, Math.min(94, contentW * 0.09)));
  const packingW = Math.round(Math.max(46, Math.min(74, contentW * 0.076)));
  const srW = Math.round(Math.max(28, Math.min(44, contentW * 0.046)));

  const totalX = padX + contentW;
  const bnsX = totalX - totalW - gap;
  const discValX = bnsX - bnsW - gap;
  const discPctX = discValX - discValW - gap;
  const qtyX = discPctX - discPctW - gap;
  const rateX = qtyX - qtyW - gap;
  const packingX = rateX - rateW - gap;

  const srX = padX;
  const nameX = srX + srW + gap;
  const packingLeftEdge = packingX - packingW;
  const nameMaxW = Math.max(110, packingLeftEdge - nameX - gap);

  return {
    scale,
    srX,
    srMaxW: srW,
    nameX,
    nameMaxW,
    packingX,
    packingMaxW: packingW,
    rateX,
    rateMaxW: rateW,
    qtyX,
    qtyMaxW: qtyW,
    discPctX,
    discPctMaxW: discPctW,
    discValX,
    discValMaxW: discValW,
    bnsX,
    bnsMaxW: bnsW,
    totalX,
    totalMaxW: totalW,
  };
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Formats an ISO/date string as `DD-MMM-YY` (e.g. `23-Feb-26`) to match the classic Bookshop Sale Invoice.
 */
export function formatBookshopInvoiceDate(rawDate: string): string {
  const dt = new Date(rawDate);
  if (Number.isNaN(dt.getTime())) {
    return String(rawDate || '').slice(0, 10);
  }
  const day = String(dt.getDate()).padStart(2, '0');
  const mon = SHORT_MONTHS[dt.getMonth()] || 'Jan';
  const yr = String(dt.getFullYear()).slice(-2);
  return `${day}-${mon}-${yr}`;
}

export type PhysicalPrintTheme =
  | 'thermal_80mm'
  | 'thermal_58mm'
  | 'a4_gst'
  | 'a4_landscape'
  | 'a5_compact'
  | 'letter_standard';

export type AutoOrPhysicalPrintTheme = 'auto' | PhysicalPrintTheme;

export function resolveEffectivePrintTheme(
  requestedMode: AutoOrPhysicalPrintTheme | undefined,
  options?: {
    defaultTheme?: PhysicalPrintTheme;
    hasKhataStatement?: boolean;
    hasDistributorBill?: boolean;
    hasGroceryInvoice?: boolean;
    hasBookshopInvoice?: boolean;
    khataPrintTheme?: PhysicalPrintTheme;
    fallbackTheme?: PhysicalPrintTheme;
  }
): PhysicalPrintTheme {
  if (requestedMode && requestedMode !== 'auto') {
    return requestedMode;
  }
  if (options?.hasKhataStatement) {
    return options.khataPrintTheme || 'a4_landscape';
  }
  if (options?.hasDistributorBill || options?.hasGroceryInvoice || options?.hasBookshopInvoice) {
    return 'a4_gst';
  }
  if (options?.defaultTheme) {
    return options.defaultTheme;
  }
  return options?.fallbackTheme || 'thermal_80mm';
}

/**
 * When content slightly overflows a single fixed page (up to ~1.52x printable height),
 * returns a crisp scale factor in [0.64, 0.99] so single-page bills/invoices/statements
 * stay strictly 1 page instead of spilling a few lines onto Page 2.
 * Returns null if the content is genuinely multi-page (> maxExpandRatio * availH).
 */
export function computeSinglePageFitScale(
  totalNeededH: number,
  availH: number,
  options?: { minScale?: number; maxExpandRatio?: number }
): number | null {
  if (availH <= 0 || totalNeededH <= availH) return 1;
  const maxExpandRatio = options?.maxExpandRatio ?? 1.52;
  const minScale = options?.minScale ?? 0.64;
  if (totalNeededH > availH * maxExpandRatio) {
    return null;
  }
  const raw = (availH / totalNeededH) * 0.97;
  return Math.max(minScale, Math.min(0.99, Math.round(raw * 1000) / 1000));
}

export interface SheetPrintCssMetrics {
  pageSizeCss: string;
  pageMarginCss: string;
  bodyWidthCss: string;
  portalWidthCss: string;
  portalMaxWidthCss: string;
  printableHeightPx: number;
  isThermal: boolean;
}

export function getSheetPrintCssMetrics(theme: PhysicalPrintTheme): SheetPrintCssMetrics {
  switch (theme) {
    case 'thermal_58mm':
      return {
        pageSizeCss: '58mm auto',
        pageMarginCss: '0mm',
        bodyWidthCss: '58mm',
        portalWidthCss: '54mm',
        portalMaxWidthCss: '54mm',
        printableHeightPx: 99999,
        isThermal: true,
      };
    case 'a4_landscape':
      return {
        pageSizeCss: 'A4 landscape',
        pageMarginCss: '8mm',
        bodyWidthCss: '281mm',
        portalWidthCss: '100%',
        portalMaxWidthCss: '281mm',
        printableHeightPx: 715,
        isThermal: false,
      };
    case 'a4_gst':
      return {
        pageSizeCss: 'A4 portrait',
        pageMarginCss: '8mm',
        bodyWidthCss: '194mm',
        portalWidthCss: '100%',
        portalMaxWidthCss: '194mm',
        printableHeightPx: 1045,
        isThermal: false,
      };
    case 'a5_compact':
      return {
        pageSizeCss: 'A5 portrait',
        pageMarginCss: '6mm',
        bodyWidthCss: '136mm',
        portalWidthCss: '100%',
        portalMaxWidthCss: '136mm',
        printableHeightPx: 725,
        isThermal: false,
      };
    case 'letter_standard':
      return {
        pageSizeCss: 'letter portrait',
        pageMarginCss: '8mm',
        bodyWidthCss: '200mm',
        portalWidthCss: '100%',
        portalMaxWidthCss: '200mm',
        printableHeightPx: 980,
        isThermal: false,
      };
    case 'thermal_80mm':
    default:
      return {
        pageSizeCss: '80mm auto',
        pageMarginCss: '0mm',
        bodyWidthCss: '80mm',
        portalWidthCss: '76mm',
        portalMaxWidthCss: '76mm',
        printableHeightPx: 99999,
        isThermal: true,
      };
  }
}

export function buildDynamicPrintPageCss(
  theme: PhysicalPrintTheme,
  measuredPxHeight: number
): string {
  const m = getSheetPrintCssMetrics(theme);
  const safePxH = Math.max(220, Math.round(Number(measuredPxHeight) || 480));

  if (m.isThermal) {
    const widthMm = theme === 'thermal_58mm' ? '58mm' : '80mm';
    const heightMm = Math.max(85, Math.min(3200, Math.ceil(safePxH * 0.264583) + 10));
    const fontSizePx = theme === 'thermal_58mm' ? '9.5px' : '11px';
    return `@media print {
  @page { size: ${widthMm} ${heightMm}mm !important; margin: 0mm !important; }
  html, body { width: ${m.bodyWidthCss} !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }
  #thermal-print-portal {
    width: ${m.portalWidthCss} !important;
    max-width: ${m.portalMaxWidthCss} !important;
    margin: 0 auto !important;
    padding: 2mm 1.5mm !important;
    font-family: var(--font-mono) !important;
    font-size: ${fontSizePx} !important;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
    break-after: avoid !important;
    page-break-after: avoid !important;
  }
}`;
  }

  const zoomScale = computeSinglePageFitScale(safePxH, m.printableHeightPx, {
    minScale: 0.66,
    maxExpandRatio: 1.48,
  });
  const keepOnePage = zoomScale !== null;
  const zoomRule =
    zoomScale !== null && zoomScale < 0.999
      ? `zoom: ${zoomScale.toFixed(3)} !important;`
      : '';
  const breakRules = keepOnePage
    ? `break-inside: avoid !important; page-break-inside: avoid !important; break-after: avoid !important; page-break-after: avoid !important;`
    : '';
  const fontSizePx = theme === 'a5_compact' ? '9.5px' : theme === 'a4_landscape' ? '10.5px' : '11px';

  return `@media print {
  @page { size: ${m.pageSizeCss} !important; margin: ${m.pageMarginCss} !important; }
  html, body { width: 100% !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  #thermal-print-portal {
    width: ${m.portalWidthCss} !important;
    max-width: ${m.portalMaxWidthCss} !important;
    margin: 0 auto !important;
    padding: 0 !important;
    font-family: var(--font-sans) !important;
    font-size: ${fontSizePx} !important;
    line-height: 1.4 !important;
    ${zoomRule}
    ${breakRules}
  }
}`;
}

