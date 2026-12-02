ALTER TABLE oauth_clients ADD COLUMN client_secret_hash TEXT;
ALTER TABLE oauth_clients ADD COLUMN client_uri TEXT;
ALTER TABLE oauth_clients ADD COLUMN logo_uri TEXT;
ALTER TABLE oauth_clients ADD COLUMN is_cimd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_clients ADD COLUMN metadata_fetched_at TEXT;

ALTER TABLE oauth_codes ADD COLUMN resource TEXT;

ALTER TABLE oauth_tokens ADD COLUMN resource TEXT;
ALTER TABLE oauth_tokens ADD COLUMN last_used_at TEXT;
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user_client ON oauth_tokens(user_id, client_id);
