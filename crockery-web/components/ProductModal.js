"use client";
import { useState } from "react";
import { formatRs, perPiece } from "../lib/products";

export default function ProductModal({ product, onClose, onAdd }) {
  const [variantIndex, setVariantIndex] = useState(
    Math.max(0, product.variants.findIndex((v) => v.oldPrice))
  );
  const [color, setColor] = useState(product.colors[0]);
  const [qty, setQty] = useState(1);
  const variant = product.variants[variantIndex];

  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={product.name}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="eyebrow">{product.category} · {product.material}</span>
          <button className="btn ghost" onClick={onClose}>✕ Close</button>
        </div>
        <div className="modal-grid" style={{ marginTop: 12 }}>
          <div>
            <img className="detail" src={product.image} alt={product.name} />
            <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>{product.care}</p>
          </div>
          <div>
            <h2>{product.name}</h2>
            <p className="muted">{product.description}</p>
            <p><b>Set size</b></p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {product.variants.map((v, i) => (
                <button key={v.pieces} className={`variant-btn ${i === variantIndex ? "active" : ""}`} onClick={() => setVariantIndex(i)}>
                  <b>{v.pieces} pieces</b><br />{formatRs(v.price)} · {formatRs(perPiece(v))}/pc
                  {v.oldPrice && <><br /><span className="old">{formatRs(v.oldPrice)}</span></>}
                </button>
              ))}
            </div>
            <p style={{ marginTop: 16 }}><b>Colour</b></p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {product.colors.map((c) => (
                <button key={c} className={`swatch ${c === color ? "active" : ""}`} onClick={() => setColor(c)} title={c} aria-label={c}>{c.slice(0, 1)}</button>
              ))}
              <span className="muted">{color}</span>
            </div>
            <p style={{ marginTop: 16 }}><b>What&apos;s included</b></p>
            <ul style={{ margin: "6px 0", paddingLeft: 20 }}>
              {product.contents.map((c) => <li key={c}>{c}</li>)}
            </ul>
            {product.stock <= 8 && <p className="low">Only {product.stock} left — order soon.</p>}
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
              <span className="qty">
                <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <b>{qty}</b>
                <button onClick={() => setQty(qty + 1)}>+</button>
              </span>
              <span className="price">{formatRs(variant.price * qty)}</span>
            </div>
            <button className="btn full" style={{ marginTop: 14 }} onClick={() => { onAdd(product, variant, color, qty); onClose(); }}>
              Add to cart — {formatRs(variant.price * qty)}
            </button>
            <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Cash on delivery · Fragile-safe packing · Breakage cover</p>
          </div>
        </div>
      </div>
    </div>
  );
}
