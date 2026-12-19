import test from "node:test";
import assert from "node:assert/strict";
import { buildRecordPayload } from "../lib/forms.js";

const productFields = [
  ["name", "Nama", "text", true],
  ["category_id", "Kategori", "select-categories"],
  ["sku", "SKU / Kode", "text"],
  ["description", "Deskripsi", "textarea"],
  ["item_type", "Jenis", "select", true, ["goods", "service"]],
  ["unit", "Satuan", "text"],
  ["selling_price", "Harga jual (angka dasar)", "number", true],
  ["price_type", "Jenis tampilan harga", "select", true, ["fixed", "starting_at", "range", "consultation"]],
  ["price_display", "Label harga katalog", "text"],
  ["image_url", "URL foto produk", "text"],
  ["cost_price", "Harga modal", "number"],
  ["track_stock", "Pantau stok", "checkbox"],
  ["current_stock", "Stok awal", "number"],
  ["is_active", "Aktif", "checkbox"]
];

function buildProduct(values, checked = {}) {
  return buildRecordPayload(
    productFields,
    key => values[key] ?? "",
    key => Boolean(checked[key])
  );
}

test("payload keeps empty NOT NULL text fields as empty strings", () => {
  const payload = buildProduct({
    name: "  Produk Uji  ",
    item_type: "goods",
    selling_price: "15000",
    price_type: "fixed"
  });

  assert.equal(payload.name, "Produk Uji");
  assert.equal(payload.description, "");
  assert.equal(payload.unit, "");
  assert.equal(payload.price_display, "");
  assert.equal(payload.image_url, "");
});

test("payload sends null for optional unique or foreign key fields when empty", () => {
  const payload = buildProduct({
    name: "Produk Uji",
    item_type: "goods",
    selling_price: "1000",
    price_type: "fixed",
    sku: "   ",
    category_id: ""
  });

  assert.equal(payload.sku, null);
  assert.equal(payload.category_id, null);
});

test("payload keeps non-empty optional fields trimmed", () => {
  const payload = buildProduct({
    name: "Produk Uji",
    item_type: "goods",
    selling_price: "1000",
    price_type: "fixed",
    sku: "  SKU-1 ",
    description: "  Deskripsi  ",
    category_id: "cat-1"
  });

  assert.equal(payload.sku, "SKU-1");
  assert.equal(payload.description, "Deskripsi");
  assert.equal(payload.category_id, "cat-1");
});

test("payload converts numbers and checkboxes correctly", () => {
  const payload = buildProduct(
    {
      name: "Produk Uji",
      item_type: "goods",
      selling_price: "15000.5",
      price_type: "fixed",
      cost_price: "",
      current_stock: "0"
    },
    { track_stock: true, is_active: true }
  );

  assert.equal(payload.selling_price, 15000.5);
  assert.equal(payload.cost_price, 0);
  assert.equal(payload.current_stock, 0);
  assert.equal(payload.track_stock, true);
  assert.equal(payload.is_active, true);
});

test("payload handles empty number as zero", () => {
  const payload = buildProduct({
    name: "Jasa",
    item_type: "service",
    selling_price: "25000",
    price_type: "starting_at"
  });

  assert.equal(payload.cost_price, 0);
  assert.equal(payload.current_stock, 0);
  assert.equal(payload.track_stock, false);
  assert.equal(payload.is_active, false);
});
