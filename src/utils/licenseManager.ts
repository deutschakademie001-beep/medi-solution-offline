import { Capacitor, registerPlugin } from '@capacitor/core';
import { CURRENT_APP_VERSION } from './appUpdate';

export const LICENSE_SERVER_URL = 'https://drop-license-server-917440202876.asia-southeast1.run.app';

export const LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEzIz9ek78P9rzSdnv9OrucLfleizc
GZNcFkdhp4IA2O02kjpoQcsOWpka47CCz4P5yzSfpGsezxl9RS3jb0Ju9w==
-----END PUBLIC KEY-----`;

export interface TrialStateRaw {
  deviceId: string;
  firstOpenedAt: number;
  effectiveNow: number;
  daysRemaining: number;
  trialExpired: boolean;
  clockTampered: boolean;
  hasLicense: boolean;
  licensePayload?: string | null;
  licenseSignature?: string | null;
  licensePublicKeyPem?: string | null;
  deviceModel?: string;
}

export interface LicensePayload {
  v: number;
  licenseKey: string;
  deviceId: string;
  plan: 'lifetime' | 'annual' | string;
  customerName?: string;
  issuedAt: number;
  expiresAt?: number | null;
}

export interface LicenseStatus {
  status: 'activated' | 'trial' | 'expired';
  deviceId: string;
  daysRemaining: number;
  trialExpired: boolean;
  clockTampered: boolean;
  deviceModel: string;
  licenseKey?: string;
  plan?: string;
  customerName?: string;
  expiresAt?: number | null;
}

interface DeviceLicensePluginInterface {
  getTrialState(): Promise<TrialStateRaw>;
  saveLicense(options: { payload: string; signature: string; publicKeyPem: string }): Promise<void>;
  clearLicense(): Promise<void>;
}

const DeviceLicenseNative = registerPlugin<DeviceLicensePluginInterface>('DeviceLicense');

const WEB_TRIAL_KEY = 'drop_web_trial_state_v1';
const TRIAL_DURATION_MS = 15 * 24 * 60 * 60 * 1000;

async function getTrialStateRaw(): Promise<TrialStateRaw> {
  if (Capacitor.isNativePlatform()) {
    return DeviceLicenseNative.getTrialState();
  }
  const now = Date.now();
  let stored: {
    deviceId: string;
    firstOpenedAt: number;
    maxSeenAt: number;
    licensePayload?: string;
    licenseSignature?: string;
    licensePublicKeyPem?: string;
  } | null = null;
  try {
    const raw = localStorage.getItem(WEB_TRIAL_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = null;
  }
  if (!stored) {
    const rand = Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, 'X');
    stored = {
      deviceId: `DROP-WEB-${rand.slice(0, 4)}-${rand.slice(4, 8)}`,
      firstOpenedAt: now,
      maxSeenAt: now,
    };
  }
  const clockTampered = now < stored.maxSeenAt - 60_000;
  const effectiveNow = Math.max(now, stored.maxSeenAt);
  stored.maxSeenAt = effectiveNow;
  try {
    localStorage.setItem(WEB_TRIAL_KEY, JSON.stringify(stored));
  } catch {
    // ignore storage errors
  }
  const elapsed = Math.max(0, effectiveNow - stored.firstOpenedAt);
  const remaining = Math.max(0, TRIAL_DURATION_MS - elapsed);
  const daysRemaining = remaining <= 0 ? 0 : Math.ceil(remaining / (24 * 60 * 60 * 1000));
  return {
    deviceId: stored.deviceId,
    firstOpenedAt: stored.firstOpenedAt,
    effectiveNow,
    daysRemaining,
    trialExpired: elapsed >= TRIAL_DURATION_MS,
    clockTampered,
    hasLicense: Boolean(stored.licensePayload && stored.licenseSignature),
    licensePayload: stored.licensePayload || null,
    licenseSignature: stored.licenseSignature || null,
    licensePublicKeyPem: stored.licensePublicKeyPem || null,
    deviceModel: 'Web Browser',
  };
}

async function saveLicenseRaw(payload: string, signature: string, publicKeyPem: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await DeviceLicenseNative.saveLicense({ payload, signature, publicKeyPem });
    return;
  }
  const raw = localStorage.getItem(WEB_TRIAL_KEY);
  const stored = raw ? JSON.parse(raw) : {};
  stored.licensePayload = payload;
  stored.licenseSignature = signature;
  stored.licensePublicKeyPem = publicKeyPem;
  localStorage.setItem(WEB_TRIAL_KEY, JSON.stringify(stored));
}

async function clearLicenseRaw(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await DeviceLicenseNative.clearLicense();
    return;
  }
  const raw = localStorage.getItem(WEB_TRIAL_KEY);
  if (!raw) return;
  const stored = JSON.parse(raw);
  delete stored.licensePayload;
  delete stored.licenseSignature;
  delete stored.licensePublicKeyPem;
  localStorage.setItem(WEB_TRIAL_KEY, JSON.stringify(stored));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function verifyLicenseSignature(
  payloadJson: string,
  signatureBase64: string,
  publicKeyPem: string = LICENSE_PUBLIC_KEY_PEM
): Promise<boolean> {
  try {
    if (!globalThis.crypto?.subtle) return false;
    const keyData = pemToArrayBuffer(publicKeyPem);
    const key = await globalThis.crypto.subtle.importKey(
      'spki',
      keyData,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigBytes = base64ToUint8Array(signatureBase64);
    const dataBytes = new TextEncoder().encode(payloadJson);
    return await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigBytes as unknown as BufferSource,
      dataBytes as unknown as BufferSource
    );
  } catch {
    return false;
  }
}

export async function getLicenseStatus(): Promise<LicenseStatus> {
  const raw = await getTrialStateRaw();
  if (raw.hasLicense && raw.licensePayload && raw.licenseSignature) {
    const validSig = await verifyLicenseSignature(
      raw.licensePayload,
      raw.licenseSignature,
      LICENSE_PUBLIC_KEY_PEM
    );
    if (validSig) {
      try {
        const parsed = JSON.parse(raw.licensePayload) as LicensePayload;
        const deviceMatches = parsed.deviceId === raw.deviceId;
        const notExpired = !parsed.expiresAt || Number(parsed.expiresAt) >= raw.effectiveNow;
        if (deviceMatches && notExpired) {
          return {
            status: 'activated',
            deviceId: raw.deviceId,
            daysRemaining: raw.daysRemaining,
            trialExpired: raw.trialExpired,
            clockTampered: raw.clockTampered,
            deviceModel: raw.deviceModel || '',
            licenseKey: parsed.licenseKey,
            plan: parsed.plan,
            customerName: parsed.customerName,
            expiresAt: parsed.expiresAt,
          };
        }
      } catch {
        // invalid payload
      }
    }
  }

  return {
    status: raw.trialExpired ? 'expired' : 'trial',
    deviceId: raw.deviceId,
    daysRemaining: raw.daysRemaining,
    trialExpired: raw.trialExpired,
    clockTampered: raw.clockTampered,
    deviceModel: raw.deviceModel || '',
  };
}

export async function activateLicenseKey(
  licenseKey: string,
  businessName?: string
): Promise<{ ok: true; status: LicenseStatus } | { ok: false; error: string }> {
  const cleanKey = licenseKey.trim().toUpperCase();
  if (!cleanKey || cleanKey.length < 8) {
    return { ok: false, error: 'Please enter a valid activation key.' };
  }

  const raw = await getTrialStateRaw();

  try {
    const res = await fetch(`${LICENSE_SERVER_URL}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: cleanKey,
        deviceId: raw.deviceId,
        appVersion: CURRENT_APP_VERSION,
        deviceModel: raw.deviceModel || '',
        businessName: businessName || '',
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Activation failed. Please check your key.' };
    }

    const payloadJson = JSON.stringify(data.payload);
    const valid = await verifyLicenseSignature(payloadJson, data.signature, LICENSE_PUBLIC_KEY_PEM);
    if (!valid) {
      return { ok: false, error: 'License signature verification failed.' };
    }

    await saveLicenseRaw(payloadJson, data.signature, LICENSE_PUBLIC_KEY_PEM);
    const status = await getLicenseStatus();
    return { ok: true, status };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach activation server. Please check your internet connection and try again.',
    };
  }
}

export async function checkRemoteRevocation(): Promise<boolean> {
  try {
    const current = await getLicenseStatus();
    if (current.status !== 'activated' || !current.licenseKey) return false;
    const res = await fetch(`${LICENSE_SERVER_URL}/api/license/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: current.licenseKey,
        deviceId: current.deviceId,
      }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.ok && data.active === false) {
      await clearLicenseRaw();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
