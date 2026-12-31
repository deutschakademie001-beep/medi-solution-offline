import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSupportedQrImageFile,
  MAX_QR_IMAGE_DATA_URL_CHARS,
  sanitizePaymentQrImageUrl,
} from './qrImageHelper';
import { normalizeVyaparSettings } from './vyaparLogic';
import { normalizePosState } from './posLogic';

const SAMPLE_TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW1sAAAAASUVORK5CYII=';

describe('qrImageHelper', () => {
  it('accepts valid PNG/JPEG/WebP/GIF raster data URLs and normalizes jpg to jpeg', () => {
    assert.equal(sanitizePaymentQrImageUrl(`  ${SAMPLE_TINY_PNG}  `), SAMPLE_TINY_PNG);

    const jpgRaw = SAMPLE_TINY_PNG.replace('image/png', 'IMAGE/JPG');
    const normalizedJpg = sanitizePaymentQrImageUrl(jpgRaw);
    assert.ok(normalizedJpg.startsWith('data:image/jpeg;base64,'));
  });

  it('rejects SVG XSS payloads, javascript URIs, plain HTTP URLs, and oversized strings', () => {
    assert.equal(
      sanitizePaymentQrImageUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'),
      ''
    );
    assert.equal(sanitizePaymentQrImageUrl('javascript:alert(1)'), '');
    assert.equal(sanitizePaymentQrImageUrl('https://evil.example/qr.png'), '');
    assert.equal(sanitizePaymentQrImageUrl(null), '');
    assert.equal(sanitizePaymentQrImageUrl(''), '');

    const oversized = `data:image/png;base64,${'A'.repeat(MAX_QR_IMAGE_DATA_URL_CHARS)}`;
    assert.equal(sanitizePaymentQrImageUrl(oversized), '');
  });

  it('validates uploaded QR file metadata strictly', () => {
    assert.deepEqual(
      isSupportedQrImageFile({ name: 'raast-qr.png', type: 'image/png', size: 14_200 }),
      { ok: true }
    );
    assert.deepEqual(
      isSupportedQrImageFile({ name: 'qr-photo.jpg', type: '', size: 50_000 }),
      { ok: true }
    );
    assert.equal(
      isSupportedQrImageFile({ name: 'vector.svg', type: 'image/svg+xml', size: 1024 }).ok,
      false
    );
    assert.equal(
      isSupportedQrImageFile({ name: 'huge.png', type: 'image/png', size: 10 * 1024 * 1024 }).ok,
      false
    );
    assert.equal(
      isSupportedQrImageFile({ name: 'empty.png', type: 'image/png', size: 0 }).ok,
      false
    );
  });

  it('preserves valid paymentQrImageUrl and strips unsafe URLs in both normalizers', () => {
    const normV = normalizeVyaparSettings({ paymentQrImageUrl: SAMPLE_TINY_PNG });
    assert.equal(normV.paymentQrImageUrl, SAMPLE_TINY_PNG);

    const strippedV = normalizeVyaparSettings({
      paymentQrImageUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });
    assert.equal(strippedV.paymentQrImageUrl, '');

    const posState = normalizePosState({
      medicines: [],
      sales: [],
      khataPayments: [],
      vyaparSettings: { paymentQrImageUrl: SAMPLE_TINY_PNG },
    });
    assert.equal(posState.vyaparSettings?.paymentQrImageUrl, SAMPLE_TINY_PNG);
  });
});
