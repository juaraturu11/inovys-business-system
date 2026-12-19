-- Bootstrap the public booking intake table so the unified business migrations
-- can also be applied to a fresh Supabase project.
-- Migration: 202612170000_bookings_base
-- Safe for existing projects: it only creates the table when it is missing.

begin;

create extension if not exists pgcrypto;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text not null unique default (
    'BKG-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  customer_name text not null,
  customer_phone text not null,
  service_type text not null,
  status text not null default 'Menunggu Konfirmasi'
    check (status in ('Menunggu Konfirmasi', 'Dikonfirmasi', 'Dalam Pengerjaan', 'Selesai', 'Dibatalkan')),
  event_date date,
  seserahan_details jsonb not null default '{}'::jsonb,
  mahar_details jsonb not null default '{}'::jsonb,
  general_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bookings_created_at_idx on public.bookings (created_at desc);
create index if not exists bookings_status_idx on public.bookings (status);

alter table public.bookings enable row level security;

commit;
