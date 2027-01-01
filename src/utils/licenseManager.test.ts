import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyLicenseSignature } from './licenseManager';

test('verifyLicenseSignature validates ECDSA P-256 payload and rejects tampered payload', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const payload = {
    v: 1,
    licenseKey: 'DROP-TEST-1234-ABCD',
    deviceId: 'DROP-AAAA-BBBB-CCCC',
    plan: 'lifetime',
    customerName: 'Al-Shifa Pharmacy',
    issuedAt: 1735689600000,
    expiresAt: null,
  };
  const canonical = JSON.stringify(payload);
  const sign = crypto.createSign('SHA256');
  sign.update(canonical);
  sign.end();
  const signature = sign.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }, 'base64');

  const ok = await verifyLicenseSignature(canonical, signature, publicKey);
  assert.equal(ok, true);

  const tampered = JSON.stringify({ ...payload, deviceId: 'DROP-HACK-0000-0000' });
  const bad = await verifyLicenseSignature(tampered, signature, publicKey);
  assert.equal(bad, false);
});
