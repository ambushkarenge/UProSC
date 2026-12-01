-- Phase 7E: Google Cloud OAuth 2.0 PKCE states and two-way Google Calendar sync connections
-- CalendarEvent entities themselves reuse sync_entities (entity_type = 'calendarEvent').

CREATE TABLE IF NOT EXISTS google_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_verifier TEXT NOT NULL,
  redirect_after TEXT NOT NULL DEFAULT '/',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_google_oauth_states_user
  ON google_oauth_states (user_id, expires_at);

CREATE INDEX IF NOT EXISTS idx_google_oauth_states_expires
  ON google_oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS google_calendar_connections (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  google_email TEXT,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  encrypted_access_token TEXT NOT NULL,
  encrypted_refresh_token TEXT,
  token_expires_at INTEGER,
  sync_token TEXT,
  last_synced_at INTEGER,
  last_sync_status TEXT NOT NULL DEFAULT 'idle',
  last_sync_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_google_calendar_connections_updated
  ON google_calendar_connections (updated_at);

CREATE TABLE IF NOT EXISTS google_calendar_event_map (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_id TEXT NOT NULL,
  google_event_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, entity_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_google_calendar_event_map_gid
  ON google_calendar_event_map (user_id, google_event_id);
