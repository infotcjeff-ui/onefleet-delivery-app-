-- Run this in Supabase Dashboard -> SQL Editor to create the oda_users table.
CREATE TABLE IF NOT EXISTS public.oda_users (
  account text PRIMARY KEY,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('Admin', 'Driver')),
  active integer NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  digest text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  company text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security with no public policies.
-- Only the server-side SUPABASE_SECRET_KEY (service role) can read/write oda_users.
ALTER TABLE public.oda_users ENABLE ROW LEVEL SECURITY;
