"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AdminShell, { AdminError, AdminField } from "../../../../components/AdminShell";
import {
  getAdminProduct, updateAdminProduct, addAdminVariant, updateAdminVariant,
  deleteAdminVariant, adjustInventory, listAdminCategories,
  listProductMedia, addProductMedia, deleteProductMedia,
} from "../../../../lib/admin-api";
import { formatRs } from "../../../../lib/products";

function ProductDetail({ store }) {
  const params = useParams();
  const productId = params?.id;
  const [product, setProduct] = useState(null);
  const [categories, setCategories] = useState([]);
  const [media, setMedia] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState({ name: "", description: "", categoryId: "" });
  const [newVariant, setNewVariant] = useState({ name: "", price: "", sku: "", size: "", color: "", discount: "", stock: "" });
  const [adjust, setAdjust] = useState({});
  const [mediaForm, setMediaForm] = useState({ url: "", altText: "", isPrimary: false });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [p, cat, med] = await Promise.all([
        getAdminProduct(store.id, productId),
        listAdminCategories(store.id, { limit: 50 }),
        listProductMedia(store.id, productId).catch(() => ({ data: [] })),
      ]);
      setProduct(p);
      setEdit({ name: p.name || "", description: p.description || "", categoryId: p.categoryId || p.category?.id || "" });
      setCategories(cat.data || []);
      setMedia(med.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the product.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (productId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id, productId]);

  async function saveProduct(e) {
    e.preventDefault();
    setError(""); setNotice("");
    try {
      await updateAdminProduct(store.id, productId, {
        name: edit.name,
        description: edit.description || null,
        categoryId: edit.categoryId,
      });
      setNotice("Product updated.");
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update the product."); }
  }

  async function saveVariant(v, patch) {
    setError(""); setNotice("");
    try {
      await updateAdminVariant(store.id, productId, v.id, patch);
      setNotice("Variant updated. Note: stock is not changed here — use Adjust stock below.");
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update the variant."); }
  }

  async function createVariant(e) {
    e.preventDefault();
    setError(""); setNotice("");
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
      setNotice("Variant added.");
      setNewVariant({ name: "", price: "", sku: "", size: "", color: "", discount: "", stock: "" });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not add the variant."); }
  }

  async function doAdjust(variantId) {
    const a = adjust[variantId] || {};
    const delta = Number(a.delta);
    if (!delta) { setError("Enter a non-zero stock change (positive adds, negative removes)."); return; }
    setError(""); setNotice("");
    try {
      await adjustInventory(store.id, variantId, delta, a.reason || undefined);
      setNotice("Stock adjusted in the inventory ledger.");
      setAdjust((s) => ({ ...s, [variantId]: { delta: "", reason: "" } }));
      load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not adjust stock."); }
  }

  if (loading) return <p className="muted">Loading…</p>;
  if (!product) return <div><AdminError error={error} /><p><a href="/admin/products">← Back to products</a></p></div>;

  return (
    <div>
      <p><a href="/admin/products">← Back to products</a></p>
      <h1>{product.name}</h1>
      <AdminError error={error} />
      {notice && <p style={{ color: "var(--green)", fontWeight: 600 }}>{notice}</p>}

      <form onSubmit={saveProduct} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20, marginBottom: 20 }}>
        <h2>Product details</h2>
        <AdminField label="Name *"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></AdminField>
        <AdminField label="Description"><input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></AdminField>
        <AdminField label="Category *">
          <select value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })} required>
            <option value="">Choose a category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </AdminField>
        <button className="btn">Save product</button>
      </form>

      <h2>Variants</h2>
      <p className="muted">Price is the base price; discount % is applied at checkout. Stock shown is the variant&apos;s recorded stock — use Adjust stock to change live inventory.</p>
      {(product.variants || []).map((v) => (
        <div key={v.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 16, marginBottom: 12 }}>
          <b>{v.name}</b> · {formatRs(Number(v.price))}{Number(v.discount || 0) > 0 ? ` · ${v.discount}% off` : ""} · {v.size}{v.color ? ` · ${v.color}` : ""} · SKU {v.sku} · Stock {v.stock}
          <VariantForm
            variant={v}
            onSave={(patch) => saveVariant(v, patch)}
            onDelete={async () => {
              if (!window.confirm(`Delete variant "${v.name}"?`)) return;
              try { await deleteAdminVariant(store.id, productId, v.id); load(); }
              catch (err) { setError(err instanceof Error ? err.message : "Could not delete the variant."); }
            }}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "end" }}>
            <AdminField label="Adjust stock (signed change)">
              <input type="number" step="1" placeholder="e.g. 10 or -5" value={(adjust[v.id] || {}).delta || ""} onChange={(e) => setAdjust((s) => ({ ...s, [v.id]: { ...(s[v.id] || {}), delta: e.target.value } }))} />
            </AdminField>
            <AdminField label="Reason"><input placeholder="e.g. New stock received" value={(adjust[v.id] || {}).reason || ""} onChange={(e) => setAdjust((s) => ({ ...s, [v.id]: { ...(s[v.id] || {}), reason: e.target.value } }))} /></AdminField>
            <button className="btn secondary" onClick={() => doAdjust(v.id)}>Adjust stock</button>
          </div>
        </div>
      ))}

      <form onSubmit={createVariant} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20, marginBottom: 20 }}>
        <h2>Add variant</h2>
        <AdminField label="Name"><input value={newVariant.name} onChange={(e) => setNewVariant({ ...newVariant, name: e.target.value })} placeholder="Product name - size" /></AdminField>
        <AdminField label="Price (Rs) *"><input type="number" min="0" step="0.01" value={newVariant.price} onChange={(e) => setNewVariant({ ...newVariant, price: e.target.value })} required /></AdminField>
        <AdminField label="SKU *"><input value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} required /></AdminField>
        <AdminField label="Size *"><input value={newVariant.size} onChange={(e) => setNewVariant({ ...newVariant, size: e.target.value })} required placeholder="e.g. 72 pcs" /></AdminField>
        <AdminField label="Colour"><input value={newVariant.color} onChange={(e) => setNewVariant({ ...newVariant, color: e.target.value })} /></AdminField>
        <AdminField label="Discount %"><input type="number" min="0" max="100" step="0.01" value={newVariant.discount} onChange={(e) => setNewVariant({ ...newVariant, discount: e.target.value })} /></AdminField>
        <AdminField label="Initial stock *"><input type="number" min="0" step="1" value={newVariant.stock} onChange={(e) => setNewVariant({ ...newVariant, stock: e.target.value })} required /></AdminField>
        <button className="btn">Add variant</button>
      </form>

      <h2>Images (by URL)</h2>
      <p className="muted">Images are stored as URLs. File upload is a separate backend flow and is not offered here.</p>
      {media.length === 0 ? <p className="muted">No images yet.</p> : (
        <ul>
          {media.map((m) => (
            <li key={m.id}>
              <a href={m.url} target="_blank" rel="noreferrer">{m.altText || m.url}</a>
              {m.isPrimary ? " (primary)" : ""}
              {" "}
              <button className="btn ghost" onClick={async () => {
                try { await deleteProductMedia(store.id, productId, m.id); load(); }
                catch (err) { setError(err instanceof Error ? err.message : "Could not delete the image."); }
              }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={async (e) => {
        e.preventDefault();
        try {
          await addProductMedia(store.id, productId, { url: mediaForm.url, ...(mediaForm.altText ? { altText: mediaForm.altText } : {}), isPrimary: mediaForm.isPrimary });
          setMediaForm({ url: "", altText: "", isPrimary: false });
          load();
        } catch (err) { setError(err instanceof Error ? err.message : "Could not add the image."); }
      }}>
        <AdminField label="Image URL *"><input type="url" value={mediaForm.url} onChange={(e) => setMediaForm({ ...mediaForm, url: e.target.value })} required placeholder="https://…" /></AdminField>
        <AdminField label="Alt text"><input value={mediaForm.altText} onChange={(e) => setMediaForm({ ...mediaForm, altText: e.target.value })} /></AdminField>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={mediaForm.isPrimary} onChange={(e) => setMediaForm({ ...mediaForm, isPrimary: e.target.checked })} /> Primary image</label>
        <div style={{ marginTop: 10 }}><button className="btn">Add image</button></div>
      </form>
    </div>
  );
}

function VariantForm({ variant, onSave, onDelete }) {
  const [f, setF] = useState({
    name: variant.name || "", price: variant.price ?? "", sku: variant.sku || "",
    discount: variant.discount ?? "", size: variant.size || "", color: variant.color || "",
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ name: f.name, price: Number(f.price), sku: f.sku, discount: Number(f.discount || 0), size: f.size, color: f.color || null }); }} style={{ marginTop: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
        <AdminField label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></AdminField>
        <AdminField label="Price"><input type="number" min="0" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></AdminField>
        <AdminField label="SKU"><input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></AdminField>
        <AdminField label="Discount %"><input type="number" min="0" max="100" step="0.01" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></AdminField>
        <AdminField label="Size"><input value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} /></AdminField>
        <AdminField label="Colour"><input value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></AdminField>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn secondary">Save variant</button>
        <button type="button" className="btn ghost" onClick={onDelete}>Delete variant</button>
      </div>
    </form>
  );
}

export default function AdminProductDetail() {
  return <AdminShell>{({ store }) => <ProductDetail store={store} />}</AdminShell>;
}
