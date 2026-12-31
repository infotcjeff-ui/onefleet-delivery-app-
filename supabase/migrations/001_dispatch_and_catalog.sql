-- Onefleet Delivery App: Dispatch & Catalog tables for Supabase (PostgreSQL)
-- Matches the SQLite schema in src/lib/dispatch-store.ts and src/lib/catalog-store.ts.
-- Creates empty tables only — no local test data is imported.

create table if not exists public.oda_jobs (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.oda_events (
  rowid bigserial primary key,
  id text not null,
  action text not null,
  proof jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists oda_events_by_job on public.oda_events (id, action);

create table if not exists public.oda_catalog (
  key text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.oda_tracking_addresses (
  job_id text not null,
  stage text not null,
  submitted_at text not null,
  address text not null,
  primary key (job_id, stage, submitted_at)
);
