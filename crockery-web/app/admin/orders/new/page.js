"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import AdminShell, {
  AdminError, AdminField, Card, EmptyState, Icon, PageHeader, Thumb,
} from "../../../../components/AdminShell";
import {
  createStoreOrder, getStoreSettings, listAdminProducts, ORDER_SOURCES,
} from "../../../../lib/admin-api";
import { formatRs } from "../../../../lib/products";

// Staff enter an order a customer placed on WhatsApp, by phone or in the shop.
// Prices shown here are a preview; the server re-prices from the catalogue
// and deducts stock when the order is created.

const salePrice = (v) => Number(v.price) * (1 - Number(v.discount || 0) / 100);
const variantLabel = (v) => [v.size, v.color].filter(Boolean).join(" / ") || v.name;
const newKey = () =>
  (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const ADVANCE_METHODS = [["JAZZCASH", "JazzCash"], ["EASYPAISA", "Easypaisa"], ["BANK_TRANSFER", "Bank transfer"]];

function ProductPicker({ storeId, onPick, picked }) {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await listAdminProducts(storeId, { page: 1, limit: 8, search: term.trim() });
        if (!cancelled) setResults(res.data || []);
      } catch { if (!cancelled) setResults([]); }
      finally { if (!cancelled) setLoading(false); }
    }, 220);
    return () => { cancelled = true; clearTimeout(t); };
  }, [term, open, storeId]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <div className="a-search">
        <Icon name="search" size={16} />
        <input
          value={term}
          onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          placeholder="Search products to add"
          aria-label="Search products to add"
          aria-expanded={open}
        />
      </div>
      {open && (
        <div className="a-picker" role="listbox" aria-label="Products">
          {loading && results.length === 0 ? <div className="a-picker-empty">Searching…</div>
            : results.length === 0 ? <div className="a-picker-empty">No products match “{term}”.</div>
            : results.map((p) => (
              <div key={p.id} className="a-picker-group">
                <div className="a-picker-product">
                  <Thumb src={(p.media || []).find((m) => m.isPrimary)?.url || p.media?.[0]?.url} alt={p.name} />
                  <b>{p.name}</b>
                </div>
                {(p.variants || []).map((v) => {
                  const stock = Number(v.stock || 0);
                  const inCart = picked.has(v.id);
                  const disabled = stock <= 0 || inCart;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="option"
                      aria-selected={inCart}
                      className="a-picker-variant"
                      disabled={disabled}
                      onClick={() => { onPick(p, v); setOpen(false); setTerm(""); }}
                    >
                      <span>{variantLabel(v)}</span>
                      <span className={stock <= 0 ? "a-low" : "a-subdued-text"}>{stock <= 0 ? "Out of stock" : inCart ? "Added" : `${stock} in stock`}</span>
                      <span className="strong">{formatRs(salePrice(v))}</span>
                    </button>
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function NewOrder({ store }) {
  const [lines, setLines] = useState([]); // {product, variant, qty}
  const [source, setSource] = useState("WHATSAPP");
  const [customer, setCustomer] = useState({ firstName: "", lastName: "", phone: "", email: "" });
  const [address, setAddress] = useState({ addressLine1: "", addressLine2: "", city: "", stateProvince: "", postalCode: "", country: "PK" });
  const [note, setNote] = useState("");
  const [hasAdvance, setHasAdvance] = useState(false);
  const [advance, setAdvance] = useState({ method: "JAZZCASH", reference: "", amount: "" });
  const [currency, setCurrency] = useState("PKR");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // One key per order attempt: a double-click or a retry after a network
  // error returns the same order instead of creating a second one.
  const orderKey = useRef(newKey());

  useEffect(() => {
    getStoreSettings(store.id).then((s) => s?.currency && setCurrency(s.currency)).catch(() => {});
  }, [store.id]);

  const picked = useMemo(() => new Set(lines.map((l) => l.variant.id)), [lines]);
  const subtotal = lines.reduce((s, l) => s + Number(l.variant.price) * l.qty, 0);
  const total = lines.reduce((s, l) => s + salePrice(l.variant) * l.qty, 0);
  const discount = subtotal - total;
  const advanceAmount = hasAdvance ? Number(advance.amount || 0) : 0;

  const setC = (k) => (e) => setCustomer({ ...customer, [k]: e.target.value });
  const setA = (k) => (e) => setAddress({ ...address, [k]: e.target.value });
  const setQty = (id, qty) => setLines((ls) => ls.map((l) => (l.variant.id === id ? { ...l, qty } : l)));

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (lines.length === 0) { setError("Add at least one product."); return; }
    const over = lines.find((l) => l.qty > Number(l.variant.stock));
    if (over) { setError(`Only ${over.variant.stock} of ${over.product.name} (${variantLabel(over.variant)}) in stock.`); return; }
    if (hasAdvance && advanceAmount > total) { setError("The advance can't be more than the order total."); return; }

    const opt = (v) => (v && v.trim() ? v.trim() : undefined);
    const payload = {
      source,
      orderKey: orderKey.current,
      firstName: customer.firstName,
      lastName: opt(customer.lastName),
      phone: customer.phone,
      email: opt(customer.email),
      shippingAddress: {
        addressLine1: address.addressLine1,
        addressLine2: opt(address.addressLine2),
        city: address.city,
        stateProvince: opt(address.stateProvince),
        postalCode: opt(address.postalCode),
        country: address.country,
      },
      note: opt(note),
      items: lines.map((l) => ({ productVariantId: l.variant.id, quantity: l.qty })),
      ...(hasAdvance ? { advancePayment: { method: advance.method, reference: advance.reference, amount: Number(advance.amount) } } : {}),
    };
    setSaving(true);
    try {
      const order = await createStoreOrder(store.id, payload);
      window.location.href = `/admin/orders/${order.id}?created=1`;
    } catch (err) {
      // A validation failure means nothing was created: the next attempt may
      // carry different details, so it needs a fresh key.
      if (err?.status && err.status < 500) orderKey.current = newKey();
      setError(err instanceof Error ? err.message : "Could not create the order.");
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  return (
    <form className="a-page" onSubmit={submit}>
      <PageHeader
        title="Create order"
        back="/admin/orders"
        subtitle="For orders taken on WhatsApp, by phone or in the shop. Stock is deducted when you create it."
        actions={<button className="abtn abtn-primary" disabled={saving || lines.length === 0}>{saving ? "Creating…" : "Create order"}</button>}
      />
      <AdminError error={error} />

      <div className="a-split">
        <div>
          <Card title="Products" className="a-card-open">
            <ProductPicker storeId={store.id} picked={picked} onPick={(product, variant) => setLines((ls) => [...ls, { product, variant, qty: 1 }])} />
          </Card>
          {lines.length > 0 ? (
            <Card flush>
              <div className="a-table-wrap">
                <table className="a-table">
                  <thead><tr><th>Product</th><th className="num">Price</th><th className="num">Quantity</th><th className="num">Total</th><th><span className="sr-only">Remove</span></th></tr></thead>
                  <tbody>
                    {lines.map(({ product, variant, qty }) => {
                      const max = Number(variant.stock || 0);
                      return (
                        <tr key={variant.id}>
                          <td>
                            <div className="a-cell-product">
                              <Thumb src={(product.media || []).find((m) => m.isPrimary)?.url || product.media?.[0]?.url} alt={product.name} />
                              <div><div className="strong">{product.name}</div><div className="a-small a-subdued-text">{variantLabel(variant)} · SKU {variant.sku}</div></div>
                            </div>
                          </td>
                          <td className="num">
                            {formatRs(salePrice(variant))}
                            {Number(variant.discount) > 0 && <div className="a-small a-subdued-text"><s>{formatRs(Number(variant.price))}</s></div>}
                          </td>
                          <td className="num">
                            <div className="a-qty">
                              <button type="button" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty(variant.id, qty - 1)}><Icon name="minus" size={14} /></button>
                              <input type="number" min="1" max={max} value={qty} aria-label={`Quantity of ${product.name}`} onChange={(e) => setQty(variant.id, Math.max(1, Math.min(max || 1, Math.floor(Number(e.target.value) || 1))))} />
                              <button type="button" aria-label="Increase quantity" disabled={qty >= max} onClick={() => setQty(variant.id, qty + 1)}><Icon name="plus" size={14} /></button>
                            </div>
                            <div className="a-small a-subdued-text" style={{ marginTop: 3 }}>{max} in stock</div>
                          </td>
                          <td className="num strong">{formatRs(salePrice(variant) * qty)}</td>
                          <td className="num"><button type="button" className="abtn abtn-critical-plain" aria-label={`Remove ${product.name}`} onClick={() => setLines((ls) => ls.filter((l) => l.variant.id !== variant.id))}><Icon name="close" size={16} /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <Card><EmptyState icon="products" title="No products yet">Search above and add what the customer ordered.</EmptyState></Card>
          )}

          <Card title="Payment">
            <div className="a-totals">
              <div><span>Subtotal</span><span>{formatRs(subtotal)}</span></div>
              {discount > 0 && <div><span>Discount</span><span>−{formatRs(discount)}</span></div>}
              <div><span>Shipping</span><span>Free</span></div>
              <div className="grand"><span>Total</span><span>{formatRs(total)}</span></div>
              {hasAdvance && advanceAmount > 0 && <div><span>Advance received</span><span>−{formatRs(advanceAmount)}</span></div>}
              <div className="strong"><span>To collect on delivery</span><span>{formatRs(Math.max(0, total - advanceAmount))}</span></div>
            </div>
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--a-border)" }}>
              <label className="a-check">
                <input type="checkbox" checked={hasAdvance} onChange={(e) => setHasAdvance(e.target.checked)} />
                <span>Customer already sent an advance<small>Only tick this if you have seen the money arrive. It's recorded as verified.</small></span>
              </label>
              {hasAdvance && (
                <div className="a-grid-3" style={{ marginTop: 12 }}>
                  <AdminField label="Method">
                    <select value={advance.method} onChange={(e) => setAdvance({ ...advance, method: e.target.value })}>
                      {ADVANCE_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </AdminField>
                  <AdminField label="Transaction ID"><input value={advance.reference} onChange={(e) => setAdvance({ ...advance, reference: e.target.value })} required minLength={6} maxLength={40} pattern="[A-Za-z0-9\-]{6,40}" title="6–40 letters, digits or dashes" /></AdminField>
                  <AdminField label={`Amount (${currency})`} prefix="Rs"><input type="number" min="1" step="1" value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} required /></AdminField>
                </div>
              )}
            </div>
            <p className="a-small a-subdued-text" style={{ margin: "12px 0 0" }}>Payment method: cash on delivery. Prices are checked again against the catalogue when the order is created.</p>
          </Card>
        </div>

        <div>
          <Card title="Order from">
            <div className="a-segment" role="radiogroup" aria-label="Order channel">
              {ORDER_SOURCES.map(([value, label]) => (
                <label key={value} className={`a-segment-opt${source === value ? " active" : ""}`}>
                  <input type="radio" name="source" value={value} checked={source === value} onChange={() => setSource(value)} />
                  <Icon name={value === "WHATSAPP" ? "chat" : value === "PHONE" ? "phone" : "store"} size={16} />{label}
                </label>
              ))}
            </div>
          </Card>

          <Card title="Customer">
            <div className="a-stack">
              <div className="a-grid-2">
                <AdminField label="First name"><input value={customer.firstName} onChange={setC("firstName")} required autoComplete="off" /></AdminField>
                <AdminField label="Last name"><input value={customer.lastName} onChange={setC("lastName")} autoComplete="off" /></AdminField>
              </div>
              <AdminField label="Phone" hint={source === "WHATSAPP" ? "Their WhatsApp number, e.g. 0300 1234567" : "e.g. 0300 1234567"}><input type="tel" value={customer.phone} onChange={setC("phone")} required autoComplete="off" /></AdminField>
              <AdminField label="Email (optional)"><input type="email" value={customer.email} onChange={setC("email")} autoComplete="off" /></AdminField>
            </div>
          </Card>

          <Card title="Delivery address">
            <div className="a-stack">
              <AdminField label="Address"><input value={address.addressLine1} onChange={setA("addressLine1")} required placeholder="House, street" /></AdminField>
              <AdminField label="Area / landmark (optional)"><input value={address.addressLine2} onChange={setA("addressLine2")} /></AdminField>
              <div className="a-grid-2">
                <AdminField label="City"><input value={address.city} onChange={setA("city")} required /></AdminField>
                <AdminField label="Province (optional)"><input value={address.stateProvince} onChange={setA("stateProvince")} /></AdminField>
                <AdminField label="Postal code (optional)"><input value={address.postalCode} onChange={setA("postalCode")} /></AdminField>
                <AdminField label="Country">
                  <select value={address.country} onChange={setA("country")}>
                    <option value="PK">Pakistan</option>
                    <option value="AE">United Arab Emirates</option>
                    <option value="SA">Saudi Arabia</option>
                    <option value="GB">United Kingdom</option>
                  </select>
                </AdminField>
              </div>
            </div>
          </Card>

          <Card title="Note">
            <AdminField label="Internal note (optional)" hint="Only staff see this, e.g. “Deliver after 5pm”, “Gift wrap”.">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} />
            </AdminField>
          </Card>
        </div>
      </div>
      <div className="a-row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
        <a className="abtn abtn-secondary" href="/admin/orders">Cancel</a>
        <button className="abtn abtn-primary abtn-lg" disabled={saving || lines.length === 0}>{saving ? "Creating…" : `Create order · ${formatRs(total)}`}</button>
      </div>
    </form>
  );
}

export default function AdminNewOrder() {
  return <AdminShell>{({ store }) => <NewOrder store={store} />}</AdminShell>;
}
