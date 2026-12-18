-- Inovy's.id unified business database
-- Migration: 202612180001_business_core
-- Apply in Supabase Dashboard > SQL Editor while connected to the existing inovys-id project.
-- This migration is additive: it preserves existing bookings and their current booking fields.

begin;

create extension if not exists pgcrypto;

-- 1) Shared customer records. Existing booking customer data is backfilled below.
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 2 and 160),
  phone text not null,
  email text,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customers_phone_idx on public.customers (phone);
create index if not exists customers_name_idx on public.customers (lower(full_name));

-- 2) Product and service catalog.
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  sku text unique,
  name text not null,
  description text not null default '',
  item_type text not null default 'goods' check (item_type in ('goods', 'service')),
  unit text not null default 'pcs',
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  cost_price numeric(14,2) not null default 0 check (cost_price >= 0),
  track_stock boolean not null default false,
  current_stock numeric(14,3) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_category_idx on public.products (category_id);
create index if not exists products_active_name_idx on public.products (is_active, name);

-- 3) Sales transactions. A booking can be converted to at most one sale transaction.
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_code text not null unique default (
    'TRX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  customer_id uuid references public.customers(id) on delete set null,
  booking_id uuid unique references public.bookings(id) on delete set null,
  source text not null default 'pos' check (source in ('pos', 'booking')),
  status text not null default 'draft' check (status in ('draft', 'posted', 'void')),
  transaction_date timestamptz not null default now(),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  grand_total numeric(14,2) not null default 0 check (grand_total >= 0),
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transactions_booking_source_check check (
    (source = 'booking' and booking_id is not null) or
    (source = 'pos' and booking_id is null)
  )
);

create index if not exists transactions_date_idx on public.transactions (transaction_date desc);
create index if not exists transactions_customer_idx on public.transactions (customer_id);
create index if not exists transactions_status_idx on public.transactions (status);

create table if not exists public.transaction_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  item_name text not null,
  sku_snapshot text,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  line_total numeric(14,2) generated always as (
    round((quantity * unit_price) - discount_amount, 2)
  ) stored,
  notes text not null default '',
  created_at timestamptz not null default now(),
  constraint transaction_items_discount_check check (discount_amount <= quantity * unit_price)
);

create index if not exists transaction_items_transaction_idx on public.transaction_items (transaction_id);

-- Keep transaction totals consistent with their line items.
create or replace function public.recalculate_transaction_totals()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  target_id uuid;
begin
  target_id := coalesce(new.transaction_id, old.transaction_id);
  update public.transactions t
  set subtotal = coalesce(x.subtotal, 0),
      discount_amount = coalesce(x.discount_amount, 0),
      grand_total = coalesce(x.grand_total, 0),
      updated_at = now()
  from (
    select
      coalesce(sum(quantity * unit_price), 0)::numeric(14,2) as subtotal,
      coalesce(sum(discount_amount), 0)::numeric(14,2) as discount_amount,
      coalesce(sum(line_total), 0)::numeric(14,2) as grand_total
    from public.transaction_items
    where transaction_id = target_id
  ) x
  where t.id = target_id;
  if tg_op = 'UPDATE' and old.transaction_id is distinct from new.transaction_id then
    update public.transactions t
    set subtotal = coalesce(x.subtotal, 0),
        discount_amount = coalesce(x.discount_amount, 0),
        grand_total = coalesce(x.grand_total, 0),
        updated_at = now()
    from (
      select
        coalesce(sum(quantity * unit_price), 0)::numeric(14,2) as subtotal,
        coalesce(sum(discount_amount), 0)::numeric(14,2) as discount_amount,
        coalesce(sum(line_total), 0)::numeric(14,2) as grand_total
      from public.transaction_items
      where transaction_id = old.transaction_id
    ) x
    where t.id = old.transaction_id;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists transaction_items_recalculate_totals on public.transaction_items;
create trigger transaction_items_recalculate_totals
after insert or update or delete on public.transaction_items
for each row execute function public.recalculate_transaction_totals();

-- 4) Cash and bank accounts, payments and operating expenses.
create table if not exists public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  account_type text not null default 'cash' check (account_type in ('cash', 'bank', 'e_wallet')),
  opening_balance numeric(14,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  payment_code text not null unique default (
    'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  transaction_id uuid not null references public.transactions(id) on delete restrict,
  cash_account_id uuid references public.cash_accounts(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'bank_transfer', 'qris', 'card', 'other')),
  payment_status text not null default 'confirmed' check (payment_status in ('confirmed', 'void')),
  paid_at timestamptz not null default now(),
  reference_number text,
  notes text not null default '',
  received_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists payments_transaction_idx on public.payments (transaction_id);
create index if not exists payments_paid_at_idx on public.payments (paid_at desc);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_code text not null unique default (
    'EXP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  cash_account_id uuid references public.cash_accounts(id) on delete set null,
  category text not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  expense_date timestamptz not null default now(),
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'bank_transfer', 'qris', 'card', 'other')),
  notes text not null default '',
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists expenses_date_idx on public.expenses (expense_date desc);

-- 5) Stock ledger. quantity_delta is positive for stock-in and negative for stock-out.
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  movement_type text not null
    check (movement_type in ('opening', 'purchase', 'sale', 'adjustment', 'return')),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  transaction_item_id uuid references public.transaction_items(id) on delete set null,
  notes text not null default '',
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_product_idx on public.stock_movements (product_id, created_at desc);

create or replace function public.apply_stock_movement()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.products
    set current_stock = current_stock + new.quantity_delta, updated_at = now()
    where id = new.product_id;
    return new;
  elsif tg_op = 'UPDATE' then
    update public.products
    set current_stock = current_stock - old.quantity_delta, updated_at = now()
    where id = old.product_id;
    update public.products
    set current_stock = current_stock + new.quantity_delta, updated_at = now()
    where id = new.product_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.products
    set current_stock = current_stock - old.quantity_delta, updated_at = now()
    where id = old.product_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists stock_movements_apply on public.stock_movements;
create trigger stock_movements_apply
after insert or update or delete on public.stock_movements
for each row execute function public.apply_stock_movement();

-- 6) Staff profiles. Create auth users first, then assign roles in the SQL Editor.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'cashier' check (role in ('owner', 'admin', 'cashier', 'production')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles
  where user_id = auth.uid() and is_active = true
  limit 1;
$$;

create or replace function public.is_business_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_staff_role() in ('owner', 'admin', 'cashier', 'production');
$$;

create or replace function public.is_business_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_staff_role() in ('owner', 'admin');
$$;

-- 7) Link legacy bookings to shared customers without deleting or rewriting booking details.
alter table public.bookings
  add column if not exists customer_id uuid references public.customers(id) on delete set null;

insert into public.customers (full_name, phone)
select distinct b.customer_name, b.customer_phone
from public.bookings b
where not exists (
  select 1 from public.customers c
  where c.full_name = b.customer_name and c.phone = b.customer_phone
);

update public.bookings b
set customer_id = c.id
from public.customers c
where b.customer_id is null
  and c.full_name = b.customer_name
  and c.phone = b.customer_phone;

create index if not exists bookings_customer_idx on public.bookings (customer_id);

-- Expand the legacy service list to cover every service currently present in the booking form.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.bookings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%service_type%'
  loop
    execute format('alter table public.bookings drop constraint %I', constraint_row.conname);
  end loop;
end $$;

alter table public.bookings
  add constraint bookings_service_type_check
  check (service_type in ('Seserahan', 'Mahar', 'Seserahan & Mahar', 'Buket', 'Craft', 'Skripsi & Jurnal'));

-- 8) Shared updated_at trigger for new mutable tables.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['customers','categories','products','transactions','cash_accounts','profiles']
  loop
    execute format('drop trigger if exists %I on public.%I', table_name || '_set_updated_at', table_name);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      table_name || '_set_updated_at', table_name
    );
  end loop;
end $$;

-- 9) Enable RLS on every business table.
alter table public.customers enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_items enable row level security;
alter table public.cash_accounts enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_movements enable row level security;
alter table public.profiles enable row level security;

-- Existing public booking INSERT stays available. Reads and changes require an active staff profile.
drop policy if exists "Anyone can submit a booking" on public.bookings;
create policy "Anyone can submit a booking"
on public.bookings for insert to anon, authenticated
with check (status = 'Menunggu Konfirmasi');

drop policy if exists "Authenticated admins can read bookings" on public.bookings;
drop policy if exists "Authenticated admins can update bookings" on public.bookings;
drop policy if exists "Active staff can read bookings" on public.bookings;
create policy "Active staff can read bookings"
on public.bookings for select to authenticated
using (public.is_business_staff());

create policy "Admins can update bookings"
on public.bookings for update to authenticated
using (public.is_business_admin())
with check (public.is_business_admin());

-- Customers and catalog: active staff may read; only admins may change master data.
create policy "Staff can read customers" on public.customers for select to authenticated using (public.is_business_staff());
create policy "Admins manage customers" on public.customers for all to authenticated using (public.is_business_admin()) with check (public.is_business_admin());

create policy "Staff can read categories" on public.categories for select to authenticated using (public.is_business_staff());
create policy "Admins manage categories" on public.categories for all to authenticated using (public.is_business_admin()) with check (public.is_business_admin());

create policy "Staff can read products" on public.products for select to authenticated using (public.is_business_staff());
create policy "Admins manage products" on public.products for all to authenticated using (public.is_business_admin()) with check (public.is_business_admin());

-- Sales and payments: active staff can read; admins and cashiers can write.
create policy "Staff can read transactions" on public.transactions for select to authenticated using (public.is_business_staff());
create policy "Sales staff manage transactions" on public.transactions for all to authenticated
using (public.current_staff_role() in ('owner', 'admin', 'cashier'))
with check (public.current_staff_role() in ('owner', 'admin', 'cashier'));

create policy "Staff can read transaction items" on public.transaction_items for select to authenticated using (public.is_business_staff());
create policy "Sales staff manage transaction items" on public.transaction_items for all to authenticated
using (public.current_staff_role() in ('owner', 'admin', 'cashier'))
with check (public.current_staff_role() in ('owner', 'admin', 'cashier'));

create policy "Staff can read payments" on public.payments for select to authenticated using (public.is_business_staff());
create policy "Sales staff manage payments" on public.payments for all to authenticated
using (public.current_staff_role() in ('owner', 'admin', 'cashier'))
with check (public.current_staff_role() in ('owner', 'admin', 'cashier'));

-- Financial accounts and expenses are admin-managed; cashier can record expenses and see active accounts.
create policy "Staff can read cash accounts" on public.cash_accounts for select to authenticated using (public.is_business_staff());
create policy "Admins manage cash accounts" on public.cash_accounts for all to authenticated using (public.is_business_admin()) with check (public.is_business_admin());

create policy "Admins read expenses" on public.expenses for select to authenticated using (public.is_business_admin());
create policy "Sales staff record expenses" on public.expenses for insert to authenticated
with check (public.current_staff_role() in ('owner', 'admin', 'cashier'));
create policy "Admins update expenses" on public.expenses for update to authenticated
using (public.is_business_admin()) with check (public.is_business_admin());
create policy "Admins delete expenses" on public.expenses for delete to authenticated using (public.is_business_admin());

-- Stock ledger can be viewed by staff; admin/cashier may record stock changes.
create policy "Staff read stock movements" on public.stock_movements for select to authenticated using (public.is_business_staff());
create policy "Sales staff manage stock movements" on public.stock_movements for all to authenticated
using (public.current_staff_role() in ('owner', 'admin', 'cashier'))
with check (public.current_staff_role() in ('owner', 'admin', 'cashier'));

-- Users can read their own profile; only admins can manage role assignments.
create policy "Users read own profile or admins read all" on public.profiles for select to authenticated
using (user_id = auth.uid() or public.is_business_admin());
create policy "Admins manage profiles" on public.profiles for all to authenticated
using (public.is_business_admin()) with check (public.is_business_admin());

-- Minimal grants; RLS remains the row-level gate.
grant usage on schema public to anon, authenticated;
grant insert on public.bookings to anon, authenticated;
grant select, update on public.bookings to authenticated;
grant select, insert, update, delete on public.customers, public.categories, public.products,
  public.transactions, public.transaction_items, public.cash_accounts, public.payments,
  public.expenses, public.stock_movements, public.profiles to authenticated;

commit;
