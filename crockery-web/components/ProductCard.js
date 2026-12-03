"use client";
import { formatRs } from "../lib/products";

export default function ProductCard({ product, onOpen, onQuickAdd, wished, onToggleWish, index }) {
  const variant = product.variants[0];
  const main = product.variants.find((v) => v.oldPrice) || variant;
  return (
    <article className={`card reveal ${index < 6 ? "in" : ""}`} data-reveal>
      <button className="card-media" onClick={() => onOpen(product)} aria-label={`View ${product.name}`} style={{ border: 0, padding: 0, background: "none", width: "100%" }}>
        <img src={product.image} alt={product.name} loading="lazy" />
      </button>
      <div className="card-body">
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span className="pill">{product.category}</span>
          <span className="pill">{product.material}</span>
          <button className={`wish ${wished ? "active" : ""}`} onClick={() => onToggleWish(product.id)} aria-label="Wishlist">
            {wished ? "♥" : "♡"}
          </button>
        </div>
        <h3>{product.name}</h3>
        <p className="muted" style={{ fontSize: 14 }}>
          {product.variants.map((v) => `${v.pieces} pcs`).join(" · ")} · ★ {product.rating}
        </p>
        {product.stock <= 8 && <p className="low">Only {product.stock} left in stock</p>}
        <div className="price-row">
          <span className="price">{formatRs(main.price)}</span>
          {main.oldPrice && <span className="old">{formatRs(main.oldPrice)}</span>}
          <span className="muted" style={{ fontSize: 13 }}>{formatRs(Math.round(main.price / main.pieces))} / piece</span>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => onQuickAdd(product)}>Add to cart</button>
          <button className="btn secondary" onClick={() => onOpen(product)}>View</button>
        </div>
      </div>
    </article>
  );
}
