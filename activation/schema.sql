CREATE TABLE IF NOT EXISTS activation_codes (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 20),
  code_hash TEXT NOT NULL UNIQUE CHECK (length(code_hash) = 64),
  session_hash TEXT UNIQUE CHECK (session_hash IS NULL OR length(session_hash) = 64),
  activated_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1))
);

CREATE TABLE IF NOT EXISTS activation_attempts (
  visitor TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY (visitor, bucket)
);
CREATE INDEX IF NOT EXISTS activation_attempts_bucket ON activation_attempts (bucket);
