"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, MATERIALS, formatRs } from "../lib/products";
import { getProducts, createOrder } from "../lib/api";
import ProductCard from "../components/ProductCard";
import ProductModal from "../components/ProductModal";
import CartDrawer, { cartTotals } from "../components/CartDrawer";
import OwnerView from "../components/OwnerView";

const WHATSAPP = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "923001234567";

export default function Home() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState("");
  const [material, setMaterial] = useState("All materials");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState("featured");
  const [selected, setSelected] = useState(null);
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [gift, setGift] = useState(false);
  const [wishlist, setWishlist] = useState([]);
  const [showOwner, setShowOwner] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [orderNumber, setOrderNumber] = useState("");
  const [cartPop, setCartPop] = useState(0);
  const [form, setForm] = useState({ name: "", phone: "", address: "", city: "", notes: "" });
  const headerRef = useRef(null);

  useEffect(() => {
    getProducts().then(setProducts);
  }, []);

  // Sticky header shadow + scroll reveal (visible by default, .in only animates)
  useEffect(() => {
    const onScroll = () => {
      headerRef.current?.classList.toggle("scrolled", window.scrollY > 8);
      document.querySelectorAll("[data-reveal]").forEach((el) => {
        if (el.getBoundingClientRect().top < window.innerHeight - 40) el.classList.add("in");
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [products]);

  const filtered = useMemo(() => {
    let list = products.filter((p) => {
      const q = search.toLowerCase();
      const matchesQ = !q || `${p.name} ${p.category} ${p.material}`.toLowerCase().includes(q);
      const matchesM = material === "All materials" || p.material === material;
      const matchesC = category === "All" || p.category === category;
      return matchesQ && matchesM && matchesC;
    });
    if (sort === "low") list = [...list].sort((a, b) => a.variants[0].price - b.variants[0].price);
    if (sort === "high") list = [...list].sort((a, b) => b.variants[0].price - a.variants[0].price);
    if (sort === "rating") list = [...list].sort((a, b) => b.rating - a.rating);
    return list;
  }, [products, search, material, category, sort]);

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const totals = cartTotals(cart, gift);

  function addToCart(product, variant, color, qty = 1) {
    const key = `${product.id}-${variant.pieces}-${color}`;
    setCart((prev) => {
      const found = prev.find((i) => i.key === key);
      if (found) return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + qty } : i));
      return [...prev, { key, id: product.id, name: product.name, image: product.image, pieces: variant.pieces, price: variant.price, color, qty }];
    });
    setCartPop((n) => n + 1);
  }

  function toggleWish(id) {
    setWishlist((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function placeOrder(e) {
    e.preventDefault();
    if (!form.name || !form.phone || !form.address) return;
    setPlacing(true);
    try {
      const res = await createOrder({ customer: form, items: cart, totals, gift });
      setOrderNumber(res.orderNumber || "TC-1001");
      setCart([]);
      setCheckoutOpen(false);
    } finally {
      setPlacing(false);
    }
  }

  return (
    <>
      <header className="header" ref={headerRef}>
        <div className="wrap header-inner">
          <a className="brand" href="#">Table <span>&amp;</span> Clay</a>
          <div className="header-search">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dinner sets, tea sets, glassware…" aria-label="Search products" />
          </div>
          <div className="header-actions">
            <button className="icon-btn" onClick={() => setShowOwner(!showOwner)}>Owner view</button>
            <button className="icon-btn" aria-label="Wishlist">♡ {wishlist.length > 0 && <span className="badge">{wishlist.length}</span>}</button>
            <button key={cartPop} className={`icon-btn ${cartPop ? "pop" : ""}`} onClick={() => setCartOpen(true)}>
              🛒 Cart {cartCount > 0 && <span className="badge">{cartCount}</span>}
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="wrap hero-grid hero-anim">
            <div>
              <p className="eyebrow">Crockery for every home</p>
              <h1>Your crockery shop, now open online.</h1>
              <p className="muted">Dinner sets, tea sets, glassware and cutlery — sold as complete sets or by the piece, delivered fragile-safe.</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <a href="#collection" className="btn" style={{ textDecoration: "none" }}>Shop the collection</a>
                <button className="btn secondary" onClick={() => setShowOwner(true)}>See owner view</button>
              </div>
              <div className="trust">
                <div>📦 Fragile-safe packing</div>
                <div>💵 Cash on delivery</div>
                <div>🛡️ Breakage cover</div>
                <div>🎁 Gift packaging</div>
              </div>
            </div>
            <img className="hero-img" src="https://images.unsplash.com/photo-1519710164239-da123dc03ef4?auto=format&fit=crop&w=1000&q=80" alt="Table set with crockery" />
          </div>
        </section>

        {showOwner && (
          <section style={{ paddingTop: 0 }}>
            <div className="wrap"><OwnerView products={products} /></div>
          </section>
        )}

        <section id="collection">
          <div className="wrap">
            <h2>The collection</h2>
            <p className="muted">Filter by material, search, and open any product to see set contents, sizes and per-piece pricing.</p>

            <div className="toolbar">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dinner sets, tea sets, glassware…" aria-label="Search products" />
              <select value={material} onChange={(e) => setMaterial(e.target.value)} aria-label="Filter by material">
                <option>All materials</option>
                {MATERIALS.map((m) => <option key={m}>{m}</option>)}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products">
                <option value="featured">Sort: Featured</option>
                <option value="low">Price: Low to high</option>
                <option value="high">Price: High to low</option>
                <option value="rating">Top rated</option>
              </select>
            </div>

            <div className="chips">
              <button className={`chip ${category === "All" ? "active" : ""}`} onClick={() => setCategory("All")}>All</button>
              {CATEGORIES.map((c) => (
                <button key={c} className={`chip ${category === c ? "active" : ""}`} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </div>

            {filtered.length === 0 ? (
              <p className="muted">No products match. Try a different search or filter.</p>
            ) : (
              <div className="grid">
                {filtered.map((p, i) => (
                  <ProductCard key={p.id} product={p} index={i} onOpen={setSelected} onQuickAdd={(prod) => addToCart(prod, prod.variants[0], prod.colors[0], 1)} wished={wishlist.includes(p.id)} onToggleWish={toggleWish} />
                ))}
              </div>
            )}
          </div>
        </section>

        <section style={{ background: "var(--surface-2)" }}>
          <div className="wrap" style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <h2>Prefer to order on WhatsApp?</h2>
              <p className="muted">Send us the product name and set size and we will confirm stock and delivery.</p>
            </div>
            <a className="btn" style={{ textDecoration: "none" }} href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hello, I want to order crockery from Table & Clay.")}`} target="_blank" rel="noreferrer">Order on WhatsApp</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap" style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <span><b>Table &amp; Clay</b> — sample brand. Replace with the client&apos;s shop name.</span>
          <span>Cash on delivery · Fragile-safe delivery · Prices in PKR</span>
        </div>
      </footer>

      {selected && <ProductModal product={selected} onClose={() => setSelected(null)} onAdd={addToCart} />}

      {cartOpen && (
        <CartDrawer cart={cart} gift={gift} setGift={setGift} onClose={() => setCartOpen(false)}
          onQty={(key, d) => setCart((prev) => prev.map((i) => i.key === key ? { ...i, qty: Math.max(1, i.qty + d) } : i).filter((i) => i.qty > 0))}
          onRemove={(key) => setCart((prev) => prev.filter((i) => i.key !== key))}
          onCheckout={() => { setCartOpen(false); setCheckoutOpen(true); }} />
      )}

      {checkoutOpen && (
        <div className="overlay" onClick={() => setCheckoutOpen(false)} role="dialog" aria-modal="true" aria-label="Checkout">
          <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2>Checkout — Cash on Delivery</h2>
              <button className="btn ghost" onClick={() => setCheckoutOpen(false)}>✕</button>
            </div>
            <form onSubmit={placeOrder}>
              <div className="field"><label>Full name *</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
              <div className="field"><label>Phone *</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required placeholder="03xx-xxxxxxx" /></div>
              <div className="field"><label>Delivery address *</label><textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required rows={3} /></div>
              <div className="field"><label>City</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
              <div className="field"><label>Notes (optional)</label><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. gift wrap, delivery time" /></div>
              <div className="totals">
                <div><span>Total to pay on delivery</span><b>{formatRs(totals.total)}</b></div>
              </div>
              <button className="btn full" style={{ marginTop: 16 }} disabled={placing || cart.length === 0}>
                {placing ? "Placing order…" : `Place order — ${formatRs(totals.total)}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {orderNumber && (
        <div className="overlay" onClick={() => setOrderNumber("")} role="dialog" aria-modal="true" aria-label="Order placed">
          <div className="modal" style={{ maxWidth: 480, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
            <h2>Order placed ✓</h2>
            <p>Your order number is <b>{orderNumber}</b>.</p>
            <p className="muted">Pay cash on delivery. We will call to confirm your order.</p>
            <button className="btn full" onClick={() => setOrderNumber("")}>Continue shopping</button>
          </div>
        </div>
      )}
    </>
  );
}
