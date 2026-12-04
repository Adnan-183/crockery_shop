"use client";
import { formatRs } from "../lib/products";

export default function ProductCard({ product, onOpen, onQuickAdd, wished, onToggleWish, index }) {
  const variant = product.variants[0];
  const main = product.variants.find((v) => v.oldPrice) || variant;
  if (!main) return null;
  const discountPct = main.oldPrice ? Math.round((1 - main.price / main.oldPrice) * 100) : 0;
  return (
    <article className={`card reveal ${index < 6 ? "in" : ""}`} data-reveal style={{ "--reveal-delay": `${(index % 3) * 80}ms` }}>
      <button className="card-media" onClick={() => onOpen(product)} aria-label={`View ${product.name}`} style={{ border: 0, padding: 0, background: "none", width: "100%" }}>
        {product.image ? (
          <img src={product.image} alt={product.imageAlt || product.name} loading="lazy" />
        ) : (
          <div style={{ aspectRatio: "4 / 3", background: "var(--surface-2)" }} />
        )}
      </button>
      <div className="card-body">
        <div className="card-pills">
          <span className="pill">{product.category}</span>
          {product.material && product.material !== "—" && (
            <span className="pill">{product.material}</span>
          )}
          {discountPct > 0 && <span className="pill sale">Save {discountPct}%</span>}
          <button className={`wish ${wished ? "active" : ""}`} onClick={() => onToggleWish(product.id)} aria-label="Wishlist">
            {wished ? "♥" : "♡"}
          </button>
        </div>
        <h3>{product.name}</h3>
        <p className="muted card-meta">
          {product.variants.map((v) => v.size || `${v.pieces} pcs`).join(" · ")}
          {product.rating ? ` · ★ ${product.rating}` : ""}
        </p>
        {product.stock <= 8 && <p className="low">Only {product.stock} left in stock</p>}
        <div className="price-row">
          <span className="price">{formatRs(main.price)}</span>
          {main.oldPrice && <span className="old">{formatRs(main.oldPrice)}</span>}
          {main.pieces > 1 && (
            <span className="muted" style={{ fontSize: 13 }}>{formatRs(Math.round(main.price / main.pieces))} / piece</span>
          )}
        </div>
        <div className="card-actions">
          <button className="btn" onClick={() => onQuickAdd(product)}>Add to cart</button>
          <button className="btn secondary" onClick={() => onOpen(product)}>View</button>
        </div>
      </div>
    </article>
  );
}
