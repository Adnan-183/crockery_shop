// WhatsApp click-to-chat helpers (https://wa.me). No API or account needed:
// the link opens WhatsApp (app or web) with the message typed in, and the
// person still presses Send themselves.
import { formatRs } from "./products";

/**
 * Digits wa.me expects: country code + number, no "+" or leading zero.
 * "+92 300 1234567" → "923001234567"; Pakistani local "0300-1234567" → "923001234567".
 */
export function waDigits(phone, defaultCountryCode = "92") {
  let d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = defaultCountryCode + d.slice(1);
  return d;
}

export function waLink(phone, text) {
  const digits = waDigits(phone);
  const qs = text ? `?text=${encodeURIComponent(text)}` : "";
  return digits ? `https://wa.me/${digits}${qs}` : `https://wa.me/${qs}`;
}

/** Customer → store: "I'd like to order …" from the product dialog or the cart. */
export function productOrderMessage(storeName, lines) {
  const items = lines
    .map((l) => `• ${l.name}${l.variant ? ` — ${l.variant}` : ""} × ${l.qty} (${formatRs(l.price * l.qty)})`)
    .join("\n");
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  return `Assalam o Alaikum ${storeName}, I'd like to order:\n${items}\nTotal: ${formatRs(total)}\n\nMy name:\nDelivery address:`;
}

const STATUS_LINE = {
  PENDING: "We've received your order and will confirm it shortly.",
  CONFIRMED: "Your order is confirmed ✅",
  PROCESSING: "We're preparing your order.",
  PACKED: "Your order is packed and ready to ship 📦",
  SHIPPED: "Your order is on its way 🚚",
  DELIVERED: "Your order has been delivered. Thank you for shopping with us!",
  CANCELLED: "Your order has been cancelled.",
};

/** Store → customer: order summary in the current status, for the admin "Message" button. */
export function orderStatusMessage(order, storeName) {
  const name = order.customer?.firstName || order.customer?.name || "";
  const items = (order.items || [])
    .map((i) => `• ${i.productName}${i.variantName && i.variantName !== i.productName ? ` (${i.variantName.replace(`${i.productName} - `, "")})` : ""} × ${i.quantity}`)
    .join("\n");
  const total = Number(order.totals?.total ?? order.total ?? 0);
  const ap = order.advancePayment;
  const due = ap && ap.status === "VERIFIED" ? total - Number(ap.amount || 0) : total;
  const addr = order.shippingAddress || {};
  const lines = [
    `Assalam o Alaikum${name ? ` ${name}` : ""},`,
    "",
    `${STATUS_LINE[order.status] || "Here's an update on your order."}`,
    `Order: ${order.orderNumber}`,
    items && `\n${items}`,
    "",
    `Total: ${formatRs(total)}`,
    ap && ap.status === "VERIFIED" ? `Advance received: ${formatRs(Number(ap.amount || 0))}` : null,
    order.status !== "CANCELLED" && order.status !== "DELIVERED" ? `To pay on delivery: ${formatRs(Math.max(0, due))}` : null,
    addr.city && order.status !== "CANCELLED" ? `Delivery to: ${[addr.addressLine1, addr.city].filter(Boolean).join(", ")}` : null,
    "",
    `— ${storeName}`,
  ];
  return lines.filter((l) => l !== null && l !== undefined && l !== false).join("\n").replace(/\n{3,}/g, "\n\n");
}
