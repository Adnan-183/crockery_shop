"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatRs } from "../lib/products";
import {
  API_URL,
  STORE_SLUG,
  IS_DEMO_MODE,
  getStore,
  getCategories,
  getProducts,
  getCart,
  addToCart as apiAddToCart,
  updateCartItem as apiUpdateCartItem,
  removeCartItem as apiRemoveCartItem,
  createCheckout,
  newCheckoutKey,
} from "../lib/api";
import ProductCard from "../components/ProductCard";
import ProductModal from "../components/ProductModal";
import CartDrawer, { cartTotals, displayTotals } from "../components/CartDrawer";

const WHATSAPP_FALLBACK = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "923001234567";

export default function Home() {
  const [store, setStore] = useState(null);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [material, setMaterial] = useState("All materials");
  const [categorySlug, setCategorySlug] = useState("");
  const [sort, setSort] = useState("featured");
  const [selected, setSelected] = useState(null);
  const [serverCart, setServerCart] = useState({ items: [], itemCount: 0, subtotal: 0 });
  const [localCart, setLocalCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartError, setCartError] = useState("");
  const [gift, setGift] = useState(false);
  const [wishlist, setWishlist] = useState([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [orderResult, setOrderResult] = useState(null);
  const [cartPop, setCartPop] = useState(0);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    stateProvince: "",
    postalCode: "",
    advanceMethod: "",
    advanceReference: "",
  });
  const headerRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, c] = await Promise.all([getStore(), getCategories()]);
        if (!cancelled) {
          setStore(s);
          setCategories(c.categories || []);
        }
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Could not load the store.");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getProducts(
      { search: debouncedSearch, categorySlug, page: 1, limit: 50 },
      categories,
    )
      .then(({ products: list }) => {
        if (!cancelled) {
          setProducts(list);
          setLoadError("");
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setProducts([]);
          setLoadError(e instanceof Error ? e.message : "Could not load products.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // categories intentionally omitted: getProducts re-fetches them if empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, categorySlug]);

  useEffect(() => {
    if (IS_DEMO_MODE) return;
    getCart().then(setServerCart).catch(() => {});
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

  const materialOptions = useMemo(() => {
    const set = new Set(products.map((p) => p.material).filter((m) => m && m !== "—"));
    return [...set].sort();
  }, [products]);

  const filtered = useMemo(() => {
    let list = products.filter((p) => {
      const matchesM = material === "All materials" || p.material === material;
      return matchesM;
    });
    if (sort === "low") list = [...list].sort((a, b) => (a.variants[0]?.price ?? 0) - (b.variants[0]?.price ?? 0));
    if (sort === "high") list = [...list].sort((a, b) => (b.variants[0]?.price ?? 0) - (a.variants[0]?.price ?? 0));
    return list;
  }, [products, material, sort]);

  const cartItems = IS_DEMO_MODE ? localCart : serverCart.items;
  const cartCount = IS_DEMO_MODE
    ? localCart.reduce((s, i) => s + i.qty, 0)
    : serverCart.itemCount;
  const totals = IS_DEMO_MODE
    ? cartTotals(localCart, gift)
    : displayTotals(serverCart.subtotal, gift);
  const whatsappDigits = String(store?.whatsapp || WHATSAPP_FALLBACK).replace(/\D/g, "");
  const storeName = store?.name || "Table & Clay";
  const advance = store?.advancePayment || null;

  async function refreshCart() {
    if (IS_DEMO_MODE) return;
    try {
      setServerCart(await getCart());
      setCartError("");
    } catch (e) {
      setCartError(e instanceof Error ? e.message : "Could not load the cart.");
    }
  }

  async function handleAddToCart(product, variant, qty = 1) {
    setCartError("");
    if (IS_DEMO_MODE) {
      const key = variant.id;
      setLocalCart((prev) => {
        const found = prev.find((i) => i.key === key);
        if (found) return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + qty } : i));
        return [...prev, {
          key, id: key, name: product.name, image: product.image,
          pieces: variant.pieces, price: variant.price, color: variant.color,
          size: variant.size, qty, lineTotal: variant.price * qty,
        }];
      });
      setCartPop((n) => n + 1);
      return;
    }
    try {
      setServerCart(await apiAddToCart(variant.id, qty));
      setCartPop((n) => n + 1);
    } catch (e) {
      setCartError(e instanceof Error ? e.message : "Could not add to cart.");
      setCartOpen(true);
    }
  }

  async function handleQty(itemId, quantity) {
    setCartError("");
    if (IS_DEMO_MODE) {
      setLocalCart((prev) => prev.map((i) => (i.key === itemId ? { ...i, qty: quantity, lineTotal: i.price * quantity } : i)));
      return;
    }
    try {
      setServerCart(await apiUpdateCartItem(itemId, quantity));
    } catch (e) {
      setCartError(e instanceof Error ? e.message : "Could not update the cart.");
    }
  }

  async function handleRemove(itemId) {
    setCartError("");
    if (IS_DEMO_MODE) {
      setLocalCart((prev) => prev.filter((i) => i.key !== itemId));
      return;
    }
    try {
      setServerCart(await apiRemoveCartItem(itemId));
    } catch (e) {
      setCartError(e instanceof Error ? e.message : "Could not remove the item.");
    }
  }

  function toggleWish(id) {
    setWishlist((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function placeOrder(e) {
    e.preventDefault();
    setCheckoutError("");
    if (!form.firstName || !form.phone || !form.addressLine1 || !form.city) return;
    if (advance && (!form.advanceMethod || !form.advanceReference)) {
      setCheckoutError("This store asks for an advance payment: choose a method and enter the transaction reference.");
      return;
    }
    setPlacing(true);
    try {
      const res = await createCheckout({
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        email: form.email,
        shippingAddress: {
          addressLine1: form.addressLine1,
          addressLine2: form.addressLine2,
          city: form.city,
          stateProvince: form.stateProvince,
          postalCode: form.postalCode,
        },
        checkoutKey: newCheckoutKey(),
        ...(advance
          ? { advancePayment: { method: form.advanceMethod, reference: form.advanceReference } }
          : {}),
      });
      setOrderResult(res);
      setLocalCart([]);
      if (!IS_DEMO_MODE) await refreshCart();
      setCheckoutOpen(false);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Checkout could not be completed.");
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
            <button className="icon-btn" aria-label="Wishlist">♡ {wishlist.length > 0 && <span className="badge">{wishlist.length}</span>}</button>
            <button key={cartPop} className={`icon-btn ${cartPop ? "pop" : ""}`} onClick={() => { setCartOpen(true); refreshCart(); }}>
              🛒 Cart {cartCount > 0 && <span className="badge">{cartCount}</span>}
            </button>
          </div>
        </div>
      </header>

      <main>
        {IS_DEMO_MODE && (
          <div className="wrap" role="note" style={{ marginTop: 16, background: "#fff7e6", border: "1px solid #e8ddcd", borderRadius: 12, padding: "12px 16px" }}>
            <b>Offline demo — sample data.</b> No backend is connected (NEXT_PUBLIC_API_URL is unset). Products, prices and checkout here are samples only. Set NEXT_PUBLIC_API_URL and NEXT_PUBLIC_STORE_SLUG to show the live store.
          </div>
        )}
        {loadError && !IS_DEMO_MODE && (
          <div className="wrap" role="alert" style={{ marginTop: 16, background: "#fdecea", border: "1px solid #e8b4b0", borderRadius: 12, padding: "12px 16px" }}>
            <b>Could not load the live store.</b> {loadError}
            <br />
            <span className="muted">Backend: {API_URL} · Store slug: {STORE_SLUG} · Check the backend is running on :4000, the store is seeded, and CORS_ORIGINS includes http://localhost:3000. No sample products are shown while live mode fails.</span>
            <div style={{ marginTop: 10 }}>
              <button className="btn secondary" onClick={() => window.location.reload()}>Retry</button>
            </div>
          </div>
        )}

        <section className="hero">
          <div className="wrap hero-grid hero-anim">
            <div className="hero-copy">
              <p className="eyebrow">Crockery for every home</p>
              <h1>{storeName}, now open online.</h1>
              <p className="muted hero-lede">Dinner sets, tea sets, glassware and cutlery — sold as complete sets or by the piece, delivered fragile-safe.</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <a href="#collection" className="btn" style={{ textDecoration: "none" }}>Shop the collection</a>
              </div>
              <div className="trust">
                <div>📦 Fragile-safe packing</div>
                <div>💵 Cash on delivery</div>
                <div>🛡️ Breakage cover</div>
                <div>🎁 Gift packaging</div>
              </div>
            </div>
            <div className="hero-media">
              <img className="hero-img" src="https://images.unsplash.com/photo-1519710164239-da123dc03ef4?auto=format&fit=crop&w=1000&q=80" alt="Table set with crockery" />
            </div>
          </div>
        </section>

        <section id="collection" className="reveal" data-reveal>
          <div className="wrap">
            <div className="section-head">
              <p className="eyebrow">Handpicked for your table</p>
              <h2 className="section-title">The collection</h2>
            </div>
            <p className="muted">Filter by material, search, and open any product to see set contents, sizes and per-piece pricing.</p>

            <div className="toolbar">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dinner sets, tea sets, glassware…" aria-label="Search products" />
              {materialOptions.length > 0 && (
                <select value={material} onChange={(e) => setMaterial(e.target.value)} aria-label="Filter by material">
                  <option>All materials</option>
                  {materialOptions.map((m) => <option key={m}>{m}</option>)}
                </select>
              )}
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products">
                <option value="featured">Sort: Featured</option>
                <option value="low">Price: Low to high</option>
                <option value="high">Price: High to low</option>
              </select>
            </div>

            <div className="chips">
              <button className={`chip ${categorySlug === "" ? "active" : ""}`} onClick={() => setCategorySlug("")}>All</button>
              {categories.map((c) => (
                <button key={c.id} className={`chip ${categorySlug === c.slug ? "active" : ""}`} onClick={() => setCategorySlug(c.slug)}>{c.name}</button>
              ))}
            </div>

            {loading ? (
              <p className="muted">Loading products…</p>
            ) : filtered.length === 0 ? (
              <p className="muted">No products match. Try a different search or filter.</p>
            ) : (
              <div className="grid">
                {filtered.map((p, i) => (
                  <ProductCard key={p.id} product={p} index={i} onOpen={setSelected} onQuickAdd={(prod) => handleAddToCart(prod, prod.variants[0], 1)} wished={wishlist.includes(p.id)} onToggleWish={toggleWish} />
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="reveal" data-reveal style={{ background: "var(--surface-2)" }}>
          <div className="wrap" style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <h2>Prefer to order on WhatsApp?</h2>
              <p className="muted">Send us the product name and set size and we will confirm stock and delivery.</p>
            </div>
            <a className="btn" style={{ textDecoration: "none" }} href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hello, I want to order crockery from ${storeName}.`)}`} target="_blank" rel="noreferrer">Order on WhatsApp</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap" style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <span><b>{storeName}</b> — {IS_DEMO_MODE ? "sample brand (offline demo). Replace with the client's shop name." : "live storefront."}</span>
          <span>Cash on delivery · Fragile-safe delivery · Prices in {store?.currency || "PKR"}</span>
        </div>
      </footer>

      {selected && <ProductModal product={selected} onClose={() => setSelected(null)} onAdd={handleAddToCart} whatsapp={whatsappDigits} storeName={storeName} />}

      {cartOpen && (
        <CartDrawer
          cart={cartItems} gift={gift} setGift={setGift} onClose={() => setCartOpen(false)}
          onQty={handleQty} onRemove={handleRemove}
          onCheckout={() => { setCartOpen(false); setCheckoutError(""); setCheckoutOpen(true); }}
          totals={totals}
          totalsNote={IS_DEMO_MODE ? "Demo totals, including display-only fragile/gift fees." : "Backend subtotal is authoritative at checkout (backend shipping is Rs 0). Fragile/gift fees shown here are display-only and are not charged by the backend."}
          cartError={cartError}
        />
      )}

      {checkoutOpen && (
        <div className="overlay" onClick={() => setCheckoutOpen(false)} role="dialog" aria-modal="true" aria-label="Checkout">
          <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2>Checkout — Cash on Delivery</h2>
              <button className="btn ghost" onClick={() => setCheckoutOpen(false)}>✕</button>
            </div>
            {IS_DEMO_MODE && <p role="note" style={{ background: "#fff7e6", borderRadius: 10, padding: "10px 12px" }}><b>Offline demo:</b> this checkout places no order.</p>}
            {advance && (
              <p role="note" style={{ background: "#fff7e6", borderRadius: 10, padding: "10px 12px" }}>
                This store asks for a {advance.percent}% advance payment by manual transfer. Transfer it, then enter the method and transaction reference below.
                {advance.accounts.map((a) => (
                  <span key={a.accountNumber} style={{ display: "block", fontSize: 14 }}>{a.method}: {a.accountTitle} — {a.accountNumber}{a.bankName ? ` (${a.bankName})` : ""}</span>
                ))}
              </p>
            )}
            {checkoutError && <p role="alert" style={{ color: "var(--red)", fontWeight: 600 }}>{checkoutError}</p>}
            <form onSubmit={placeOrder}>
              <div className="field"><label>First name *</label><input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></div>
              <div className="field"><label>Last name</label><input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
              <div className="field"><label>Phone *</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required placeholder="03xx-xxxxxxx or +92 3xx xxxxxxx" /><span className="muted" style={{ fontSize: 13 }}>Pakistan numbers are stored as +92… by the backend.</span></div>
              <div className="field"><label>Email (optional)</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="field"><label>Delivery address (address line 1) *</label><textarea value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} required rows={3} /></div>
              <div className="field"><label>Address line 2</label><input value={form.addressLine2} onChange={(e) => setForm({ ...form, addressLine2: e.target.value })} /></div>
              <div className="field"><label>City *</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required /></div>
              <div className="field"><label>State / province</label><input value={form.stateProvince} onChange={(e) => setForm({ ...form, stateProvince: e.target.value })} /></div>
              <div className="field"><label>Postal code</label><input value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} /></div>
              <div className="field"><label>Country</label><input value="PK" readOnly aria-label="Country (fixed to PK)" /></div>
              {advance && (
                <>
                  <div className="field"><label>Advance payment method *</label>
                    <select value={form.advanceMethod} onChange={(e) => setForm({ ...form, advanceMethod: e.target.value })} required>
                      <option value="">Choose a method</option>
                      {advance.accounts.map((a) => <option key={a.method} value={a.method}>{a.method}</option>)}
                    </select>
                  </div>
                  <div className="field"><label>Transaction reference *</label><input value={form.advanceReference} onChange={(e) => setForm({ ...form, advanceReference: e.target.value })} required placeholder="6–40 letters, digits or dashes" /></div>
                </>
              )}
              <div className="totals">
                <div><span>{IS_DEMO_MODE ? "Demo total" : "Total to pay on delivery (backend total)"}</span><b>{formatRs(IS_DEMO_MODE ? totals.total : serverCart.subtotal)}</b></div>
              </div>
              <button className="btn full" style={{ marginTop: 16 }} disabled={placing || cartItems.length === 0}>
                {placing ? "Placing order…" : `Place order — ${formatRs(IS_DEMO_MODE ? totals.total : serverCart.subtotal)}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {orderResult && (
        <div className="overlay" onClick={() => setOrderResult(null)} role="dialog" aria-modal="true" aria-label="Order placed">
          <div className="modal" style={{ maxWidth: 480, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
            <h2>{orderResult.demo ? "Demo checkout" : "Order placed ✓"}</h2>
            {orderResult.demo ? (
              <p className="muted">Offline demo — no order was placed and no stock was changed. Connect the backend to place a real order.</p>
            ) : (
              <>
                <p>Your order number is <b>{orderResult.orderNumber}</b>.</p>
                <p className="muted">Pay cash on delivery. We will call to confirm your order.</p>
              </>
            )}
            <button className="btn full" onClick={() => setOrderResult(null)}>Continue shopping</button>
          </div>
        </div>
      )}
    </>
  );
}
