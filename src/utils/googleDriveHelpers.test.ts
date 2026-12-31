import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveAutoBackupFilename,
  buildDriveBackupFilename,
  buildDriveBackupFolderName,
  buildDriveQueryAllJsonBackups,
  buildDriveQueryForBackups,
  buildDriveQueryForFolder,
  buildDriveQueryForNamedFile,
  buildMultipartDriveBody,
  escapeDriveQueryValue,
  formatDriveAutoSaveStatusLabel,
  formatDriveFileSize,
  getDriveLastSyncStorageKey,
  getDrivePendingBackupStorageKey,
  isAutoSavePermanentlyLocked,
  isDriveSessionActive,
  isTransientDriveError,
  isValidDriveFileId,
  isValidGoogleOAuthClientId,
  parseDriveErrorMessage,
  parseGoogleSignInError,
  resolveDriveAutoBackupRetryDelayMs,
  resolveDriveAutoSaveState,
  resolveGoogleDriveClientId,
  resolveGoogleDriveConnectionUiState,
  resolveGoogleDrivePosUid,
  sanitizeDriveFilenamePart,
  sanitizeGoogleDriveAccountProfile,
  shouldAutoRefreshDriveOnBoot,
  shouldFlushDriveOnReconnect,
} from './googleDriveHelpers';

test('resolveGoogleDriveClientId rejects GOCSPX client secrets and malformed env values', () => {
  const validFallback = '977569910298-5j2n3s7pido47ejulfrt8qfca6sdoau1.apps.googleusercontent.com';
  const validOverride = '123456789012-abc123xyz.apps.googleusercontent.com';
  assert.equal(isValidGoogleOAuthClientId('GOCSPX-fake-secret-value'), false);
  assert.equal(isValidGoogleOAuthClientId(''), false);
  assert.equal(isValidGoogleOAuthClientId(validFallback), true);
  assert.equal(resolveGoogleDriveClientId('GOCSPX-fake-secret-value', validFallback), validFallback);
  assert.equal(resolveGoogleDriveClientId(validOverride, validFallback), validOverride);
});

test('sanitizeDriveFilenamePart, buildDriveBackupFilename, folder, and auto-backup use business name without MediSolution prefix', () => {
  assert.equal(sanitizeDriveFilenamePart('Al-Madina Pharmacy & Lab!'), 'Al-Madina_Pharmacy_Lab');
  assert.equal(sanitizeDriveFilenamePart('   '), 'Store');
  assert.equal(buildDriveBackupFolderName('Urdu Bazar Books'), 'Urdu Bazar Books Backups');
  assert.equal(buildDriveBackupFolderName('   '), 'Store Backups');
  assert.equal(
    buildDriveAutoBackupFilename('Urdu Bazar Books', 'book_shop'),
    'Urdu_Bazar_Books_book_shop_AutoBackup.json'
  );
  assert.equal(
    buildDriveAutoBackupFilename('City Care Medical', 'pharmacy'),
    'City_Care_Medical_pharmacy_AutoBackup.json'
  );
  assert.ok(!buildDriveAutoBackupFilename('City Care Medical', 'pharmacy').includes('MediSolution'));
  const d = new Date(2026, 4, 9, 8, 5);
  assert.equal(
    buildDriveBackupFilename('City Care Medical', d),
    'City_Care_Medical_2026-05-09_0805.json'
  );
  assert.equal(
    buildDriveBackupFilename('Urdu Bazar Books', d, 'book_shop'),
    'Urdu_Bazar_Books_book_shop_2026-05-09_0805.json'
  );
});

test('Drive query builders escape quotes and include folder/search filters', () => {
  assert.equal(escapeDriveQueryValue("O'Connor's \\ Store"), "O\\'Connor\\'s \\\\ Store");
  assert.match(buildDriveQueryForFolder("Medi's Backups"), /name = 'Medi\\'s Backups'/);
  const q = buildDriveQueryForBackups('folder_123', "May'26");
  assert.ok(q.includes("'folder_123' in parents"));
  assert.ok(q.includes("name contains 'May\\'26'"));
  const namedQ = buildDriveQueryForNamedFile('folder_123', 'Urdu_Bazar_Books_book_shop_AutoBackup.json');
  assert.ok(namedQ.includes("'folder_123' in parents"));
  assert.ok(namedQ.includes("name = 'Urdu_Bazar_Books_book_shop_AutoBackup.json'"));
  const allQ = buildDriveQueryAllJsonBackups('CityCare', 'Urdu Bazar Books');
  assert.ok(allQ.includes("name contains 'Urdu_Bazar_Books'"));
  assert.ok(allQ.includes("name contains 'CityCare'"));
});

test('buildMultipartDriveBody formats metadata and JSON content with CRLF boundaries', () => {
  const { contentType, body } = buildMultipartDriveBody(
    { name: 'backup.json', parents: ['folder_1'] },
    '{"ok":true}',
    'test_boundary'
  );
  assert.equal(contentType, 'multipart/related; boundary=test_boundary');
  assert.ok(body.startsWith('--test_boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'));
  assert.ok(body.includes('{"name":"backup.json","parents":["folder_1"]}'));
  assert.ok(body.includes('\r\n{"ok":true}\r\n--test_boundary--'));
});

test('formatDriveFileSize formats bytes, KB, MB, and empty values cleanly', () => {
  assert.equal(formatDriveFileSize(undefined), '—');
  assert.equal(formatDriveFileSize(512), '512 B');
  assert.equal(formatDriveFileSize('2048'), '2.0 KB');
  assert.equal(formatDriveFileSize(1572864), '1.50 MB');
});

test('parseDriveErrorMessage maps 401, 403 insufficientPermissions/accessNotConfigured, 404, and JSON API errors', () => {
  assert.match(parseDriveErrorMessage(401, ''), /session expired/i);
  assert.match(
    parseDriveErrorMessage(
      403,
      JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }], message: 'Insufficient Permission' } })
    ),
    /file permission was not granted/i
  );
  assert.match(
    parseDriveErrorMessage(
      403,
      JSON.stringify({ error: { errors: [{ reason: 'accessNotConfigured' }], message: 'Drive API is disabled' } })
    ),
    /Drive API is not enabled/i
  );
  assert.match(parseDriveErrorMessage(404, ''), /could not be found/i);
  assert.equal(
    parseDriveErrorMessage(500, JSON.stringify({ error: { message: 'Backend rate limit' } })),
    'Backend rate limit'
  );
  assert.equal(parseDriveErrorMessage(502, 'Bad Gateway'), 'Google Drive request failed (HTTP 502).');
});

test('parseGoogleSignInError maps GIS popup, origin, network, and access_denied errors to actionable text', () => {
  assert.match(parseGoogleSignInError({ code: 'popup_failed_to_open' }), /allow popups/i);
  assert.match(parseGoogleSignInError({ code: 'popup_closed' }), /popup was closed/i);
  assert.match(
    parseGoogleSignInError({ code: 'origin_mismatch' }, 'example.run.app'),
    /example\.run\.app.*Authorized JavaScript origins/i
  );
  assert.match(parseGoogleSignInError({ code: 'auth/network-request-failed' }), /Network error/i);
  assert.match(parseGoogleSignInError({ code: 'access_denied' }), /Test Users/i);
});

test('sanitizeGoogleDriveAccountProfile strips unexpected fields and rejects empty profiles', () => {
  assert.equal(sanitizeGoogleDriveAccountProfile(null), null);
  assert.equal(sanitizeGoogleDriveAccountProfile({}), null);
  const sanitized = sanitizeGoogleDriveAccountProfile({
    uid: '104928374',
    email: 'deutschakademie001@gmail.com',
    displayName: 'Danish Ishaque',
    photoURL: 'https://example.com/p.png',
    accessToken: 'secret-should-not-survive',
  });
  assert.deepEqual(sanitized, {
    uid: '104928374',
    email: 'deutschakademie001@gmail.com',
    displayName: 'Danish Ishaque',
    photoURL: 'https://example.com/p.png',
  });
  assert.equal('accessToken' in (sanitized as object), false);
});

test('resolveGoogleDrivePosUid produces deterministic safe gdrive_ identifiers', () => {
  assert.equal(
    resolveGoogleDrivePosUid({ uid: '104928374', email: 'deutschakademie001@gmail.com' }),
    'gdrive_104928374'
  );
  assert.equal(
    resolveGoogleDrivePosUid({ uid: '', email: 'user.name+pos@gmail.com' }),
    'gdrive_user_name_pos_gmail_com'
  );
});

test('resolveGoogleDriveConnectionUiState preserves saved Google Drive session across refresh', () => {
  const acct = {
    uid: '104928374',
    email: 'deutschakademie001@gmail.com',
    displayName: 'Danish Ishaque',
    photoURL: '',
  };
  assert.equal(
    resolveGoogleDriveConnectionUiState({
      liveAccount: acct,
      rememberedAccount: acct,
      hasLiveToken: true,
    }),
    'connected'
  );
  assert.equal(
    resolveGoogleDriveConnectionUiState({
      liveAccount: null,
      rememberedAccount: acct,
      hasLiveToken: false,
      isRefreshing: true,
    }),
    'refreshing'
  );
  assert.equal(
    resolveGoogleDriveConnectionUiState({
      liveAccount: null,
      rememberedAccount: acct,
      hasLiveToken: false,
      isRefreshing: false,
    }),
    'session_saved'
  );
  assert.equal(
    resolveGoogleDriveConnectionUiState({
      liveAccount: null,
      rememberedAccount: null,
      hasLiveToken: false,
    }),
    'disconnected'
  );
});

test('shouldAutoRefreshDriveOnBoot triggers only when authenticated, online, without live token, and Drive-linked', () => {
  const acct = {
    uid: '104928374',
    email: 'deutschakademie001@gmail.com',
    displayName: 'Danish Ishaque',
    photoURL: '',
  };
  assert.equal(
    shouldAutoRefreshDriveOnBoot({
      isAuthenticated: true,
      activeUid: 'gdrive_104928374',
      rememberedDriveAccount: acct,
      hasLiveToken: false,
      isOnline: true,
    }),
    true
  );
  assert.equal(
    shouldAutoRefreshDriveOnBoot({
      isAuthenticated: true,
      activeUid: 'store_abc',
      rememberedDriveAccount: acct,
      hasLiveToken: false,
      isOnline: true,
    }),
    true
  );
  assert.equal(
    shouldAutoRefreshDriveOnBoot({
      isAuthenticated: true,
      activeUid: 'gdrive_104928374',
      rememberedDriveAccount: acct,
      hasLiveToken: true,
      isOnline: true,
    }),
    false
  );
  assert.equal(
    shouldAutoRefreshDriveOnBoot({
      isAuthenticated: false,
      activeUid: 'gdrive_104928374',
      rememberedDriveAccount: acct,
      hasLiveToken: false,
      isOnline: true,
    }),
    false
  );
  assert.equal(
    shouldAutoRefreshDriveOnBoot({
      isAuthenticated: true,
      activeUid: 'store_abc',
      rememberedDriveAccount: null,
      hasLiveToken: false,
      isOnline: true,
    }),
    false
  );
});

test('isDriveSessionActive enforces 15-second expiry safety buffer and rejects invalid timestamps', () => {
  const now = 1_700_000_000_000;
  assert.equal(isDriveSessionActive(null, now), false);
  assert.equal(isDriveSessionActive(0, now), false);
  assert.equal(isDriveSessionActive(now + 10_000, now), false);
  assert.equal(isDriveSessionActive(now + 15_000, now), false);
  assert.equal(isDriveSessionActive(now + 60_000, now), true);
});

test('isValidDriveFileId allows standard Google Drive IDs and blocks traversal/query injection', () => {
  assert.equal(isValidDriveFileId('1AbC_dEf-0123456789'), true);
  assert.equal(isValidDriveFileId('abc'), false);
  assert.equal(isValidDriveFileId('../secret'), false);
  assert.equal(isValidDriveFileId('file?alt=media&foo=bar'), false);
  assert.equal(isValidDriveFileId('file/subpath'), false);
});

test('auto-save permanent lock and per-user storage keys are deterministic', () => {
  assert.equal(isAutoSavePermanentlyLocked(), true);
  assert.equal(getDriveLastSyncStorageKey('gdrive_123'), 'medi_solution_drive_last_sync_gdrive_123');
  assert.equal(getDriveLastSyncStorageKey(''), 'medi_solution_drive_last_sync_default');
  assert.equal(getDrivePendingBackupStorageKey('store_abc'), 'medi_solution_drive_pending_store_abc');
});

test('resolveDriveAutoBackupRetryDelayMs applies bounded exponential backoff', () => {
  assert.equal(resolveDriveAutoBackupRetryDelayMs(-2), 3_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(0), 3_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(1), 6_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(2), 12_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(3), 24_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(4), 48_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(5), 60_000);
  assert.equal(resolveDriveAutoBackupRetryDelayMs(10), 60_000);
});

test('isTransientDriveError separates retryable network/5xx/429 errors from auth/permission failures', () => {
  assert.equal(isTransientDriveError(0), true);
  assert.equal(isTransientDriveError(429), true);
  assert.equal(isTransientDriveError(502), true);
  assert.equal(isTransientDriveError(503), true);
  assert.equal(isTransientDriveError(401), false);
  assert.equal(isTransientDriveError(403), false);
  assert.equal(isTransientDriveError(new Error('Failed to fetch')), true);
  assert.equal(isTransientDriveError(new Error('Google Drive rate limit exceeded')), true);
  assert.equal(isTransientDriveError(new Error('Rate exceeded.')), true);
  assert.equal(isTransientDriveError(new Error('Too many requests')), true);
  assert.equal(isTransientDriveError(new Error('Google Drive session expired. Reconnect.')), false);
  assert.equal(isTransientDriveError(new Error('Google Drive file permission was not granted.')), false);
});

test('shouldFlushDriveOnReconnect triggers when online, authenticated, Drive-linked, and pending', () => {
  assert.equal(
    shouldFlushDriveOnReconnect({
      isOnline: true,
      isAuthenticated: true,
      hasDriveLinked: true,
      hasPendingLocalChanges: false,
      hasPendingDriveBackup: true,
    }),
    true
  );
  assert.equal(
    shouldFlushDriveOnReconnect({
      isOnline: true,
      isAuthenticated: true,
      hasDriveLinked: true,
      hasPendingLocalChanges: true,
      hasPendingDriveBackup: false,
    }),
    true
  );
  assert.equal(
    shouldFlushDriveOnReconnect({
      isOnline: true,
      isAuthenticated: true,
      hasDriveLinked: true,
      hasPendingLocalChanges: false,
      hasPendingDriveBackup: false,
    }),
    false
  );
  assert.equal(
    shouldFlushDriveOnReconnect({
      isOnline: false,
      isAuthenticated: true,
      hasDriveLinked: true,
      hasPendingLocalChanges: true,
      hasPendingDriveBackup: true,
    }),
    false
  );
});

test('resolveDriveAutoSaveState and formatDriveAutoSaveStatusLabel report clear locked states', () => {
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: false,
      hasLiveSession: false,
      isOnline: true,
      isSyncing: false,
      hasPendingBackup: false,
      needsReconnect: false,
    }),
    'not_connected'
  );
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: true,
      hasLiveSession: true,
      isOnline: true,
      isSyncing: true,
      hasPendingBackup: true,
      needsReconnect: false,
    }),
    'syncing'
  );
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: true,
      hasLiveSession: true,
      isOnline: false,
      isSyncing: false,
      hasPendingBackup: true,
      needsReconnect: false,
    }),
    'offline'
  );
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: true,
      hasLiveSession: false,
      isOnline: true,
      isSyncing: false,
      hasPendingBackup: true,
      needsReconnect: true,
    }),
    'reconnect_needed'
  );
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: true,
      hasLiveSession: true,
      isOnline: true,
      isSyncing: false,
      hasPendingBackup: true,
      needsReconnect: false,
    }),
    'queued'
  );
  assert.equal(
    resolveDriveAutoSaveState({
      hasDriveLinked: true,
      hasLiveSession: true,
      isOnline: true,
      isSyncing: false,
      hasPendingBackup: false,
      needsReconnect: false,
    }),
    'saved'
  );
  assert.match(formatDriveAutoSaveStatusLabel('saved'), /Locked ON/i);
  assert.match(formatDriveAutoSaveStatusLabel('reconnect_needed'), /Reconnect/i);
  assert.match(formatDriveAutoSaveStatusLabel('offline'), /Offline/i);
});
