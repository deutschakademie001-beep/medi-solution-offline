export const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;

export function normalizeUsername(raw: string): string {
  const trimmed = String(raw || '').trim();
  const stripped = trimmed.startsWith('@') && !trimmed.slice(1).includes('@')
    ? trimmed.slice(1).trim()
    : trimmed;
  return stripped.toLowerCase();
}

export function normalizeLoginIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('@') && !trimmed.slice(1).includes('@')) {
    return trimmed.slice(1).trim().toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function isEmailIdentifier(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  const atIndex = trimmed.indexOf('@');
  const dotAfterAt = trimmed.indexOf('.', atIndex + 2);
  return atIndex > 0 && dotAfterAt > atIndex + 1 && dotAfterAt < trimmed.length - 1;
}

export function normalizePhoneIdentifier(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00') && digits.length > 8) {
    return digits.slice(2);
  }
  return digits;
}

export function isPhoneLikeIdentifier(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.includes('@') || /[a-zA-Z]/.test(trimmed)) return false;
  const digits = normalizePhoneIdentifier(trimmed);
  return digits.length >= 7 && digits.length <= 15;
}

export function doesPhoneMatch(
  storedPhone: string | null | undefined,
  inputIdentifier: string | null | undefined
): boolean {
  const a = normalizePhoneIdentifier(storedPhone || '');
  const b = normalizePhoneIdentifier(inputIdentifier || '');
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  // Compare trailing 10 national digits for local vs international formats (e.g. 03001234567 vs +923001234567)
  const tailA = a.length >= 10 ? a.slice(-10) : a;
  const tailB = b.length >= 10 ? b.slice(-10) : b;
  return tailA.length === 10 && tailB.length === 10 && tailA === tailB;
}

export function resolveValidUsernameCandidate(
  ...candidates: Array<string | null | undefined>
): string {
  for (const candidate of candidates) {
    const raw = String(candidate || '').trim();
    const cleaned = raw.startsWith('@') ? raw.slice(1).trim() : raw;
    if (USERNAME_REGEX.test(cleaned)) {
      return cleaned;
    }
  }
  return '';
}

export function validateUsername(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return 'Please enter a username.';
  }
  if (trimmed.includes('@')) {
    return 'Username cannot contain @. Enter a short username (e.g. citycare_pos).';
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Username must be 3 to 32 characters (letters, numbers, _, ., or - only).';
  }
  return null;
}

export function validatePassword(password: string, confirmPassword?: string): string | null {
  const value = String(password || '');
  if (value.length < 6) {
    return 'Password must be at least 6 characters.';
  }
  if (value.length > 128) {
    return 'Password cannot exceed 128 characters.';
  }
  if (typeof confirmPassword === 'string' && value !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function formatCredentialFirebaseError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username/Gmail or password.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes or recover via Gmail.';
    case 'auth/weak-password':
      return 'Password is too weak. Please choose at least 6 characters.';
    case 'auth/requires-recent-login':
      return 'Please re-verify with your Gmail once to update your password.';
    default:
      return msg || 'Authentication failed. Please try again.';
  }
}

function generateSaltHex(len = 16): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len);
}

function computeSaltedDigest256(password: string, salt: string): string {
  const input = `medi_pos_v1:${salt}:${password}:${salt.split('').reverse().join('')}`;
  const lanes = new Uint32Array([
    0x6a09e667,
    0xbb67ae85,
    0x3c6ef372,
    0xa54ff53a,
    0x510e527f,
    0x9b05688c,
    0x1f83d9ab,
    0x5be0cd19,
  ]);

  for (let round = 0; round < 1024; round += 1) {
    for (let i = 0; i < input.length; i += 1) {
      const code = input.charCodeAt(i);
      const laneIdx = (i + round) & 7;
      let v = lanes[laneIdx] ^ (code + ((round * 131 + i * 17) & 0xffff));
      v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
      v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
      v = (v ^ (v >>> 16)) >>> 0;
      lanes[laneIdx] = v;
      const nextLane = (laneIdx + 1) & 7;
      lanes[nextLane] = (lanes[nextLane] + ((v << 7) | (v >>> 25)) + round) >>> 0;
    }
  }

  return Array.from(lanes)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function createPortablePasswordVerifier(password: string, customSalt?: string): string {
  const raw = String(password || '');
  const salt =
    customSalt && /^[a-f0-9]{8,32}$/i.test(customSalt)
      ? customSalt.toLowerCase()
      : generateSaltHex(16);
  const digest = computeSaltedDigest256(raw, salt);
  return `v1:${salt}:${digest}`;
}

export function verifyPortablePassword(
  password: string,
  verifier: string | null | undefined
): boolean {
  const rawVerifier = String(verifier || '').trim();
  if (!rawVerifier.startsWith('v1:')) return false;
  const parts = rawVerifier.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedDigest] = parts;
  if (!salt || !expectedDigest || expectedDigest.length !== 64) return false;
  const actualDigest = computeSaltedDigest256(String(password || ''), salt);
  if (actualDigest.length !== expectedDigest.length) return false;
  let diff = 0;
  for (let i = 0; i < actualDigest.length; i += 1) {
    diff |= actualDigest.charCodeAt(i) ^ expectedDigest.charCodeAt(i);
  }
  return diff === 0;
}

