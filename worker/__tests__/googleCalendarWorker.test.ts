import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, SyncEntityType } from '../../src/types/domain';
import {
  computePkceChallengeS256,
  decryptSecretToken,
} from '../googleCalendar';
import worker from '../index';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
  DbGoogleCalendarConnectionRow,
  DbGoogleCalendarEventMapRow,
  DbGoogleOAuthStateRow,
  DbRevisionRow,
  DbSyncEntityRow,
  DbUserRow,
  WorkerEnv,
} from '../types';

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: number;
  expires_at: number;
  last_seen_at: number;
}

const TEST_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function createGoogleWorkerMockD1(): {
  db: D1Database;
  tables: {
    users: Map<string, DbUserRow>;
    sessions: Map<string, SessionRow>;
    revisions: Map<string, DbRevisionRow>;
    entities: Map<string, DbSyncEntityRow>;
    oauthStates: Map<string, DbGoogleOAuthStateRow>;
    connections: Map<string, DbGoogleCalendarConnectionRow>;
    eventMap: Map<string, DbGoogleCalendarEventMapRow>;
  };
} {
  const users = new Map<string, DbUserRow>();
  const sessions = new Map<string, SessionRow>();
  const revisions = new Map<string, DbRevisionRow>();
  const entities = new Map<string, DbSyncEntityRow>();
  const oauthStates = new Map<string, DbGoogleOAuthStateRow>();
  const connections = new Map<string, DbGoogleCalendarConnectionRow>();
  const eventMap = new Map<string, DbGoogleCalendarEventMapRow>();

  function executeQuery<T = Record<string, unknown>>(
    sql: string,
    bindings: unknown[],
  ): D1Result<T> {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('SELECT id FROM users WHERE username = ?')) {
      const found = Array.from(users.values()).find(
        (u) => u.username === String(bindings[0]),
      );
      return { success: true, results: found ? ([{ id: found.id }] as T[]) : [] };
    }

    if (normalized.startsWith('INSERT INTO users ')) {
      const [id, username, display_name, password_hash, created_at, updated_at] =
        bindings as [string, string, string, string, number, number];
      users.set(id, {
        id,
        username,
        display_name,
        password_hash,
        created_at,
        updated_at,
      });
      return { success: true, results: [] };
    }

    if (normalized.startsWith('INSERT INTO auth_sessions ')) {
      const [id, user_id, token_hash, created_at, expires_at, last_seen_at] =
        bindings as [string, string, string, number, number, number];
      sessions.set(id, {
        id,
        user_id,
        token_hash,
        created_at,
        expires_at,
        last_seen_at,
      });
      return { success: true, results: [] };
    }

    if (normalized.includes('FROM auth_sessions s INNER JOIN users u')) {
      const tokenHash = String(bindings[0]);
      const sess = Array.from(sessions.values()).find(
        (s) => s.token_hash === tokenHash,
      );
      if (!sess) return { success: true, results: [] };
      const user = users.get(sess.user_id);
      if (!user) return { success: true, results: [] };
      return {
        success: true,
        results: [
          {
            session_id: sess.id,
            user_id: user.id,
            expires_at: sess.expires_at,
            username: user.username,
            display_name: user.display_name,
            user_created_at: user.created_at,
          },
        ] as T[],
      };
    }

    if (normalized.startsWith('DELETE FROM auth_sessions WHERE id = ?')) {
      sessions.delete(String(bindings[0]));
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        'SELECT user_id, revision, updated_at FROM user_revisions WHERE user_id = ?',
      )
    ) {
      const row = revisions.get(String(bindings[0]));
      return { success: true, results: row ? ([row] as T[]) : [] };
    }

    if (normalized.startsWith('INSERT INTO user_revisions ')) {
      if (bindings.length === 2) {
        const [user_id, updated_at] = bindings as [string, number];
        revisions.set(user_id, { user_id, revision: 0, updated_at });
      } else {
        const [user_id, revision, updated_at] = bindings as [
          string,
          number,
          number,
        ];
        revisions.set(user_id, { user_id, revision, updated_at });
      }
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        "SELECT user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision FROM sync_entities WHERE user_id = ? AND entity_type = 'calendarEvent'",
      )
    ) {
      const userId = String(bindings[0]);
      const rows = Array.from(entities.values()).filter(
        (e) => e.user_id === userId && e.entity_type === 'calendarEvent',
      );
      return { success: true, results: rows as T[] };
    }

    if (
      normalized.startsWith(
        'SELECT user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision FROM sync_entities WHERE user_id = ? AND server_revision > ? AND server_revision <= ?',
      )
    ) {
      const [userId, minRev, maxRev] = bindings as [string, number, number];
      const rows = Array.from(entities.values())
        .filter(
          (e) =>
            e.user_id === userId &&
            e.server_revision > minRev &&
            e.server_revision <= maxRev,
        )
        .sort((a, b) => a.server_revision - b.server_revision);
      return { success: true, results: rows as T[] };
    }

    if (
      normalized.startsWith(
        'SELECT user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision FROM sync_entities WHERE user_id = ?',
      )
    ) {
      const rows = Array.from(entities.values()).filter(
        (e) => e.user_id === String(bindings[0]),
      );
      return { success: true, results: rows as T[] };
    }

    if (normalized.startsWith("INSERT INTO sync_entities ( user_id, entity_type, entity_id, payload_json, updated_at, deleted_at, server_revision ) VALUES (?, 'calendarEvent'")) {
      const [user_id, entity_id, payload_json, updated_at, deleted_at, server_revision] =
        bindings as [string, string, string | null, number, number | null, number];
      entities.set(`${user_id}:calendarEvent:${entity_id}`, {
        user_id,
        entity_type: 'calendarEvent',
        entity_id,
        payload_json,
        updated_at,
        deleted_at,
        server_revision,
      });
      return { success: true, results: [] };
    }

    if (normalized.startsWith('INSERT INTO sync_entities ')) {
      const [
        user_id,
        entity_type,
        entity_id,
        payload_json,
        updated_at,
        deleted_at,
        server_revision,
      ] = bindings as [
        string,
        SyncEntityType,
        string,
        string | null,
        number,
        number | null,
        number,
      ];
      entities.set(`${user_id}:${entity_type}:${entity_id}`, {
        user_id,
        entity_type,
        entity_id,
        payload_json,
        updated_at,
        deleted_at,
        server_revision,
      });
      return { success: true, results: [] };
    }

    // Google OAuth state table queries
    if (normalized.startsWith('DELETE FROM google_oauth_states WHERE expires_at <= ?')) {
      const cutoff = Number(bindings[0]);
      for (const [k, row] of oauthStates.entries()) {
        if (row.expires_at <= cutoff) oauthStates.delete(k);
      }
      return { success: true, results: [] };
    }

    if (normalized.startsWith('INSERT INTO google_oauth_states ')) {
      const [state, user_id, code_verifier, redirect_after, created_at, expires_at] =
        bindings as [string, string, string, string, number, number];
      oauthStates.set(state, {
        state,
        user_id,
        code_verifier,
        redirect_after,
        created_at,
        expires_at,
      });
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        'SELECT state, user_id, code_verifier, redirect_after, created_at, expires_at FROM google_oauth_states WHERE state = ?',
      )
    ) {
      const row = oauthStates.get(String(bindings[0]));
      return { success: true, results: row ? ([row] as T[]) : [] };
    }

    if (normalized.startsWith('DELETE FROM google_oauth_states WHERE state = ?')) {
      oauthStates.delete(String(bindings[0]));
      return { success: true, results: [] };
    }

    if (normalized.startsWith('DELETE FROM google_oauth_states WHERE user_id = ?')) {
      const userId = String(bindings[0]);
      for (const [k, row] of oauthStates.entries()) {
        if (row.user_id === userId) oauthStates.delete(k);
      }
      return { success: true, results: [] };
    }

    // Google Calendar connections table queries
    if (
      normalized.startsWith('SELECT ') &&
      normalized.includes('FROM google_calendar_connections WHERE user_id = ?')
    ) {
      const row = connections.get(String(bindings[0]));
      return { success: true, results: row ? ([row] as T[]) : [] };
    }

    if (normalized.startsWith('INSERT INTO google_calendar_connections ')) {
      const [
        user_id,
        google_email,
        calendar_id,
        encrypted_access_token,
        encrypted_refresh_token,
        token_expires_at,
        sync_token,
        last_synced_at,
        last_sync_status,
        last_sync_error,
        created_at,
        updated_at,
      ] = bindings as [
        string,
        string | null,
        string,
        string,
        string | null,
        number | null,
        string | null,
        number | null,
        string,
        string | null,
        number,
        number,
      ];
      const existing = connections.get(user_id);
      connections.set(user_id, {
        user_id,
        google_email: google_email ?? existing?.google_email ?? null,
        calendar_id,
        encrypted_access_token,
        encrypted_refresh_token:
          encrypted_refresh_token ?? existing?.encrypted_refresh_token ?? null,
        token_expires_at,
        sync_token: existing?.sync_token ?? sync_token,
        last_synced_at: existing?.last_synced_at ?? last_synced_at,
        last_sync_status,
        last_sync_error,
        created_at: existing?.created_at ?? created_at,
        updated_at,
      });
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        'UPDATE google_calendar_connections SET encrypted_access_token = ?, encrypted_refresh_token = ?, token_expires_at = ?, updated_at = ? WHERE user_id = ?',
      )
    ) {
      const [access, refresh, expires, updated_at, user_id] = bindings as [
        string,
        string | null,
        number,
        number,
        string,
      ];
      const existing = connections.get(user_id);
      if (existing) {
        connections.set(user_id, {
          ...existing,
          encrypted_access_token: access,
          encrypted_refresh_token: refresh,
          token_expires_at: expires,
          updated_at,
        });
      }
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        "UPDATE google_calendar_connections SET sync_token = ?, last_synced_at = ?, last_sync_status = 'ok', last_sync_error = NULL, updated_at = ? WHERE user_id = ?",
      )
    ) {
      const [sync_token, last_synced_at, updated_at, user_id] = bindings as [
        string | null,
        number,
        number,
        string,
      ];
      const existing = connections.get(user_id);
      if (existing) {
        connections.set(user_id, {
          ...existing,
          sync_token,
          last_synced_at,
          last_sync_status: 'ok',
          last_sync_error: null,
          updated_at,
        });
      }
      return { success: true, results: [] };
    }

    if (normalized.startsWith('UPDATE google_calendar_connections SET last_sync_status =')) {
      const [errMsg, updated_at, user_id] =
        bindings.length === 3
          ? ([bindings[0], bindings[1], bindings[2]] as [string, number, string])
          : ([bindings[1], bindings[2], bindings[3]] as [string, number, string]);
      const existing = connections.get(user_id);
      if (existing) {
        connections.set(user_id, {
          ...existing,
          last_sync_status: 'error',
          last_sync_error: errMsg,
          updated_at,
        });
      }
      return { success: true, results: [] };
    }

    if (normalized.startsWith('DELETE FROM google_calendar_connections WHERE user_id = ?')) {
      connections.delete(String(bindings[0]));
      return { success: true, results: [] };
    }

    // Event map queries
    if (
      normalized.startsWith(
        'SELECT user_id, entity_id, google_event_id, updated_at FROM google_calendar_event_map WHERE user_id = ?',
      )
    ) {
      const userId = String(bindings[0]);
      const rows = Array.from(eventMap.values()).filter((m) => m.user_id === userId);
      return { success: true, results: rows as T[] };
    }

    if (normalized.startsWith('INSERT INTO google_calendar_event_map ')) {
      const [user_id, entity_id, google_event_id, updated_at] = bindings as [
        string,
        string,
        string,
        number,
      ];
      eventMap.set(`${user_id}:${entity_id}`, {
        user_id,
        entity_id,
        google_event_id,
        updated_at,
      });
      return { success: true, results: [] };
    }

    if (
      normalized.startsWith(
        'DELETE FROM google_calendar_event_map WHERE user_id = ? AND entity_id = ?',
      )
    ) {
      eventMap.delete(`${String(bindings[0])}:${String(bindings[1])}`);
      return { success: true, results: [] };
    }

    if (normalized.startsWith('DELETE FROM google_calendar_event_map WHERE user_id = ?')) {
      const userId = String(bindings[0]);
      for (const [k, row] of eventMap.entries()) {
        if (row.user_id === userId) eventMap.delete(k);
      }
      return { success: true, results: [] };
    }

    throw new Error(`Unhandled mock SQL: ${normalized}`);
  }

  class MockPreparedStatement implements D1PreparedStatement {
    private sql: string;
    private params: unknown[];

    constructor(sql: string, params: unknown[] = []) {
      this.sql = sql;
      this.params = params;
    }

    bind(...values: unknown[]): D1PreparedStatement {
      return new MockPreparedStatement(this.sql, values);
    }

    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const res = executeQuery<T>(this.sql, this.params);
      return res.results[0] ?? null;
    }

    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      return executeQuery<T>(this.sql, this.params);
    }

    async run(): Promise<D1Result> {
      return executeQuery(this.sql, this.params);
    }
  }

  const db: D1Database = {
    prepare(query: string) {
      return new MockPreparedStatement(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      const out: D1Result<T>[] = [];
      for (const stmt of statements) {
        out.push((await stmt.all()) as D1Result<T>);
      }
      return out;
    },
  };

  return {
    db,
    tables: {
      users,
      sessions,
      revisions,
      entities,
      oauthStates,
      connections,
      eventMap,
    },
  };
}

function extractCookie(res: Response): string {
  return String(res.headers.get('Set-Cookie')).split(';')[0];
}

async function registerTestUser(
  env: WorkerEnv,
  username: string,
): Promise<{ userId: string; cookie: string }> {
  const res = await worker.fetch(
    new Request('https://uprosc.example/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password: 'password123',
        displayName: username,
      }),
    }),
    env,
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as { user: { id: string } };
  return { userId: json.user.id, cookie: extractCookie(res) };
}

describe('Cloudflare Worker Google Cloud OAuth 2.0 & Two-Way Calendar Sync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires authentication and gracefully reports unconfigured state when Google env vars are absent', async () => {
    const { db } = createGoogleWorkerMockD1();
    const unconfiguredEnv: WorkerEnv = { DB: db };

    const unauth = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/status'),
      unconfiguredEnv,
    );
    expect(unauth.status).toBe(401);

    const user = await registerTestUser(unconfiguredEnv, 'alice');
    const statusRes = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/status', {
        headers: { Cookie: user.cookie, 'X-UProSC-User-Id': user.userId },
      }),
      unconfiguredEnv,
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({
      configured: false,
      connected: false,
    });

    const connectRes = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/connect', {
        method: 'POST',
        headers: {
          Cookie: user.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
      unconfiguredEnv,
    );
    expect(connectRes.status).toBe(503);
  });

  it('runs full PKCE OAuth 2.0 flow, encrypts tokens at rest, refreshes expired tokens, performs two-way push/pull/410-recovery/delete, and enforces per-user isolation', async () => {
    const { db, tables } = createGoogleWorkerMockD1();
    const env: WorkerEnv = {
      DB: db,
      GOOGLE_CLIENT_ID: 'google-client-id-123',
      GOOGLE_CLIENT_SECRET: 'google-client-secret-xyz',
      GOOGLE_REDIRECT_URI: 'https://uprosc.example/api/google-calendar/callback',
      GOOGLE_TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    };

    const alice = await registerTestUser(env, 'alice');
    const bob = await registerTestUser(env, 'bob');

    // 1. Start OAuth connect for Alice with sanitized redirect
    const connectRes = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/connect', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ redirectAfter: '//evil.example.com' }),
      }),
      env,
    );
    expect(connectRes.status).toBe(200);
    const { authUrl } = (await connectRes.json()) as { authUrl: string };
    const parsedAuth = new URL(authUrl);
    const state = parsedAuth.searchParams.get('state') ?? '';
    expect(state).toBeTruthy();
    expect(parsedAuth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsedAuth.searchParams.get('access_type')).toBe('offline');
    expect(parsedAuth.searchParams.get('prompt')).toBe('consent');

    const storedState = tables.oauthStates.get(state);
    expect(storedState).toBeDefined();
    expect(storedState?.redirect_after).toBe('/'); // Open redirect sanitized!
    expect(parsedAuth.searchParams.get('code_challenge')).toBe(
      await computePkceChallengeS256(storedState!.code_verifier),
    );

    // Bob cannot hijack Alice's callback state
    const badUserCallback = await worker.fetch(
      new Request(
        `https://uprosc.example/api/google-calendar/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: bob.cookie } },
      ),
      env,
    );
    expect(badUserCallback.status).toBe(302);
    expect(badUserCallback.headers.get('Location')).toContain('google_calendar=error');
    // Replaying the single-use state again is also rejected!
    expect(tables.oauthStates.size).toBe(0);

    // 2. Fresh PKCE connect + legitimate Alice callback
    const connect2 = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/connect', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ redirectAfter: '/?tab=todo' }),
      }),
      env,
    );
    const { authUrl: authUrl2 } = (await connect2.json()) as { authUrl: string };
    const state2 = new URL(authUrl2).searchParams.get('state')!;
    const expectedVerifier = tables.oauthStates.get(state2)!.code_verifier;

    let remoteDeletedIds: string[] = [];
    let force410Once = false;
    let googleEventSeq = 1;
    const remoteGoogleEvents: Array<Record<string, unknown>> = [
      {
        id: 'g-remote-exam',
        etag: '"etag-remote-1"',
        status: 'confirmed',
        summary: 'Calculus Final Exam',
        location: 'Hall B',
        description: 'Bring student ID',
        updated: new Date(Date.now() - 5000).toISOString(),
        start: { dateTime: '2026-12-12T09:00:00+05:30' },
        end: { dateTime: '2026-12-12T11:30:00+05:30' },
      },
      {
        id: 'g-remote-allday',
        etag: '"etag-allday-1"',
        status: 'confirmed',
        summary: 'Winter Break',
        updated: new Date(Date.now() - 5000).toISOString(),
        start: { date: '2026-12-21' },
        end: { date: '2026-12-24' }, // exclusive -> inclusive Dec 23
      },
    ];

    const googleFetchSpy = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
          const params = new URLSearchParams(String(init?.body ?? ''));
          if (params.get('grant_type') === 'authorization_code') {
            expect(params.get('code')).toBe('google-code-valid');
            expect(params.get('code_verifier')).toBe(expectedVerifier);
            return new Response(
              JSON.stringify({
                access_token: 'plain-access-token-1',
                refresh_token: 'plain-refresh-token-1',
                expires_in: 3600,
              }),
              { status: 200 },
            );
          }
          if (params.get('grant_type') === 'refresh_token') {
            expect(params.get('refresh_token')).toBe('plain-refresh-token-1');
            return new Response(
              JSON.stringify({
                access_token: 'refreshed-access-token-2',
                expires_in: 3600,
              }),
              { status: 200 },
            );
          }
        }

        if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
          return new Response(
            JSON.stringify({ email: 'alice.student@gmail.com' }),
            { status: 200 },
          );
        }

        if (
          url.startsWith(
            'https://www.googleapis.com/calendar/v3/calendars/primary/events',
          )
        ) {
          const u = new URL(url);
          if (method === 'POST' && u.pathname.endsWith('/events')) {
            const payload = JSON.parse(String(init?.body ?? '{}')) as Record<
              string,
              unknown
            >;
            const newId = `g-created-${googleEventSeq++}`;
            const created = {
              id: newId,
              etag: `"etag-${newId}"`,
              status: 'confirmed',
              updated: new Date().toISOString(),
              ...payload,
            };
            remoteGoogleEvents.push(created);
            return new Response(JSON.stringify(created), { status: 200 });
          }

          if (method === 'DELETE') {
            const deletedGoogleId = u.pathname.split('/').pop()!;
            remoteDeletedIds.push(deletedGoogleId);
            return new Response(null, { status: 204 });
          }

          if (method === 'GET' && u.pathname.endsWith('/events')) {
            if (force410Once && u.searchParams.has('syncToken')) {
              force410Once = false;
              return new Response('Sync token expired', { status: 410 });
            }
            return new Response(
              JSON.stringify({
                items: remoteGoogleEvents,
                nextSyncToken: force410Once ? 'sync-tok-2' : 'sync-tok-final',
              }),
              { status: 200 },
            );
          }
        }

        if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
          return new Response('', { status: 200 });
        }

        return new Response('Not mocked', { status: 500 });
      },
    );
    vi.stubGlobal('fetch', googleFetchSpy);

    const callbackRes = await worker.fetch(
      new Request(
        `https://uprosc.example/api/google-calendar/callback?code=google-code-valid&state=${encodeURIComponent(state2)}`,
        { headers: { Cookie: alice.cookie } },
      ),
      env,
    );
    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get('Location')).toContain(
      'google_calendar=connected',
    );

    // Tokens in D1 MUST be encrypted (never plaintext) and decryptable only with key
    const conn = tables.connections.get(alice.userId)!;
    expect(conn.google_email).toBe('alice.student@gmail.com');
    expect(conn.encrypted_access_token.startsWith('v1.')).toBe(true);
    expect(conn.encrypted_refresh_token?.startsWith('v1.')).toBe(true);
    expect(conn.encrypted_access_token).not.toContain('plain-access-token-1');
    expect(conn.encrypted_refresh_token).not.toContain('plain-refresh-token-1');
    expect(
      await decryptSecretToken(conn.encrypted_refresh_token!, TEST_ENCRYPTION_KEY),
    ).toBe('plain-refresh-token-1');

    // Expire access token to verify automatic refresh-token flow on sync
    conn.token_expires_at = Date.now() - 1000;

    // 3. Alice pushes a local Class event via /api/sync
    const localClassEvent: CalendarEvent = {
      id: 'ev-local-1',
      title: 'Distributed Systems Seminar',
      startDate: '2026-12-10',
      allDay: false,
      startTime: '10:00',
      endTime: '11:30',
      category: 'class',
      location: 'CS Building 105',
      externalSource: 'uprosc',
      updatedAt: Date.now() - 2000,
    };
    const pushSync = await worker.fetch(
      new Request('https://uprosc.example/api/sync', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sinceRevision: 0,
          clientTime: Date.now(),
          changes: [
            {
              entityType: 'calendarEvent',
              entityId: localClassEvent.id,
              data: localClassEvent,
              updatedAt: localClassEvent.updatedAt,
              deletedAt: null,
            },
          ],
        }),
      }),
      env,
    );
    expect(pushSync.status).toBe(200);

    // 4. Two-way Google Calendar sync: refreshes access token, pushes ev-local-1, pulls remote Google events
    const syncRes = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/sync', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tzOffsetMinutes: 330,
          timeZone: 'Asia/Kolkata',
        }),
      }),
      env,
    );
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      ok: boolean;
      pushed: number;
      pulled: number;
      events: Array<{ entityId: string; data: CalendarEvent | null }>;
    };
    expect(syncJson.ok).toBe(true);
    expect(syncJson.pushed).toBe(1);
    expect(syncJson.pulled).toBeGreaterThanOrEqual(2);
    expect(
      await decryptSecretToken(
        tables.connections.get(alice.userId)!.encrypted_access_token,
        TEST_ENCRYPTION_KEY,
      ),
    ).toBe('refreshed-access-token-2');

    const examEnvelope = syncJson.events.find(
      (e) => e.data?.googleEventId === 'g-remote-exam',
    );
    expect(examEnvelope?.data).toMatchObject({
      title: 'Calculus Final Exam',
      category: 'exam',
      startDate: '2026-12-12',
      startTime: '09:00',
      endTime: '11:30',
      location: 'Hall B',
    });

    const alldayEnvelope = syncJson.events.find(
      (e) => e.data?.googleEventId === 'g-remote-allday',
    );
    expect(alldayEnvelope?.data).toMatchObject({
      title: 'Winter Break',
      allDay: true,
      startDate: '2026-12-21',
      endDate: '2026-12-23', // converted back from exclusive 2026-12-24
    });

    // Bob's account remains completely isolated
    const bobStatus = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/status', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    expect(await bobStatus.json()).toMatchObject({
      configured: true,
      connected: false,
    });

    // 5. Simulate HTTP 410 syncToken reset + local delete propagation -> Google DELETE
    force410Once = true;
    const delTs = Date.now() + 5000;
    await worker.fetch(
      new Request('https://uprosc.example/api/sync', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sinceRevision: 0,
          clientTime: delTs,
          changes: [
            {
              entityType: 'calendarEvent',
              entityId: localClassEvent.id,
              data: null,
              updatedAt: delTs,
              deletedAt: delTs,
            },
          ],
        }),
      }),
      env,
    );

    const syncAfterDelete = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/sync', {
        method: 'POST',
        headers: {
          Cookie: alice.cookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(syncAfterDelete.status).toBe(200);
    expect(remoteDeletedIds).toContain('g-created-1');
    expect(tables.connections.get(alice.userId)?.sync_token).toBe('sync-tok-final');

    // 6. Disconnect removes OAuth connection + map while leaving user sync_entities intact
    const disconnectRes = await worker.fetch(
      new Request('https://uprosc.example/api/google-calendar/disconnect', {
        method: 'POST',
        headers: { Cookie: alice.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(disconnectRes.status).toBe(200);
    expect(tables.connections.has(alice.userId)).toBe(false);
    expect(tables.eventMap.size).toBe(0);
    expect(tables.entities.size).toBeGreaterThan(0);
  });
});
