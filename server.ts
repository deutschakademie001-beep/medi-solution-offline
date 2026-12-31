import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildDriveAutoBackupFilename,
  buildDriveBackupFilename,
  buildDriveBackupFolderName,
  buildDriveQueryAllJsonBackups,
  buildDriveQueryForBackups,
  buildDriveQueryForFolder,
  buildDriveQueryForNamedFile,
  buildMultipartDriveBody,
  isDriveSessionActive,
  isValidDriveFileId,
  parseDriveErrorMessage,
  type DriveBackupFile,
  type PersistedGoogleDriveAccount,
} from './src/utils/googleDriveHelpers.ts';
import { doesPhoneMatch } from './src/utils/credentialValidation.ts';

type PosLogicModule = typeof import('./src/utils/posLogic.ts');
type SyncProtectionModule = typeof import('./src/utils/syncProtection.ts');

let serverSyncModulesPromise: Promise<{
  normalizePosState: PosLogicModule['normalizePosState'];
  isTrustedWsUpgradeOrigin: SyncProtectionModule['isTrustedWsUpgradeOrigin'];
  reconcileServerStateSave: SyncProtectionModule['reconcileServerStateSave'];
}> | null = null;

function loadServerSyncModules() {
  if (!serverSyncModulesPromise) {
    serverSyncModulesPromise = Promise.all([
      import('./src/utils/posLogic.ts'),
      import('./src/utils/syncProtection.ts'),
    ]).then(([posLogicMod, syncProtectionMod]) => ({
      normalizePosState: posLogicMod.normalizePosState,
      isTrustedWsUpgradeOrigin: syncProtectionMod.isTrustedWsUpgradeOrigin,
      reconcileServerStateSave: syncProtectionMod.reconcileServerStateSave,
    }));
  }
  return serverSyncModulesPromise;
}

function resolvePort(): number {
  const argv = process.argv;
  const portIndex = argv.indexOf('--port') !== -1 ? argv.indexOf('--port') : argv.indexOf('-p');
  if (portIndex !== -1 && argv[portIndex + 1]) {
    const parsed = Number(argv[portIndex + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (Number.isFinite(envPort) && envPort > 0) {
    if (Number.isFinite(nginxPort) && nginxPort > 0 && envPort === nginxPort) {
      const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
      return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
    }
    return envPort;
  }
  return 3000;
}

const PORT = resolvePort();
const ROOT_DIR = process.cwd();

function resolveWritableDataDir(): string {
  const preferred = path.resolve(ROOT_DIR, 'data');
  try {
    if (!fs.existsSync(preferred)) fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'medi_solution_pos_data');
    try {
      if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true });
    } catch {
      // Best-effort fallback directory creation
    }
    return fallback;
  }
}

const DATA_DIR = resolveWritableDataDir();
const PDF_DIR = path.join(DATA_DIR, 'receipt_pdfs');
const STORES_DIR = path.join(DATA_DIR, 'stores');
const DRIVE_SESSIONS_DIR = path.join(DATA_DIR, 'drive_sessions');
const USERS_REGISTRY_FILE = path.join(DATA_DIR, 'users_registry.json');
const HMAC_SECRET_FILE = path.join(DATA_DIR, '.pos_hmac_secret');
const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;
const UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function normalizeLoginIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('@') && !trimmed.slice(1).includes('@')) {
    return trimmed.slice(1).trim().toLowerCase();
  }
  return trimmed.toLowerCase();
}

function isEmailIdentifier(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  const atIndex = trimmed.indexOf('@');
  const dotAfterAt = trimmed.indexOf('.', atIndex + 2);
  return atIndex > 0 && dotAfterAt > atIndex + 1 && dotAfterAt < trimmed.length - 1;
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

function createPortablePasswordVerifier(password: string, customSalt?: string): string {
  const raw = String(password || '');
  const salt =
    customSalt && /^[a-f0-9]{8,32}$/i.test(customSalt)
      ? customSalt.toLowerCase()
      : crypto.randomBytes(8).toString('hex');
  const digest = computeSaltedDigest256(raw, salt);
  return `v1:${salt}:${digest}`;
}

function verifyPortablePassword(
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

function resolvePersistentSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    if (fs.existsSync(HMAC_SECRET_FILE)) {
      const existing = fs.readFileSync(HMAC_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(HMAC_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolvePersistentSessionSecret();
const DRIVE_SESSION_CIPHER_KEY = crypto
  .createHash('sha256')
  .update(`drive_session_aes_v1:${SESSION_SECRET}`)
  .digest();

interface UserCredentialRecord {
  uid: string;
  email: string;
  emailLower: string;
  username: string;
  usernameLower: string;
  passwordHash: string;
  passwordVerifier?: string;
  displayName?: string;
  storeName?: string;
  phone?: string;
  authProvider?: 'google' | 'local';
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface UsersRegistryFile {
  users: UserCredentialRecord[];
}

function normalizeEmailKey(email: string | null | undefined): string {
  return String(email || '').trim().toLowerCase();
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function readUsersRegistry(): UsersRegistryFile {
  try {
    if (!fs.existsSync(USERS_REGISTRY_FILE)) {
      return { users: [] };
    }
    const raw = JSON.parse(fs.readFileSync(USERS_REGISTRY_FILE, 'utf8')) as Partial<UsersRegistryFile>;
    if (!raw || !Array.isArray(raw.users)) {
      return { users: [] };
    }
    return { users: raw.users };
  } catch {
    return { users: [] };
  }
}

function writeUsersRegistry(registry: UsersRegistryFile): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const resolved = path.resolve(USERS_REGISTRY_FILE);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid registry path.');
  }
  fs.writeFileSync(resolved, JSON.stringify(registry, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

function signPosSessionToken(payload: { uid: string; email: string; username: string }): string {
  const data = {
    uid: payload.uid,
    email: payload.email || '',
    username: payload.username,
    exp: Math.floor(Date.now() / 1000) + 24 * 60 * 60 * 7,
  };
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`pos:${body}`)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyPosSessionToken(
  token: string
): { uid: string; email: string; username: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`pos:${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      uid?: string;
      email?: string;
      username?: string;
      exp?: number;
    };
    if (
      !parsed.uid ||
      typeof parsed.email !== 'string' ||
      !parsed.username ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return { uid: parsed.uid, email: parsed.email, username: parsed.username };
  } catch {
    return null;
  }
}

function resolveUserStorePath(uid: string): string | null {
  if (!UID_PATTERN.test(uid)) return null;
  const resolved = path.resolve(STORES_DIR, `${uid}.json`);
  if (!resolved.startsWith(STORES_DIR + path.sep)) return null;
  return resolved;
}

interface PersistedStoreSnapshot {
  posData: Record<string, unknown>;
  storeConfigured: boolean;
  savedAt: string | null;
  revision: number;
  updatedByClientId: string | null;
}

function readUserStoreSnapshotFromDisk(uid: string): PersistedStoreSnapshot | null {
  const storePath = resolveUserStorePath(uid);
  if (!storePath) return null;
  try {
    if (!fs.existsSync(storePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as {
      posData?: Record<string, unknown>;
      storeConfigured?: boolean;
      savedAt?: string;
      revision?: number;
      updatedByClientId?: string;
    };
    if (!parsed || typeof parsed.posData !== 'object' || !parsed.posData) {
      return null;
    }
    const rawRev = Number(parsed.revision);
    const revision = Number.isFinite(rawRev) && rawRev >= 1 ? Math.floor(rawRev) : 1;
    return {
      posData: parsed.posData,
      storeConfigured: Boolean(parsed.storeConfigured),
      savedAt: parsed.savedAt || null,
      revision,
      updatedByClientId:
        typeof parsed.updatedByClientId === 'string' ? parsed.updatedByClientId : null,
    };
  } catch {
    return null;
  }
}

const storeWriteQueues = new Map<string, Promise<unknown>>();

function enqueueStoreWrite<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const previous = storeWriteQueues.get(uid) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  storeWriteQueues.set(uid, next);
  void next.finally(() => {
    if (storeWriteQueues.get(uid) === next) {
      storeWriteQueues.delete(uid);
    }
  });
  return next;
}

interface StoreWsClientMeta {
  uid: string | null;
  clientId: string | null;
  isAlive: boolean;
  authTimer: ReturnType<typeof setTimeout> | null;
}

interface StoreSseClient {
  res: Response;
  clientId: string | null;
}

const wsRooms = new Map<string, Set<WebSocket>>();
const wsClientMeta = new WeakMap<WebSocket, StoreWsClientMeta>();
const sseRooms = new Map<string, Set<StoreSseClient>>();
const MAX_WS_CLIENTS_PER_UID = 25;

function registerSseClientInRoom(uid: string, client: StoreSseClient): void {
  let room = sseRooms.get(uid);
  if (!room) {
    room = new Set<StoreSseClient>();
    sseRooms.set(uid, room);
  }
  if (room.size >= MAX_WS_CLIENTS_PER_UID) {
    const oldest = room.values().next().value;
    if (oldest && oldest !== client) {
      room.delete(oldest);
      try {
        oldest.res.end();
      } catch {
        // Ignore end error
      }
    }
  }
  room.add(client);
}

function unregisterSseClient(uid: string, client: StoreSseClient): void {
  const room = sseRooms.get(uid);
  if (!room) return;
  room.delete(client);
  if (room.size === 0) {
    sseRooms.delete(uid);
  }
}

function registerWsClientInRoom(ws: WebSocket, uid: string, clientId: string | null): void {
  const meta = wsClientMeta.get(ws);
  if (meta && meta.uid && meta.uid !== uid) {
    wsRooms.get(meta.uid)?.delete(ws);
  }
  let room = wsRooms.get(uid);
  if (!room) {
    room = new Set<WebSocket>();
    wsRooms.set(uid, room);
  }
  if (!room.has(ws) && room.size >= MAX_WS_CLIENTS_PER_UID) {
    const oldest = room.values().next().value;
    if (oldest && oldest !== ws) {
      room.delete(oldest);
      try {
        oldest.close(4008, 'Replaced by newer connection');
      } catch {
        // Ignore close errors
      }
    }
  }
  room.add(ws);
  if (meta) {
    meta.uid = uid;
    meta.clientId = clientId;
  }
}

function unregisterWsClient(ws: WebSocket): void {
  const meta = wsClientMeta.get(ws);
  if (!meta) return;
  if (meta.authTimer) {
    clearTimeout(meta.authTimer);
    meta.authTimer = null;
  }
  if (meta.uid) {
    const room = wsRooms.get(meta.uid);
    if (room) {
      room.delete(ws);
      if (room.size === 0) {
        wsRooms.delete(meta.uid);
      }
    }
  }
}

function broadcastStoreEventToUid(
  uid: string,
  eventPayload: Record<string, unknown>,
  excludeClientId?: string | null
): void {
  const serialized = JSON.stringify(eventPayload);
  const wsRoom = wsRooms.get(uid);
  if (wsRoom && wsRoom.size > 0) {
    for (const client of wsRoom) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const meta = wsClientMeta.get(client);
      if (excludeClientId && meta?.clientId && meta.clientId === excludeClientId) {
        continue;
      }
      try {
        client.send(serialized);
      } catch {
        // Drop broken socket on next heartbeat
      }
    }
  }

  const sseRoom = sseRooms.get(uid);
  if (sseRoom && sseRoom.size > 0) {
    const sseFrame = `event: store\ndata: ${serialized}\n\n`;
    for (const sseClient of sseRoom) {
      if (excludeClientId && sseClient.clientId && sseClient.clientId === excludeClientId) {
        continue;
      }
      try {
        sseClient.res.write(sseFrame);
        if (typeof (sseClient.res as unknown as { flush?: () => void }).flush === 'function') {
          (sseClient.res as unknown as { flush: () => void }).flush();
        }
      } catch {
        unregisterSseClient(uid, sseClient);
      }
    }
  }
}

async function isTrustedUpgradeOrigin(req: http.IncomingMessage): Promise<boolean> {
  const forwarded = Array.isArray(req.headers['x-forwarded-host'])
    ? req.headers['x-forwarded-host'].join(',')
    : req.headers['x-forwarded-host'];
  const { isTrustedWsUpgradeOrigin } = await loadServerSyncModules();
  return isTrustedWsUpgradeOrigin({
    origin: typeof req.headers.origin === 'string' ? req.headers.origin : null,
    forwardedHost: forwarded || null,
    host: typeof req.headers.host === 'string' ? req.headers.host : null,
  });
}

function extractPosSessionCookieFromHeader(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === POS_COOKIE_NAME) {
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      return val || null;
    }
  }
  return null;
}

function ensureDirectories() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(PDF_DIR)) fs.mkdirSync(PDF_DIR, { recursive: true });
    if (!fs.existsSync(STORES_DIR)) fs.mkdirSync(STORES_DIR, { recursive: true });
    if (!fs.existsSync(DRIVE_SESSIONS_DIR)) fs.mkdirSync(DRIVE_SESSIONS_DIR, { recursive: true });
  } catch (err) {
    console.warn('Warning: could not initialize local data directories:', err);
  }

  // Clean up any legacy single-tenant credential, secret, or shared store files
  for (const legacyFile of ['auth.json', 'pos_data.json', 'session_secret']) {
    const target = path.join(DATA_DIR, legacyFile);
    try {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // Ignore cleanup errors
    }
  }
}

function signPdfDownloadToken(filename: string): string {
  const payload = {
    f: filename,
    exp: Math.floor(Date.now() / 1000) + 600,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`pdf:${body}`)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyPdfDownloadToken(token: string, filename: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`pdf:${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      f?: string;
      exp?: number;
    };
    return (
      parsed.f === filename &&
      typeof parsed.exp === 'number' &&
      parsed.exp >= Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}

const POS_COOKIE_NAME = 'medi_pos_session';

function getPosSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === POS_COOKIE_NAME) {
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      return val || null;
    }
  }
  return null;
}

function setPosSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const maxAge = 60 * 60 * 24 * 30;
  const attrs = isHttps
    ? `Path=/; HttpOnly; Max-Age=${maxAge}; SameSite=None; Secure; Partitioned`
    : `Path=/; HttpOnly; Max-Age=${maxAge}; SameSite=Lax`;
  res.setHeader('Set-Cookie', `${POS_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
}

function clearPosSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const attrs = isHttps
    ? 'Path=/; HttpOnly; Max-Age=0; SameSite=None; Secure; Partitioned'
    : 'Path=/; HttpOnly; Max-Age=0; SameSite=Lax';
  res.setHeader('Set-Cookie', `${POS_COOKIE_NAME}=; ${attrs}`);
}

function isTrustedCookieMutationOrigin(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return true;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return false;
  try {
    return new URL(origin).host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

interface ServerDriveSession {
  accessToken: string;
  expiresAt: number;
  account: PersistedGoogleDriveAccount;
  folderId: string | null;
  folderName?: string | null;
}

// Keep Google OAuth access tokens strictly server-side (in RAM + AES-256-GCM encrypted disk file, never in browser storage or cookies).
const activeDriveSessions = new Map<string, ServerDriveSession>();

function resolveDriveSessionFilePath(uid: string): string | null {
  if (!UID_PATTERN.test(uid)) return null;
  const resolved = path.resolve(DRIVE_SESSIONS_DIR, `${uid}.enc`);
  if (!resolved.startsWith(DRIVE_SESSIONS_DIR + path.sep)) return null;
  return resolved;
}

function encryptDriveSessionPayload(session: ServerDriveSession): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', DRIVE_SESSION_CIPHER_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(session), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64url'),
    tag: authTag.toString('base64url'),
    ct: encrypted.toString('base64url'),
  });
}

function decryptDriveSessionPayload(raw: string): ServerDriveSession | null {
  try {
    const parsed = JSON.parse(raw) as { v?: number; iv?: string; tag?: string; ct?: string };
    if (parsed?.v !== 1 || !parsed.iv || !parsed.tag || !parsed.ct) return null;
    const iv = Buffer.from(parsed.iv, 'base64url');
    const tag = Buffer.from(parsed.tag, 'base64url');
    const ct = Buffer.from(parsed.ct, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', DRIVE_SESSION_CIPHER_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const session = JSON.parse(decrypted) as Partial<ServerDriveSession>;
    if (!session || typeof session.accessToken !== 'string' || !session.accessToken) return null;
    if (typeof session.expiresAt !== 'number' || !session.account) return null;
    return {
      accessToken: session.accessToken,
      expiresAt: session.expiresAt,
      account: session.account,
      folderId: typeof session.folderId === 'string' ? session.folderId : null,
      folderName: typeof session.folderName === 'string' ? session.folderName : null,
    };
  } catch {
    return null;
  }
}

function persistEncryptedDriveSession(uid: string, session: ServerDriveSession): void {
  const filePath = resolveDriveSessionFilePath(uid);
  if (!filePath) return;
  try {
    if (!fs.existsSync(DRIVE_SESSIONS_DIR)) fs.mkdirSync(DRIVE_SESSIONS_DIR, { recursive: true });
    fs.writeFileSync(filePath, encryptDriveSessionPayload(session), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal: RAM session still remains active
  }
}

function deleteEncryptedDriveSession(uid: string): void {
  const filePath = resolveDriveSessionFilePath(uid);
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}

function getLiveServerDriveSession(uid: string): ServerDriveSession | null {
  let session = activeDriveSessions.get(uid) || null;
  if (!session) {
    const filePath = resolveDriveSessionFilePath(uid);
    if (filePath && fs.existsSync(filePath)) {
      try {
        const decrypted = decryptDriveSessionPayload(fs.readFileSync(filePath, 'utf8'));
        if (decrypted) {
          session = decrypted;
          activeDriveSessions.set(uid, decrypted);
        } else {
          deleteEncryptedDriveSession(uid);
        }
      } catch {
        // Ignore read error
      }
    }
  }
  if (!session) return null;
  if (!isDriveSessionActive(session.expiresAt)) {
    activeDriveSessions.delete(uid);
    // Do NOT delete encrypted drive session file here.
    // Retaining it allows getSavedServerDriveAccount(uid) to remember the linked Google account
    // so mobile & PC can display a 1-tap re-auth button without losing account state.
    return null;
  }
  return session;
}

function getSavedServerDriveAccount(uid: string): PersistedGoogleDriveAccount | null {
  const live = activeDriveSessions.get(uid);
  if (live?.account) return live.account;
  const filePath = resolveDriveSessionFilePath(uid);
  if (filePath && fs.existsSync(filePath)) {
    try {
      const decrypted = decryptDriveSessionPayload(fs.readFileSync(filePath, 'utf8'));
      if (decrypted?.account) {
        return decrypted.account;
      }
    } catch {
      // Ignore read error
    }
  }
  return null;
}

function saveServerDriveSession(
  uid: string,
  params: {
    accessToken: string;
    expiresInSeconds?: number;
    account: PersistedGoogleDriveAccount;
  }
): ServerDriveSession {
  const rawSec = Number(params.expiresInSeconds);
  const clampedSec = Number.isFinite(rawSec)
    ? Math.max(60, Math.min(3600, Math.floor(rawSec)))
    : 3500;
  const previousSession = activeDriveSessions.get(uid);
  const sameAccount =
    previousSession &&
    ((previousSession.account.uid && previousSession.account.uid === params.account.uid) ||
      (previousSession.account.email &&
        previousSession.account.email.toLowerCase() === (params.account.email || '').toLowerCase()));
  const session: ServerDriveSession = {
    accessToken: params.accessToken,
    expiresAt: Date.now() + clampedSec * 1000,
    account: {
      uid: params.account.uid || 'google_drive_user',
      email: params.account.email || '',
      displayName: params.account.displayName || params.account.email || 'Google Drive Account',
      photoURL: params.account.photoURL || '',
      connectedAt: params.account.connectedAt || new Date().toISOString(),
    },
    folderId: sameAccount ? previousSession.folderId : null,
  };
  activeDriveSessions.set(uid, session);
  persistEncryptedDriveSession(uid, session);
  return session;
}

async function clearServerDriveSession(uid: string, revokeToken = false): Promise<void> {
  const existing = activeDriveSessions.get(uid) || getLiveServerDriveSession(uid);
  activeDriveSessions.delete(uid);
  deleteEncryptedDriveSession(uid);
  if (revokeToken && existing?.accessToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(existing.accessToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          signal: AbortSignal.timeout(4000),
        }
      );
    } catch {
      // Best-effort revocation
    }
  }
}

interface GoogleVerifyResult {
  ok: true;
  info: {
    sub: string;
    email: string;
    name: string;
    picture: string;
  };
}

interface GoogleVerifyFailure {
  ok: false;
  reason: 'invalid_token' | 'network_error';
  message: string;
}

function getGoogleAccessTokenFromRequest(req: Request): string | null {
  const bodyToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
  if (bodyToken) return bodyToken;
  const headerRaw = req.headers['x-google-access-token'];
  if (typeof headerRaw === 'string' && headerRaw.trim()) return headerRaw.trim();
  return getBearerToken(req);
}

async function verifyGoogleAccessTokenWithUserinfo(
  googleAccessToken: string,
  profileHint?: { email?: string; displayName?: string; photoURL?: string; uid?: string } | null
): Promise<GoogleVerifyResult | GoogleVerifyFailure> {
  let sawInvalidToken = false;
  let lastErrorText = '';

  try {
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${googleAccessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (userInfoRes.ok) {
      const info = (await userInfoRes.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      const sub = String(info.sub || info.email || '').trim();
      if (sub) {
        return {
          ok: true,
          info: {
            sub,
            email: String(info.email || profileHint?.email || '').trim(),
            name: String(
              info.name || info.email || profileHint?.displayName || profileHint?.email || 'Google Drive Account'
            ).trim(),
            picture: String(info.picture || profileHint?.photoURL || '').trim(),
          },
        };
      }
    } else if (userInfoRes.status === 401 || userInfoRes.status === 403) {
      sawInvalidToken = true;
      lastErrorText = `userinfo HTTP ${userInfoRes.status}`;
    } else {
      lastErrorText = `userinfo HTTP ${userInfoRes.status}`;
    }
  } catch (err) {
    lastErrorText = err instanceof Error ? err.message : 'userinfo network error';
  }

  // Fallback to Google OAuth tokeninfo (succeeds even when userinfo scope was partially declined or userinfo returned non-200)
  try {
    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(googleAccessToken)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (tokenInfoRes.ok) {
      const tInfo = (await tokenInfoRes.json()) as {
        sub?: string;
        email?: string;
        user_id?: string;
        error?: string;
      };
      const sub = String(tInfo.sub || tInfo.user_id || tInfo.email || '').trim();
      if (sub && !tInfo.error) {
        const email = String(tInfo.email || profileHint?.email || '').trim();
        return {
          ok: true,
          info: {
            sub,
            email,
            name: String(profileHint?.displayName || email || 'Google Drive Account').trim(),
            picture: String(profileHint?.photoURL || '').trim(),
          },
        };
      }
    } else if (tokenInfoRes.status === 400 || tokenInfoRes.status === 401) {
      sawInvalidToken = true;
      lastErrorText = `tokeninfo HTTP ${tokenInfoRes.status}`;
    } else {
      lastErrorText = `tokeninfo HTTP ${tokenInfoRes.status}`;
    }
  } catch (err) {
    lastErrorText = err instanceof Error ? err.message : 'tokeninfo network error';
  }

  if (sawInvalidToken) {
    return {
      ok: false,
      reason: 'invalid_token',
      message: 'Google access token expired or lacked required verification permission. Please click "Continue with Google" again.',
    };
  }
  return {
    ok: false,
    reason: 'network_error',
    message: `Could not reach Google verification service (${lastErrorText || 'timeout'}). Please try again.`,
  };
}

function getHeaderPosSessionToken(req: Request): string | null {
  const raw = req.headers['x-pos-session-token'];
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return null;
}

interface AuthenticatedRequest extends Request {
  posUser?: { uid: string; email: string; username: string };
}

function requirePosAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const bearerToken = getBearerToken(req);
  const headerToken = getHeaderPosSessionToken(req);
  const cookieToken = getPosSessionCookie(req);
  if (!bearerToken && !headerToken && !cookieToken) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }
  for (const candidate of [headerToken, bearerToken]) {
    if (!candidate) continue;
    const posSession = verifyPosSessionToken(candidate);
    if (posSession) {
      req.posUser = {
        uid: posSession.uid,
        email: posSession.email,
        username: posSession.username,
      };
      next();
      return;
    }
  }
  if (cookieToken) {
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
      !isTrustedCookieMutationOrigin(req)
    ) {
      res.status(403).json({ ok: false, error: 'Cross-origin cookie request rejected.' });
      return;
    }
    const cookieSession = verifyPosSessionToken(cookieToken);
    if (cookieSession) {
      req.posUser = {
        uid: cookieSession.uid,
        email: cookieSession.email,
        username: cookieSession.username,
      };
      next();
      return;
    }
  }
  res.status(401).json({ ok: false, error: 'Session expired. Please log in again.' });
}

function cleanupExpiredPdfs() {
  try {
    const files = fs.readdirSync(PDF_DIR);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const file of files) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.pdf$/.test(file)) {
        continue;
      }
      const fullPath = path.join(PDF_DIR, file);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

async function startServer() {
  ensureDirectories();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // ==================== STANDALONE AUTH ROUTES ====================
  app.post('/api/auth/register-local', (req: Request, res: Response) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`register:${clientIp}`, 40, 10 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'Too many account creation attempts. Please wait a few minutes.',
      });
      return;
    }

    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const rawStoreName =
      typeof req.body?.storeName === 'string' ? req.body.storeName.trim().slice(0, 100) : '';
    const rawPhone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 32) : '';

    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({ ok: false, error: 'Invalid username or password format.' });
      return;
    }

    const username = rawUsername.trim();
    const usernameLower = username.toLowerCase();
    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        ok: false,
        error: 'Username must be 3 to 32 characters (letters, numbers, _, ., or - only).',
      });
      return;
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'Password must be between 6 and 128 characters.',
      });
      return;
    }
    if (rawEmail && (rawEmail.length > 160 || !isEmailIdentifier(rawEmail))) {
      res.status(400).json({
        ok: false,
        error: 'Please enter a valid recovery email address or leave it blank.',
      });
      return;
    }

    const registry = readUsersRegistry();
    const emailLower = rawEmail.toLowerCase();
    const existingByUsername = registry.users.find((u) => u.usernameLower === usernameLower);
    const existingByEmail = emailLower
      ? registry.users.find((u) => u.emailLower && u.emailLower === emailLower)
      : undefined;

    if (existingByUsername || existingByEmail) {
      if (!checkRateLimit(`login:${clientIp}`, 60, 10 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          error: 'Too many sign-in attempts. Please wait a few minutes before retrying.',
        });
        return;
      }
      if (
        existingByUsername &&
        existingByEmail &&
        existingByUsername.uid !== existingByEmail.uid
      ) {
        res.status(409).json({
          ok: false,
          error: `Username "${username}" is already taken and that email belongs to another account. Please sign in instead.`,
        });
        return;
      }

      const candidate = existingByUsername || existingByEmail!;
      const scryptMatch = candidate.passwordHash
        ? verifyPasswordScrypt(rawPassword, candidate.passwordHash)
        : false;
      const portableMatch =
        !scryptMatch && candidate.passwordVerifier
          ? verifyPortablePassword(rawPassword, candidate.passwordVerifier)
          : false;

      if (!scryptMatch && !portableMatch) {
        res.status(409).json({
          ok: false,
          error: existingByUsername
            ? `Username "${username}" is already registered. Please use Sign In with your password (or choose a different username).`
            : 'That recovery email is already linked to an account. Please use Sign In with your password.',
        });
        return;
      }

      if (!candidate.passwordHash || !scryptMatch) {
        candidate.passwordHash = hashPasswordScrypt(rawPassword);
      }
      if (!candidate.passwordVerifier) {
        candidate.passwordVerifier = createPortablePasswordVerifier(rawPassword);
      }
      const nowIso = new Date().toISOString();
      candidate.lastLoginAt = nowIso;
      candidate.updatedAt = nowIso;
      writeUsersRegistry(registry);

      const token = signPosSessionToken({
        uid: candidate.uid,
        email: candidate.email,
        username: candidate.username,
      });
      setPosSessionCookie(req, res, token);

      const storeSnapshot = readUserStoreSnapshotFromDisk(candidate.uid);
      const driveSession = getLiveServerDriveSession(candidate.uid);
      const savedDriveAccount = getSavedServerDriveAccount(candidate.uid);

      res.json({
        ok: true,
        signedInExisting: true,
        uid: candidate.uid,
        username: candidate.username,
        email: candidate.email,
        phone: candidate.phone || '',
        passwordVerifier: candidate.passwordVerifier || null,
        token,
        storeSnapshot,
        driveConnected: Boolean(driveSession),
        driveAccount: driveSession?.account || savedDriveAccount || null,
        driveExpiresAt: driveSession?.expiresAt || null,
        driveNeedsReconnect: !driveSession && Boolean(savedDriveAccount),
      });
      return;
    }

    const uid = `store_${crypto.randomBytes(8).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const passwordHash = hashPasswordScrypt(rawPassword);
    const passwordVerifier =
      typeof req.body?.passwordVerifier === 'string' &&
      req.body.passwordVerifier.trim().startsWith('v1:') &&
      verifyPortablePassword(rawPassword, req.body.passwordVerifier.trim())
        ? req.body.passwordVerifier.trim().slice(0, 200)
        : createPortablePasswordVerifier(rawPassword);

    const newRecord: UserCredentialRecord = {
      uid,
      email: rawEmail,
      emailLower,
      username,
      usernameLower,
      passwordHash,
      passwordVerifier,
      storeName: rawStoreName || undefined,
      phone: rawPhone || undefined,
      authProvider: 'local',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    registry.users.push(newRecord);
    writeUsersRegistry(registry);

    const token = signPosSessionToken({ uid, email: rawEmail, username });
    setPosSessionCookie(req, res, token);

    res.json({
      ok: true,
      uid,
      username,
      email: rawEmail,
      phone: rawPhone,
      passwordVerifier,
      token,
    });
  });

  app.post('/api/auth/session', (req: AuthenticatedRequest, res: Response) => {
    const headerToken = getHeaderPosSessionToken(req);
    const bearerToken = getBearerToken(req);
    const cookieToken = getPosSessionCookie(req);

    let resolvedUser: { uid: string; email: string; username: string } | null = null;
    for (const candidate of [headerToken, bearerToken, cookieToken]) {
      if (!candidate) continue;
      resolvedUser = verifyPosSessionToken(candidate);
      if (resolvedUser) break;
    }

    if (!resolvedUser) {
      res.json({ ok: false, authenticated: false });
      return;
    }

    const registry = readUsersRegistry();
    const existing = registry.users.find((u) => u.uid === resolvedUser!.uid);
    const username = existing?.username || resolvedUser.username;
    const email = existing?.email ?? resolvedUser.email;

    const token = signPosSessionToken({
      uid: resolvedUser.uid,
      email,
      username,
    });
    setPosSessionCookie(req, res, token);

    const driveSession = getLiveServerDriveSession(resolvedUser.uid);
    const savedDriveAccount = getSavedServerDriveAccount(resolvedUser.uid);

    res.json({
      ok: true,
      authenticated: true,
      uid: resolvedUser.uid,
      email,
      username,
      phone: existing?.phone || '',
      hasCredentials: Boolean(existing?.passwordHash),
      passwordVerifier: existing?.passwordVerifier || null,
      token,
      driveConnected: Boolean(driveSession),
      driveAccount: driveSession?.account || savedDriveAccount || null,
      driveExpiresAt: driveSession?.expiresAt || null,
      driveNeedsReconnect: !driveSession && Boolean(savedDriveAccount),
    });
  });

  app.post('/api/auth/google-session', async (req: Request, res: Response) => {
    const googleAccessToken = getGoogleAccessTokenFromRequest(req);
    if (!googleAccessToken) {
      res.status(401).json({ ok: false, error: 'Missing Google access token.' });
      return;
    }

    try {
      const rawHint =
        req.body?.profileHint && typeof req.body.profileHint === 'object'
          ? (req.body.profileHint as {
              email?: string;
              displayName?: string;
              photoURL?: string;
              uid?: string;
            })
          : null;
      const verified = await verifyGoogleAccessTokenWithUserinfo(googleAccessToken, rawHint);
      if (!verified.ok) {
        res.status(verified.reason === 'network_error' ? 502 : 401).json({
          ok: false,
          error: verified.message,
        });
        return;
      }
      const info = verified.info;

      const safeSub = info.sub.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const uid = `gdrive_${safeSub}`;
      const email = info.email;
      const emailLower = normalizeEmailKey(email);
      const rawBaseName =
        email.split('@')[0]?.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 26) ||
        info.name.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 26) ||
        'google_user';
      const normalizedBaseName = rawBaseName.length >= 3 ? rawBaseName : `${rawBaseName}_pos`.slice(0, 26);

      const registry = readUsersRegistry();
      let existing = registry.users.find((u) => u.uid === uid);
      if (!existing && emailLower) {
        existing = registry.users.find((u) => u.emailLower && u.emailLower === emailLower);
      }

      const nowIso = new Date().toISOString();

      if (!existing) {
        let uniqueUsername = normalizedBaseName;
        let suffix = 2;
        while (registry.users.some((u) => u.usernameLower === uniqueUsername.toLowerCase())) {
          uniqueUsername = `${normalizedBaseName.slice(0, 24)}_${suffix}`;
          suffix += 1;
        }
        existing = {
          uid,
          email,
          emailLower,
          username: uniqueUsername,
          usernameLower: uniqueUsername.toLowerCase(),
          passwordHash: '',
          displayName: info.name,
          authProvider: 'google',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        registry.users.push(existing);
      } else {
        if (!existing.displayName && info.name) {
          existing.displayName = info.name;
        }
        if (!existing.email && email) {
          existing.email = email;
          existing.emailLower = emailLower;
        }
        if (!existing.authProvider) {
          existing.authProvider = 'google';
        }
      }

      existing.lastLoginAt = nowIso;
      existing.updatedAt = nowIso;
      writeUsersRegistry(registry);

      const effectiveUid = existing.uid;
      const username = existing.username || normalizedBaseName;
      const finalEmail = existing.email || email;

      const driveSession = saveServerDriveSession(effectiveUid, {
        accessToken: googleAccessToken,
        expiresInSeconds: Number(req.body?.expiresIn),
        account: {
          uid: info.sub,
          email: info.email,
          displayName: info.name,
          photoURL: info.picture,
        },
      });

      const token = signPosSessionToken({ uid: effectiveUid, email: finalEmail, username });
      setPosSessionCookie(req, res, token);
      const storeSnapshot = readUserStoreSnapshotFromDisk(effectiveUid);

      res.json({
        ok: true,
        uid: effectiveUid,
        email: finalEmail,
        username,
        phone: existing.phone || '',
        token,
        hasCredentials: Boolean(existing.passwordHash),
        storeSnapshot,
        driveConnected: true,
        driveAccount: driveSession.account,
        driveExpiresAt: driveSession.expiresAt,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Google to verify session.' });
    }
  });

  app.post('/api/auth/logout-device', async (req: Request, res: Response) => {
    const cookieToken = getPosSessionCookie(req);
    const headerToken = getHeaderPosSessionToken(req);
    const bearerToken = getBearerToken(req);
    const resolved =
      (headerToken ? verifyPosSessionToken(headerToken) : null) ||
      (bearerToken ? verifyPosSessionToken(bearerToken) : null) ||
      (cookieToken ? verifyPosSessionToken(cookieToken) : null);

    if (!resolved && !isTrustedCookieMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin logout rejected.' });
      return;
    }

    const shouldRevokeDrive = Boolean(req.body?.revokeDrive);
    if (resolved?.uid && shouldRevokeDrive) {
      await clearServerDriveSession(resolved.uid, true);
    }
    clearPosSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ==================== GOOGLE DRIVE SESSION PROXY ROUTES ====================
  // Keeps Google Drive working seamlessly across page refreshes without storing OAuth tokens in localStorage/sessionStorage.
  const serverDriveFetch = async (
    uid: string,
    url: string,
    init: RequestInit = {}
  ): Promise<{ ok: true; response: globalThis.Response } | { ok: false; status: number; code: string; error: string }> => {
    const session = getLiveServerDriveSession(uid);
    if (!session) {
      return {
        ok: false,
        status: 401,
        code: 'drive_auth_expired',
        error: 'Google Drive session expired. Click "Sign in with Google" to reconnect.',
      };
    }

    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${session.accessToken}`);
    const response = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(15000),
    });

    if (response.status === 401) {
      activeDriveSessions.delete(uid);
      // Persist expired state while retaining account metadata so revoked tokens
      // are never re-loaded from disk on the next request.
      persistEncryptedDriveSession(uid, {
        accessToken: 'expired',
        expiresAt: 0,
        account: session.account,
        folderId: session.folderId,
      });
      return {
        ok: false,
        status: 401,
        code: 'drive_auth_expired',
        error: parseDriveErrorMessage(401, ''),
      };
    }
    if (response.status === 403) {
      const raw = await response.text().catch(() => '');
      return {
        ok: false,
        status: 403,
        code: 'drive_permission_denied',
        error: parseDriveErrorMessage(403, raw),
      };
    }
    if (!response.ok) {
      const raw = await response.text().catch(() => '');
      return {
        ok: false,
        status: response.status,
        code: 'drive_error',
        error: parseDriveErrorMessage(response.status, raw),
      };
    }
    return { ok: true, response };
  };

  const resolveDriveNaming = (
    uid: string,
    opts?: {
      storeName?: unknown;
      businessType?: unknown;
      payload?: unknown;
    }
  ) => {
    const payloadData =
      opts?.payload && typeof opts.payload === 'object'
        ? ((opts.payload as Record<string, unknown>).data as Record<string, unknown> | undefined)
        : undefined;
    const payloadStore =
      payloadData?.store && typeof payloadData.store === 'object'
        ? (payloadData.store as Record<string, unknown>)
        : undefined;
    const savedStore = readUserStoreSnapshotFromDisk(uid)?.posData as
      | { store?: { name?: string; businessType?: string } }
      | undefined;
    const rawName =
      (typeof opts?.storeName === 'string' && opts.storeName.trim()) ||
      (typeof payloadStore?.name === 'string' && payloadStore.name.trim()) ||
      (typeof savedStore?.store?.name === 'string' && savedStore.store.name.trim()) ||
      'Store';
    const rawBiz =
      (typeof opts?.businessType === 'string' && opts.businessType.trim()) ||
      (typeof payloadStore?.businessType === 'string' && payloadStore.businessType.trim()) ||
      (typeof savedStore?.store?.businessType === 'string' && savedStore.store.businessType.trim()) ||
      '';
    return {
      storeName: rawName.slice(0, 80),
      businessType: rawBiz.slice(0, 40) || null,
      folderName: buildDriveBackupFolderName(rawName),
      autoBackupFilename: buildDriveAutoBackupFilename(rawName, rawBiz || null),
    };
  };

  const serverFindOrCreateDriveFolder = async (
    uid: string,
    targetFolderName?: string
  ): Promise<{ ok: true; folderId: string } | { ok: false; status: number; code: string; error: string }> => {
    const session = getLiveServerDriveSession(uid);
    if (!session) {
      return {
        ok: false,
        status: 401,
        code: 'drive_auth_expired',
        error: 'Google Drive session expired. Click "Sign in with Google" to reconnect.',
      };
    }
    const folderName = targetFolderName || resolveDriveNaming(uid).folderName;
    if (session.folderId && session.folderName === folderName) {
      return { ok: true, folderId: session.folderId };
    }

    const q = encodeURIComponent(buildDriveQueryForFolder(folderName));
    const listOut = await serverDriveFetch(
      uid,
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5&spaces=drive`
    );
    if (!listOut.ok) return listOut;

    const listData = (await listOut.response.json()) as { files?: Array<{ id: string; name: string }> };
    if (listData.files && listData.files.length > 0) {
      session.folderId = listData.files[0].id;
      session.folderName = folderName;
      persistEncryptedDriveSession(uid, session);
      return { ok: true, folderId: session.folderId };
    }

    const createOut = await serverDriveFetch(
      uid,
      'https://www.googleapis.com/drive/v3/files?fields=id,name',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          name: folderName,
          mimeType: 'application/vnd.google-apps.folder',
        }),
      }
    );
    if (!createOut.ok) return createOut;

    const created = (await createOut.response.json()) as { id: string };
    session.folderId = created.id;
    session.folderName = folderName;
    persistEncryptedDriveSession(uid, session);
    return { ok: true, folderId: created.id };
  };

  app.post('/api/drive/session', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    const googleAccessToken = getGoogleAccessTokenFromRequest(req);
    if (!uid || !googleAccessToken) {
      res.status(401).json({ ok: false, error: 'Missing Google access token.' });
      return;
    }

    try {
      const verified = await verifyGoogleAccessTokenWithUserinfo(googleAccessToken);
      if (!verified.ok) {
        res.status(verified.reason === 'network_error' ? 502 : 401).json({
          ok: false,
          error: verified.message || 'Could not verify Google Drive token.',
        });
        return;
      }
      const info = verified.info;

      const session = saveServerDriveSession(uid, {
        accessToken: googleAccessToken,
        expiresInSeconds: Number(req.body?.expiresIn),
        account: {
          uid: info.sub,
          email: info.email,
          displayName: info.name,
          photoURL: info.picture,
        },
      });

      res.json({
        ok: true,
        connected: true,
        account: session.account,
        expiresAt: session.expiresAt,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not verify Google Drive session.' });
    }
  });

  app.get('/api/drive/status', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.posUser?.uid;
    if (!uid) {
      res.json({ ok: true, connected: false, account: null, expiresAt: null });
      return;
    }
    const session = getLiveServerDriveSession(uid);
    const savedAccount = getSavedServerDriveAccount(uid);
    if (!session) {
      res.json({
        ok: true,
        connected: false,
        account: savedAccount,
        expiresAt: null,
        needsReconnect: Boolean(savedAccount),
      });
      return;
    }
    res.json({
      ok: true,
      connected: true,
      account: session.account,
      expiresAt: session.expiresAt,
      needsReconnect: false,
    });
  });

  app.post('/api/drive/disconnect', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    if (uid) {
      await clearServerDriveSession(uid, true);
    }
    res.json({ ok: true });
  });

  app.get('/api/drive/files', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const searchTerm = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : undefined;
    const naming = resolveDriveNaming(uid, {
      storeName: req.query.storeName,
      businessType: req.query.businessType,
    });
    try {
      const folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
      if (!folderOut.ok) {
        res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
        return;
      }

      const folderQuery = encodeURIComponent(buildDriveQueryForBackups(folderOut.folderId, searchTerm));
      const folderRes = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&orderBy=modifiedTime desc&pageSize=30&fields=files(id,name,modifiedTime,size,webViewLink)`
      );
      if (!folderRes.ok) {
        res.status(folderRes.status).json({ ok: false, code: folderRes.code, error: folderRes.error });
        return;
      }
      const folderJson = (await folderRes.response.json()) as { files?: DriveBackupFile[] };
      const folderFiles = folderJson.files || [];

      const allQuery = encodeURIComponent(buildDriveQueryAllJsonBackups(searchTerm, naming.storeName));
      const allRes = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files?q=${allQuery}&orderBy=modifiedTime desc&pageSize=15&fields=files(id,name,modifiedTime,size,webViewLink)`
      );
      if (!allRes.ok) {
        res.status(allRes.status).json({ ok: false, code: allRes.code, error: allRes.error });
        return;
      }
      const allJson = (await allRes.response.json()) as { files?: DriveBackupFile[] };
      const seen = new Set(folderFiles.map((f) => f.id));
      const merged = [...folderFiles];
      for (const file of allJson.files || []) {
        if (!seen.has(file.id)) {
          seen.add(file.id);
          merged.push(file);
        }
      }
      merged.sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));

      res.json({ ok: true, folderId: folderOut.folderId, files: merged });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not load Google Drive backups.' });
    }
  });

  app.post('/api/drive/upload', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const payload = req.body?.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ ok: false, error: 'Invalid backup payload.' });
      return;
    }
    const naming = resolveDriveNaming(uid, {
      storeName: req.body?.storeName,
      businessType: req.body?.businessType,
      payload,
    });
    const customFilename =
      typeof req.body?.customFilename === 'string' && req.body.customFilename.trim()
        ? req.body.customFilename.trim().slice(0, 140)
        : '';

    try {
      const folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
      if (!folderOut.ok) {
        res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
        return;
      }
      const filename =
        customFilename ||
        buildDriveBackupFilename(naming.storeName, new Date(), naming.businessType);
      const { contentType, body } = buildMultipartDriveBody(
        {
          name: filename,
          mimeType: 'application/json',
          parents: [folderOut.folderId],
        },
        JSON.stringify(payload, null, 2)
      );
      const uploadOut = await serverDriveFetch(
        uid,
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink',
        {
          method: 'POST',
          headers: { 'Content-Type': contentType },
          body,
        }
      );
      if (!uploadOut.ok) {
        res.status(uploadOut.status).json({ ok: false, code: uploadOut.code, error: uploadOut.error });
        return;
      }
      const file = (await uploadOut.response.json()) as DriveBackupFile;
      res.json({ ok: true, file });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not upload backup to Google Drive.' });
    }
  });

  app.post('/api/drive/auto-backup', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const payload = req.body?.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ ok: false, error: 'Invalid backup payload.' });
      return;
    }

    const naming = resolveDriveNaming(uid, {
      storeName: req.body?.storeName,
      businessType: req.body?.businessType,
      payload,
    });
    try {
      const uploadFreshAutoBackup = async (folderId: string) => {
        const { contentType, body } = buildMultipartDriveBody(
          {
            name: naming.autoBackupFilename,
            mimeType: 'application/json',
            parents: [folderId],
          },
          JSON.stringify(payload, null, 2)
        );
        return serverDriveFetch(
          uid,
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink',
          {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body,
          }
        );
      };

      let folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
      if (!folderOut.ok) {
        res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
        return;
      }

      const q = encodeURIComponent(
        buildDriveQueryForNamedFile(folderOut.folderId, naming.autoBackupFilename)
      );
      let listOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name)&pageSize=5&spaces=drive`
      );
      if (!listOut.ok && listOut.status === 404) {
        const liveSession = getLiveServerDriveSession(uid);
        if (liveSession) {
          liveSession.folderId = null;
          liveSession.folderName = null;
          persistEncryptedDriveSession(uid, liveSession);
        }
        folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
        if (!folderOut.ok) {
          res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
          return;
        }
        const retryQ = encodeURIComponent(
          buildDriveQueryForNamedFile(folderOut.folderId, naming.autoBackupFilename)
        );
        listOut = await serverDriveFetch(
          uid,
          `https://www.googleapis.com/drive/v3/files?q=${retryQ}&orderBy=modifiedTime desc&fields=files(id,name)&pageSize=5&spaces=drive`
        );
      }
      if (!listOut.ok) {
        res.status(listOut.status).json({ ok: false, code: listOut.code, error: listOut.error });
        return;
      }
      const listData = (await listOut.response.json()) as { files?: Array<{ id: string; name: string }> };
      const existing = listData.files?.[0];

      if (existing) {
        const { contentType, body } = buildMultipartDriveBody(
          { name: naming.autoBackupFilename, mimeType: 'application/json' },
          JSON.stringify(payload, null, 2)
        );
        const patchOut = await serverDriveFetch(
          uid,
          `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': contentType },
            body,
          }
        );
        if (patchOut.ok) {
          const file = (await patchOut.response.json()) as DriveBackupFile;
          res.json({ ok: true, file });
          return;
        }
        if (patchOut.status !== 404) {
          res.status(patchOut.status).json({ ok: false, code: patchOut.code, error: patchOut.error });
          return;
        }
        // If existing file was removed between list and patch, recreate cleanly below.
      }

      let createOut = await uploadFreshAutoBackup(folderOut.folderId);
      if (!createOut.ok && createOut.status === 404) {
        const liveSession = getLiveServerDriveSession(uid);
        if (liveSession) {
          liveSession.folderId = null;
          liveSession.folderName = null;
          persistEncryptedDriveSession(uid, liveSession);
        }
        folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
        if (!folderOut.ok) {
          res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
          return;
        }
        createOut = await uploadFreshAutoBackup(folderOut.folderId);
      }
      if (!createOut.ok) {
        res.status(createOut.status).json({ ok: false, code: createOut.code, error: createOut.error });
        return;
      }
      const file = (await createOut.response.json()) as DriveBackupFile;
      res.json({ ok: true, file });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not sync auto-backup to Google Drive.' });
    }
  });

  app.get('/api/drive/auto-backup/latest', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const sinceParam = typeof req.query.since === 'string' ? req.query.since.trim().slice(0, 64) : '';
    const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;
    const naming = resolveDriveNaming(uid, {
      storeName: req.query.storeName,
      businessType: req.query.businessType,
    });

    try {
      const folderOut = await serverFindOrCreateDriveFolder(uid, naming.folderName);
      if (!folderOut.ok) {
        res.status(folderOut.status).json({ ok: false, code: folderOut.code, error: folderOut.error });
        return;
      }

      const namedQuery = encodeURIComponent(
        buildDriveQueryForNamedFile(folderOut.folderId, naming.autoBackupFilename)
      );
      const namedOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files?q=${namedQuery}&orderBy=modifiedTime desc&pageSize=3&spaces=drive&fields=files(id,name,modifiedTime,size,webViewLink)`
      );
      if (!namedOut.ok) {
        res.status(namedOut.status).json({ ok: false, code: namedOut.code, error: namedOut.error });
        return;
      }
      const namedData = (await namedOut.response.json()) as { files?: DriveBackupFile[] };
      let targetFile: DriveBackupFile | undefined = namedData.files?.[0];

      if (!targetFile) {
        const folderQuery = encodeURIComponent(buildDriveQueryForBackups(folderOut.folderId));
        const listOut = await serverDriveFetch(
          uid,
          `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime,size,webViewLink)`
        );
        if (!listOut.ok) {
          res.status(listOut.status).json({ ok: false, code: listOut.code, error: listOut.error });
          return;
        }
        const listData = (await listOut.response.json()) as { files?: DriveBackupFile[] };
        targetFile = listData.files?.[0];
      }

      if (!targetFile) {
        res.json({ ok: true, exists: false, changed: false, file: null });
        return;
      }

      const remoteMs = targetFile.modifiedTime ? Date.parse(targetFile.modifiedTime) : NaN;
      if (Number.isFinite(sinceMs) && Number.isFinite(remoteMs) && remoteMs <= sinceMs + 200) {
        res.json({ ok: true, exists: true, changed: false, file: targetFile });
        return;
      }

      const dlOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetFile.id)}?alt=media`
      );
      if (!dlOut.ok) {
        res.status(dlOut.status).json({ ok: false, code: dlOut.code, error: dlOut.error });
        return;
      }
      const rawJson = await dlOut.response.text();
      res.json({ ok: true, exists: true, changed: true, file: targetFile, rawJson });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not check Google Drive auto-backup.' });
    }
  });

  app.get('/api/drive/files/:fileId', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    const fileId = String(req.params.fileId || '').trim();
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    if (!isValidDriveFileId(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid Google Drive file ID.' });
      return;
    }

    try {
      const dlOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
      );
      if (!dlOut.ok) {
        res.status(dlOut.status).json({ ok: false, code: dlOut.code, error: dlOut.error });
        return;
      }
      const rawJson = await dlOut.response.text();
      res.json({ ok: true, rawJson });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not download backup from Google Drive.' });
    }
  });

  app.patch('/api/drive/files/:fileId', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    const fileId = String(req.params.fileId || '').trim();
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    if (!isValidDriveFileId(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid Google Drive file ID.' });
      return;
    }
    const payload = req.body?.payload;
    const naming = resolveDriveNaming(uid, { payload });
    const filename =
      typeof req.body?.filename === 'string' && req.body.filename.trim()
        ? req.body.filename.trim().slice(0, 140)
        : naming.autoBackupFilename;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ ok: false, error: 'Invalid backup payload.' });
      return;
    }

    try {
      const { contentType, body } = buildMultipartDriveBody(
        { name: filename, mimeType: 'application/json' },
        JSON.stringify(payload, null, 2)
      );
      const patchOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': contentType },
          body,
        }
      );
      if (!patchOut.ok) {
        res.status(patchOut.status).json({ ok: false, code: patchOut.code, error: patchOut.error });
        return;
      }
      const file = (await patchOut.response.json()) as DriveBackupFile;
      res.json({ ok: true, file });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not overwrite backup in Google Drive.' });
    }
  });

  app.delete('/api/drive/files/:fileId', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uid = req.posUser?.uid;
    const fileId = String(req.params.fileId || '').trim();
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    if (!isValidDriveFileId(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid Google Drive file ID.' });
      return;
    }

    try {
      const delOut = await serverDriveFetch(
        uid,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' }
      );
      if (!delOut.ok) {
        res.status(delOut.status).json({ ok: false, code: delOut.code, error: delOut.error });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not delete backup from Google Drive.' });
    }
  });

  app.post('/api/auth/update-credentials', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    const posUser = req.posUser;
    if (!posUser) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;
    const rawEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim() : posUser.email || '';

    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({ ok: false, error: 'Invalid username or password format.' });
      return;
    }

    const username = rawUsername.trim();
    const usernameLower = username.toLowerCase();
    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        ok: false,
        error: 'Username must be 3 to 32 characters (letters, numbers, _, ., or - only).',
      });
      return;
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'Password must be between 6 and 128 characters.',
      });
      return;
    }
    if (rawEmail && (rawEmail.length > 160 || !isEmailIdentifier(rawEmail))) {
      res.status(400).json({
        ok: false,
        error: 'Please enter a valid recovery email address or leave it blank.',
      });
      return;
    }

    const registry = readUsersRegistry();
    const usernameConflict = registry.users.find(
      (u) => u.usernameLower === usernameLower && u.uid !== posUser.uid
    );
    if (usernameConflict) {
      res.status(409).json({
        ok: false,
        error: `Username "${username}" is already taken. Please choose a different username.`,
      });
      return;
    }

    const emailLower = rawEmail.toLowerCase();
    if (
      emailLower &&
      registry.users.some((u) => u.emailLower && u.emailLower === emailLower && u.uid !== posUser.uid)
    ) {
      res.status(409).json({
        ok: false,
        error: 'That recovery email is already linked to another account.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const passwordHash = hashPasswordScrypt(rawPassword);
    const passwordVerifier =
      typeof req.body?.passwordVerifier === 'string' &&
      req.body.passwordVerifier.trim().startsWith('v1:') &&
      verifyPortablePassword(rawPassword, req.body.passwordVerifier.trim())
        ? req.body.passwordVerifier.trim().slice(0, 200)
        : createPortablePasswordVerifier(rawPassword);

    const existingIdx = registry.users.findIndex((u) => u.uid === posUser.uid);
    if (existingIdx >= 0) {
      registry.users[existingIdx] = {
        ...registry.users[existingIdx],
        email: rawEmail,
        emailLower,
        username,
        usernameLower,
        passwordHash,
        passwordVerifier,
        updatedAt: nowIso,
      };
    } else {
      registry.users.push({
        uid: posUser.uid,
        email: rawEmail,
        emailLower,
        username,
        usernameLower,
        passwordHash,
        passwordVerifier,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    writeUsersRegistry(registry);
    const token = signPosSessionToken({ uid: posUser.uid, email: rawEmail, username });
    setPosSessionCookie(req, res, token);

    res.json({
      ok: true,
      uid: posUser.uid,
      username,
      email: rawEmail,
      passwordVerifier,
      token,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`login:${clientIp}`, 60, 10 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'Too many login attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const rawIdentifier = req.body?.identifier;
    const rawPassword = req.body?.password;
    if (typeof rawIdentifier !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({ ok: false, error: 'Please enter your username and password.' });
      return;
    }

    const identifier = rawIdentifier.trim();
    const idLower = normalizeLoginIdentifier(identifier);
    if (!idLower || !rawPassword || identifier.length > 160 || rawPassword.length > 128) {
      res.status(400).json({ ok: false, error: 'Please enter a valid username and password.' });
      return;
    }

    const registry = readUsersRegistry();
    const candidates = registry.users.filter(
      (u) =>
        u.usernameLower === idLower ||
        (u.emailLower && u.emailLower === idLower) ||
        (u.displayName && u.displayName.trim().toLowerCase() === idLower) ||
        (u.phone && doesPhoneMatch(u.phone, identifier))
    );

    const matchesPassword = (u: UserCredentialRecord): boolean => {
      const sMatch = u.passwordHash ? verifyPasswordScrypt(rawPassword, u.passwordHash) : false;
      const pMatch = !sMatch && u.passwordVerifier ? verifyPortablePassword(rawPassword, u.passwordVerifier) : false;
      return sMatch || pMatch;
    };

    let userRecord = candidates.find(matchesPassword) || candidates[0];

    // If the server restarted and users_registry.json was reset, allow verified restoration
    // from the client's salted passwordVerifier backup stored in localStorage or a restored JSON backup.
    if (!userRecord && req.body?.clientCredentialBackup && typeof req.body.clientCredentialBackup === 'object') {
      const backup = req.body.clientCredentialBackup as {
        uid?: unknown;
        email?: unknown;
        username?: unknown;
        phone?: unknown;
        passwordVerifier?: unknown;
      };
      const bUid = typeof backup.uid === 'string' ? backup.uid.trim() : '';
      const bEmail = typeof backup.email === 'string' ? backup.email.trim() : '';
      const bUsername = typeof backup.username === 'string' ? backup.username.trim() : '';
      const bPhone = typeof backup.phone === 'string' ? backup.phone.trim().slice(0, 32) : '';
      const bVerifier = typeof backup.passwordVerifier === 'string' ? backup.passwordVerifier.trim() : '';
      const bUsernameLower = normalizeLoginIdentifier(bUsername);
      const bEmailLower = bEmail.toLowerCase();

      if (
        UID_PATTERN.test(bUid) &&
        USERNAME_PATTERN.test(bUsername) &&
        (bUsernameLower === idLower ||
          (bEmailLower && bEmailLower === idLower) ||
          (bPhone && doesPhoneMatch(bPhone, identifier))) &&
        verifyPortablePassword(rawPassword, bVerifier)
      ) {
        const nowIso = new Date().toISOString();
        const restoredRecord: UserCredentialRecord = {
          uid: bUid,
          email: bEmail,
          emailLower: bEmailLower,
          username: bUsername,
          usernameLower: bUsernameLower,
          ...(bPhone ? { phone: bPhone } : {}),
          passwordHash: hashPasswordScrypt(rawPassword),
          passwordVerifier: bVerifier,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        registry.users.push(restoredRecord);
        writeUsersRegistry(registry);
        userRecord = restoredRecord;
      }
    }

    if (!userRecord) {
      res.status(401).json({ ok: false, error: 'Invalid username, email, phone or password.' });
      return;
    }

    const scryptMatch = userRecord.passwordHash
      ? verifyPasswordScrypt(rawPassword, userRecord.passwordHash)
      : false;
    const portableMatch =
      !scryptMatch && userRecord.passwordVerifier
        ? verifyPortablePassword(rawPassword, userRecord.passwordVerifier)
        : false;

    if (!scryptMatch && !portableMatch) {
      res.status(401).json({ ok: false, error: 'Invalid username, email, phone or password.' });
      return;
    }

    if (!userRecord.passwordHash || !scryptMatch) {
      userRecord.passwordHash = hashPasswordScrypt(rawPassword);
    }
    if (!userRecord.passwordVerifier) {
      userRecord.passwordVerifier = createPortablePasswordVerifier(rawPassword);
    }
    const nowIso = new Date().toISOString();
    userRecord.lastLoginAt = nowIso;
    userRecord.updatedAt = nowIso;
    writeUsersRegistry(registry);

    const token = signPosSessionToken({
      uid: userRecord.uid,
      email: userRecord.email,
      username: userRecord.username,
    });
    setPosSessionCookie(req, res, token);

    const storeSnapshot = readUserStoreSnapshotFromDisk(userRecord.uid);
    const driveSession = getLiveServerDriveSession(userRecord.uid);
    const savedDriveAccount = getSavedServerDriveAccount(userRecord.uid);

    res.json({
      ok: true,
      uid: userRecord.uid,
      username: userRecord.username,
      email: userRecord.email,
      phone: userRecord.phone || '',
      passwordVerifier: userRecord.passwordVerifier || null,
      token,
      storeSnapshot,
      driveConnected: Boolean(driveSession),
      driveAccount: driveSession?.account || savedDriveAccount || null,
      driveExpiresAt: driveSession?.expiresAt || null,
      driveNeedsReconnect: !driveSession && Boolean(savedDriveAccount),
    });
  });

  app.post('/api/auth/reset-password', (req: Request, res: Response) => {
    const clientIp = req.ip || 'local';
    if (!checkRateLimit(`reset:${clientIp}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'Too many password reset attempts. Please wait a few minutes.',
      });
      return;
    }

    const rawUsername = req.body?.username;
    const rawRecoveryEmail = req.body?.recoveryEmail;
    const rawNewPassword = req.body?.newPassword;

    if (
      typeof rawUsername !== 'string' ||
      typeof rawRecoveryEmail !== 'string' ||
      typeof rawNewPassword !== 'string'
    ) {
      res.status(400).json({
        ok: false,
        error: 'Please enter your username, recovery email, and a new password.',
      });
      return;
    }

    const usernameLower = normalizeLoginIdentifier(rawUsername);
    const emailLower = rawRecoveryEmail.trim().toLowerCase();
    if (!usernameLower || !emailLower) {
      res.status(400).json({
        ok: false,
        error: 'Please enter both your registered username and recovery email.',
      });
      return;
    }
    if (rawNewPassword.length < 6 || rawNewPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'New password must be between 6 and 128 characters.',
      });
      return;
    }

    const registry = readUsersRegistry();
    const idx = registry.users.findIndex(
      (u) => u.usernameLower === usernameLower && u.emailLower && u.emailLower === emailLower
    );

    if (idx < 0) {
      res.status(400).json({
        ok: false,
        error: 'Username and recovery email did not match any registered account on this server.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const passwordHash = hashPasswordScrypt(rawNewPassword);
    const passwordVerifier = createPortablePasswordVerifier(rawNewPassword);

    registry.users[idx] = {
      ...registry.users[idx],
      passwordHash,
      passwordVerifier,
      updatedAt: nowIso,
    };
    writeUsersRegistry(registry);

    const updated = registry.users[idx];

    const token = signPosSessionToken({
      uid: updated.uid,
      email: updated.email,
      username: updated.username,
    });
    setPosSessionCookie(req, res, token);

    const storeSnapshot = readUserStoreSnapshotFromDisk(updated.uid);

    res.json({
      ok: true,
      uid: updated.uid,
      username: updated.username,
      email: updated.email,
      passwordVerifier,
      token,
      storeSnapshot,
    });
  });

  // ==================== STORE STATE PERSISTENCE ROUTES ====================
  app.get('/api/store/events', (req: Request, res: Response) => {
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : null;
    const headerToken = getHeaderPosSessionToken(req);
    const bearerToken = getBearerToken(req);
    const cookieToken = getPosSessionCookie(req);

    let resolvedUser: { uid: string; email: string; username: string } | null = null;
    for (const candidate of [queryToken, headerToken, bearerToken, cookieToken]) {
      if (!candidate) continue;
      resolvedUser = verifyPosSessionToken(candidate);
      if (resolvedUser) break;
    }

    if (!resolvedUser || !resolveUserStorePath(resolvedUser.uid)) {
      res.status(401).json({ ok: false, error: 'Authentication required for live sync stream.' });
      return;
    }

    const clientId =
      typeof req.query.clientId === 'string' && req.query.clientId.trim()
        ? req.query.clientId.trim().slice(0, 80)
        : null;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sseClient: StoreSseClient = { res, clientId };
    registerSseClientInRoom(resolvedUser.uid, sseClient);

    const snapshot = readUserStoreSnapshotFromDisk(resolvedUser.uid);
    const connectedPayload = JSON.stringify({
      type: 'auth:ok',
      uid: resolvedUser.uid,
      revision: snapshot?.revision ?? 0,
      savedAt: snapshot?.savedAt ?? null,
      updatedByClientId: snapshot?.updatedByClientId ?? null,
    });
    res.write(`retry: 1500\nevent: store\ndata: ${connectedPayload}\n\n`);
    if (typeof (res as unknown as { flush?: () => void }).flush === 'function') {
      (res as unknown as { flush: () => void }).flush();
    }

    const keepaliveTimer = setInterval(() => {
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepaliveTimer);
        unregisterSseClient(resolvedUser!.uid, sseClient);
      }
    }, 15000);
    keepaliveTimer.unref();

    req.on('close', () => {
      clearInterval(keepaliveTimer);
      unregisterSseClient(resolvedUser!.uid, sseClient);
    });
  });

  app.get('/api/store/version', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    if (!uid || !resolveUserStorePath(uid)) {
      res.status(400).json({ ok: false, error: 'Invalid account identifier.' });
      return;
    }
    const snapshot = readUserStoreSnapshotFromDisk(uid);
    if (!snapshot) {
      res.json({ ok: true, exists: false, revision: 0, savedAt: null, updatedByClientId: null });
      return;
    }
    res.json({
      ok: true,
      exists: true,
      revision: snapshot.revision,
      savedAt: snapshot.savedAt,
      updatedByClientId: snapshot.updatedByClientId,
    });
  });

  app.get('/api/store/state', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    if (!uid || !resolveUserStorePath(uid)) {
      res.status(400).json({ ok: false, error: 'Invalid account identifier.' });
      return;
    }
    const snapshot = readUserStoreSnapshotFromDisk(uid);
    if (!snapshot) {
      res.json({ ok: true, exists: false, revision: 0 });
      return;
    }
    res.json({
      ok: true,
      exists: true,
      posData: snapshot.posData,
      storeConfigured: snapshot.storeConfigured,
      savedAt: snapshot.savedAt,
      revision: snapshot.revision,
      updatedByClientId: snapshot.updatedByClientId,
    });
  });

  app.post('/api/store/state', requirePosAuth, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    const storePath = uid ? resolveUserStorePath(uid) : null;
    if (!uid || !storePath) {
      res.status(400).json({ ok: false, error: 'Invalid account identifier.' });
      return;
    }
    const rawPosData = req.body?.posData;
    if (!rawPosData || typeof rawPosData !== 'object' || Array.isArray(rawPosData)) {
      res.status(400).json({ ok: false, error: 'Invalid store state payload.' });
      return;
    }

    const clientId =
      typeof req.body?.clientId === 'string' && req.body.clientId.trim()
        ? req.body.clientId.trim().slice(0, 80)
        : null;
    const rawBaseRev = req.body?.baseRevision;
    const baseRevision =
      typeof rawBaseRev === 'number' && Number.isFinite(rawBaseRev) && rawBaseRev >= 0
        ? Math.floor(rawBaseRev)
        : null;
    const forceReset = Boolean(req.body?.forceReset);

    try {
      const outcome = await enqueueStoreWrite(uid, async () => {
        if (!fs.existsSync(STORES_DIR)) fs.mkdirSync(STORES_DIR, { recursive: true });
        const existing = readUserStoreSnapshotFromDisk(uid);
        const { normalizePosState, reconcileServerStateSave } = await loadServerSyncModules();
        const normalizedIncoming = normalizePosState(rawPosData);
        const normalizedExisting = existing ? normalizePosState(existing.posData) : null;

        const reconciled = reconcileServerStateSave({
          currentOnServer: normalizedExisting,
          currentStoreConfigured: existing?.storeConfigured ?? false,
          currentRevision: existing?.revision ?? 0,
          incoming: normalizedIncoming,
          incomingStoreConfigured: Boolean(req.body?.storeConfigured),
          baseRevision,
          pendingDeletes: req.body?.pendingDeletes,
          dirtyIds: req.body?.dirtyIds,
          forceReset,
        });

        if (reconciled.blockedEmptyOverwrite) {
          return {
            blockedEmptyOverwrite: true,
            merged: true,
            revision: reconciled.nextRevision,
            savedAt: existing?.savedAt || new Date().toISOString(),
            posData: reconciled.posData,
            storeConfigured: reconciled.storeConfigured,
          };
        }

        const savedAt = new Date().toISOString();
        const payload = {
          uid,
          storeConfigured: reconciled.storeConfigured,
          posData: reconciled.posData,
          savedAt,
          revision: reconciled.nextRevision,
          updatedByClientId: clientId,
        };
        const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
        await fs.promises.rename(tmpPath, storePath);

        return {
          blockedEmptyOverwrite: false,
          merged: reconciled.merged,
          revision: reconciled.nextRevision,
          savedAt,
          posData: reconciled.posData,
          storeConfigured: reconciled.storeConfigured,
        };
      });

      if (!outcome.blockedEmptyOverwrite) {
        broadcastStoreEventToUid(
          uid,
          {
            type: 'store:updated',
            revision: outcome.revision,
            savedAt: outcome.savedAt,
            updatedByClientId: clientId,
            storeConfigured: outcome.storeConfigured,
            posData: outcome.posData,
          },
          clientId
        );
      }

      res.json({
        ok: true,
        savedAt: outcome.savedAt,
        revision: outcome.revision,
        merged: outcome.merged,
        blockedEmptyOverwrite: outcome.blockedEmptyOverwrite,
        ...(outcome.merged || outcome.blockedEmptyOverwrite
          ? { posData: outcome.posData, storeConfigured: outcome.storeConfigured }
          : {}),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not save store snapshot.' });
    }
  });

  app.delete('/api/store/state', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const uid = req.posUser?.uid;
    const storePath = uid ? resolveUserStorePath(uid) : null;
    if (!uid || !storePath) {
      res.status(400).json({ ok: false, error: 'Invalid account identifier.' });
      return;
    }
    const clientId =
      typeof req.headers['x-pos-client-id'] === 'string' && req.headers['x-pos-client-id'].trim()
        ? req.headers['x-pos-client-id'].trim().slice(0, 80)
        : null;
    try {
      if (fs.existsSync(storePath)) {
        fs.unlinkSync(storePath);
      }
      broadcastStoreEventToUid(
        uid,
        {
          type: 'store:cleared',
          revision: 0,
          savedAt: new Date().toISOString(),
          updatedByClientId: clientId,
        },
        clientId
      );
      res.json({ ok: true, revision: 0 });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not clear store snapshot.' });
    }
  });

  // ==================== PDF ROUTES ====================
  app.post('/api/pdf/save', requirePosAuth, (req: AuthenticatedRequest, res: Response) => {
    cleanupExpiredPdfs();
    const rawBase64 = String(req.body?.pdfBase64 || '');
    if (!rawBase64) {
      res.status(400).json({ ok: false, error: 'Missing PDF data.' });
      return;
    }
    const cleanedName = String(req.body?.filename || `Store_Receipt_${Date.now()}`)
      .replace(/[^A-Za-z0-9_-]/g, '_')
      .replace(/^_+/, '')
      .slice(0, 118);
    const safeBase = cleanedName || `Store_Receipt_${Date.now()}`;
    const filename = `${safeBase}.pdf`;

    const resolved = path.resolve(PDF_DIR, filename);
    if (!resolved.startsWith(PDF_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid filename.' });
      return;
    }

    const base64Part = rawBase64.includes(',') ? rawBase64.split(',', 2)[1] : rawBase64;
    const buffer = Buffer.from(base64Part, 'base64');
    if (buffer.length < 100 || !buffer.subarray(0, 5).toString('ascii').startsWith('%PDF-')) {
      res.status(400).json({ ok: false, error: 'Invalid PDF payload.' });
      return;
    }

    try {
      fs.writeFileSync(resolved, buffer);
    } catch {
      res.status(500).json({ ok: false, error: 'Could not save PDF file on server.' });
      return;
    }
    const dt = signPdfDownloadToken(filename);
    res.json({
      ok: true,
      filename,
      downloadUrl: `/api/pdf/get/${encodeURIComponent(filename)}?dt=${encodeURIComponent(dt)}`,
      viewUrl: `/api/pdf/get/${encodeURIComponent(filename)}?inline=1&dt=${encodeURIComponent(dt)}`,
    });
  });

  app.get('/api/pdf/get/:file', (req: Request, res: Response) => {
    const rawFile = path.basename(String(req.params.file || ''));
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.pdf$/.test(rawFile)) {
      res.status(400).send('Invalid PDF filename.');
      return;
    }
    const dt = String(req.query.dt || '');
    const bearer = getBearerToken(req);
    const cookie = getPosSessionCookie(req);
    const authedByDownloadToken = Boolean(dt && verifyPdfDownloadToken(dt, rawFile));
    const authedBySession = authedByDownloadToken
      ? false
      : Boolean(
          (bearer && verifyPosSessionToken(bearer)) || (cookie && verifyPosSessionToken(cookie))
        );
    if (!authedByDownloadToken && !authedBySession) {
      res.status(401).send('Unauthorized PDF access.');
      return;
    }

    const resolved = path.resolve(PDF_DIR, rawFile);
    if (!resolved.startsWith(PDF_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).send('PDF file expired or not found.');
      return;
    }

    const inline = req.query.inline === '1';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${rawFile}"`
    );
    res.sendFile(resolved);
  });

  // Unmatched /api/* routes should return clean JSON 404 instead of SPA index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  // Global Express JSON error handler (handles malformed JSON & oversized bodies cleanly without stack trace HTML)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { status?: number; statusCode?: number; type?: string };
    const status = Number(errObj?.status || errObj?.statusCode) || 500;
    if (errObj?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({ ok: false, error: 'Request payload is too large.' });
      return;
    }
    if (status === 400 && errObj?.type === 'entity.parse.failed') {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 500).json({
      ok: false,
      error: status >= 500 ? 'Internal server error.' : 'Invalid request.',
    });
  });

  const httpServer = http.createServer(app);

  // ==================== REAL-TIME WEBSOCKET SYNC HUB (/api/store/ws) ====================
  const storeWss = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024 * 1024,
  });

  storeWss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const cookieToken = extractPosSessionCookieFromHeader(req.headers.cookie);
    const cookieSession = cookieToken ? verifyPosSessionToken(cookieToken) : null;

    const meta: StoreWsClientMeta = {
      uid: cookieSession?.uid || null,
      clientId: null,
      isAlive: true,
      authTimer: null,
    };
    wsClientMeta.set(ws, meta);

    if (cookieSession?.uid) {
      registerWsClientInRoom(ws, cookieSession.uid, null);
    } else {
      meta.authTimer = setTimeout(() => {
        if (!meta.uid && ws.readyState === WebSocket.OPEN) {
          ws.close(4001, 'Authentication timeout');
        }
      }, 5000);
    }

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (rawData) => {
      meta.isAlive = true;
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';
      if (type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong', time: Date.now() }));
        }
        return;
      }

      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token.trim() : '';
        const clientId =
          typeof msg.clientId === 'string' && msg.clientId.trim()
            ? msg.clientId.trim().slice(0, 80)
            : null;
        const verified = token ? verifyPosSessionToken(token) : null;
        const resolvedUid = verified?.uid || meta.uid;

        if (!resolvedUid) {
          ws.close(4001, 'Unauthorized');
          return;
        }
        if (meta.authTimer) {
          clearTimeout(meta.authTimer);
          meta.authTimer = null;
        }
        registerWsClientInRoom(ws, resolvedUid, clientId);
        const snapshot = readUserStoreSnapshotFromDisk(resolvedUid);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'auth:ok',
              uid: resolvedUid,
              revision: snapshot?.revision ?? 0,
              savedAt: snapshot?.savedAt ?? null,
              updatedByClientId: snapshot?.updatedByClientId ?? null,
            })
          );
        }
      }
    });

    ws.on('close', () => {
      unregisterWsClient(ws);
    });

    ws.on('error', () => {
      unregisterWsClient(ws);
    });
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const client of storeWss.clients) {
      const meta = wsClientMeta.get(client);
      if (!meta) continue;
      if (!meta.isAlive) {
        unregisterWsClient(client);
        try {
          client.terminate();
        } catch {
          // Ignore terminate errors
        }
        continue;
      }
      meta.isAlive = false;
      try {
        client.ping();
      } catch {
        // Ignore ping errors
      }
    }
  }, 25000);
  wsHeartbeatTimer.unref();
  httpServer.on('close', () => {
    clearInterval(wsHeartbeatTimer);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== '/api/store/ws') {
      return;
    }
    void isTrustedUpgradeOrigin(req)
      .then((trusted) => {
        if (!trusted) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        storeWss.handleUpgrade(req, socket, head, (ws) => {
          storeWss.emit('connection', ws, req);
        });
      })
      .catch(() => {
        socket.destroy();
      });
  });

  // ==================== VITE / STATIC SERVING ====================
  const distDir = path.resolve(ROOT_DIR, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const mountProductionStatic = () => {
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (
              filePath.endsWith('sw.js') ||
              filePath.endsWith('registerSW.js') ||
              filePath.endsWith('index.html')
            ) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            } else if (filePath.endsWith('.webmanifest')) {
              res.setHeader('Content-Type', 'application/manifest+json');
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
    }
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|wasm|png|svg|ico|webp|jpg|jpeg|woff2?)$/i.test(req.path)
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.status(404).type('text/plain').send('Asset not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      if (fs.existsSync(distIndexPath)) {
        res.sendFile(distIndexPath);
      } else {
        res.send('<html><body style="font-family:sans-serif;text-align:center;padding:50px;"><h2>Medi Solution POS</h2><p>Application is starting or building static assets...</p></body></html>');
      }
    });
  };

  const isExplicitDev =
    process.env.npm_lifecycle_event === 'dev' ||
    process.env.NODE_ENV === 'development' ||
    process.execArgv.some((arg) => arg.includes('tsx'));

  const preferProductionStatic =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    !isExplicitDev;

  const listenHttpServer = () =>
    new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`Medi Solution POS server listening on http://0.0.0.0:${PORT}`);
        resolve();
      });
    });

  if (preferProductionStatic) {
    mountProductionStatic();
    await listenHttpServer();
  } else {
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('export default function registerDevSW() {}\n');
    });

    app.get('/registerSW.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('// Dev mode: offline SW registration disabled\n');
    });

    const devCleanupSwHandler = (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      await self.clients.claim();
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await self.registration.unregister();
      clients.forEach((client) => client.navigate(client.url));
    } catch {}
  })());
});\n`
      );
    };
    app.get('/sw.js', devCleanupSwHandler);
    app.get('/dev-sw.js', devCleanupSwHandler);

    type ViteServerInstance = Awaited<ReturnType<typeof import('vite')['createServer']>>;
    let viteInstance: ViteServerInstance | null = null;
    let fallbackToStatic = false;

    const viteInitPromise = (async () => {
      try {
        const { createServer: createViteServer } = await import('vite');
        viteInstance = await createViteServer({
          clearScreen: false,
          server: {
            middlewareMode: true,
            allowedHosts: true,
            hmr: false,
            ws: false,
            watch: null,
          },
          appType: 'spa',
        });
      } catch (viteErr) {
        fallbackToStatic = true;
        console.warn('Vite dev middleware unavailable; falling back to static dist/ build.', viteErr);
        mountProductionStatic();
      }
    })();

    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      await viteInitPromise;
      if (viteInstance) {
        try {
          const result = await viteInstance.transformRequest('/@vite/client');
          if (result?.code) {
            const safeCode = result.code
              .replace(
                'ws.send(JSON.stringify(data));',
                'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));'
              )
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in preview */'
              )
              .replace(
                'reject(/* @__PURE__ */ new Error("WebSocket closed without opened."));',
                'resolve();'
              )
              .replace(
                'reject(new Error("WebSocket closed without opened."));',
                'resolve();'
              );
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.send(safeCode);
            return;
          }
        } catch {
          // Fallback to Vite default middleware
        }
      }
      next();
    });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      await viteInitPromise;
      if (viteInstance && !fallbackToStatic) {
        viteInstance.middlewares(req, res, next);
        return;
      }
      next();
    });

    await listenHttpServer();
    setImmediate(() => {
      void loadServerSyncModules().catch(() => undefined);
    });
    await viteInitPromise;
  }
}

startServer().catch((err) => {
  console.error('Failed to start POS server:', err);
  process.exit(1);
});
