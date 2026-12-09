CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  asking_price NUMERIC(12,2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT '₹',
  description TEXT NOT NULL,
  images JSONB NOT NULL,
  analysis JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS inspections_created_idx ON inspections (created_at DESC);
