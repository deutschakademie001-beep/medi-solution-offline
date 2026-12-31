import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPortablePasswordVerifier,
  doesPhoneMatch,
  formatCredentialFirebaseError,
  isEmailIdentifier,
  isPhoneLikeIdentifier,
  normalizeLoginIdentifier,
  normalizePhoneIdentifier,
  normalizeUsername,
  resolveValidUsernameCandidate,
  validatePassword,
  validateUsername,
  verifyPortablePassword,
} from './credentialValidation';

test('normalizeUsername and normalizeLoginIdentifier handle leading @ and whitespace cleanly', () => {
  assert.equal(normalizeUsername('  Danish_Store01  '), 'danish_store01');
  assert.equal(normalizeUsername('  @CityCare_POS  '), 'citycare_pos');
  assert.equal(normalizeLoginIdentifier(' @almadina_pos '), 'almadina_pos');
  assert.equal(normalizeLoginIdentifier(' Owner@Gmail.com '), 'owner@gmail.com');
});

test('validateUsername enforces format and rejects @ symbols', () => {
  assert.equal(validateUsername('citycare_pos'), null);
  assert.equal(validateUsername('store-1.pk'), null);
  assert.match(validateUsername('ab') || '', /3 to 32/i);
  assert.match(validateUsername('user@gmail.com') || '', /cannot contain @/i);
  assert.match(validateUsername('bad user!') || '', /letters, numbers/i);
});

test('validatePassword enforces length and matching confirmation', () => {
  assert.equal(validatePassword('secret123', 'secret123'), null);
  assert.match(validatePassword('12345') || '', /at least 6/i);
  assert.match(validatePassword('secret123', 'different') || '', /do not match/i);
});

test('isEmailIdentifier distinguishes Gmail addresses from usernames, partial emails, and @handles', () => {
  assert.equal(isEmailIdentifier('owner@gmail.com'), true);
  assert.equal(isEmailIdentifier('owner@localhost'), false);
  assert.equal(isEmailIdentifier('owner_store'), false);
  assert.equal(isEmailIdentifier('@owner_store'), false);
});

test('phone normalization and matching support local and international formats cleanly', () => {
  assert.equal(normalizePhoneIdentifier(' +92 300-1234567 '), '923001234567');
  assert.equal(normalizePhoneIdentifier('0092-300-1234567'), '923001234567');
  assert.equal(isPhoneLikeIdentifier('0300-1234567'), true);
  assert.equal(isPhoneLikeIdentifier('danish_pos'), false);
  assert.equal(isPhoneLikeIdentifier('owner@gmail.com'), false);

  assert.equal(doesPhoneMatch('0300-1234567', '03001234567'), true);
  assert.equal(doesPhoneMatch('+92 300 1234567', '0300-1234567'), true);
  assert.equal(doesPhoneMatch('0300-1234567', '0321-7654321'), false);
  assert.equal(doesPhoneMatch('12345', '12345'), false);
});

test('resolveValidUsernameCandidate skips display names with spaces and keeps valid usernames', () => {
  assert.equal(
    resolveValidUsernameCandidate('', 'Danish Ishaque', 'citycare_pos'),
    'citycare_pos'
  );
  assert.equal(
    resolveValidUsernameCandidate('@almadina_med', 'backup_name'),
    'almadina_med'
  );
  assert.equal(resolveValidUsernameCandidate('Invalid Name With Spaces', ''), '');
});

test('formatCredentialFirebaseError maps Firebase auth codes clearly', () => {
  assert.match(
    formatCredentialFirebaseError({ code: 'auth/operation-not-allowed' }),
    /Firebase Console/i
  );
  assert.match(
    formatCredentialFirebaseError({ code: 'auth/wrong-password' }),
    /Invalid username\/Gmail or password/i
  );
});

test('createPortablePasswordVerifier and verifyPortablePassword verify passwords deterministically and reject wrong passwords', () => {
  const verifier = createPortablePasswordVerifier('MyStorePass#2026');
  assert.match(verifier, /^v1:[a-f0-9]{16}:[a-f0-9]{64}$/);
  assert.equal(verifyPortablePassword('MyStorePass#2026', verifier), true);
  assert.equal(verifyPortablePassword('MyStorePass#2027', verifier), false);
  assert.equal(verifyPortablePassword('', verifier), false);
  assert.equal(verifyPortablePassword('MyStorePass#2026', 'invalid'), false);
  assert.equal(verifyPortablePassword('MyStorePass#2026', null), false);
});

