"use client";
import { formatRs } from "../lib/products";
import StoreIcon from "./StoreIcon";

export const FRAGILE_FEE = 350;
export const FREE_DELIVERY_OVER = 15000;
export const GIFT_FEE = 499;

// Demo/offline totals only. In live mode the backend subtotal is
// authoritative (see api.js: checkout charges shippingAmount 0) and the
// page passes totals in — fragile/gift are display-only there and are
// NOT added to the amount the backend charges.
export function cartTotals(cart, gift) {
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const fragile = subtotal === 0 || subtotal >= FREE_DELIVERY_OVER ? 0 : FRAGILE_FEE;
  const giftFee = gift ? GIFT_FEE : 0;
  return { subtotal, fragile, giftFee, total: subtotal + fragile + giftFee };
}

export function displayTotals(subtotal, gift) {
  const fragile = subtotal === 0 || subtotal >= FREE_DELIVERY_OVER ? 0 : FRAGILE_FEE;
  const giftFee = gift ? GIFT_FEE : 0;
  return { subtotal, fragile, giftFee, total: subtotal };
}

export default function CartDrawer({ cart, gift, setGift, onClose, onQty, onRemove, onCheckout, totals, totalsNote, cartError }) {
  const t = totals || cartTotals(cart, gift);
  return (
    <>
      <div className="overlay" onClick={onClose} style={{ background: "rgba(30,20,10,.35)" }} />
      <aside className="drawer" aria-label="Shopping cart">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2>Your cart</h2>
          <button className="btn ghost icon-close" onClick={onClose} aria-label="Close"><StoreIcon name="x" size={20} /></button>
        </div>
        {cartError && <p role="alert" style={{ color: "var(--red)", fontWeight: 600 }}>{cartError}</p>}
        {cart.length === 0 ? (
          <p className="muted">Your cart is empty. Add a dinner set to get started.</p>
        ) : (
          <>
            {cart.map((item) => (
              <div key={item.key || item.id} style={{ borderBottom: "1px solid var(--border)", padding: "14px 0" }}>
                <div style={{ display: "flex", gap: 12 }}>
                  {item.image ? (
                    <img src={item.image} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10 }} />
                  ) : null}
                  <div style={{ flex: 1 }}>
                    <b>{item.name}</b>
                    <p className="muted" style={{ fontSize: 13 }}>{[item.size || (item.pieces ? `${item.pieces} pcs` : ""), item.color].filter(Boolean).join(" · ")}</p>
                    <p>{formatRs(item.price)} each</p>
                    {item.isPurchasable === false && (
                      <p className="low">{item.unavailableReason === "INSUFFICIENT_STOCK" ? "Not enough stock for this quantity" : "This item is no longer available"}</p>
                    )}
                  </div>
                  <button className="btn ghost" onClick={() => onRemove(item.id || item.key)}>Remove</button>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                  <span className="qty">
                    <button onClick={() => onQty(item.id || item.key, Math.max(1, item.qty - 1))}>−</button><b>{item.qty}</b><button onClick={() => onQty(item.id || item.key, item.qty + 1)}>+</button>
                  </span>
                  <b>{formatRs(item.lineTotal ?? item.price * item.qty)}</b>
                </div>
              </div>
            ))}
            <label style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center" }}>
              <input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} />
              Gift packaging (+{formatRs(GIFT_FEE)})
            </label>
            <div className="totals">
              <div><span>Subtotal</span><span>{formatRs(t.subtotal)}</span></div>
              <div><span>Fragile delivery {t.fragile === 0 ? "(free over Rs 15,000)" : ""}</span><span>{t.fragile === 0 ? "Free" : formatRs(t.fragile)}</span></div>
              {gift && <div><span>Gift packaging</span><span>{formatRs(t.giftFee)}</span></div>}
              <div className="grand"><span>Total (COD)</span><span>{formatRs(t.total)}</span></div>
            </div>
            {totalsNote && <p className="muted" style={{ fontSize: 13 }}>{totalsNote}</p>}
            <button className="btn full" style={{ marginTop: 16 }} onClick={onCheckout}>Checkout — Cash on Delivery</button>
          </>
        )}
      </aside>
    </>
  );
}
