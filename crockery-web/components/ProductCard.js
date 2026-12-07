"use client";
import { formatRs } from "../lib/products";
import StoreIcon from "./StoreIcon";

export default function ProductCard({ product, onOpen, onQuickAdd, wished, onToggleWish, index }) {
  const variant = product.variants[0];
  const main = product.variants.find((v) => v.oldPrice) || variant;
  if (!main) return null;
  // A size like "7 pcs" repeats the per-piece line, so only real sizes
  // ("750 ml") or a choice of several sets are worth listing.
  const showSizes = product.variants.length > 1 || (variant.size && !/^\d+\s*(pcs?|pieces?)$/i.test(variant.size));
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
          
          <button className={`wish ${wished ? "active" : ""}`} onClick={() => onToggleWish(product.id)} aria-label={wished ? "Remove from wishlist" : "Add to wishlist"} aria-pressed={wished}>
            <StoreIcon name="heart" size={20} filled={wished} />
          </button>
        </div>
        <h3>{product.name}</h3>
        {(showSizes || product.rating) && (
          <p className="muted card-meta">
            {[
              showSizes ? product.variants.map((v) => v.size || `${v.pieces} pieces`).join(" · ") : "",
              product.rating ? `Rated ${product.rating}` : "",
            ].filter(Boolean).join(" · ")}
          </p>
        )}
        {product.stock <= 8 && <p className="low">Only {product.stock} left in stock</p>}
        <div className="card-price">
        <div className="price-row">
          <span className="price">{formatRs(main.price)}</span>
          {main.oldPrice && <span className="old">{formatRs(main.oldPrice)}</span>}
          {discountPct > 0 && <span className="save">Save {discountPct}%</span>}
        </div>
        <p className="per-piece">
          {main.pieces > 1 ? `${main.pieces} pieces · ${formatRs(Math.round(main.price / main.pieces))} each` : "\u00a0"}
        </p>
        </div>
        <div className="card-actions">
          <button className="btn" onClick={() => onQuickAdd(product)}>Add to cart</button>
          <button className="btn secondary" onClick={() => onOpen(product)}>View</button>
        </div>
      </div>
    </article>
  );
}
