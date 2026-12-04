"use client";
import { useEffect, useState } from "react";
import AdminShell, {
  AdminError, AdminField, Badge, Card, EmptyState, Icon, Modal, PageHeader, Pagination, Skeleton, Thumb, useToast,
} from "../../../components/AdminShell";
import {
  listAdminProducts, createAdminProduct, deleteAdminProduct, listAdminCategories,
} from "../../../lib/admin-api";
import { formatRs } from "../../../lib/products";

const LOW_STOCK = 8;
const EMPTY = { title: "", description: "", categoryId: "", variantName: "", price: "", sku: "", size: "", color: "", discount: "", stock: "" };

const salePrice = (v) => Number(v.price) * (1 - Number(v.discount || 0) / 100);

function priceRange(variants) {
  if (!variants?.length) return "—";
  const prices = variants.map(salePrice);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return lo === hi ? formatRs(lo) : `${formatRs(lo)} – ${formatRs(hi)}`;
}

function Inventory({ variants }) {
  const vs = variants || [];
  const total = vs.reduce((s, v) => s + Number(v.stock || 0), 0);
  const low = vs.some((v) => Number(v.stock) <= LOW_STOCK);
  const label = `${total} in stock${vs.length > 1 ? ` for ${vs.length} variants` : ""}`;
  if (total <= 0) return <span className="a-low">Out of stock</span>;
  return <span className={low ? "a-low" : ""}>{label}</span>;
}

function Products({ store }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [toast, showToast] = useToast();

  async function load(p = page, q = query) {
    setLoading(true);
    setError("");
    try {
      const [pr, cat] = await Promise.all([
        listAdminProducts(store.id, { page: p, limit: 20, search: q }),
        categories.length ? Promise.resolve(null) : listAdminCategories(store.id, { limit: 50 }),
      ]);
      setProducts(pr.data || []);
      setMeta(pr.meta || null);
      if (cat) setCategories(cat.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load products.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(1, "");
    if (new URLSearchParams(window.location.search).get("new")) setShowCreate(true);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [store.id]);

  function runSearch(e) {
    e.preventDefault();
    setQuery(search);
    setPage(1);
    load(1, search);
  }

  function openCreate() {
    const firstActive = categories.find((c) => c.isActive !== false);
    setForm({ ...EMPTY, categoryId: firstActive?.id || "" });
    setFormError("");
    setShowCreate(true);
  }

  async function create(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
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
      const created = await createAdminProduct(store.id, {
        title: form.title,
        ...(form.description ? { description: form.description } : {}),
        categoryId: form.categoryId,
        productVariants: [variant],
      });
      setShowCreate(false);
      showToast("Product created");
      if (created?.id) { window.location.href = `/admin/products/${created.id}`; return; }
      load(1, query);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create the product.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(p) {
    if (!window.confirm(`Delete "${p.name}"? It will be removed from the store.`)) return;
    setError("");
    try {
      await deleteAdminProduct(store.id, p.id);
      showToast("Product deleted");
      load(page, query);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the product.");
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const totalPages = meta?.totalPages || 1;
  const total = meta?.total ?? meta?.totalItems;

  return (
    <div className="a-page">
      <PageHeader
        title="Products"
        actions={<button className="abtn abtn-primary" onClick={openCreate}><Icon name="plus" size={16} />Add product</button>}
      />
      <AdminError error={error} />

      <Card flush>
        <form className="a-filterbar" onSubmit={runSearch} role="search">
          <div className="a-search">
            <Icon name="search" size={16} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products" aria-label="Search products" />
          </div>
          <button className="abtn abtn-secondary">Search</button>
          {query && <button type="button" className="abtn abtn-plain" onClick={() => { setSearch(""); setQuery(""); setPage(1); load(1, ""); }}>Clear</button>}
        </form>

        {loading ? <div className="a-card-body"><Skeleton lines={6} /></div> : products.length === 0 ? (
          query
            ? <EmptyState icon="search" title="No products found">Try changing the search term.</EmptyState>
            : <EmptyState title="Add your first product" action={<button className="abtn abtn-primary" onClick={openCreate}>Add product</button>}>Products you add appear in your online store.</EmptyState>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Product</th><th className="hide-sm">Status</th><th>Inventory</th><th className="hide-sm">Category</th><th className="num">Price</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => { window.location.href = `/admin/products/${p.id}`; }}>
                    <td>
                      <div className="a-cell-product">
                        <Thumb src={(p.media || []).find((m) => m.isPrimary)?.url || p.media?.[0]?.url} alt={p.name} />
                        <a className="row-link" href={`/admin/products/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.name}</a>
                      </div>
                    </td>
                    <td className="hide-sm"><Badge tone="success">Active</Badge></td>
                    <td><Inventory variants={p.variants} /></td>
                    <td className="hide-sm">{p.category?.name || "—"}</td>
                    <td className="num">{priceRange(p.variants)}</td>
                    <td className="num" onClick={(e) => e.stopPropagation()}>
                      <button className="abtn abtn-critical-plain" onClick={() => remove(p)} aria-label={`Delete ${p.name}`} title="Delete"><Icon name="trash" size={16} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && products.length > 0 && (
          <Pagination page={page} totalPages={totalPages} total={total} noun="products" onChange={(p) => { setPage(p); load(p, query); }} />
        )}
      </Card>

      {showCreate && (
        <Modal
          title="Add product"
          onClose={() => setShowCreate(false)}
          onSubmit={create}
          footer={<>
            <button type="button" className="abtn abtn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
            <button className="abtn abtn-primary" disabled={saving}>{saving ? "Saving…" : "Save product"}</button>
          </>}
        >
          <AdminError error={formError} />
          <AdminField label="Title"><input value={form.title} onChange={set("title")} required placeholder="e.g. Royal Porcelain Dinner Set" /></AdminField>
          <AdminField label="Description"><textarea value={form.description} onChange={set("description")} rows={3} /></AdminField>
          <AdminField label="Category">
            <select value={form.categoryId} onChange={set("categoryId")} required>
              <option value="">Select a category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive === false ? " (hidden)" : ""}</option>)}
            </select>
          </AdminField>

          <div className="a-section-title">Pricing &amp; inventory</div>
          <div className="a-grid-2">
            <AdminField label="Price" prefix="Rs"><input type="number" min="0" step="1" value={form.price} onChange={set("price")} required /></AdminField>
            <AdminField label="Discount %"><input type="number" min="0" max="100" step="1" value={form.discount} onChange={set("discount")} placeholder="0" /></AdminField>
            <AdminField label="SKU" hint="Unique within your store"><input value={form.sku} onChange={set("sku")} required /></AdminField>
            <AdminField label="Quantity in stock"><input type="number" min="0" step="1" value={form.stock} onChange={set("stock")} required /></AdminField>
          </div>

          <div className="a-section-title">Variant</div>
          <div className="a-grid-2">
            <AdminField label="Size" hint="e.g. 72 pcs, 24 cm, 750 ml"><input value={form.size} onChange={set("size")} required /></AdminField>
            <AdminField label="Colour"><input value={form.color} onChange={set("color")} /></AdminField>
          </div>
          <AdminField label="Variant name" hint="Optional — defaults to “Title - Size”"><input value={form.variantName} onChange={set("variantName")} /></AdminField>
        </Modal>
      )}
      {toast}
    </div>
  );
}

export default function AdminProducts() {
  return <AdminShell>{({ store }) => <Products store={store} />}</AdminShell>;
}
