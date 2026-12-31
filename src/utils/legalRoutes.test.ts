import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLegalDocumentTitle,
  getLegalPath,
  parseLegalRouteFromLocation,
} from './legalRoutes';

test('parseLegalRouteFromLocation resolves clean /privacy and /terms paths', () => {
  assert.equal(parseLegalRouteFromLocation('/privacy'), 'privacy');
  assert.equal(parseLegalRouteFromLocation('/privacy/'), 'privacy');
  assert.equal(parseLegalRouteFromLocation('/privacy-policy'), 'privacy');
  assert.equal(parseLegalRouteFromLocation('/PRIVACY-POLICY/'), 'privacy');

  assert.equal(parseLegalRouteFromLocation('/terms'), 'terms');
  assert.equal(parseLegalRouteFromLocation('/terms/'), 'terms');
  assert.equal(parseLegalRouteFromLocation('/terms-of-service'), 'terms');
  assert.equal(parseLegalRouteFromLocation('/TERMS/'), 'terms');
});

test('parseLegalRouteFromLocation resolves hash and query fallbacks', () => {
  assert.equal(parseLegalRouteFromLocation('/', '#privacy'), 'privacy');
  assert.equal(parseLegalRouteFromLocation('/', '#/terms-of-service'), 'terms');
  assert.equal(parseLegalRouteFromLocation('/', '', '?legal=privacy'), 'privacy');
  assert.equal(parseLegalRouteFromLocation('/', '', '?page=terms'), 'terms');
});

test('parseLegalRouteFromLocation returns null for normal app routes', () => {
  assert.equal(parseLegalRouteFromLocation('/'), null);
  assert.equal(parseLegalRouteFromLocation('/pos'), null);
  assert.equal(parseLegalRouteFromLocation('/settings', '#general', '?tab=stock'), null);
});

test('getLegalPath and getLegalDocumentTitle return expected values', () => {
  assert.equal(getLegalPath('privacy'), '/privacy');
  assert.equal(getLegalPath('terms'), '/terms');
  assert.equal(
    getLegalDocumentTitle('privacy', 'Medi Solution by Drop Solutions'),
    'Privacy Policy — Medi Solution by Drop Solutions'
  );
  assert.equal(
    getLegalDocumentTitle('terms', 'Medi Solution by Drop Solutions'),
    'Terms of Service — Medi Solution by Drop Solutions'
  );
});
