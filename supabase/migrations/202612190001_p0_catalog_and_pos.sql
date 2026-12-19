-- Inovy's.id P0 fixes:
--   1. catalog price-label columns used by the product form and POS
--   2. stock ledger trigger that can update products for cashiers
--   3. atomic POS transaction RPC with server-side pricing, discounts and stock checks
--   4. accurate business summary for dashboard and reports
-- Migration: 202612190001_p0_catalog_and_pos

begin;

-- 1) Catalog columns used by the staff product form and POS price labels.
alter table public.products
  add column if not exists price_type text not null default 'fixed',
  add column if not exists price_display text not null default '',
  add column if not exists image_url text not null default '';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_price_type_check'
  ) then
    alter table public.products
      add constraint products_price_type_check
      check (price_type in ('fixed', 'starting_at', 'range', 'consultation'));
  end if;
end $$;

update public.products set price_display = '' where price_display is null;

-- 2) Stock ledger trigger must be able to update products even when a cashier
--    records a movement. The ledger remains the source of truth for stock.
create or replace function public.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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

-- 3) Atomic POS sale. Prices, discounts and stock checks are resolved on the
--    server; the client only sends product ids and quantities.
--    Older projects may have this function returning jsonb, which CREATE OR
--    REPLACE cannot change, so drop the previous signature first.
drop function if exists public.create_pos_transaction(uuid, numeric, text, jsonb, numeric, uuid, text);
create or replace function public.create_pos_transaction(
  p_customer_id uuid default null,
  p_discount_amount numeric default 0,
  p_notes text default '',
  p_items jsonb default '[]'::jsonb,
  p_paid_amount numeric default 0,
  p_cash_account_id uuid default null,
  p_payment_method text default 'cash'
)
returns public.transactions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_staff_role();
  v_transaction public.transactions;
  v_product public.products;
  v_item jsonb;
  v_product_id uuid;
  v_quantity numeric;
  v_subtotal numeric(14,2) := 0;
  v_discount numeric(14,2);
  v_total numeric(14,2);
  v_paid numeric(14,2);
  v_remaining numeric(14,2);
  v_line_gross numeric(14,2);
  v_line_discount numeric(14,2);
  v_item_id uuid;
  v_item_ids uuid[] := '{}';
  v_line_grosses numeric[] := '{}';
  v_index integer;
  v_item_count integer;
  v_notes text;
begin
  if v_role is null or v_role not in ('owner', 'admin', 'cashier') then
    raise exception 'Akses ditolak: hanya staf penjualan yang dapat membuat transaksi.'
      using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang transaksi masih kosong.';
  end if;

  if p_cash_account_id is null or not exists (
    select 1 from public.cash_accounts where id = p_cash_account_id and is_active
  ) then
    raise exception 'Pilih akun kas penerimaan yang aktif.';
  end if;

  if coalesce(p_payment_method, '') not in ('cash', 'bank_transfer', 'qris', 'card', 'other') then
    raise exception 'Metode pembayaran tidak valid.';
  end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers where id = p_customer_id
  ) then
    raise exception 'Pelanggan tidak ditemukan.';
  end if;

  if coalesce(p_discount_amount, 0) < 0 then
    raise exception 'Diskon tidak boleh negatif.';
  end if;

  -- Aggregate quantities per product so duplicate cart lines cannot bypass stock checks.
  for v_item in
    select jsonb_build_object(
      'product_id', t.item->>'product_id',
      'quantity', sum((t.item->>'quantity')::numeric)
    )
    from jsonb_array_elements(p_items) as t(item)
    group by t.item->>'product_id'
    order by t.item->>'product_id'
  loop
    v_quantity := (v_item->>'quantity')::numeric;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Jumlah item harus lebih dari nol.';
    end if;

    begin
      v_product_id := (v_item->>'product_id')::uuid;
    exception when others then
      raise exception 'Produk pada keranjang tidak valid.';
    end;

    select * into v_product
    from public.products
    where id = v_product_id and is_active
    for update;

    if not found then
      raise exception 'Produk tidak ditemukan atau sudah tidak aktif.';
    end if;

    if v_product.track_stock and v_product.current_stock < v_quantity then
      raise exception 'Stok % tidak cukup. Tersedia %, diminta %.',
        v_product.name, v_product.current_stock, v_quantity;
    end if;

    v_subtotal := v_subtotal + (v_quantity * v_product.selling_price);
  end loop;

  v_subtotal := round(v_subtotal, 2);
  v_discount := least(greatest(coalesce(p_discount_amount, 0), 0), v_subtotal);
  v_total := v_subtotal - v_discount;
  v_paid := coalesce(p_paid_amount, 0);

  if v_paid < 0 or v_paid > v_total then
    raise exception 'Pembayaran harus antara Rp0 dan total transaksi.';
  end if;

  insert into public.transactions (
    customer_id, source, status, transaction_date, subtotal, discount_amount,
    grand_total, notes, created_by
  ) values (
    p_customer_id, 'pos', 'posted', now(), 0, 0, 0,
    coalesce(p_notes, ''), auth.uid()
  ) returning * into v_transaction;

  v_item_count := jsonb_array_length(p_items);

  for v_index in 0..(v_item_count - 1) loop
    v_item := p_items->v_index;
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;
    v_notes := coalesce(v_item->>'notes', '');

    select * into v_product from public.products where id = v_product_id;

    v_line_gross := round(v_quantity * v_product.selling_price, 2);

    insert into public.transaction_items (
      transaction_id, product_id, item_name, sku_snapshot, quantity,
      unit_price, discount_amount, notes
    ) values (
      v_transaction.id, v_product.id, v_product.name, v_product.sku, v_quantity,
      v_product.selling_price, 0, v_notes
    ) returning id into v_item_id;

    v_item_ids := array_append(v_item_ids, v_item_id);
    v_line_grosses := array_append(v_line_grosses, v_line_gross);

    if v_product.track_stock then
      insert into public.stock_movements (
        product_id, movement_type, quantity_delta, unit_cost,
        transaction_item_id, notes, recorded_by
      ) values (
        v_product.id, 'sale', -v_quantity, v_product.cost_price,
        v_item_id, 'Penjualan ' || v_transaction.transaction_code, auth.uid()
      );
    end if;
  end loop;

  -- Allocate the transaction discount across line items without exceeding any
  -- line gross. Walking backwards guarantees the full discount is allocated.
  v_remaining := v_discount;
  for v_index in reverse v_item_count..1 loop
    v_line_discount := least(v_remaining, v_line_grosses[v_index]);
    if v_line_discount > 0 then
      update public.transaction_items
      set discount_amount = v_line_discount
      where id = v_item_ids[v_index];
      v_remaining := v_remaining - v_line_discount;
    end if;
    exit when v_remaining <= 0;
  end loop;

  if v_paid > 0 then
    insert into public.payments (
      transaction_id, cash_account_id, amount, payment_method,
      payment_status, paid_at, notes, received_by
    ) values (
      v_transaction.id, p_cash_account_id, v_paid, p_payment_method,
      'confirmed', now(), '', auth.uid()
    );
  end if;

  select * into v_transaction from public.transactions where id = v_transaction.id;
  return v_transaction;
end;
$$;

revoke all on function public.create_pos_transaction(uuid, numeric, text, jsonb, numeric, uuid, text) from public, anon;
grant execute on function public.create_pos_transaction(uuid, numeric, text, jsonb, numeric, uuid, text) to authenticated;

-- 4) Accurate summary for dashboard and reports, independent of the 200-row
--    list cap. The "today" boundary follows Asia/Jakarta.
drop function if exists public.get_business_summary();
create or replace function public.get_business_summary()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta';
  v_today_sales numeric(14,2) := 0;
  v_today_payments numeric(14,2) := 0;
  v_today_expenses numeric(14,2) := 0;
  v_total_sales numeric(14,2) := 0;
  v_total_payments numeric(14,2) := 0;
  v_total_expenses numeric(14,2) := 0;
  v_total_transactions bigint := 0;
begin
  select coalesce(sum(grand_total), 0) into v_today_sales
  from public.transactions
  where status = 'posted' and transaction_date >= v_today_start;

  select coalesce(sum(p.amount), 0) into v_today_payments
  from public.payments p
  join public.transactions t on t.id = p.transaction_id
  where p.payment_status = 'confirmed'
    and t.status = 'posted'
    and p.paid_at >= v_today_start;

  select coalesce(sum(amount), 0) into v_today_expenses
  from public.expenses
  where expense_date >= v_today_start;

  select coalesce(sum(grand_total), 0), count(*) into v_total_sales, v_total_transactions
  from public.transactions
  where status = 'posted';

  select coalesce(sum(p.amount), 0) into v_total_payments
  from public.payments p
  join public.transactions t on t.id = p.transaction_id
  where p.payment_status = 'confirmed' and t.status = 'posted';

  select coalesce(sum(amount), 0) into v_total_expenses
  from public.expenses;

  return jsonb_build_object(
    'today_sales', v_today_sales,
    'today_payments', v_today_payments,
    'today_expenses', v_today_expenses,
    'total_sales', v_total_sales,
    'total_payments', v_total_payments,
    'total_expenses', v_total_expenses,
    'outstanding', greatest(v_total_sales - v_total_payments, 0),
    'total_transactions', v_total_transactions
  );
end;
$$;

revoke all on function public.get_business_summary() from public, anon;
grant execute on function public.get_business_summary() to authenticated;

-- Keep booking updated_at current when staff change the status.
drop trigger if exists bookings_set_updated_at on public.bookings;
create trigger bookings_set_updated_at
before update on public.bookings
for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';

commit;
