"use client";
import { useEffect, useState } from "react";
import AdminShell, { AdminError, AdminField } from "../../../components/AdminShell";
import {
  listAdminCategories, createAdminCategory, updateAdminCategory, deleteAdminCategory,
} from "../../../lib/admin-api";

function Categories({ store }) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: "", slug: "", description: "", imageUrl: "", isActive: true, sortOrder: 0 });
  const [editing, setEditing] = useState(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await listAdminCategories(store.id, { limit: 50 });
      setItems(res.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load categories.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  async function submit(e) {
    e.preventDefault();
    setError(""); setNotice("");
    const payload = {
      name: form.name,
      slug: form.slug,
      ...(form.description ? { description: form.description } : {}),
      ...(form.imageUrl ? { imageUrl: form.imageUrl } : {}),
      isActive: form.isActive,
      sortOrder: Number(form.sortOrder || 0),
    };
    try {
      if (editing) {
        await updateAdminCategory(store.id, editing.id, payload);
        setNotice("Category updated.");
      } else {
        await createAdminCategory(store.id, payload);
        setNotice("Category created.");
      }
      setEditing(null);
      setForm({ name: "", slug: "", description: "", imageUrl: "", isActive: true, sortOrder: 0 });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the category.");
    }
  }

  return (
    <div>
      <h1>Categories</h1>
      <AdminError error={error} />
      {notice && <p style={{ color: "var(--green)", fontWeight: 600 }}>{notice}</p>}
      <form onSubmit={submit} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20, marginBottom: 20 }}>
        <h2>{editing ? `Edit: ${editing.name}` : "New category"}</h2>
        <AdminField label="Name *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></AdminField>
        <AdminField label="Slug *"><input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} required placeholder="lowercase-letters-and-hyphens" hint="Unique per store. Used in the storefront category filter." /></AdminField>
        <AdminField label="Description"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></AdminField>
        <AdminField label="Image URL"><input type="url" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} /></AdminField>
        <AdminField label="Sort order"><input type="number" min="0" step="1" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></AdminField>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Active (inactive categories are hidden on the storefront)</label>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button className="btn">{editing ? "Save category" : "Create category"}</button>
          {editing && <button type="button" className="btn secondary" onClick={() => { setEditing(null); setForm({ name: "", slug: "", description: "", imageUrl: "", isActive: true, sortOrder: 0 }); }}>Cancel edit</button>}
        </div>
      </form>

      {loading ? <p className="muted">Loading…</p> : items.length === 0 ? (
        <p className="muted">No categories yet.</p>
      ) : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th align="left">Name</th><th align="left">Slug</th><th align="left">Products</th><th align="left">Active</th><th /></tr></thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "10px 8px" }}>{c.name}</td>
                <td>{c.slug}</td>
                <td>{c._count?.products ?? "—"}</td>
                <td>{c.isActive ? "Yes" : "No"}</td>
                <td align="right" style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost" onClick={() => { setEditing(c); setForm({ name: c.name || "", slug: c.slug || "", description: c.description || "", imageUrl: c.imageUrl || "", isActive: c.isActive !== false, sortOrder: c.sortOrder ?? 0 }); }}>Edit</button>
                  <button className="btn ghost" onClick={async () => {
                    if (!window.confirm(`Delete category "${c.name}"? Categories with products or children cannot be deleted.`)) return;
                    try { await deleteAdminCategory(store.id, c.id); load(); }
                    catch (err) { setError(err instanceof Error ? err.message : "Could not delete the category."); }
                  }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function AdminCategories() {
  return <AdminShell>{({ store }) => <Categories store={store} />}</AdminShell>;
}
