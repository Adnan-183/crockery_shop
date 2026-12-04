"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AdminShell, {
  AdminError, AdminField, Badge, Card, Icon, PageHeader, Skeleton, useToast,
} from "../../../../components/AdminShell";
import {
  getAdminProduct, updateAdminProduct, deleteAdminProduct, addAdminVariant, updateAdminVariant,
  deleteAdminVariant, adjustInventory, listAdminCategories,
  listProductMedia, addProductMedia, deleteProductMedia,
} from "../../../../lib/admin-api";
import { formatRs } from "../../../../lib/products";

const LOW_STOCK = 8;
const NEW_VARIANT = { name: "", price: "", sku: "", size: "", color: "", discount: "", stock: "" };
const salePrice = (v) => Number(v.price) * (1 - Number(v.discount || 0) / 100);

function ProductDetail({ store }) {
  const params = useParams();
  const productId = params?.id;
  const [product, setProduct] = useState(null);
  const [categories, setCategories] = useState([]);
  const [media, setMedia] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState({ name: "", description: "", categoryId: "" });
  const [dirty, setDirty] = useState(false);
  const [openVariant, setOpenVariant] = useState(null);
  const [showAddVariant, setShowAddVariant] = useState(false);
  const [newVariant, setNewVariant] = useState(NEW_VARIANT);
  const [mediaForm, setMediaForm] = useState({ url: "", altText: "", isPrimary: false });
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [toast, showToast] = useToast();

  async function load({ quiet } = {}) {
    if (!quiet) setLoading(true);
    try {
      const [p, cat, med] = await Promise.all([
        getAdminProduct(store.id, productId),
        categories.length ? Promise.resolve(null) : listAdminCategories(store.id, { limit: 50 }),
        listProductMedia(store.id, productId).catch(() => ({ data: [] })),
      ]);
      setProduct(p);
      setEdit({ name: p.name || "", description: p.description || "", categoryId: p.categoryId || p.category?.id || "" });
      setDirty(false);
      if (cat) setCategories(cat.data || []);
      setMedia(med.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the product.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (productId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id, productId]);

  const fail = (fallback) => (err) => setError(err instanceof Error ? err.message : fallback);

  async function saveProduct(e) {
    e?.preventDefault();
    setError("");
    try {
      await updateAdminProduct(store.id, productId, { name: edit.name, description: edit.description || null, categoryId: edit.categoryId });
      showToast("Product saved");
      load({ quiet: true });
    } catch (err) { fail("Could not save the product.")(err); }
  }

  async function removeProduct() {
    if (!window.confirm(`Delete "${product.name}"? It will be removed from the store.`)) return;
    try { await deleteAdminProduct(store.id, productId); window.location.href = "/admin/products"; }
    catch (err) { fail("Could not delete the product.")(err); }
  }

  async function createVariant(e) {
    e.preventDefault();
    setError("");
    try {
      await addAdminVariant(store.id, productId, {
        name: newVariant.name || `${product.name} - ${newVariant.size}`,
        price: Number(newVariant.price),
        sku: newVariant.sku,
        size: newVariant.size,
        ...(newVariant.color ? { color: newVariant.color } : {}),
        ...(newVariant.discount !== "" ? { discount: Number(newVariant.discount) } : {}),
        stock: Number(newVariant.stock),
      });
      showToast("Variant added");
      setNewVariant(NEW_VARIANT);
      setShowAddVariant(false);
      load({ quiet: true });
    } catch (err) { fail("Could not add the variant.")(err); }
  }

  async function addMedia(e) {
    e.preventDefault();
    setError("");
    try {
      await addProductMedia(store.id, productId, { url: mediaForm.url, ...(mediaForm.altText ? { altText: mediaForm.altText } : {}), isPrimary: mediaForm.isPrimary || media.length === 0 });
      setMediaForm({ url: "", altText: "", isPrimary: false });
      setShowAddMedia(false);
      showToast("Image added");
      load({ quiet: true });
    } catch (err) { fail("Could not add the image.")(err); }
  }

  if (loading) return <div className="a-page"><Card><Skeleton lines={6} /></Card></div>;
  if (!product) return <div className="a-page"><PageHeader title="Product" back="/admin/products" /><AdminError error={error || "Product not found."} /></div>;

  const variants = product.variants || [];
  const totalStock = variants.reduce((s, v) => s + Number(v.stock || 0), 0);
  const prices = variants.map(salePrice);
  const category = categories.find((c) => c.id === edit.categoryId);
  const setE = (k) => (e) => { setEdit({ ...edit, [k]: e.target.value }); setDirty(true); };

  return (
    <div className="a-page">
      <PageHeader
        title={product.name}
        back="/admin/products"
        badges={<Badge tone="success">Active</Badge>}
        actions={<>
          <button className="abtn abtn-secondary" onClick={removeProduct}>Delete</button>
          <button className="abtn abtn-primary" form="product-form" disabled={!dirty}>Save</button>
        </>}
      />
      <AdminError error={error} />

      <div className="a-split">
        <div>
          <form id="product-form" onSubmit={saveProduct}>
            <Card>
              <div className="a-stack">
                <AdminField label="Title"><input value={edit.name} onChange={setE("name")} required /></AdminField>
                <AdminField label="Description"><textarea value={edit.description} onChange={setE("description")} rows={5} /></AdminField>
              </div>
            </Card>
          </form>

          <Card title="Media" actions={!showAddMedia && <button className="abtn abtn-plain" onClick={() => setShowAddMedia(true)}>Add from URL</button>}>
            {media.length === 0 && !showAddMedia ? (
              <button className="a-media" style={{ width: 120, display: "grid", placeItems: "center", cursor: "pointer", borderStyle: "dashed", color: "var(--a-text-2)" }} onClick={() => setShowAddMedia(true)}>
                <span style={{ textAlign: "center", fontSize: 12.5 }}><Icon name="image" size={22} /><br />Add image</span>
              </button>
            ) : (
              <div className="a-media-grid">
                {media.map((m) => (
                  <div key={m.id} className="a-media" style={{ backgroundImage: `url("${String(m.url).replace(/"/g, "%22")}")` }} role="img" aria-label={m.altText || product.name}>
                    {m.isPrimary && <Badge tone="neutral" plain>Cover</Badge>}
                    <button aria-label="Remove image" onClick={async () => {
                      if (!window.confirm("Remove this image?")) return;
                      try { await deleteProductMedia(store.id, productId, m.id); showToast("Image removed"); load({ quiet: true }); }
                      catch (err) { fail("Could not remove the image.")(err); }
                    }}><Icon name="trash" size={14} /></button>
                  </div>
                ))}
              </div>
            )}
            {showAddMedia && (
              <form onSubmit={addMedia} className="a-stack" style={{ marginTop: 14 }}>
                <div className="a-grid-2">
                  <AdminField label="Image URL"><input type="url" value={mediaForm.url} onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })} required placeholder="https://…" /></AdminField>
                  <AdminField label="Alt text" hint="Describes the image for accessibility and SEO"><input value={mediaForm.altText} onChange={(e) => setMediaForm({ ...mediaForm, altText: e.target.value })} /></AdminField>
                </div>
                <label className="a-check"><input type="checkbox" checked={mediaForm.isPrimary} onChange={(e) => setMediaForm({ ...mediaForm, isPrimary: e.target.checked })} />Use as cover image</label>
                <div className="a-row"><button className="abtn abtn-primary">Add image</button><button type="button" className="abtn abtn-secondary" onClick={() => setShowAddMedia(false)}>Cancel</button></div>
              </form>
            )}
          </Card>

          <Card title="Variants" actions={!showAddVariant && <button className="abtn abtn-plain" onClick={() => setShowAddVariant(true)}><Icon name="plus" size={14} />Add variant</button>} flush>
            <div style={{ marginTop: 10 }}>
              {variants.map((v) => (
                <div key={v.id} className="a-variant">
                  <div className="a-variant-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="name">{[v.size, v.color].filter(Boolean).join(" / ") || v.name}</div>
                      <div className="meta">SKU {v.sku}{v.name ? ` · ${v.name}` : ""}</div>
                    </div>
                    <div className="num hide-sm" style={{ textAlign: "right" }}>
                      <div className="strong">{formatRs(salePrice(v))}</div>
                      {Number(v.discount) > 0 && <div className="meta"><s>{formatRs(Number(v.price))}</s> · {Number(v.discount)}% off</div>}
                    </div>
                    <div className="hide-sm">
                      {Number(v.stock) <= 0 ? <Badge tone="critical">Out of stock</Badge> : Number(v.stock) <= LOW_STOCK ? <Badge tone="warning">{v.stock} in stock</Badge> : <Badge tone="neutral" plain>{v.stock} in stock</Badge>}
                    </div>
                    <button className="abtn abtn-secondary" onClick={() => setOpenVariant(openVariant === v.id ? null : v.id)} aria-expanded={openVariant === v.id}>{openVariant === v.id ? "Close" : "Edit"}</button>
                  </div>
                  {openVariant === v.id && (
                    <VariantEditor
                      variant={v}
                      onSave={async (patch) => {
                        setError("");
                        try { await updateAdminVariant(store.id, productId, v.id, patch); showToast("Variant saved"); load({ quiet: true }); }
                        catch (err) { fail("Could not save the variant.")(err); }
                      }}
                      onAdjust={async (delta, reason) => {
                        setError("");
                        try { await adjustInventory(store.id, v.id, delta, reason || undefined); showToast(`Stock ${delta > 0 ? "increased" : "reduced"} by ${Math.abs(delta)}`); load({ quiet: true }); return true; }
                        catch (err) { fail("Could not adjust stock.")(err); return false; }
                      }}
                      onDelete={async () => {
                        if (!window.confirm(`Delete variant "${v.name}"?`)) return;
                        try { await deleteAdminVariant(store.id, productId, v.id); showToast("Variant deleted"); setOpenVariant(null); load({ quiet: true }); }
                        catch (err) { fail("Could not delete the variant.")(err); }
                      }}
                    />
                  )}
                </div>
              ))}
            </div>
            {showAddVariant && (
              <form onSubmit={createVariant} className="a-variant-edit a-stack" style={{ paddingTop: 16 }}>
                <b>New variant</b>
                <div className="a-grid-3">
                  <AdminField label="Size"><input value={newVariant.size} onChange={(e) => setNewVariant({ ...newVariant, size: e.target.value })} required placeholder="e.g. 72 pcs" /></AdminField>
                  <AdminField label="Colour"><input value={newVariant.color} onChange={(e) => setNewVariant({ ...newVariant, color: e.target.value })} /></AdminField>
                  <AdminField label="SKU"><input value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} required /></AdminField>
                  <AdminField label="Price" prefix="Rs"><input type="number" min="0" step="1" value={newVariant.price} onChange={(e) => setNewVariant({ ...newVariant, price: e.target.value })} required /></AdminField>
                  <AdminField label="Discount %"><input type="number" min="0" max="100" step="1" value={newVariant.discount} onChange={(e) => setNewVariant({ ...newVariant, discount: e.target.value })} placeholder="0" /></AdminField>
                  <AdminField label="Quantity"><input type="number" min="0" step="1" value={newVariant.stock} onChange={(e) => setNewVariant({ ...newVariant, stock: e.target.value })} required /></AdminField>
                </div>
                <AdminField label="Variant name" hint="Optional — defaults to “Product - Size”"><input value={newVariant.name} onChange={(e) => setNewVariant({ ...newVariant, name: e.target.value })} /></AdminField>
                <div className="a-row"><button className="abtn abtn-primary">Add variant</button><button type="button" className="abtn abtn-secondary" onClick={() => setShowAddVariant(false)}>Cancel</button></div>
              </form>
            )}
          </Card>
        </div>

        <div>
          <Card title="Product organization">
            <AdminField label="Category">
              <select form="product-form" value={edit.categoryId} onChange={setE("categoryId")} required>
                <option value="">Select a category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive === false ? " (hidden)" : ""}</option>)}
              </select>
            </AdminField>
            {category?.isActive === false && <p className="a-small a-low" style={{ margin: "8px 0 0" }}>This category is hidden, so the product won&apos;t show in the store filter.</p>}
          </Card>
          <Card title="Summary">
            <dl className="a-dl">
              <div><dt>Price</dt><dd>{prices.length ? (Math.min(...prices) === Math.max(...prices) ? formatRs(prices[0]) : `${formatRs(Math.min(...prices))} – ${formatRs(Math.max(...prices))}`) : "—"}</dd></div>
              <div><dt>Inventory</dt><dd className={totalStock <= LOW_STOCK ? "a-low" : ""}>{totalStock} in stock across {variants.length} variant{variants.length === 1 ? "" : "s"}</dd></div>
              <div><dt>URL handle</dt><dd><code>{product.slug}</code></dd></div>
            </dl>
            <div style={{ marginTop: 12 }}><a className="abtn abtn-secondary abtn-block" href="/" target="_blank" rel="noreferrer"><Icon name="external" size={15} />View in store</a></div>
          </Card>
        </div>
      </div>
      {toast}
    </div>
  );
}

function VariantEditor({ variant, onSave, onAdjust, onDelete }) {
  const [f, setF] = useState({
    name: variant.name || "", price: variant.price ?? "", sku: variant.sku || "",
    discount: variant.discount ?? "", size: variant.size || "", color: variant.color || "",
  });
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="a-variant-edit">
      <form className="a-stack" style={{ paddingTop: 12 }} onSubmit={(e) => { e.preventDefault(); onSave({ name: f.name, price: Number(f.price), sku: f.sku, discount: Number(f.discount || 0), size: f.size, color: f.color || null }); }}>
        <div className="a-grid-3">
          <AdminField label="Size"><input value={f.size} onChange={set("size")} /></AdminField>
          <AdminField label="Colour"><input value={f.color} onChange={set("color")} /></AdminField>
          <AdminField label="SKU"><input value={f.sku} onChange={set("sku")} /></AdminField>
          <AdminField label="Price" prefix="Rs"><input type="number" min="0" step="1" value={f.price} onChange={set("price")} /></AdminField>
          <AdminField label="Discount %"><input type="number" min="0" max="100" step="1" value={f.discount} onChange={set("discount")} /></AdminField>
          <AdminField label="Variant name"><input value={f.name} onChange={set("name")} /></AdminField>
        </div>
        <div className="a-row" style={{ justifyContent: "space-between" }}>
          <button type="button" className="abtn abtn-critical-plain" onClick={onDelete}><Icon name="trash" size={15} />Delete variant</button>
          <button className="abtn abtn-primary">Save variant</button>
        </div>
      </form>

      <form className="a-stack" style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--a-border)" }} onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(delta);
        if (!n) return;
        if (await onAdjust(n, reason)) { setDelta(""); setReason(""); }
      }}>
        <b>Adjust inventory</b>
        <div className="a-row" style={{ alignItems: "flex-end" }}>
          <div style={{ width: 150 }}><AdminField label={`Change (now ${variant.stock})`} hint="+10 adds, −5 removes"><input type="number" step="1" value={delta} onChange={(e) => setDelta(e.target.value)} required placeholder="e.g. 10" /></AdminField></div>
          <div style={{ flex: "1 1 200px" }}><AdminField label="Reason" hint="Saved in the inventory history"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. New stock received" /></AdminField></div>
          <button className="abtn abtn-secondary" style={{ marginBottom: 22 }}>Update stock</button>
        </div>
      </form>
    </div>
  );
}

export default function AdminProductDetail() {
  return <AdminShell>{({ store }) => <ProductDetail store={store} />}</AdminShell>;
}
