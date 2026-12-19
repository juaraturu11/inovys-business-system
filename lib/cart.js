// Pure cart helpers for the POS page. Keeping them free of DOM access makes
// stock checks, merging and totals testable with `node --test`.

export function cartSubtotal(cart) {
  return cart.reduce((sum, line) => sum + line.qty * line.price, 0);
}

export function cartTotals(cart, discountInput) {
  const subtotal = cartSubtotal(cart);
  const requested = Number(discountInput);
  const discount = Math.min(subtotal, Math.max(0, Number.isFinite(requested) ? requested : 0));
  return { subtotal, discount, total: subtotal - discount };
}

export function addCartItem(cart, product, rawQuantity = 1) {
  if (!product) {
    return { cart, error: true, message: "Pilih produk atau layanan terlebih dahulu." };
  }

  const quantity = Number(rawQuantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { cart, error: true, message: "Jumlah item harus lebih dari nol." };
  }

  const existing = cart.find((line) => line.id === product.id);
  const nextQuantity = (existing ? existing.qty : 0) + quantity;
  const stock = Number(product.current_stock);

  if (product.track_stock && nextQuantity > stock) {
    return {
      cart,
      error: true,
      message: "Stok " + product.name + " tidak cukup. Tersedia " + stock + "."
    };
  }

  if (existing) {
    return {
      cart: cart.map((line) => (line.id === product.id ? { ...line, qty: nextQuantity } : line)),
      error: false,
      message: ""
    };
  }

  return {
    cart: [
      ...cart,
      {
        id: product.id,
        name: product.name,
        sku: product.sku,
        price: Number(product.selling_price),
        qty: quantity,
        track_stock: Boolean(product.track_stock),
        stock
      }
    ],
    error: false,
    message: ""
  };
}

export function updateCartQty(cart, index, rawQuantity) {
  const line = cart[index];
  if (!line) return { cart, message: "" };

  const parsed = Number(rawQuantity);
  let qty = Math.max(0.001, Number.isFinite(parsed) && parsed > 0 ? parsed : 0.001);
  let message = "";

  if (line.track_stock && qty > line.stock) {
    qty = line.stock;
    message = "Jumlah " + line.name + " melebihi stok (" + line.stock + ").";
  }

  return {
    cart: cart.map((item, itemIndex) => (itemIndex === index ? { ...item, qty } : item)),
    message
  };
}

export function removeCartItem(cart, index) {
  return cart.filter((_, itemIndex) => itemIndex !== index);
}
