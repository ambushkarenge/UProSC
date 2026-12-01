import { isTombstoneNewer } from '../src/sync/merge';
import type { SyncEntityEnvelope } from '../src/sync/types';
import type { CalendarEvent, CalendarEventCategory, LogicalDate } from '../src/types/domain';
import {
  inferCalendarEventCategory,
  isValidLogicalDateString,
  normalizeCalendarEventCategory,
  normalizeCalendarEventRecord,
} from '../src/utils/calendarEvents';
import { addDaysToLogicalDate } from '../src/utils/date';
import { authenticateRequest } from './auth';
import {
  type D1PreparedStatement,
  type DbGoogleCalendarConnectionRow,
  type DbGoogleCalendarEventMapRow,
  type DbGoogleOAuthStateRow,
  type DbRevisionRow,
  type DbSyncEntityRow,
  type WorkerEnv,
  errorResponse,
  jsonResponse,
  parseJsonBody,
  validateUserMatch,
} from './types';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_OAUTH_SCOPES =
  'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const INITIAL_PULL_LOOKBACK_DAYS = 60;
const MAX_PULL_PAGES = 10;

interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  encryptionKey: string;
  redirectUri: string;
}

interface GoogleEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface GoogleCalendarApiEvent {
  id?: string;
  etag?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  updated?: string;
  start?: GoogleEventDateTime;
  end?: GoogleEventDateTime;
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

interface GoogleEventsListResponse {
  items?: GoogleCalendarApiEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

function getGoogleOAuthConfig(
  request: Request,
  env: WorkerEnv,
): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const encryptionKey = env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim() ?? '';
  if (!clientId || !clientSecret || !encryptionKey) {
    return null;
  }

  const origin = new URL(request.url).origin;
  const redirectUri =
    env.GOOGLE_REDIRECT_URI?.trim() || `${origin}/api/google-calendar/callback`;

  return {
    clientId,
    clientSecret,
    encryptionKey,
    redirectUri,
  };
}

function isGoogleConfigured(env: WorkerEnv): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
      env.GOOGLE_CLIENT_SECRET?.trim() &&
      env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim(),
  );
}

function sanitizeRedirectAfter(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim().slice(0, 256);
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

function buildAppRedirectUrl(
  request: Request,
  redirectAfter: string,
  status: 'connected' | 'denied' | 'error',
): string {
  const url = new URL(sanitizeRedirectAfter(redirectAfter), new URL(request.url).origin);
  url.searchParams.set('google_calendar', status);
  return url.toString();
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function generateRandomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function computePkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return base64UrlEncode(new Uint8Array(digest));
}

async function importTokenEncryptionKey(
  secret: string,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  let rawKeyBytes: Uint8Array | null = null;
  if (/^[0-9a-f]{64}$/i.test(secret)) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      out[i] = Number.parseInt(secret.slice(i * 2, i * 2 + 2), 16);
    }
    rawKeyBytes = out;
  } else {
    try {
      const decoded = base64UrlDecode(secret);
      if (decoded.byteLength === 32) {
        rawKeyBytes = decoded;
      }
    } catch {
      rawKeyBytes = null;
    }
  }

  if (!rawKeyBytes) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(secret),
    );
    rawKeyBytes = new Uint8Array(digest);
  }

  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKeyBytes),
    { name: 'AES-GCM' },
    false,
    [usage],
  );
}

export async function encryptSecretToken(
  plaintext: string,
  encryptionSecret: string,
): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const key = await importTokenEncryptionKey(encryptionSecret, 'encrypt');
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ciphertext))}`;
}

export async function decryptSecretToken(
  tokenBlob: string,
  encryptionSecret: string,
): Promise<string> {
  const parts = tokenBlob.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted token format');
  }
  const iv = base64UrlDecode(parts[1]);
  const ciphertext = base64UrlDecode(parts[2]);
  const key = await importTokenEncryptionKey(encryptionSecret, 'decrypt');
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatOffsetString(offsetMinutes: number): string {
  if (!Number.isFinite(offsetMinutes) || offsetMinutes === 0) {
    return 'Z';
  }
  const clamped = Math.max(-720, Math.min(840, Math.trunc(offsetMinutes)));
  const sign = clamped >= 0 ? '+' : '-';
  const abs = Math.abs(clamped);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `${sign}${pad2(hours)}:${pad2(minutes)}`;
}

function formatTimeWithOffset(
  logicalDate: LogicalDate,
  hhmm: string,
  offsetMinutes: number,
  timeZone?: string,
): GoogleEventDateTime {
  const payload: GoogleEventDateTime = {
    dateTime: `${logicalDate}T${hhmm}:00${formatOffsetString(offsetMinutes)}`,
  };
  if (timeZone && timeZone.trim().length > 0 && timeZone.length <= 64) {
    payload.timeZone = timeZone.trim();
  }
  return payload;
}

export function buildGoogleEventPayload(
  event: CalendarEvent,
  options: { tzOffsetMinutes?: number; timeZone?: string } = {},
): Record<string, unknown> {
  const tzOffsetMinutes = options.tzOffsetMinutes ?? 0;
  const endDate =
    event.endDate && event.endDate >= event.startDate
      ? event.endDate
      : event.startDate;

  let start: GoogleEventDateTime;
  let end: GoogleEventDateTime;

  if (event.allDay || !event.startTime) {
    start = { date: event.startDate };
    end = { date: addDaysToLogicalDate(endDate, 1) };
  } else {
    start = formatTimeWithOffset(
      event.startDate,
      event.startTime,
      tzOffsetMinutes,
      options.timeZone,
    );
    if (event.endTime) {
      end = formatTimeWithOffset(
        endDate,
        event.endTime,
        tzOffsetMinutes,
        options.timeZone,
      );
    } else {
      const [hStr, mStr] = event.startTime.split(':');
      const totalMins = Number(hStr) * 60 + Number(mStr) + 60;
      const computedEndDate =
        totalMins >= 24 * 60 ? addDaysToLogicalDate(endDate, 1) : endDate;
      const rem = totalMins % (24 * 60);
      const computedEndTime = `${pad2(Math.floor(rem / 60))}:${pad2(rem % 60)}`;
      end = formatTimeWithOffset(
        computedEndDate,
        computedEndTime,
        tzOffsetMinutes,
        options.timeZone,
      );
    }
  }

  return {
    summary: event.title,
    description: event.notes ?? '',
    location: event.location ?? '',
    start,
    end,
    extendedProperties: {
      private: {
        uproscId: event.id,
        uproscCategory: event.category,
      },
    },
  };
}

function parseIsoWallClock(
  rawDateTime: string,
  fallbackTzOffsetMinutes = 0,
): { date: LogicalDate; time: string } | null {
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/i.exec(
      rawDateTime.trim(),
    );
  if (!match) return null;

  const [, rawDate, rawTime, suffix] = match;
  if (!isValidLogicalDateString(rawDate)) return null;

  if (suffix && suffix.toUpperCase() === 'Z' && fallbackTzOffsetMinutes !== 0) {
    const utcMs = Date.parse(rawDateTime);
    if (Number.isFinite(utcMs)) {
      const shifted = new Date(utcMs + fallbackTzOffsetMinutes * 60_000);
      const shiftedDate = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
      const shiftedTime = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
      if (isValidLogicalDateString(shiftedDate)) {
        return { date: shiftedDate, time: shiftedTime };
      }
    }
  }

  return { date: rawDate, time: rawTime };
}

export function convertGoogleEventToCalendarEvent(
  item: GoogleCalendarApiEvent,
  options: {
    entityId: string;
    nowMs: number;
    fallbackTzOffsetMinutes?: number;
  },
): CalendarEvent | null {
  if (!item.id) return null;

  const title = item.summary?.trim() || 'Untitled Event';
  const updatedMs = item.updated ? Date.parse(item.updated) : Number.NaN;
  const updatedAt = Number.isFinite(updatedMs) ? Math.floor(updatedMs) : options.nowMs;

  const privateCategory = item.extendedProperties?.private?.uproscCategory;
  const category: CalendarEventCategory =
    privateCategory === 'class' ||
    privateCategory === 'exam' ||
    privateCategory === 'meeting' ||
    privateCategory === 'other'
      ? normalizeCalendarEventCategory(privateCategory)
      : inferCalendarEventCategory(title, item.description);

  let startDate: LogicalDate | null = null;
  let endDate: LogicalDate | undefined;
  let allDay = false;
  let startTime: string | undefined;
  let endTime: string | undefined;

  if (item.start?.date && isValidLogicalDateString(item.start.date)) {
    allDay = true;
    startDate = item.start.date;
    if (item.end?.date && isValidLogicalDateString(item.end.date)) {
      const inclusiveEnd = addDaysToLogicalDate(item.end.date, -1);
      endDate = inclusiveEnd >= startDate ? inclusiveEnd : startDate;
    }
  } else if (item.start?.dateTime) {
    const startWall = parseIsoWallClock(
      item.start.dateTime,
      options.fallbackTzOffsetMinutes,
    );
    if (!startWall) return null;
    startDate = startWall.date;
    startTime = startWall.time;
    if (item.end?.dateTime) {
      const endWall = parseIsoWallClock(
        item.end.dateTime,
        options.fallbackTzOffsetMinutes,
      );
      if (endWall && endWall.date >= startDate) {
        endDate = endWall.date;
        if (endDate > startDate || endWall.time > startTime) {
          endTime = endWall.time;
        }
      }
    }
  }

  if (!startDate) return null;

  return normalizeCalendarEventRecord(
    {
      id: options.entityId,
      title,
      startDate,
      endDate,
      allDay,
      startTime,
      endTime,
      category,
      location: item.location,
      notes: item.description,
      externalSource: 'google',
      externalUid: `google:${item.id}`,
      googleEventId: item.id,
      googleEtag: item.etag,
      updatedAt,
    },
    options.nowMs,
  );
}

function parseEnvelopeRow(row: DbSyncEntityRow): SyncEntityEnvelope<CalendarEvent> {
  let parsed: CalendarEvent | null = null;
  if (row.payload_json) {
    try {
      parsed = JSON.parse(row.payload_json) as CalendarEvent;
    } catch {
      parsed = null;
    }
  }
  return {
    entityType: 'calendarEvent',
    entityId: row.entity_id,
    data: parsed,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    serverRevision: row.server_revision,
  };
}

function makeGoogleEntityId(googleId: string): string {
  const sanitized = googleId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `gcal-${sanitized}`.slice(0, 128);
}

async function refreshGoogleAccessToken(
  connection: DbGoogleCalendarConnectionRow,
  config: GoogleOAuthConfig,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<
  | { ok: true; accessToken: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const currentAccess = await decryptSecretToken(
    connection.encrypted_access_token,
    config.encryptionKey,
  );
  if (
    connection.token_expires_at &&
    connection.token_expires_at > nowMs + 60_000
  ) {
    return { ok: true, accessToken: currentAccess };
  }

  if (!connection.encrypted_refresh_token) {
    return {
      ok: false,
      status: 401,
      code: 'google_reauth_required',
      message: 'Google Calendar authorization expired. Please reconnect your Google Calendar.',
    };
  }

  const refreshToken = await decryptSecretToken(
    connection.encrypted_refresh_token,
    config.encryptionKey,
  );

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const tokenRes = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    await env.DB.prepare(
      `UPDATE google_calendar_connections
       SET last_sync_status = ?, last_sync_error = ?, updated_at = ?
       WHERE user_id = ?`,
    )
      .bind('error', 'Google authorization expired', nowMs, connection.user_id)
      .run();

    return {
      ok: false,
      status: tokenRes.status === 400 || tokenRes.status === 401 ? 401 : 502,
      code: 'google_reauth_required',
      message:
        errText.includes('invalid_grant') || tokenRes.status === 401
          ? 'Google Calendar access was revoked or expired. Please reconnect.'
          : 'Could not refresh Google Calendar authorization right now.',
    };
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    return {
      ok: false,
      status: 502,
      code: 'google_token_error',
      message: 'Google did not return an access token.',
    };
  }

  const encryptedAccess = await encryptSecretToken(
    tokenData.access_token,
    config.encryptionKey,
  );
  const encryptedRefresh = tokenData.refresh_token
    ? await encryptSecretToken(tokenData.refresh_token, config.encryptionKey)
    : connection.encrypted_refresh_token;
  const expiresAt =
    nowMs + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000;

  await env.DB.prepare(
    `UPDATE google_calendar_connections
     SET encrypted_access_token = ?, encrypted_refresh_token = ?, token_expires_at = ?, updated_at = ?
     WHERE user_id = ?`,
  )
    .bind(
      encryptedAccess,
      encryptedRefresh,
      expiresAt,
      nowMs,
      connection.user_id,
    )
    .run();

  return { ok: true, accessToken: tokenData.access_token };
}

export async function handleGoogleCalendarStatus(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    return errorResponse(401, 'unauthorized', 'Sign in required to check Google Calendar status.');
  }
  const mismatch = validateUserMatch(request, auth.id);
  if (mismatch) return mismatch;

  const configured = isGoogleConfigured(env);
  const conn = await env.DB.prepare(
    `SELECT user_id, google_email, calendar_id, last_synced_at, last_sync_status, last_sync_error
     FROM google_calendar_connections
     WHERE user_id = ?
     LIMIT 1`,
  )
    .bind(auth.id)
    .first<DbGoogleCalendarConnectionRow>();

  if (!conn) {
    return jsonResponse({
      configured,
      connected: false,
      googleEmail: null,
      calendarId: 'primary',
      lastSyncedAt: null,
      lastSyncStatus: 'idle',
      lastSyncError: null,
    });
  }

  return jsonResponse({
    configured,
    connected: true,
    googleEmail: conn.google_email ?? null,
    calendarId: conn.calendar_id || 'primary',
    lastSyncedAt: conn.last_synced_at ?? null,
    lastSyncStatus: conn.last_sync_status || 'idle',
    lastSyncError: conn.last_sync_error ?? null,
  });
}

export async function handleGoogleCalendarConnect(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    return errorResponse(401, 'unauthorized', 'Sign in to your cloud account before linking Google Calendar.');
  }
  const mismatch = validateUserMatch(request, auth.id);
  if (mismatch) return mismatch;

  const config = getGoogleOAuthConfig(request, env);
  if (!config) {
    return errorResponse(
      503,
      'google_calendar_not_configured',
      'Google Calendar connection is not configured on this server yet.',
    );
  }

  const parsed = await parseJsonBody<{ redirectAfter?: unknown }>(request);
  const redirectAfter = sanitizeRedirectAfter(parsed?.redirectAfter);

  const nowMs = Date.now();
  const expiresAt = nowMs + OAUTH_STATE_TTL_MS;
  const state = generateRandomToken(32);
  const codeVerifier = generateRandomToken(48);
  const codeChallenge = await computePkceChallengeS256(codeVerifier);

  await env.DB.batch([
    env.DB.prepare('DELETE FROM google_oauth_states WHERE expires_at <= ?').bind(nowMs),
    env.DB.prepare(
      `INSERT INTO google_oauth_states (
         state, user_id, code_verifier, redirect_after, created_at, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(state, auth.id, codeVerifier, redirectAfter, nowMs, expiresAt),
  ]);

  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set('client_id', config.clientId);
  authUrl.searchParams.set('redirect_uri', config.redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GOOGLE_OAUTH_SCOPES);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return jsonResponse({
    authUrl: authUrl.toString(),
    expiresAt,
  });
}

export async function handleGoogleCalendarCallback(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const stateParam = url.searchParams.get('state') ?? '';
  const codeParam = url.searchParams.get('code') ?? '';
  const errorParam = url.searchParams.get('error');

  if (!stateParam) {
    return Response.redirect(buildAppRedirectUrl(request, '/', 'error'), 302);
  }

  const stateRow = await env.DB.prepare(
    `SELECT state, user_id, code_verifier, redirect_after, created_at, expires_at
     FROM google_oauth_states
     WHERE state = ?
     LIMIT 1`,
  )
    .bind(stateParam)
    .first<DbGoogleOAuthStateRow>();

  // Single-use state cleanup immediately on lookup.
  await env.DB.prepare('DELETE FROM google_oauth_states WHERE state = ?')
    .bind(stateParam)
    .run();

  const redirectAfter = stateRow?.redirect_after ?? '/';
  if (errorParam) {
    return Response.redirect(
      buildAppRedirectUrl(
        request,
        redirectAfter,
        errorParam === 'access_denied' ? 'denied' : 'error',
      ),
      302,
    );
  }

  const nowMs = Date.now();
  const config = getGoogleOAuthConfig(request, env);
  const auth = await authenticateRequest(request, env);

  if (
    !config ||
    !stateRow ||
    stateRow.expires_at <= nowMs ||
    !codeParam ||
    !auth ||
    auth.id !== stateRow.user_id
  ) {
    return Response.redirect(buildAppRedirectUrl(request, redirectAfter, 'error'), 302);
  }

  const tokenBody = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code: codeParam,
    code_verifier: stateRow.code_verifier,
    redirect_uri: config.redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });

  if (!tokenRes.ok) {
    return Response.redirect(buildAppRedirectUrl(request, redirectAfter, 'error'), 302);
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenJson.access_token) {
    return Response.redirect(buildAppRedirectUrl(request, redirectAfter, 'error'), 302);
  }

  let googleEmail: string | null = null;
  try {
    const profileRes = await fetchImpl(GOOGLE_USERINFO_ENDPOINT, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (profileRes.ok) {
      const profileJson = (await profileRes.json()) as { email?: string };
      if (typeof profileJson.email === 'string' && profileJson.email.trim()) {
        googleEmail = profileJson.email.trim();
      }
    }
  } catch {
    // Email display is optional metadata; token connection still succeeds.
  }

  const existingConn = await env.DB.prepare(
    `SELECT encrypted_refresh_token, sync_token
     FROM google_calendar_connections
     WHERE user_id = ?
     LIMIT 1`,
  )
    .bind(stateRow.user_id)
    .first<Pick<DbGoogleCalendarConnectionRow, 'encrypted_refresh_token' | 'sync_token'>>();

  const encryptedAccess = await encryptSecretToken(
    tokenJson.access_token,
    config.encryptionKey,
  );
  const encryptedRefresh = tokenJson.refresh_token
    ? await encryptSecretToken(tokenJson.refresh_token, config.encryptionKey)
    : existingConn?.encrypted_refresh_token ?? null;

  const tokenExpiresAt =
    nowMs + Math.max(60, Number(tokenJson.expires_in) || 3600) * 1000;

  await env.DB.prepare(
    `INSERT INTO google_calendar_connections (
       user_id, google_email, calendar_id, encrypted_access_token, encrypted_refresh_token,
       token_expires_at, sync_token, last_synced_at, last_sync_status, last_sync_error,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       google_email = COALESCE(excluded.google_email, google_calendar_connections.google_email),
       encrypted_access_token = excluded.encrypted_access_token,
       encrypted_refresh_token = COALESCE(excluded.encrypted_refresh_token, google_calendar_connections.encrypted_refresh_token),
       token_expires_at = excluded.token_expires_at,
       last_sync_status = 'idle',
       last_sync_error = NULL,
       updated_at = excluded.updated_at`,
  )
    .bind(
      stateRow.user_id,
      googleEmail,
      'primary',
      encryptedAccess,
      encryptedRefresh,
      tokenExpiresAt,
      existingConn?.sync_token ?? null,
      null,
      'idle',
      null,
      nowMs,
      nowMs,
    )
    .run();

  return Response.redirect(
    buildAppRedirectUrl(request, redirectAfter, 'connected'),
    302,
  );
}

async function fetchGoogleEventsList(
  calendarId: string,
  accessToken: string,
  syncToken: string | null,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<{
  items: GoogleCalendarApiEvent[];
  nextSyncToken: string | null;
  resetSyncToken: boolean;
}> {
  const items: GoogleCalendarApiEvent[] = [];
  let pageToken: string | null = null;
  let nextSyncToken: string | null = syncToken;

  for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
    const url = new URL(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
    );
    url.searchParams.set('maxResults', '250');

    if (syncToken) {
      url.searchParams.set('syncToken', syncToken);
    } else {
      const lookbackMs = nowMs - INITIAL_PULL_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
      url.searchParams.set('timeMin', new Date(lookbackMs).toISOString());
    }
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 410 && syncToken) {
      return { items: [], nextSyncToken: null, resetSyncToken: true };
    }

    if (!res.ok) {
      throw new Error(`Google Calendar list failed (${res.status})`);
    }

    const data = (await res.json()) as GoogleEventsListResponse;
    if (Array.isArray(data.items)) {
      items.push(...data.items);
    }
    if (data.nextSyncToken) {
      nextSyncToken = data.nextSyncToken;
    }
    if (!data.nextPageToken) {
      break;
    }
    pageToken = data.nextPageToken;
  }

  return { items, nextSyncToken, resetSyncToken: false };
}

export async function handleGoogleCalendarSync(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    return errorResponse(401, 'unauthorized', 'Sign in required to sync Google Calendar.');
  }
  const mismatch = validateUserMatch(request, auth.id);
  if (mismatch) return mismatch;

  const config = getGoogleOAuthConfig(request, env);
  if (!config) {
    return errorResponse(
      503,
      'google_calendar_not_configured',
      'Google Calendar connection is not configured on this server yet.',
    );
  }

  const conn = await env.DB.prepare(
    `SELECT * FROM google_calendar_connections WHERE user_id = ? LIMIT 1`,
  )
    .bind(auth.id)
    .first<DbGoogleCalendarConnectionRow>();

  if (!conn) {
    return errorResponse(
      400,
      'google_calendar_not_connected',
      'Link your Google Calendar account before syncing.',
    );
  }

  const bodyParsed = await parseJsonBody<{
    tzOffsetMinutes?: unknown;
    timeZone?: unknown;
  }>(request);
  const tzOffsetMinutes =
    typeof bodyParsed?.tzOffsetMinutes === 'number' &&
    Number.isFinite(bodyParsed.tzOffsetMinutes)
      ? Math.trunc(bodyParsed.tzOffsetMinutes)
      : 0;
  const timeZone =
    typeof bodyParsed?.timeZone === 'string'
      ? bodyParsed.timeZone
      : undefined;

  const nowMs = Date.now();
  const tokenResult = await refreshGoogleAccessToken(
    conn,
    config,
    env,
    fetchImpl,
    nowMs,
  );
  if (!tokenResult.ok) {
    return errorResponse(tokenResult.status, tokenResult.code, tokenResult.message);
  }

  const accessToken = tokenResult.accessToken;
  const calendarId = conn.calendar_id || 'primary';
  const lastSyncedAt = conn.last_synced_at ?? 0;

  const [revRow, entityRowsRes, mapRowsRes] = await Promise.all([
    env.DB.prepare('SELECT user_id, revision, updated_at FROM user_revisions WHERE user_id = ?')
      .bind(auth.id)
      .first<DbRevisionRow>(),
    env.DB.prepare(
      `SELECT user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision
       FROM sync_entities
       WHERE user_id = ? AND entity_type = 'calendarEvent'`,
    )
      .bind(auth.id)
      .all<DbSyncEntityRow>(),
    env.DB.prepare(
      `SELECT user_id, entity_id, google_event_id, updated_at
       FROM google_calendar_event_map
       WHERE user_id = ?`,
    )
      .bind(auth.id)
      .all<DbGoogleCalendarEventMapRow>(),
  ]);

  const currentRevision = revRow?.revision ?? 0;
  const nextRevision = currentRevision + 1;
  const envelopeByEntityId = new Map<string, SyncEntityEnvelope<CalendarEvent>>();
  const mapByEntityId = new Map<string, string>();
  const mapByGoogleId = new Map<string, string>();

  for (const row of entityRowsRes.results) {
    envelopeByEntityId.set(row.entity_id, parseEnvelopeRow(row));
  }
  for (const mapRow of mapRowsRes.results) {
    mapByEntityId.set(mapRow.entity_id, mapRow.google_event_id);
    mapByGoogleId.set(mapRow.google_event_id, mapRow.entity_id);
  }

  const statements: D1PreparedStatement[] = [];
  let entityMutated = false;
  let pushed = 0;
  let pulled = 0;
  let deleted = 0;

  const stageUpsertEnvelope = (
    entityId: string,
    eventData: CalendarEvent | null,
    updatedAt: number,
    deletedAt: number | null,
    googleEventId?: string | null,
  ) => {
    entityMutated = true;
    const envelope: SyncEntityEnvelope<CalendarEvent> = {
      entityType: 'calendarEvent',
      entityId,
      data: deletedAt !== null && deletedAt >= updatedAt ? null : eventData,
      updatedAt,
      deletedAt,
      serverRevision: nextRevision,
    };
    envelopeByEntityId.set(entityId, envelope);

    const payloadJson = envelope.data ? JSON.stringify(envelope.data) : null;
    statements.push(
      env.DB.prepare(
        `INSERT INTO sync_entities (
           user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision
         ) VALUES (?, 'calendarEvent', ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, entity_type, entity_id) DO UPDATE SET
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_revision = excluded.server_revision`,
      ).bind(auth.id, entityId, payloadJson, updatedAt, deletedAt, nextRevision),
    );

    if (googleEventId) {
      if (envelope.data) {
        mapByEntityId.set(entityId, googleEventId);
        mapByGoogleId.set(googleEventId, entityId);
        statements.push(
          env.DB.prepare(
            `INSERT INTO google_calendar_event_map (
               user_id, entity_id, google_event_id, updated_at
             ) VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, entity_id) DO UPDATE SET
               google_event_id = excluded.google_event_id,
               updated_at = excluded.updated_at`,
          ).bind(auth.id, entityId, googleEventId, nowMs),
        );
      } else {
        mapByEntityId.delete(entityId);
        mapByGoogleId.delete(googleEventId);
        statements.push(
          env.DB.prepare(
            `DELETE FROM google_calendar_event_map WHERE user_id = ? AND entity_id = ?`,
          ).bind(auth.id, entityId),
        );
      }
    }
  };

  // Phase 1: Push local UProSC/ICS events and local deletions to Google Calendar.
  for (const [entityId, envelope] of envelopeByEntityId.entries()) {
    const isDeleted = isTombstoneNewer(envelope.updatedAt, envelope.deletedAt);
    const mappedGoogleId =
      envelope.data?.googleEventId || mapByEntityId.get(entityId) || null;

    if (isDeleted) {
      if (mappedGoogleId) {
        const delRes = await fetchImpl(
          `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(mappedGoogleId)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        if (delRes.ok || delRes.status === 404 || delRes.status === 410) {
          mapByEntityId.delete(entityId);
          mapByGoogleId.delete(mappedGoogleId);
          statements.push(
            env.DB.prepare(
              `DELETE FROM google_calendar_event_map WHERE user_id = ? AND entity_id = ?`,
            ).bind(auth.id, entityId),
          );
          deleted += 1;
        }
      }
      continue;
    }

    const event = envelope.data;
    if (!event) continue;

    if (!mappedGoogleId) {
      const createRes = await fetchImpl(
        `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            buildGoogleEventPayload(event, { tzOffsetMinutes, timeZone }),
          ),
        },
      );
      if (createRes.ok) {
        const created = (await createRes.json()) as GoogleCalendarApiEvent;
        if (created.id) {
          const updatedEvent: CalendarEvent = {
            ...event,
            googleEventId: created.id,
            googleEtag: created.etag ?? event.googleEtag,
            externalUid: event.externalUid ?? `google:${created.id}`,
          };
          stageUpsertEnvelope(
            entityId,
            updatedEvent,
            Math.min(event.updatedAt ?? nowMs, nowMs),
            null,
            created.id,
          );
          pushed += 1;
        }
      }
    } else if ((event.updatedAt ?? envelope.updatedAt) > lastSyncedAt) {
      const patchRes = await fetchImpl(
        `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(mappedGoogleId)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            buildGoogleEventPayload(event, { tzOffsetMinutes, timeZone }),
          ),
        },
      );
      if (patchRes.ok) {
        const updatedGoogle = (await patchRes.json()) as GoogleCalendarApiEvent;
        const updatedEvent: CalendarEvent = {
          ...event,
          googleEventId: mappedGoogleId,
          googleEtag: updatedGoogle.etag ?? event.googleEtag,
        };
        stageUpsertEnvelope(
          entityId,
          updatedEvent,
          Math.min(event.updatedAt ?? nowMs, nowMs),
          null,
          mappedGoogleId,
        );
        pushed += 1;
      }
    }
  }

  // Phase 2: Incremental pull from Google Calendar (with HTTP 410 Gone full-resync fallback).
  let pullResult: {
    items: GoogleCalendarApiEvent[];
    nextSyncToken: string | null;
    resetSyncToken: boolean;
  };
  try {
    pullResult = await fetchGoogleEventsList(
      calendarId,
      accessToken,
      conn.sync_token,
      fetchImpl,
      nowMs,
    );
    if (pullResult.resetSyncToken) {
      pullResult = await fetchGoogleEventsList(
        calendarId,
        accessToken,
        null,
        fetchImpl,
        nowMs,
      );
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Google Calendar pull failed';
    await env.DB.prepare(
      `UPDATE google_calendar_connections
       SET last_sync_status = 'error', last_sync_error = ?, updated_at = ?
       WHERE user_id = ?`,
    )
      .bind(message.slice(0, 200), nowMs, auth.id)
      .run();
    return errorResponse(502, 'google_sync_failed', 'Could not sync with Google Calendar right now.');
  }

  for (const item of pullResult.items) {
    if (!item.id) continue;

    const privateUproscId = item.extendedProperties?.private?.uproscId;
    const matchedEntityId =
      mapByGoogleId.get(item.id) ??
      (privateUproscId && envelopeByEntityId.has(privateUproscId)
        ? privateUproscId
        : makeGoogleEntityId(item.id));
    const existingEnvelope = envelopeByEntityId.get(matchedEntityId);

    if (item.status === 'cancelled') {
      const existingDeleted =
        existingEnvelope &&
        isTombstoneNewer(existingEnvelope.updatedAt, existingEnvelope.deletedAt);
      if (existingEnvelope && !existingDeleted) {
        stageUpsertEnvelope(matchedEntityId, null, nowMs, nowMs, item.id);
        deleted += 1;
      }
      continue;
    }

    const converted = convertGoogleEventToCalendarEvent(item, {
      entityId: matchedEntityId,
      nowMs,
      fallbackTzOffsetMinutes: tzOffsetMinutes,
    });
    if (!converted) continue;

    const existingTs = existingEnvelope?.updatedAt ?? 0;
    const incomingTs = converted.updatedAt ?? nowMs;
    const isSamePayload =
      existingEnvelope?.data &&
      existingEnvelope.data.googleEtag &&
      converted.googleEtag &&
      existingEnvelope.data.googleEtag === converted.googleEtag;

    if (!existingEnvelope || (!isSamePayload && incomingTs >= existingTs)) {
      stageUpsertEnvelope(
        matchedEntityId,
        converted,
        Math.min(incomingTs, nowMs),
        null,
        item.id,
      );
      pulled += 1;
    }
  }

  const finalRevision = entityMutated ? nextRevision : currentRevision;
  if (entityMutated) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO user_revisions (user_id, revision, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           revision = excluded.revision,
           updated_at = excluded.updated_at`,
      ).bind(auth.id, finalRevision, nowMs),
    );
  }

  statements.push(
    env.DB.prepare(
      `UPDATE google_calendar_connections
       SET sync_token = ?, last_synced_at = ?, last_sync_status = 'ok', last_sync_error = NULL, updated_at = ?
       WHERE user_id = ?`,
    ).bind(pullResult.nextSyncToken, nowMs, nowMs, auth.id),
  );

  await env.DB.batch(statements);

  return jsonResponse({
    ok: true,
    pushed,
    pulled,
    deleted,
    serverRevision: finalRevision,
    lastSyncedAt: nowMs,
    googleEmail: conn.google_email ?? null,
    events: Array.from(envelopeByEntityId.values()),
  });
}

export async function handleGoogleCalendarDisconnect(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    return errorResponse(401, 'unauthorized', 'Sign in required to disconnect Google Calendar.');
  }
  const mismatch = validateUserMatch(request, auth.id);
  if (mismatch) return mismatch;

  const config = getGoogleOAuthConfig(request, env);
  const conn = await env.DB.prepare(
    `SELECT encrypted_access_token, encrypted_refresh_token
     FROM google_calendar_connections
     WHERE user_id = ?
     LIMIT 1`,
  )
    .bind(auth.id)
    .first<Pick<DbGoogleCalendarConnectionRow, 'encrypted_access_token' | 'encrypted_refresh_token'>>();

  if (conn && config) {
    try {
      const tokenToRevoke = conn.encrypted_refresh_token
        ? await decryptSecretToken(conn.encrypted_refresh_token, config.encryptionKey)
        : await decryptSecretToken(conn.encrypted_access_token, config.encryptionKey);
      await fetchImpl(`${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
      });
    } catch {
      // Best-effort token revocation; local unlink must still succeed cleanly.
    }
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM google_calendar_connections WHERE user_id = ?').bind(
      auth.id,
    ),
    env.DB.prepare('DELETE FROM google_oauth_states WHERE user_id = ?').bind(auth.id),
    env.DB.prepare('DELETE FROM google_calendar_event_map WHERE user_id = ?').bind(
      auth.id,
    ),
  ]);

  return jsonResponse({
    ok: true,
    disconnected: true,
  });
}
