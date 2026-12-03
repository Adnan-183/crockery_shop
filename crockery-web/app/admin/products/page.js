"use client";
import { useEffect, useState } from "react";
import AdminShell, { AdminError, AdminField } from "../../../components/AdminShell";
import {
  listAdminProducts, createAdminProduct, deleteAdminProduct, listAdminCategories,
} from "../../../lib/admin-api";
import { formatRs } from "../../../lib/products";

function Products({ store }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: "", description: "", categoryId: "",
    variantName: "", price: "", sku: "", size: "", color: "", discount: "", stock: "",
  });

  async function load(p = page, q = search) {
    setLoading(true);
    setError("");
    try {
      const [pr, cat] = await Promise.all([
        listAdminProducts(store.id, { page: p, limit: 20, search: q }),
        listAdminCategories(store.id, { limit: 50 }),
      ]);
      setProducts(pr.data || []);
      setMeta(pr.meta || null);
      setCategories(cat.data || []);
      if (!form.categoryId && (cat.data || []).length) {
        setForm((f) => ({ ...f, categoryId: cat.data[0].id }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load products.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(1, ""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  async function create(e) {
    e.preventDefault();
    setError("");
    const variant = {
      name: form.variantName || `${form.title} - ${form.size || "Standard"}`,
      price: Number(form.price),
      sku: form.sku,
      size: form.size || "Standard",
      ...(form.color ? { color: form.color } : {}),
      ...(form.discount !== "" ? { discount: Number(form.discount) } : {}),
      stock: Number(form.stock),
    };
    try {
      await createAdminProduct(store.id, {
        title: form.title,
        ...(form.description ? { description: form.description } : {}),
        categoryId: form.categoryId,
        productVariants: [variant],
      });
      setShowCreate(false);
      setForm({ title: "", description: "", categoryId: form.categoryId, variantName: "", price: "", sku: "", size: "", color: "", discount: "", stock: "" });
      load(1, search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the product.");
    }
  }

  async function remove(id, name) {
    if (!window.confirm(`Delete "${name}"? This soft-deletes the product.`)) return;
    setError("");
    try {
      await deleteAdminProduct(store.id, id);
      load(page, search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the product.");
    }
  }

  return (
    <div>
      <div className="admin-page-head">
        <h1>Products</h1>
        <p className="muted">Manage the catalogue, variants and stock for this store.</p>
      </div>
      <AdminError error={error} />
      <div className="toolbar">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products…" aria-label="Search products" />
        <button className="btn secondary" onClick={() => { setPage(1); load(1, search); }}>Search</button>
        <button className="btn" onClick={() => setShowCreate(!showCreate)}>{showCreate ? "Cancel" : "+ New product"}</button>
      </div>

      {showCreate && (
        <form onSubmit={create} className="admin-card">
          <h2>New product</h2>
          <AdminField label="Title *"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></AdminField>
          <AdminField label="Description"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></AdminField>
          <AdminField label="Category *">
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>
              <option value="">Choose a category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </AdminField>
          <h3>First variant (required — the purchasable unit)</h3>
          <AdminField label="Variant name"><input value={form.variantName} onChange={(e) => setForm({ ...form, variantName: e.target.value })} placeholder="e.g. Royal Porcelain - 72 pcs" /></AdminField>
          <AdminField label="Price (Rs, base price before discount) *"><input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></AdminField>
          <AdminField label="SKU *"><input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} required placeholder="Unique per store" /></AdminField>
          <AdminField label="Size *"><input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} required placeholder="e.g. 72 pcs" hint="Size encodes the piece count for crockery (e.g. '72 pcs')." /></AdminField>
          <AdminField label="Colour"><input value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></AdminField>
          <AdminField label="Discount %"><input type="number" min="0" max="100" step="0.01" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} /></AdminField>
          <AdminField label="Initial stock *"><input type="number" min="0" step="1" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} required hint="Stock is set once here; change it later with Adjust stock (inventory ledger)." /></AdminField>
          <button className="btn">Create product</button>
        </form>
      )}

      {loading ? <div className="admin-loading" aria-busy="true"><div className="admin-skeleton" style={{ width: "70%" }} /><div className="admin-skeleton" style={{ width: "50%" }} /></div> : products.length === 0 ? (
        <p className="admin-empty">No products found.</p>
      ) : (
        <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Product</th><th>Category</th><th>Variants</th><th style={{ textAlign: "right" }}>From</th><th /></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td><a href={`/admin/products/${p.id}`}>{p.name}</a><br /><span className="muted" style={{ fontSize: 13 }}>{p.slug}</span></td>
                <td>{p.category?.name || "—"}</td>
                <td>{(p.variants || []).length}</td>
                <td style={{ textAlign: "right" }}>{(p.variants || []).length ? formatRs(Math.min(...p.variants.map((v) => Number(v.price) * (1 - Number(v.discount || 0) / 100)))) : "—"}</td>
                <td style={{ textAlign: "right" }}><button className="btn ghost" onClick={() => remove(p.id, p.name)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {meta && (
        <div className="admin-btn-row">
          <button className="btn secondary" disabled={page <= 1} onClick={() => { const p = page - 1; setPage(p); load(p, search); }}>← Previous</button>
          <span className="muted">Page {meta.currentPage || page} of {meta.totalPages || 1} · {meta.total ?? products.length} products</span>
          <button className="btn secondary" disabled={meta.totalPages && page >= meta.totalPages} onClick={() => { const p = page + 1; setPage(p); load(p, search); }}>Next →</button>
        </div>
      )}
    </div>
  );
}

export default function AdminProducts() {
  return <AdminShell>{({ store }) => <Products store={store} />}</AdminShell>;
}
