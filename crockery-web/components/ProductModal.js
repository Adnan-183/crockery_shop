"use client";
import { useEffect, useState } from "react";
import StoreIcon from "./StoreIcon";
import { formatRs } from "../lib/products";
import { productOrderMessage, waLink } from "../lib/whatsapp";

export default function ProductModal({ product, onClose, onAdd, whatsapp, storeName }) {
  const [variantIndex, setVariantIndex] = useState(
    Math.max(0, product.variants.findIndex((v) => v.oldPrice)),
  );
  const [qty, setQty] = useState(1);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const variant = product.variants[variantIndex];
  if (!variant) return null;
  const perPiece = (v) => (v.pieces > 1 ? ` · ${formatRs(Math.round(v.price / v.pieces))} each` : "");

  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={product.name}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="eyebrow">{product.category}{product.material && product.material !== "—" ? ` · ${product.material}` : ""}</span>
          <button className="btn ghost icon-close" onClick={onClose} aria-label="Close"><StoreIcon name="x" size={20} /></button>
        </div>
        <div className="modal-grid" style={{ marginTop: 12 }}>
          <div>
            {product.image ? (
              <img className="detail" src={product.image} alt={product.imageAlt || product.name} />
            ) : null}
            {product.care ? (
              <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>{product.care}</p>
            ) : null}
          </div>
          <div>
            <h2>{product.name}</h2>
            <p className="muted">{product.description}</p>
            <p><b>Choose a size</b></p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {product.variants.map((v, i) => (
                <button key={v.id} className={`variant-btn ${i === variantIndex ? "active" : ""}`} onClick={() => setVariantIndex(i)}>
                  <b>{v.size || `${v.pieces} pcs`}{v.color ? ` · ${v.color}` : ""}</b><br />{formatRs(v.price)}{perPiece(v)}
                  {v.oldPrice && <><br /><span className="old">{formatRs(v.oldPrice)}</span></>}
                  {v.stock <= 8 && <><br /><span className="low">Only {v.stock} left</span></>}
                </button>
              ))}
            </div>
            {product.contents && product.contents.length > 0 && (
              <>
                <p style={{ marginTop: 16 }}><b>What&apos;s included</b></p>
                <ul style={{ margin: "6px 0", paddingLeft: 20 }}>
                  {product.contents.map((c) => <li key={c}>{c}</li>)}
                </ul>
              </>
            )}
            {variant.stock <= 8 && <p className="low">Only {variant.stock} left — order soon.</p>}
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
              <span className="qty">
                <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <b>{qty}</b>
                <button onClick={() => setQty(Math.min(Math.max(1, variant.stock), qty + 1))} disabled={qty >= variant.stock}>+</button>
              </span>
              <span className="price">{formatRs(variant.price * qty)}</span>
            </div>
            <button className="btn full" style={{ marginTop: 14 }} onClick={() => { onAdd(product, variant, qty); onClose(); }}>
              Add to cart — {formatRs(variant.price * qty)}
            </button>
            {whatsapp && (
              <a
                className="btn secondary full"
                style={{ marginTop: 10, display: "block", textAlign: "center", textDecoration: "none" }}
                href={waLink(whatsapp, productOrderMessage(storeName || "", [{
                  name: product.name,
                  variant: [variant.size || (variant.pieces > 1 ? `${variant.pieces} pcs` : ""), variant.color].filter(Boolean).join(" · "),
                  qty,
                  price: variant.price,
                }]))}
                target="_blank"
                rel="noreferrer"
              >
                Order on WhatsApp
              </a>
            )}
            <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Cash on delivery · Fragile-safe packing · Breakage cover</p>
          </div>
        </div>
      </div>
    </div>
  );
}
