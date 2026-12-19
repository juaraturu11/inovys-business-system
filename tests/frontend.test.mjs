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

test("POS is one card with nota columns and an inline add-item form below the table", () => {
  const app = readApp();
  const pos = matchOrEmpty(app, /async function posPage\(\)\{[\s\S]*?\n\}/);
  assert.notEqual(pos, "", "posPage missing");

  assert.equal((pos.match(/class="panel pos-card"/g) ?? []).length, 1, "expected a single card");
  assert.doesNotMatch(pos, /pos-layout/);
  assert.match(pos, /<th>Daftar Item<\/th><th>Qty<\/th><th>Harga<\/th>/);
  assert.match(pos, /id="cartRows"[\s\S]*?class="pos-add"[\s\S]*?id="posProduct"[\s\S]*?id="addItem"/,
    "add-item form must sit below the nota table");

  const table = matchOrEmpty(pos, /<table class="pos-table">[\s\S]*?<\/table>/);
  assert.match(table, /<tbody id="cartRows"><\/tbody>/);
  assert.match(pos, /data-remove=/, "nota rows must keep a remove action");
  assert.match(pos, /money\(x\.qty\*x\.price\)/, "Harga column should show line total");
  assert.match(pos, /@ '\+money\(x\.price\)/, "unit price should be shown under the item name");
});

test("POS auto-selects the cash account but still allows changing it", () => {
  const app = readApp();
  const pos = matchOrEmpty(app, /async function posPage\(\)\{[\s\S]*?\n\}/);
  assert.match(app, /import\s*\{[^}]*addCartItem[^}]*\}\s*from\s*["']\.\/lib\/cart\.js["']/);
  assert.match(pos, /localStorage\.getItem\("inovys_pos_account"\)/);
  assert.match(pos, /defaultAccount=state\.cashAccounts\.find\(a=>a\.id===rememberedAccount\)\|\|state\.cashAccounts\[0\]/);
  assert.match(pos, /a\.id===defaultAccount\?\.id\?' selected':''/);
  assert.doesNotMatch(pos, /<option value="">Pilih akun kas<\/option>/);
  assert.match(pos, /Belum ada akun kas aktif/);
});

test("POS add-item form supports button and Enter, and qty is clamped to stock", () => {
  const app = readApp();
  const pos = matchOrEmpty(app, /async function posPage\(\)\{[\s\S]*?\n\}/);
  assert.match(pos, /id="addItem"/);
  assert.match(pos, /e\.key==="Enter"/);
  assert.match(pos, /addCartItem\(state\.cart,product,\$\("#posQty"\)\.value\)/);
  assert.match(pos, /updateCartQty\(state\.cart/);
});

