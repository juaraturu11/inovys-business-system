import test from "node:test";
import assert from "node:assert/strict";
import { readApp, readMigrations, matchOrEmpty, unique } from "./helpers.mjs";

test("migration versions are unique", () => {
  const { files } = readMigrations();
  const versions = files.map(file => file.split("_")[0]);
  assert.equal(new Set(versions).size, versions.length, `duplicate migration versions: ${versions.join(", ")}`);
});

test("bookings base migration runs before business core and defines required columns", () => {
  const { files, byName } = readMigrations();
  const baseFile = "202612170000_bookings_base.sql";
  assert.ok(byName[baseFile], "bookings base migration is missing");
  assert.ok(files.indexOf(baseFile) < files.indexOf("202612180001_business_core.sql"), "bookings base must run before business core");

  const base = byName[baseFile];
  assert.match(base, /create table if not exists public\.bookings/i);
  for (const column of [
    "booking_code",
    "customer_name",
    "customer_phone",
    "service_type",
    "status",
    "event_date",
    "seserahan_details",
    "mahar_details",
    "general_notes",
    "created_at",
    "updated_at"
  ]) {
    assert.match(base, new RegExp(`\\b${column}\\b`), `bookings.${column} missing from base migration`);
  }
  assert.match(base, /status\s+text\s+not null\s+default\s+'Menunggu Konfirmasi'/i);
  assert.match(base, /enable row level security/i);
});

test("products schema includes catalog price label columns", () => {
  const { all } = readMigrations();
  for (const column of ["price_type", "price_display", "image_url"]) {
    assert.match(all, new RegExp(`add column if not exists ${column}`, "i"), `products.${column} missing from migrations`);
  }
  assert.match(all, /price_type in \('fixed', 'starting_at', 'range', 'consultation'\)/i);
});

test("create_pos_transaction is versioned as a hardened definer RPC", () => {
  const { all } = readMigrations();
  const definition = matchOrEmpty(
    all,
    /create or replace function public\.create_pos_transaction[\s\S]*?\$\$;/i
  );
  assert.notEqual(definition, "", "create_pos_transaction definition missing");
  assert.match(definition, /security definer/i);
  assert.match(definition, /set search_path = public, pg_temp/i);
  assert.match(definition, /current_staff_role\(\)/i);
  assert.match(definition, /for update/i);
  assert.match(definition, /track_stock/i);
  assert.match(definition, /stock_movements/i);
  assert.match(definition, /insert into public\.payments/i);

  assert.match(
    all,
    /revoke all on function public\.create_pos_transaction\s*\([\s\S]*?\)\s*from public, anon/i,
    "RPC must not be executable by anon"
  );
  assert.match(
    all,
    /grant execute on function public\.create_pos_transaction\s*\([\s\S]*?\)\s*to authenticated/i,
    "authenticated staff must be able to execute the RPC"
  );
});

test("create_pos_transaction parameters match frontend RPC call", () => {
  const { all } = readMigrations();
  const app = readApp();

  const signature = matchOrEmpty(
    all,
    /create or replace function public\.create_pos_transaction\s*\([\s\S]*?\)\s*returns/i
  );
  assert.notEqual(signature, "", "RPC signature missing");

  const sqlParams = unique([...signature.matchAll(/\b(p_[a-z_]+)\b/g)].map(match => match[1]));
  const call = matchOrEmpty(app, /rpc\("create_pos_transaction",\s*\{[\s\S]*?\}\)/);
  assert.notEqual(call, "", "frontend RPC call missing");
  const frontendParams = unique([...call.matchAll(/\b(p_[a-z_]+)\s*:/g)].map(match => match[1]));

  assert.deepEqual(frontendParams, sqlParams);
});

test("apply_stock_movement is a definer trigger so cashiers can update stock via ledger", () => {
  const { all } = readMigrations();
  const definitions = [
    ...all.matchAll(/create or replace function public\.apply_stock_movement[\s\S]*?\$\$;/gi)
  ];
  const definition = definitions.at(-1)?.[0] ?? "";
  assert.notEqual(definition, "", "apply_stock_movement definition missing");
  assert.match(definition, /security definer/i);
  assert.match(definition, /set search_path = public, pg_temp/i);
});

test("get_business_summary RPC exists and uses Asia/Jakarta day boundary", () => {
  const { all } = readMigrations();
  const definition = matchOrEmpty(
    all,
    /create or replace function public\.get_business_summary[\s\S]*?\$\$;/i
  );
  assert.notEqual(definition, "", "get_business_summary definition missing");
  assert.match(definition, /Asia\/Jakarta/i);
  assert.match(definition, /posted/i);
  assert.match(definition, /confirmed/i);
  assert.match(
    all,
    /grant execute on function public\.get_business_summary\s*\(\)\s*to authenticated/i
  );
});

test("SQL dollar-quoted blocks are balanced", () => {
  const { byName } = readMigrations();
  for (const [file, sql] of Object.entries(byName)) {
    const delimiters = sql.match(/\$\$/g) ?? [];
    assert.equal(delimiters.length % 2, 0, `${file} has unbalanced $$ delimiters`);
  }
});
