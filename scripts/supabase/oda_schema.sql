-- OneFleet Delivery App — Complete Supabase Schema (oda_ prefix)
-- Run this ONCE in Supabase Dashboard -> SQL Editor.
-- Creates empty tables only (NO test, seed, or localhost/localStorage data is inserted).

-- 1. Users (Admin & Driver accounts)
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

-- 2. Catalog store (warehouses, inventory, customers, delivery templates)
CREATE TABLE IF NOT EXISTS public.oda_catalog_items (
  key text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Dispatch jobs (daily assigned delivery jobs)
CREATE TABLE IF NOT EXISTS public.oda_dispatch_jobs (
  id text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  dispatch_date text,
  status text,
  driver_account text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Fleet vehicles
CREATE TABLE IF NOT EXISTS public.oda_vehicles (
  id text PRIMARY KEY,
  plate text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Fleet records (insurance, licence, maintenance)
CREATE TABLE IF NOT EXISTS public.oda_vehicle_records (
  id text PRIMARY KEY,
  vehicle_id text REFERENCES public.oda_vehicles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Driver declarations (抄牌, 買材料, 入油, 其他)
CREATE TABLE IF NOT EXISTS public.oda_declarations (
  id text PRIMARY KEY,
  driver_account text NOT NULL,
  driver_name text NOT NULL,
  date text NOT NULL,
  category text NOT NULL,
  custom_category text,
  amount numeric,
  notes text NOT NULL DEFAULT '',
  images jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS oda_dispatch_jobs_date_idx ON public.oda_dispatch_jobs (dispatch_date);
CREATE INDEX IF NOT EXISTS oda_dispatch_jobs_driver_idx ON public.oda_dispatch_jobs (driver_account);
CREATE INDEX IF NOT EXISTS oda_vehicle_records_vehicle_idx ON public.oda_vehicle_records (vehicle_id);
CREATE INDEX IF NOT EXISTS oda_declarations_driver_idx ON public.oda_declarations (driver_account);
CREATE INDEX IF NOT EXISTS oda_declarations_date_idx ON public.oda_declarations (date);

-- Enable Row Level Security (server-side SUPABASE_SECRET_KEY / service role only)
ALTER TABLE public.oda_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_dispatch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_vehicle_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_declarations ENABLE ROW LEVEL SECURITY;
