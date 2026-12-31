-- OneFleet Delivery App — Supabase Schema (oda_ prefix)
-- Run this in Supabase Dashboard -> SQL Editor.
-- Creates empty tables only (NO test or localStorage data is inserted).

-- 1. Catalog store (warehouses, inventory, customers, delivery templates)
CREATE TABLE IF NOT EXISTS public.oda_catalog_items (
  key text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Dispatch jobs (daily assigned delivery jobs)
CREATE TABLE IF NOT EXISTS public.oda_dispatch_jobs (
  id text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  dispatch_date text,
  status text,
  driver_account text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Fleet vehicles
CREATE TABLE IF NOT EXISTS public.oda_vehicles (
  id text PRIMARY KEY,
  plate text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Fleet records (insurance, licence, maintenance)
CREATE TABLE IF NOT EXISTS public.oda_vehicle_records (
  id text PRIMARY KEY,
  vehicle_id text REFERENCES public.oda_vehicles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security (server-side SUPABASE_SECRET_KEY only)
ALTER TABLE public.oda_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_dispatch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oda_vehicle_records ENABLE ROW LEVEL SECURITY;
