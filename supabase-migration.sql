-- Run in Supabase SQL Editor: https://app.supabase.com → your project → SQL Editor

create table if not exists bookings (
  id               uuid         default gen_random_uuid() primary key,
  created_at       timestamptz  default now() not null,

  -- Service
  category_id      text,
  category_label   text         not null,

  -- Subject fields (generic JSONB — works for any niche)
  vehicle_fields   jsonb        default '{}'::jsonb,

  -- Schedule
  preferred_date   date         not null,
  preferred_time   text         not null,

  -- Client
  client_name      text         not null,
  client_phone     text         not null,
  comment          text,

  -- Telegram
  telegram_user_id  bigint,
  telegram_username text,

  -- Status
  status text default 'new'
    check (status in ('new', 'confirmed', 'completed', 'cancelled'))
);

create index if not exists idx_bookings_created on bookings(created_at desc);
create index if not exists idx_bookings_status  on bookings(status);
create index if not exists idx_bookings_date    on bookings(preferred_date);

-- Optional: enable Row Level Security after testing.
-- The backend uses the service_role key which bypasses RLS,
-- so enabling it does not affect the API — it just protects
-- against accidental direct client access.
-- alter table bookings enable row level security;
