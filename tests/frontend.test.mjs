import test from "node:test";
import assert from "node:assert/strict";
import { readApp, matchOrEmpty } from "./helpers.mjs";

test("form payload uses shared builder instead of turning every empty field into null", () => {
  const app = readApp();
  assert.match(app, /import\s*\{\s*buildRecordPayload\s*\}\s*from\s*["']\.\/lib\/forms\.js["']/);
  assert.match(app, /buildRecordPayload\(/);
  assert.doesNotMatch(app, /payload\[k\]=fd\.get\(k\)\|\|null/);
});

test("POS sends only product id and quantity to the RPC", () => {
  const app = readApp();
  const itemsBlock = matchOrEmpty(app, /const items=state\.cart\.map\([\s\S]*?\}\);/);
  assert.notEqual(itemsBlock, "", "POS items mapping missing");
  assert.match(itemsBlock, /product_id/);
  assert.match(itemsBlock, /quantity/);
  assert.doesNotMatch(itemsBlock, /discount_amount/, "discount allocation must happen server-side");
  assert.doesNotMatch(itemsBlock, /remainingDiscount/);
});

test("dashboard and reports use get_business_summary instead of capped row sums", () => {
  const app = readApp();
  const calls = app.match(/rpc\("get_business_summary"\)/g) ?? [];
  assert.ok(calls.length >= 2, `expected dashboard and reports to call summary RPC, found ${calls.length}`);

  const dashboard = matchOrEmpty(app, /async function dashboard\(\)\{[\s\S]*?\n\}/);
  assert.doesNotMatch(dashboard, /loadRows\("transactions"/);
  assert.doesNotMatch(dashboard, /loadRows\("payments"/);
  assert.doesNotMatch(dashboard, /loadRows\("expenses"/);
  assert.match(dashboard, /limit\(8\)/, "recent transactions should be queried separately with limit 8");

  const reports = matchOrEmpty(app, /async function reportsPage\(\)\{[\s\S]*?\n\}/);
  assert.doesNotMatch(reports, /loadRows\(/);
  assert.match(reports, /get_business_summary/);
});

test("payments table resolves transaction ids to transaction codes", () => {
  const app = readApp();
  assert.match(app, /txCodes/);
  assert.match(app, /transaction_code/);
});

test("booking count uses a head count query instead of loading 100 rows", () => {
  const app = readApp();
  const dashboard = matchOrEmpty(app, /async function dashboard\(\)\{[\s\S]*?\n\}/);
  assert.match(dashboard, /count:\s*["']exact["']/);
  assert.match(dashboard, /head:\s*true/);
});
