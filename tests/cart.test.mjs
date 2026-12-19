import test from "node:test";
import assert from "node:assert/strict";
import { addCartItem, cartSubtotal, cartTotals, removeCartItem, updateCartQty } from "../lib/cart.js";

const goods = {
  id: "p1",
  name: "Produk A",
  sku: "A-1",
  selling_price: 10000,
  track_stock: true,
  current_stock: 5
};

const service = {
  id: "s1",
  name: "Jasa B",
  sku: null,
  selling_price: 50000,
  track_stock: false,
  current_stock: 0
};

test("cart: adding a product creates a nota line with pricing snapshot", () => {
  const result = addCartItem([], goods, 2);
  assert.equal(result.error, false);
  assert.equal(result.cart.length, 1);
  assert.deepEqual(result.cart[0], {
    id: "p1",
    name: "Produk A",
    sku: "A-1",
    price: 10000,
    qty: 2,
    track_stock: true,
    stock: 5
  });
});

test("cart: adding the same product merges quantities and respects stock", () => {
  let result = addCartItem([], goods, 2);
  result = addCartItem(result.cart, goods, 1);
  assert.equal(result.cart.length, 1);
  assert.equal(result.cart[0].qty, 3);

  const rejected = addCartItem(result.cart, goods, 3);
  assert.equal(rejected.error, true);
  assert.match(rejected.message, /Stok Produk A tidak cukup/);
  assert.equal(rejected.cart[0].qty, 3, "rejected add must not change the cart");
});

test("cart: services are not capped by stock", () => {
  const result = addCartItem([], service, 12);
  assert.equal(result.error, false);
  assert.equal(result.cart[0].qty, 12);
});

test("cart: rejects missing product and non-positive quantity", () => {
  assert.equal(addCartItem([], null, 1).error, true);
  assert.equal(addCartItem([], goods, 0).error, true);
  assert.equal(addCartItem([], goods, -2).error, true);
  assert.equal(addCartItem([], goods, "abc").error, true);
});

test("cart: updateCartQty clamps to available stock and notifies", () => {
  const { cart } = addCartItem([], goods, 1);
  const result = updateCartQty(cart, 0, 99);
  assert.equal(result.cart[0].qty, 5);
  assert.match(result.message, /melebihi stok \(5\)/);

  const belowMin = updateCartQty(cart, 0, 0);
  assert.equal(belowMin.cart[0].qty, 0.001);
  assert.equal(updateCartQty(cart, 9, 1).cart[0].qty, 1, "unknown index is a no-op");
});

test("cart: removeCartItem removes only the targeted line", () => {
  const first = addCartItem([], goods, 1).cart;
  const second = addCartItem(first, service, 2).cart;
  assert.equal(removeCartItem(second, 0).length, 1);
  assert.equal(removeCartItem(second, 0)[0].id, "s1");
  assert.equal(removeCartItem(second, 5).length, 2);
});

test("cart: totals clamp discount between zero and subtotal", () => {
  const first = addCartItem([], goods, 2).cart;
  const cart = addCartItem(first, service, 1).cart;
  assert.equal(cartSubtotal(cart), 70000);
  assert.deepEqual(cartTotals(cart, 5000), { subtotal: 70000, discount: 5000, total: 65000 });
  assert.deepEqual(cartTotals(cart, 999999), { subtotal: 70000, discount: 70000, total: 0 });
  assert.deepEqual(cartTotals(cart, -1000), { subtotal: 70000, discount: 0, total: 70000 });
  assert.deepEqual(cartTotals(cart, "abc"), { subtotal: 70000, discount: 0, total: 70000 });
});
