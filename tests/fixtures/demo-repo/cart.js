export function totalCents(items, discountPercent = 0) {
  const subtotal = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
  return subtotal - Math.round(subtotal * discountPercent);
}
