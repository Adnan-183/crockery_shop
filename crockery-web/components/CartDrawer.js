"use client";
import { formatRs } from "../lib/products";

export const FRAGILE_FEE = 350;
export const FREE_DELIVERY_OVER = 15000;
export const GIFT_FEE = 499;

export function cartTotals(cart, gift) {
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const fragile = subtotal === 0 || subtotal >= FREE_DELIVERY_OVER ? 0 : FRAGILE_FEE;
  const giftFee = gift ? GIFT_FEE : 0;
  return { subtotal, fragile, giftFee, total: subtotal + fragile + giftFee };
}

export default function CartDrawer({ cart, gift, setGift, onClose, onQty, onRemove, onCheckout }) {
  const t = cartTotals(cart, gift);
  return (
    <>
      <div className="overlay" onClick={onClose} style={{ background: "rgba(30,20,10,.35)" }} />
      <aside className="drawer" aria-label="Shopping cart">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2>Your cart</h2>
          <button className="btn ghost" onClick={onClose}>✕ Close</button>
        </div>
        {cart.length === 0 ? (
          <p className="muted">Your cart is empty. Add a dinner set to get started.</p>
        ) : (
          <>
            {cart.map((item) => (
              <div key={item.key} style={{ borderBottom: "1px solid var(--border)", padding: "14px 0" }}>
                <div style={{ display: "flex", gap: 12 }}>
                  <img src={item.image} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10 }} />
                  <div style={{ flex: 1 }}>
                    <b>{item.name}</b>
                    <p className="muted" style={{ fontSize: 13 }}>{item.pieces} pieces · {item.color}</p>
                    <p>{formatRs(item.price)} each</p>
                  </div>
                  <button className="btn ghost" onClick={() => onRemove(item.key)}>Remove</button>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                  <span className="qty">
                    <button onClick={() => onQty(item.key, -1)}>−</button><b>{item.qty}</b><button onClick={() => onQty(item.key, 1)}>+</button>
                  </span>
                  <b>{formatRs(item.price * item.qty)}</b>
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
            <button className="btn full" style={{ marginTop: 16 }} onClick={onCheckout}>Checkout — Cash on Delivery</button>
          </>
        )}
      </aside>
    </>
  );
}
