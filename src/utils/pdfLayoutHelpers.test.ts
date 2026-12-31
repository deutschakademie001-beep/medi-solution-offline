import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDynamicPrintPageCss,
  computeBookshopTableColumns,
  computeDistributorTableColumns,
  computeGroceryTableColumns,
  computeKhataStatementColumns,
  computeSinglePageFitScale,
  fitTextEllipsis,
  formatBookshopInvoiceDate,
  getSheetPrintCssMetrics,
  isDecorativeRuleLine,
  layoutTwoColumnRow,
  resolveEffectivePrintTheme,
  wrapTextToWidth,
} from './pdfLayoutHelpers';

// Deterministic monospace-like width estimator: 8px per character
const monoMeasure = (s: string) => Array.from(s).length * 8;

test('wrapTextToWidth wraps long text and splits unbroken tokens without exceeding maxWidth', () => {
  const lines = wrapTextToWidth(
    'SuperLongUnbrokenInvoiceIdentifier1234567890ABCD normal words here',
    120,
    monoMeasure
  );
  assert.ok(lines.length >= 4);
  for (const line of lines) {
    assert.ok(
      monoMeasure(line) <= 120,
      `Expected "${line}" (${monoMeasure(line)}px) <= 120px`
    );
  }
});

test('wrapTextToWidth preserves indentation when requested and respects maxLines', () => {
  const lines = wrapTextToWidth(
    '   10 x Rs. 1,250.00 (+2 Free) (-10%) +17% GST Extra Long Description',
    220,
    monoMeasure,
    { preserveIndent: true, maxLines: 2 }
  );
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('   '));
  assert.ok(lines[1].endsWith('…'));
  for (const line of lines) {
    assert.ok(monoMeasure(line) <= 220);
  }
});

test('fitTextEllipsis guarantees output width <= maxWidth', () => {
  const fitted = fitTextEllipsis('Drop Detergents Wholesale Distribution Pvt Ltd', 140, monoMeasure);
  assert.ok(fitted.endsWith('…'));
  assert.ok(monoMeasure(fitted) <= 140);
  assert.equal(fitTextEllipsis('Short', 140, monoMeasure), 'Short');
});

test('layoutTwoColumnRow prevents left/right collisions on narrow 58mm through wide A4 widths', () => {
  const widths = [386, 528, 652, 864, 1264]; // 58mm, 80mm, A5, A4 Portrait, A4 Landscape
  const pairs: Array<[string, string]> = [
    ['   10 x Rs. 1,250.00 (+2 Free) (-10%) +17% GST', 'Rs. 11,250.00'],
    ['  Sale: Rs. 1,800.00 (Udhaar Excl: Rs. 2,950.00)', 'Profit: Rs. 427.50'],
    ['LEFT TO GIVE (DENE HAIN):', 'Rs. 1,250,000.00'],
    ['2026-12-14 · Got (Khata Payment Received)', 'Rs. 18,500.00'],
    ['Short:', 'Rs. 50.00'],
  ];

  for (const maxW of widths) {
    for (const [left, right] of pairs) {
      const gap = 12;
      const rows = layoutTwoColumnRow(left, right, maxW, gap, monoMeasure);
      assert.ok(rows.length >= 1);
      for (const r of rows) {
        const lw = monoMeasure(r.left);
        const rw = monoMeasure(r.right);
        if (r.left && r.right) {
          assert.ok(
            lw + gap + rw <= maxW + 0.01,
            `Collision at width=${maxW}: left="${r.left}" (${lw}) + gap(${gap}) + right="${r.right}" (${rw}) > ${maxW}`
          );
        } else {
          assert.ok(lw <= maxW + 0.01, `Left overflow at width=${maxW}: "${r.left}" (${lw})`);
          assert.ok(rw <= maxW + 0.01, `Right overflow at width=${maxW}: "${r.right}" (${rw})`);
        }
      }
      // Verify all content is preserved (right value appears on one of the rows)
      assert.ok(
        rows.some((r) => r.right.includes(right.slice(0, 6))),
        `Right value "${right}" missing at width=${maxW}`
      );
    }
  }
});

test('layoutTwoColumnRow stacks cleanly when right value takes majority of narrow width', () => {
  const rows = layoutTwoColumnRow('Payment Status:', 'GOT FULL (SETTLED WITH RECEIPT)', 240, 10, monoMeasure);
  assert.ok(rows.length >= 2);
  // First row should have left only, subsequent rows right only -> zero overlap
  assert.equal(rows[0].right, '');
  assert.ok(rows.slice(1).some((r) => r.right.length > 0 && r.left === ''));
});

test('isDecorativeRuleLine detects ASCII divider rules', () => {
  assert.equal(isDecorativeRuleLine('================================'), true);
  assert.equal(isDecorativeRuleLine('----------------------------------------'), true);
  assert.equal(isDecorativeRuleLine('INV-2026-1005'), false);
});

test('computeKhataStatementColumns guarantees non-overlapping columns on A5, A4, Letter, and A4 Landscape', () => {
  const logicalWidths = [720, 960, 980, 1360];
  for (const lw of logicalWidths) {
    const innerLeft = 48;
    const innerRight = lw - 48;
    const cols = computeKhataStatementColumns(innerLeft, innerRight, lw);

    // Date column right edge must be strictly left of Particulars column start
    assert.ok(cols.colDateX + cols.dateMaxW < cols.colPartX, `Date/Part overlap at ${lw}`);
    // Particulars right edge must be strictly left of BILL(+) left edge
    assert.ok(cols.colPartX + cols.partMaxW < cols.colBillX - cols.billMaxW, `Part/Bill overlap at ${lw}`);
    // BILL(+) right edge must be strictly left of PAID(-) left edge
    assert.ok(cols.colBillX < cols.colPaidX - cols.paidMaxW, `Bill/Paid overlap at ${lw}`);
    // PAID(-) right edge must be strictly left of BALANCE left edge
    assert.ok(cols.colPaidX < cols.colBalX - cols.balMaxW, `Paid/Bal overlap at ${lw}`);
    // Every column gets healthy minimum space
    assert.ok(cols.partMaxW >= 120, `Particulars too narrow at ${lw}: ${cols.partMaxW}`);
    assert.ok(cols.balMaxW >= 114, `Balance too narrow at ${lw}: ${cols.balMaxW}`);
  }
});

test('computeDistributorTableColumns guarantees non-overlapping columns across all page sizes', () => {
  const logicalWidths = [720, 960, 980, 1360];
  for (const lw of logicalWidths) {
    const contentL = 34;
    const contentR = lw - 34;
    const cols = computeDistributorTableColumns(contentL, contentR, lw);

    assert.ok(contentL < cols.colQtyR);
    assert.ok(cols.colQtyR < cols.colDescR);
    assert.ok(cols.colDescR < cols.colPriceR);
    assert.ok(cols.colPriceR < cols.colAmtDashX);
    assert.ok(cols.colAmtDashX < contentR);
    assert.ok(cols.descMaxW >= 120, `Desc too narrow at ${lw}`);
    assert.ok(cols.priceMaxW >= 60, `Price too narrow at ${lw}`);
    assert.ok(cols.amtWholeMaxW >= 64, `AmtWhole too narrow at ${lw}`);
  }
});

test('computeGroceryTableColumns guarantees non-overlapping columns across all page sizes', () => {
  const logicalWidths = [720, 960, 980, 1360];
  for (const lw of logicalWidths) {
    const padX = Math.round(lw * 0.065);
    const contentW = lw - padX * 2;
    const cols = computeGroceryTableColumns(padX, contentW, lw);

    assert.ok(cols.colDescX + cols.descMaxW < cols.colPriceX - cols.priceMaxW, `Desc/Price overlap at ${lw}`);
    assert.ok(cols.colPriceX < cols.colQtyX - cols.qtyMaxW / 2, `Price/Qty overlap at ${lw}`);
    assert.ok(cols.colQtyX + cols.qtyMaxW / 2 < cols.colTotalX - cols.totalMaxW, `Qty/Total overlap at ${lw}`);
  }
});

test('computeBookshopTableColumns guarantees non-overlapping 9 columns across all page sizes', () => {
  const logicalWidths = [720, 960, 980, 1360];
  for (const lw of logicalWidths) {
    const padX = Math.round(lw * 0.045);
    const contentW = lw - padX * 2;
    const cols = computeBookshopTableColumns(padX, contentW, lw);

    assert.ok(cols.srX + cols.srMaxW < cols.nameX, `Sr/Name overlap at ${lw}`);
    assert.ok(cols.nameX + cols.nameMaxW < cols.packingX - cols.packingMaxW, `Name/Packing overlap at ${lw}`);
    assert.ok(cols.packingX < cols.rateX - cols.rateMaxW, `Packing/Rate overlap at ${lw}`);
    assert.ok(cols.rateX < cols.qtyX - cols.qtyMaxW, `Rate/QTY overlap at ${lw}`);
    assert.ok(cols.qtyX < cols.discPctX - cols.discPctMaxW, `QTY/DiscPct overlap at ${lw}`);
    assert.ok(cols.discPctX < cols.discValX - cols.discValMaxW, `DiscPct/DiscVal overlap at ${lw}`);
    assert.ok(cols.discValX < cols.bnsX - cols.bnsMaxW, `DiscVal/BNS overlap at ${lw}`);
    assert.ok(cols.bnsX < cols.totalX - cols.totalMaxW, `BNS/Total overlap at ${lw}`);
    assert.ok(cols.totalX <= padX + contentW + 0.01, `Total overflow at ${lw}`);
    assert.ok(cols.nameMaxW >= 110, `Items Name too narrow at ${lw}: ${cols.nameMaxW}`);
  }
});

test('formatBookshopInvoiceDate formats ISO dates as DD-MMM-YY', () => {
  assert.equal(formatBookshopInvoiceDate('2026-02-23T10:30:00.000Z'), '23-Feb-26');
  assert.equal(formatBookshopInvoiceDate('2026-12-05T08:00:00.000Z'), '05-Dec-26');
});

test('resolveEffectivePrintTheme handles auto vs explicit paper sizes accurately', () => {
  // Auto resolves standard POS receipts to 80mm thermal roll
  assert.equal(resolveEffectivePrintTheme('auto'), 'thermal_80mm');
  assert.equal(resolveEffectivePrintTheme(undefined, { defaultTheme: 'thermal_80mm' }), 'thermal_80mm');

  // Auto resolves specialized documents to their crisp sheet sizes
  assert.equal(resolveEffectivePrintTheme('auto', { hasDistributorBill: true }), 'a4_gst');
  assert.equal(resolveEffectivePrintTheme('auto', { hasGroceryInvoice: true }), 'a4_gst');
  assert.equal(resolveEffectivePrintTheme('auto', { hasBookshopInvoice: true }), 'a4_gst');
  assert.equal(resolveEffectivePrintTheme('auto', { hasKhataStatement: true }), 'a4_landscape');
  assert.equal(
    resolveEffectivePrintTheme('auto', { hasKhataStatement: true, khataPrintTheme: 'a4_gst' }),
    'a4_gst'
  );

  // Explicit concrete size always overrides auto defaults
  assert.equal(
    resolveEffectivePrintTheme('a4_gst', { hasKhataStatement: true, khataPrintTheme: 'a4_landscape' }),
    'a4_gst'
  );
  assert.equal(resolveEffectivePrintTheme('thermal_58mm', { hasDistributorBill: true }), 'thermal_58mm');
  assert.equal(resolveEffectivePrintTheme('a5_compact'), 'a5_compact');
  assert.equal(resolveEffectivePrintTheme('letter_standard'), 'letter_standard');
});

test('computeSinglePageFitScale compacts modest overflows onto 1 page and preserves multi-page docs', () => {
  assert.equal(computeSinglePageFitScale(700, 1000), 1);
  assert.equal(computeSinglePageFitScale(1000, 1000), 1);

  const slightOverflow = computeSinglePageFitScale(1120, 1000);
  assert.ok(slightOverflow !== null && slightOverflow >= 0.64 && slightOverflow < 1);

  const modestOverflow = computeSinglePageFitScale(1450, 1000);
  assert.ok(modestOverflow !== null && modestOverflow >= 0.64 && modestOverflow < 0.72);

  // Truly long multi-page document (> 1.52x printable height) should paginate cleanly
  assert.equal(computeSinglePageFitScale(1800, 1000), null);
});

test('buildDynamicPrintPageCss generates exact @page dimensions and avoids blank Page 2 across all sizes', () => {
  const css80 = buildDynamicPrintPageCss('thermal_80mm', 620);
  assert.match(css80, /@page\s*\{\s*size:\s*80mm\s+\d+mm\s*!important;/);
  assert.match(css80, /break-after:\s*avoid\s*!important;/);

  const css58 = buildDynamicPrintPageCss('thermal_58mm', 500);
  assert.match(css58, /@page\s*\{\s*size:\s*58mm\s+\d+mm\s*!important;/);
  assert.match(css58, /width:\s*58mm\s*!important;/);

  const cssA4Overflow = buildDynamicPrintPageCss('a4_gst', 1240);
  assert.match(cssA4Overflow, /@page\s*\{\s*size:\s*A4 portrait\s*!important;/);
  assert.match(cssA4Overflow, /zoom:\s*0\.\d{3}\s*!important;/);
  assert.match(cssA4Overflow, /break-inside:\s*avoid\s*!important;/);
  assert.match(cssA4Overflow, /font-family:\s*var\(--font-sans\)\s*!important;/);

  const cssA4Land = buildDynamicPrintPageCss('a4_landscape', 600);
  assert.match(cssA4Land, /@page\s*\{\s*size:\s*A4 landscape\s*!important;/);
  assert.doesNotMatch(cssA4Land, /zoom:/);

  const cssA5 = buildDynamicPrintPageCss('a5_compact', 620);
  assert.match(cssA5, /@page\s*\{\s*size:\s*A5 portrait\s*!important;/);

  const cssLetter = buildDynamicPrintPageCss('letter_standard', 800);
  assert.match(cssLetter, /@page\s*\{\s*size:\s*letter portrait\s*!important;/);

  assert.equal(getSheetPrintCssMetrics('thermal_80mm').isThermal, true);
  assert.equal(getSheetPrintCssMetrics('a4_gst').isThermal, false);
});
