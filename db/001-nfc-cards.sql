BEGIN;

CREATE TABLE IF NOT EXISTS recordings (
  id VARCHAR(255) PRIMARY KEY,
  spotify_track_id VARCHAR(255),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nfc_cards (
  card_id TEXT PRIMARY KEY CHECK (card_id ~ '^card-[0-9]{4,12}$'),
  signature_hash TEXT NOT NULL UNIQUE CHECK (signature_hash ~ '^[a-f0-9]{64}$')
);

COMMIT;
