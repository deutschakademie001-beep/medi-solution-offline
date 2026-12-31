import type { StoreSettings } from '../types/pos';
import { resolveBusinessType } from './businessProfiles';

export const APP_BRANDING = {
  appName: 'Medi Solution by Drop Solutions',
  shortName: 'Medi Solution',
  companyName: 'Drop Solutions',
  developerName: 'Danish Ishaque',
  contactNumber: '03244201147',
} as const;

export function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google. Check your internet connection.';
    case 'auth/account-exists-with-different-credential':
      return 'Please continue using Google Sign-In for this Gmail account.';
    default:
      return message || 'Google sign-in failed. Please try again.';
  }
}

export type AuthScreenMode = 'signin' | 'login';

export type GoogleAuthFlowResult =
  | {
      status: 'registered';
      uid: string;
      email: string;
      displayName: string;
      alreadyExisted: boolean;
    }
  | {
      status: 'logged_in';
    }
  | {
      status: 'needs_registration';
      email: string;
    };

export function getInitialAuthMode(hasPriorSession: boolean): AuthScreenMode {
  return hasPriorSession ? 'login' : 'signin';
}

export function getAuthModeCopy(
  mode: AuthScreenMode,
  pendingEmail?: string | null
): {
  stepLabel: string;
  description: string;
  buttonLabel: string;
} {
  if (mode === 'signin') {
    return {
      stepLabel: 'Step 1: Sign In (Register Store)',
      description: 'First time? Sign in with your Gmail to register your store.',
      buttonLabel: 'Sign In with Google',
    };
  }

  return {
    stepLabel: 'Step 2: Log In to Store',
    description: pendingEmail
      ? `Store ready for ${pendingEmail}. Click Log In below to open your store.`
      : 'Already signed in? Log in with your registered Gmail.',
    buttonLabel: pendingEmail ? `Log In (${pendingEmail})` : 'Log In with Google',
  };
}

export function isLegacyTemplateStore(_store: StoreSettings): boolean {
  return false;
}

const DEFAULT_STORE_TAGLINE = 'Pharmacy & Healthcare Essentials';
const DEFAULT_STORE_FOOTER =
  'Thank you for visiting! Please bring original bill for any return or exchange.';

export function isStoreDetailsUnconfigured(store: StoreSettings): boolean {
  const name = (store.name || '').trim();
  const tagline = (store.tagline || '').trim();
  const address = (store.address || '').trim();
  const phone = (store.phone || '').trim();
  const license = (store.license || '').trim();
  const ntn = (store.ntn || '').trim();
  const footer = (store.footer || '').trim();

  const hasCustomName = Boolean(name && name !== 'My Medical Store');
  const hasContactOrLegal = Boolean(address || phone || license || ntn);
  const hasCustomTaglineOrFooter = Boolean(
    (tagline && tagline !== DEFAULT_STORE_TAGLINE) ||
      (footer && footer !== DEFAULT_STORE_FOOTER)
  );
  const hasCustomBusinessType = resolveBusinessType(store) !== 'pharmacy';

  return !hasCustomName && !hasContactOrLegal && !hasCustomTaglineOrFooter && !hasCustomBusinessType;
}

export function shouldPromptStoreSetup(params: {
  store: StoreSettings;
  storeConfiguredFlag?: boolean;
  overrideStoreName?: string;
  hasExistingData?: boolean;
  wasLegacyTemplate?: boolean;
}): boolean {
  if (params.overrideStoreName && params.overrideStoreName.trim()) {
    return false;
  }
  if (params.storeConfiguredFlag) {
    return false;
  }
  if (!isStoreDetailsUnconfigured(params.store)) {
    return false;
  }
  if (params.hasExistingData) {
    return false;
  }
  return true;
}

export function isGoogleVerifiedUser<
  T extends {
    email?: string | null;
    emailVerified?: boolean | null;
    providerData?: ReadonlyArray<{
      providerId?: string | null;
      email?: string | null;
    }> | null;
  },
>(user: T | null | undefined): user is T & { email: string } {
  if (!user || !user.email) return false;
  if (user.emailVerified === true) return true;
  const targetEmail = user.email.trim().toLowerCase();
  return Boolean(
    user.providerData?.some(
      (p) =>
        p?.providerId === 'google.com' &&
        (!p.email || p.email.trim().toLowerCase() === targetEmail)
    )
  );
}
