"use client";
import { useEffect, useState } from "react";
import AdminShell, {
  AdminError, AdminField, Badge, Card, EmptyState, Icon, PageHeader, Skeleton, Thumb, useToast,
} from "../../../components/AdminShell";
import {
  listAdminCategories, createAdminCategory, updateAdminCategory, deleteAdminCategory,
} from "../../../lib/admin-api";

const EMPTY = { name: "", slug: "", description: "", imageUrl: "", isActive: true, sortOrder: 0 };
const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function Categories({ store }) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toast, showToast] = useToast();

  async function load() {
    try {
      const res = await listAdminCategories(store.id, { limit: 50 });
      setItems((res.data || []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load categories.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  function reset() { setEditing(null); setForm(EMPTY); setSlugTouched(false); }

  function startEdit(c) {
    setEditing(c);
    setSlugTouched(true);
    setForm({ name: c.name || "", slug: c.slug || "", description: c.description || "", imageUrl: c.imageUrl || "", isActive: c.isActive !== false, sortOrder: c.sortOrder ?? 0 });
    if (window.innerWidth < 960) document.getElementById("category-form")?.scrollIntoView({ behavior: "smooth" });
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    const payload = {
      name: form.name,
      slug: form.slug,
      ...(form.description ? { description: form.description } : {}),
      ...(form.imageUrl ? { imageUrl: form.imageUrl } : {}),
      isActive: form.isActive,
      sortOrder: Number(form.sortOrder || 0),
    };
    try {
      if (editing) await updateAdminCategory(store.id, editing.id, payload);
      else await createAdminCategory(store.id, payload);
      showToast(editing ? "Category saved" : "Category created");
      reset();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the category.");
    }
  }

  async function remove(c) {
    if (!window.confirm(`Delete "${c.name}"?`)) return;
    setError("");
    try { await deleteAdminCategory(store.id, c.id); showToast("Category deleted"); if (editing?.id === c.id) reset(); load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not delete the category."); }
  }

  return (
    <div className="a-page">
      <PageHeader title="Categories" subtitle="Group products into collections shown as filters in your store." />
      <AdminError error={error} />
      <div className="a-split">
        <Card flush>
          {loading ? <div className="a-card-body"><Skeleton lines={6} /></div> : items.length === 0 ? (
            <EmptyState icon="categories" title="No categories yet">Create your first category with the form.</EmptyState>
          ) : (
            <div className="a-table-wrap">
              <table className="a-table">
                <thead><tr><th>Category</th><th className="num">Products</th><th>Visibility</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={c.id} className="clickable" onClick={() => startEdit(c)} style={editing?.id === c.id ? { background: "var(--a-brand-soft)" } : undefined}>
                      <td>
                        <div className="a-cell-product" style={{ minWidth: 180 }}>
                          <Thumb src={c.imageUrl} alt={c.name} />
                          <div><div className="strong">{c.name}</div><div className="a-small a-subdued-text">/{c.slug}</div></div>
                        </div>
                      </td>
                      <td className="num">{c._count?.products ?? "—"}</td>
                      <td>{c.isActive ? <Badge tone="success">Visible</Badge> : <Badge tone="neutral">Hidden</Badge>}</td>
                      <td className="num nowrap" onClick={(e) => e.stopPropagation()}>
                        <button className="abtn abtn-plain" onClick={() => startEdit(c)}>Edit</button>
                        <button className="abtn abtn-critical-plain" onClick={() => remove(c)} aria-label={`Delete ${c.name}`} title={c._count?.products ? "Move its products first" : "Delete"} disabled={c._count?.products > 0}><Icon name="trash" size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <form id="category-form" onSubmit={submit}>
          <Card
            title={editing ? `Edit ${editing.name}` : "New category"}
            actions={editing && <button type="button" className="abtn abtn-plain" onClick={reset}>Cancel</button>}
            footer={<button className="abtn abtn-primary">{editing ? "Save" : "Create category"}</button>}
          >
            <div className="a-stack">
              <AdminField label="Name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })} required placeholder="e.g. Tea Sets" /></AdminField>
              <AdminField label="URL handle" hint="Lowercase letters, numbers and hyphens"><input value={form.slug} onChange={(e) => { setSlugTouched(true); setForm({ ...form, slug: e.target.value }); }} required pattern="[a-z0-9]+(-[a-z0-9]+)*" /></AdminField>
              <AdminField label="Description"><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} /></AdminField>
              <AdminField label="Image URL"><input type="url" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://…" /></AdminField>
              <AdminField label="Sort order" hint="Lower numbers appear first"><input type="number" min="0" step="1" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></AdminField>
              <label className="a-check"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /><span>Visible in store<small>Hidden categories don&apos;t appear in the storefront filter.</small></span></label>
            </div>
          </Card>
        </form>
      </div>
      {toast}
    </div>
  );
}

export default function AdminCategories() {
  return <AdminShell>{({ store }) => <Categories store={store} />}</AdminShell>;
}
