import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrationsDir, readMigrations } from "./helpers.mjs";

const ownerId = "00000000-0000-0000-0000-000000000001";
const adminId = "00000000-0000-0000-0000-000000000002";
const cashierId = "00000000-0000-0000-0000-000000000003";
const productionId = "00000000-0000-0000-0000-000000000004";

let db;
let cashAccountId;
let customerId;
let goodsId;
let serviceId;

async function asUser(userId, role = "authenticated") {
  await db.exec("reset role;");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId || ""]);
  if (role) await db.exec(`set role ${role};`);
}

async function expectError(sql, params, pattern) {
  try {
    await db.query(sql, params ?? undefined);
  } catch (error) {
    if (pattern) assert.match(error.message, pattern);
    return error;
  }
  throw new Error("expected query to fail: " + sql.slice(0, 80));
}

function posCall() {
  return `select * from public.create_pos_transaction($1,$2,$3,$4::jsonb,$5,$6::uuid,$7)`;
}

before(async () => {
  db = new PGlite();

  // Minimal Supabase-like environment: roles, auth schema and JWT uid lookup.
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);

  const { files } = readMigrations();
  for (const file of files) {
    // pgcrypto is unavailable in PGlite; gen_random_uuid() is built into Postgres 13+.
    const sql = readFileSync(join(migrationsDir, file), "utf8")
      .replace(/create extension if not exists pgcrypto;/gi, "");
    await db.exec(sql);
  }

  await db.query(
    "insert into auth.users(id) values ($1), ($2), ($3), ($4)",
    [ownerId, adminId, cashierId, productionId]
  );
  await db.query(
    `insert into public.profiles(user_id, full_name, role, is_active) values
     ($1,'Owner','owner',true),
     ($2,'Admin','admin',true),
     ($3,'Kasir','cashier',true),
     ($4,'Produksi','production',true)`,
    [ownerId, adminId, cashierId, productionId]
  );

  cashAccountId = (await db.query(
    "insert into public.cash_accounts(name, account_type, opening_balance) values ('Kas Utama','cash',0) returning id"
  )).rows[0].id;
  customerId = (await db.query(
    "insert into public.customers(full_name, phone) values ('Pelanggan Uji','0812') returning id"
  )).rows[0].id;
  goodsId = (await db.query(
    "insert into public.products(name, item_type, selling_price, cost_price, track_stock, current_stock) values ('Produk A','goods',10000,6000,true,10) returning id"
  )).rows[0].id;
  serviceId = (await db.query(
    "insert into public.products(name, item_type, selling_price, cost_price, track_stock, current_stock) values ('Jasa B','service',50000,0,false,0) returning id"
  )).rows[0].id;
});

after(async () => {
  await db?.close();
});

test("catalog: admin can insert product with empty description/unit/sku from fixed form payload", async () => {
  await asUser(adminId);
  const row = (await db.query(
    `insert into public.products(name, item_type, selling_price, description, unit, price_type, price_display, image_url, sku, category_id)
     values ('Produk Baru','goods',15000,'','','fixed','','',null,null) returning id`
  )).rows[0];
  assert.ok(row.id);
});

test("catalog: empty description is still rejected if sent as null (regression guard)", async () => {
  await asUser(adminId);
  await expectError(
    "insert into public.products(name, item_type, selling_price, description) values ('X','goods',1,null)",
    null,
    /not-null|null value/
  );
});

test("POS: owner sale with duplicate lines, discount, partial payment and stock decrement", async () => {
  await asUser(ownerId);
  const items = [
    { product_id: goodsId, quantity: 2 },
    { product_id: goodsId, quantity: 1 },
    { product_id: serviceId, quantity: 1 }
  ];
  const tx = (await db.query(posCall(), [
    customerId, 5000, "uji", JSON.stringify(items), 20000, cashAccountId, "cash"
  ])).rows[0];

  // subtotal = 3*10000 + 50000 = 80000; discount 5000; total 75000; paid 20000
  assert.equal(Number(tx.subtotal), 80000);
  assert.equal(Number(tx.discount_amount), 5000);
  assert.equal(Number(tx.grand_total), 75000);
  assert.equal(tx.status, "posted");
  assert.equal(tx.source, "pos");

  const itemsRows = (await db.query(
    "select quantity, unit_price, discount_amount, line_total from public.transaction_items where transaction_id=$1 order by created_at",
    [tx.id]
  )).rows;
  assert.equal(itemsRows.length, 3);
  assert.equal(itemsRows.reduce((sum, row) => sum + Number(row.discount_amount), 0), 5000);
  for (const row of itemsRows) {
    assert.ok(Number(row.discount_amount) <= Number(row.quantity) * Number(row.unit_price) + 0.001);
  }
  assert.equal(itemsRows.reduce((sum, row) => sum + Number(row.line_total), 0), 75000);

  const payments = (await db.query(
    "select amount, payment_status from public.payments where transaction_id=$1",
    [tx.id]
  )).rows;
  assert.equal(payments.length, 1);
  assert.equal(Number(payments[0].amount), 20000);
  assert.equal(payments[0].payment_status, "confirmed");

  const product = (await db.query("select current_stock from public.products where id=$1", [goodsId])).rows[0];
  assert.equal(Number(product.current_stock), 7);

  const movements = (await db.query(
    "select movement_type, quantity_delta, transaction_item_id from public.stock_movements where product_id=$1 order by created_at",
    [goodsId]
  )).rows;
  assert.equal(movements.length, 2);
  assert.ok(movements.every(m => m.movement_type === "sale" && m.transaction_item_id));
  assert.equal(movements.reduce((sum, m) => sum + Number(m.quantity_delta), 0), -3);
});

test("POS: rejects duplicate lines whose combined quantity exceeds stock", async () => {
  await asUser(ownerId);
  const before = (await db.query("select count(*)::int as c from public.transactions")).rows[0].c;
  const items = [
    { product_id: goodsId, quantity: 5 },
    { product_id: goodsId, quantity: 5 }
  ];
  await expectError(
    posCall(),
    [null, 0, "", JSON.stringify(items), 0, cashAccountId, "cash"],
    /Stok .* tidak cukup/
  );
  const after = (await db.query("select count(*)::int as c from public.transactions")).rows[0].c;
  assert.equal(after, before);
  const stock = (await db.query("select current_stock from public.products where id=$1", [goodsId])).rows[0].current_stock;
  assert.equal(Number(stock), 7);
});

test("POS: rejects payment above total", async () => {
  await asUser(ownerId);
  await expectError(
    posCall(),
    [null, 0, "", JSON.stringify([{ product_id: serviceId, quantity: 1 }]), 60000, cashAccountId, "cash"],
    /Pembayaran harus/
  );
});

test("POS: zero payment creates no payment row and service keeps stock untouched", async () => {
  await asUser(ownerId);
  const tx = (await db.query(posCall(), [
    null, 60000, "diskon penuh", JSON.stringify([{ product_id: serviceId, quantity: 1 }]), 0, cashAccountId, "cash"
  ])).rows[0];
  assert.equal(Number(tx.grand_total), 0);
  assert.equal(Number(tx.discount_amount), 50000);

  const payments = (await db.query(
    "select count(*)::int as c from public.payments where transaction_id=$1",
    [tx.id]
  )).rows[0].c;
  assert.equal(payments, 0);

  const movements = (await db.query(
    "select count(*)::int as c from public.stock_movements where transaction_item_id in (select id from public.transaction_items where transaction_id=$1)",
    [tx.id]
  )).rows[0].c;
  assert.equal(movements, 0);
});

test("POS: rejects production role and unauthenticated callers", async () => {
  await asUser(productionId);
  await expectError(
    posCall(),
    [null, 0, "", JSON.stringify([{ product_id: serviceId, quantity: 1 }]), 0, cashAccountId, "cash"],
    /Akses ditolak/
  );

  await asUser(null, "anon");
  await expectError(
    posCall(),
    [null, 0, "", JSON.stringify([{ product_id: serviceId, quantity: 1 }]), 0, cashAccountId, "cash"],
    /permission denied|Akses ditolak/
  );
});

test("POS: cashier can complete a sale", async () => {
  await asUser(cashierId);
  const tx = (await db.query(posCall(), [
    null, 0, "", JSON.stringify([{ product_id: serviceId, quantity: 1 }]), 50000, cashAccountId, "qris"
  ])).rows[0];
  assert.equal(Number(tx.grand_total), 50000);
});

test("stock: cashier can insert a movement and the definer trigger updates product stock", async () => {
  await asUser(cashierId);
  const before = Number((await db.query(
    "select current_stock from public.products where id=$1",
    [goodsId]
  )).rows[0].current_stock);
  await db.query(
    "insert into public.stock_movements(product_id, movement_type, quantity_delta, unit_cost, notes) values ($1,'purchase',5,6000,'restock')",
    [goodsId]
  );
  const after = Number((await db.query(
    "select current_stock from public.products where id=$1",
    [goodsId]
  )).rows[0].current_stock);
  assert.equal(after, before + 5);
});

test("RLS: cashier cannot manage products", async () => {
  await asUser(cashierId);
  await expectError(
    "insert into public.products(name, item_type, selling_price) values ('Ilegal','goods',1)",
    null,
    /row-level security|permission denied/
  );
});

test("RLS: anonymous can submit booking only with the default waiting status", async () => {
  await asUser(null, "anon");
  await db.query(
    "insert into public.bookings(customer_name, customer_phone, service_type) values ('Tamu','0813','Seserahan')"
  );
  await db.exec("reset role;");
  const row = (await db.query(
    "select status, booking_code from public.bookings where customer_name='Tamu' order by created_at desc limit 1"
  )).rows[0];
  assert.equal(row.status, "Menunggu Konfirmasi");
  assert.match(row.booking_code, /^BKG-/);

  await asUser(null, "anon");
  await expectError(
    "insert into public.bookings(customer_name, customer_phone, service_type, status) values ('Tamu','0813','Seserahan','Selesai')",
    null,
    /row-level security|violates/
  );
});

test("RLS: anonymous cannot read business tables", async () => {
  await asUser(null, "anon");
  await expectError("select * from public.products", null, /permission denied/);
  await expectError("select * from public.bookings", null, /permission denied/);
});

test("summary: get_business_summary matches real totals and Asia/Jakarta today window", async () => {
  await db.exec("reset role;");
  await db.query("insert into public.expenses(category, description, amount) values ('Operasional','Listrik',3000)");

  await asUser(adminId);
  const summary = (await db.query("select public.get_business_summary() as s")).rows[0].s;

  await db.exec("reset role;");
  const totals = (await db.query(`
    select
      coalesce((select sum(grand_total) from public.transactions where status='posted'),0) as total_sales,
      coalesce((select sum(p.amount) from public.payments p join public.transactions t on t.id=p.transaction_id where p.payment_status='confirmed' and t.status='posted'),0) as total_payments,
      coalesce((select sum(amount) from public.expenses),0) as total_expenses
  `)).rows[0];

  assert.equal(Number(summary.total_sales), Number(totals.total_sales));
  assert.equal(Number(summary.total_payments), Number(totals.total_payments));
  assert.equal(Number(summary.total_expenses), Number(totals.total_expenses));
  assert.equal(Number(summary.outstanding), Math.max(0, Number(totals.total_sales) - Number(totals.total_payments)));
  assert.equal(Number(summary.today_sales), Number(totals.total_sales));
  assert.ok(Number(summary.total_transactions) >= 3);
});
