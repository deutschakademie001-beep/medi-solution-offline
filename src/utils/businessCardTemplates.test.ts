import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUSINESS_CARD_SAMPLES,
  createDefaultBusinessCardFields,
  formatCardShareText,
  getBusinessCardSample,
  getBusinessCardSamplesForBusiness,
  packA4SheetJpegToPdf,
  readSavedBusinessCardFields,
  splitCompanyNameParts,
  wrapTextLinesWithMeasure,
  writeSavedBusinessCardFields,
} from './businessCardTemplates';

test('BUSINESS_CARD_SAMPLES includes templates for Pharmacy, Retail, and Distributor', () => {
  assert.equal(BUSINESS_CARD_SAMPLES.length, 11);
  const pharmacySamples = getBusinessCardSamplesForBusiness('pharmacy');
  const retailSamples = getBusinessCardSamplesForBusiness('retail_shop');
  const distSamples = getBusinessCardSamplesForBusiness('distributor');

  assert.equal(pharmacySamples.length, 4);
  assert.equal(retailSamples.length, 4);
  assert.equal(distSamples.length, 3);

  assert.equal(retailSamples[0].id, 'retail_hex_orange');
  assert.equal(
    retailSamples[0].referenceImage,
    '/assets/aistudio/image_6279a31d.png'
  );
  assert.equal(
    pharmacySamples[0].referenceImage,
    '/assets/aistudio/image_45aa8fe2.png'
  );
  assert.equal(
    pharmacySamples[1].referenceImage,
    '/assets/aistudio/image_da8e31fc.png'
  );
});

test('getBusinessCardSample resolves requested sample or falls back to Sample 1', () => {
  const s2 = getBusinessCardSample('interlock_pill');
  assert.equal(s2.id, 'interlock_pill');

  const fallback = getBusinessCardSample('unknown_id');
  assert.equal(fallback.id, 'crimson_capsule');
});

test('createDefaultBusinessCardFields populates from StoreSettings and ownerName', () => {
  const fields = createDefaultBusinessCardFields(
    {
      name: 'Almadina Medical Store',
      tagline: '24/7 Pharmacy & Surgical',
      address: 'Shop 4, Main Road, Lahore',
      phone: '0300-1112233',
      license: 'DL-9988',
      ntn: 'NTN-4455',
      footer: 'Thank you',
    },
    'Asad ullah',
    'interlock_pill'
  );

  assert.equal(fields.templateId, 'interlock_pill');
  assert.equal(fields.storeName, 'Almadina Medical Store');
  assert.equal(fields.personName, 'Asad ullah');
  assert.equal(fields.phone, '0300-1112233');
  assert.equal(fields.email, 'info@almadinamedicalstore.com');
  assert.equal(fields.website, 'www.almadinamedicalstore.com');
});

test('splitCompanyNameParts splits multi-word store names cleanly into two parts', () => {
  const twoWords = splitCompanyNameParts('CREATIVE BUSINESS');
  assert.equal(twoWords.firstPart, 'CREATIVE');
  assert.equal(twoWords.secondPart, 'BUSINESS');

  const threeWords = splitCompanyNameParts('Almadina Medical Store');
  assert.equal(threeWords.firstPart, 'Almadina Medical');
  assert.equal(threeWords.secondPart, 'Store');
});

test('formatCardShareText outputs structured contact lines', () => {
  const fields = createDefaultBusinessCardFields(
    {
      name: 'Almadina Medical Store',
      tagline: 'Trusted Pharmacy',
      address: 'West Road 12-8C',
      phone: '+92 300 1234567',
      license: 'DL-101',
      ntn: '',
      footer: '',
    },
    'Asad ullah'
  );
  const text = formatCardShareText(fields);
  assert.ok(text.includes('Almadina Medical Store'));
  assert.ok(text.includes('Asad ullah (Chief Pharmacist & Proprietor)'));
  assert.ok(text.includes('Phone / WhatsApp: +92 300 1234567'));
  assert.ok(text.includes('Drug License: DL-101'));
});

test('packA4SheetJpegToPdf creates valid A4 PDF-1.4 bytes with MediaBox and EOF marker', () => {
  const dummyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = packA4SheetJpegToPdf(dummyJpeg, 2480, 3508);
  const text = new TextDecoder().decode(pdfBytes);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/MediaBox [0 0 595.28 841.89]'));
  assert.ok(text.includes('/Width 2480 /Height 3508'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});

test('readSavedBusinessCardFields / writeSavedBusinessCardFields handle storage safely', () => {
  const originalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  try {
    assert.equal(readSavedBusinessCardFields(), null);
    const fields = createDefaultBusinessCardFields(
      {
        name: 'Almadina Medical Store',
        tagline: 'Trusted Pharmacy',
        address: 'West Road',
        phone: '0300-1234567',
        license: 'DL-1',
        ntn: '',
        footer: '',
      },
      'Asad ullah',
      'royal_navy'
    );
    writeSavedBusinessCardFields(fields);
    const loaded = readSavedBusinessCardFields();
    assert.ok(loaded);
    assert.equal(loaded.templateId, 'royal_navy');
    assert.equal(loaded.personName, 'Asad ullah');
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = originalStorage;
  }
});

test('wrapTextLinesWithMeasure wraps long comma-joined address within strict column width', () => {
  const measure = (s: string) => s.length * 10;
  const addr = 'Shop#04 Cannal fort 2,kherapul,near BRB cannal,Jallo Lahore';
  const wrapped = wrapTextLinesWithMeasure(addr, 360, measure, 3);
  assert.ok(wrapped.length >= 2 && wrapped.length <= 3);
  for (const line of wrapped) {
    assert.ok(measure(line) <= 360, `Line exceeded width: ${line}`);
  }
  assert.ok(wrapped.join(' ').includes('Lahore'));
});

test('wrapTextLinesWithMeasure splits overly wide unbroken token cleanly', () => {
  const measure = (s: string) => s.length * 10;
  const longToken = 'verylongpharmacyemailaddresswithnospaces@examplepharmacy.com';
  const wrapped = wrapTextLinesWithMeasure(longToken, 240, measure, 2);
  assert.equal(wrapped.length, 2);
  for (const line of wrapped) {
    assert.ok(measure(line) <= 240, `Line exceeded width: ${line}`);
  }
  assert.ok(wrapped[1].endsWith('…'));
});

test('Grocery Brand Suite builds orange Hex-Cube invoice payload for retail_shop', async () => {
  const { buildSalePrintDoc } = await import('./pdfGenerator');
  const { getDefaultVyaparSettings } = await import('./vyaparLogic');
  const { getDefaultTemplateForBusinessType } = await import('./businessCardTemplates');

  assert.equal(getDefaultTemplateForBusinessType('retail_shop'), 'retail_hex_orange');

  const vyapar = {
    ...getDefaultVyaparSettings(),
    invoiceHeaderStyle: 'grocery_hex_orange' as const,
    invoiceAccentColor: 'orange' as const,
    invoicePrintTheme: 'a4_gst' as const,
    invoiceBankAccount: 'PK36-MEZN-0001-2345',
    invoiceBankAccountName: 'Fresh Mart Grocery',
    invoiceBankDetails: 'Meezan Bank Main Branch',
  };

  const doc = buildSalePrintDoc(
    {
      id: 'INV-808',
      date: '2026-04-12T10:00:00.000Z',
      shiftId: 'SH-1',
      pharmacist: 'Cashier',
      customerName: 'Bilal Ahmed',
      customerPhone: '0300-5551212',
      doctorName: '',
      items: [
        {
          medId: 'g1',
          name: 'Basmati Rice 5kg',
          batch: 'B1',
          cost: 1200,
          price: 1500,
          qty: 2,
          discPct: 0,
          rx: false,
        },
      ],
      subtotal: 3000,
      totalDiscount: 0,
      deliveryFee: 100,
      gstRate: 0,
      gstAmount: 0,
      roundOff: 0,
      grandTotal: 3100,
      totalCost: 2400,
      netProfit: 600,
      paymentMethod: 'Cash',
      amountPaid: 3100,
      pendingBalance: 0,
      changeDue: 0,
      status: 'Paid',
    },
    {
      name: 'Fresh Mart',
      tagline: 'Daily Groceries',
      address: 'Main Market Road',
      phone: '0300-1112233',
      email: 'sales@freshmart.pk',
      website: 'www.freshmart.pk',
      license: '',
      ntn: 'NTN-9901',
      footer: 'Thanks for shopping!',
      businessType: 'retail_shop',
    },
    [],
    'PKR',
    vyapar
  );

  assert.ok(doc.groceryInvoice);
  assert.equal(doc.defaultTheme, 'a4_gst');
  assert.equal(doc.groceryInvoice.accentHex, '#F5821F');
  assert.equal(doc.groceryInvoice.storeFirstPart, 'Fresh');
  assert.equal(doc.groceryInvoice.storeSecondPart, 'Mart');
  assert.equal(doc.groceryInvoice.paymentAccount, 'PK36-MEZN-0001-2345');
  assert.equal(doc.groceryInvoice.items.length, 1);
});


