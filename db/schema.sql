-- Run once in the Neon SQL editor (or via psql) for the project database.
-- One row per synced value: 'pantry', 'week', 'settings'.
CREATE TABLE IF NOT EXISTS app_state (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
