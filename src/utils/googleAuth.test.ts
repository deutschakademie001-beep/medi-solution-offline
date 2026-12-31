import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_BRANDING,
  formatGoogleAuthError,
  getAuthModeCopy,
  getInitialAuthMode,
  isGoogleVerifiedUser,
  isLegacyTemplateStore,
  isStoreDetailsUnconfigured,
  shouldPromptStoreSetup,
} from './googleAuth';
import { getDefaultStore } from './posLogic';

test('APP_BRANDING contains Medi Solution by Drop Solutions developer info', () => {
  assert.equal(APP_BRANDING.appName, 'Medi Solution by Drop Solutions');
  assert.equal(APP_BRANDING.companyName, 'Drop Solutions');
  assert.equal(APP_BRANDING.developerName, 'Danish Ishaque');
  assert.equal(APP_BRANDING.contactNumber, '03244201147');
});

test('formatGoogleAuthError maps Google sign-in error codes cleanly', () => {
  assert.match(formatGoogleAuthError({ code: 'auth/popup-closed-by-user' }), /popup was closed/i);
  assert.match(formatGoogleAuthError({ code: 'auth/popup-blocked' }), /popup was blocked/i);
  assert.match(formatGoogleAuthError({ code: 'auth/network-request-failed' }), /network error/i);
  assert.equal(formatGoogleAuthError(new Error('Custom sign-in error')), 'Custom sign-in error');
});

test('isStoreDetailsUnconfigured flags blank default store, but preserves user stores including Almadina Medical Store and custom fields', () => {
  const blank = getDefaultStore();
  assert.equal(isStoreDetailsUnconfigured(blank), true);

  const userAlmadinaStore = {
    ...blank,
    name: 'Almadina Medical Store',
    address: 'Main Bazaar, Lahore',
    phone: '0300-1234567',
  };
  assert.equal(isLegacyTemplateStore(userAlmadinaStore), false);
  assert.equal(isStoreDetailsUnconfigured(userAlmadinaStore), false);

  assert.equal(
    isStoreDetailsUnconfigured({
      ...blank,
      name: 'City Care Pharmacy',
    }),
    false
  );

  assert.equal(
    isStoreDetailsUnconfigured({
      ...blank,
      phone: '03001234567',
    }),
    false
  );

  assert.equal(
    isStoreDetailsUnconfigured({
      ...blank,
      license: 'DL-9988',
    }),
    false
  );

  assert.equal(
    isStoreDetailsUnconfigured({
      ...blank,
      ntn: '1234567-8',
    }),
    false
  );

  assert.equal(
    isStoreDetailsUnconfigured({
      ...blank,
      tagline: '24/7 Care & Medicines',
    }),
    false
  );
});

test('shouldPromptStoreSetup only prompts once when unconfigured and respects saved flag or existing data', () => {
  const blank = getDefaultStore();
  assert.equal(shouldPromptStoreSetup({ store: blank }), true);

  // If user saved store details (even with default name), configured flag keeps setup closed
  assert.equal(
    shouldPromptStoreSetup({
      store: blank,
      storeConfiguredFlag: true,
    }),
    false
  );

  // If user customized store name or contact, never re-prompt
  assert.equal(
    shouldPromptStoreSetup({
      store: { ...blank, name: 'Shifa Pharmacy' },
    }),
    false
  );

  // Existing inventory/sales suppresses first-time setup prompt
  assert.equal(
    shouldPromptStoreSetup({
      store: blank,
      hasExistingData: true,
    }),
    false
  );

  // Explicit store name override from onboarding skips setup modal
  assert.equal(
    shouldPromptStoreSetup({
      store: blank,
      overrideStoreName: 'Al-Noor Clinic',
    }),
    false
  );

  // Configured user store named Almadina Medical Store never re-prompts
  const userStore = {
    ...blank,
    name: 'Almadina Medical Store',
    address: 'Main Bazaar, Lahore',
    phone: '0300-1234567',
  };
  assert.equal(
    shouldPromptStoreSetup({
      store: userStore,
      storeConfiguredFlag: true,
      hasExistingData: true,
    }),
    false
  );
});

test('getInitialAuthMode starts on Sign In for new users and Log In when a session exists', () => {
  assert.equal(getInitialAuthMode(false), 'signin');
  assert.equal(getInitialAuthMode(true), 'login');
});

test('getAuthModeCopy returns distinct Sign In and Log In copy with optional pending email', () => {
  const signInCopy = getAuthModeCopy('signin');
  assert.match(signInCopy.stepLabel, /Sign In/i);
  assert.match(signInCopy.buttonLabel, /Sign In with Google/i);

  const logInCopy = getAuthModeCopy('login');
  assert.match(logInCopy.stepLabel, /Log In/i);
  assert.match(logInCopy.buttonLabel, /Log In with Google/i);

  const pendingCopy = getAuthModeCopy('login', 'owner@gmail.com');
  assert.match(pendingCopy.description, /owner@gmail\.com/);
  assert.equal(pendingCopy.buttonLabel, 'Log In (owner@gmail.com)');
});

test('isGoogleVerifiedUser accepts Google-linked password sessions even when emailVerified is false, but rejects unverified password-only users', () => {
  assert.equal(isGoogleVerifiedUser(null), false);
  assert.equal(isGoogleVerifiedUser({ email: 'test@gmail.com', emailVerified: true }), true);
  assert.equal(
    isGoogleVerifiedUser({
      email: 'asadullahkhilji53@gmail.com',
      emailVerified: false,
      providerData: [
        { providerId: 'google.com', email: 'asadullahkhilji53@gmail.com' },
        { providerId: 'password', email: 'asadullahkhilji53@gmail.com' },
      ],
    }),
    true
  );
  assert.equal(
    isGoogleVerifiedUser({
      email: 'unverified@example.com',
      emailVerified: false,
      providerData: [{ providerId: 'password', email: 'unverified@example.com' }],
    }),
    false
  );
});
