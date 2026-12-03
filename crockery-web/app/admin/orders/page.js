"use client";
import { useEffect, useState } from "react";
import AdminShell, { AdminError } from "../../../components/AdminShell";
import { listStoreOrders } from "../../../lib/admin-api";
import { formatRs } from "../../../lib/products";

const STATUSES = ["", "PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED", "PAID"];

function Orders({ store }) {
  const [orders, setOrders] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(p = page, q = search, s = status) {
    setLoading(true);
    setError("");
    try {
      const res = await listStoreOrders(store.id, { page: p, limit: 20, search: q, status: s || undefined });
      setOrders(res.data || []);
      setMeta(res.meta || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(1, "", ""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  return (
    <div>
      <div className="admin-page-head">
        <h1>Orders</h1>
        <p className="muted">Customer order tracking is not offered on the storefront. This list is for the owner only.</p>
      </div>
      <AdminError error={error} />
      <div className="toolbar">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order number, name, phone…" aria-label="Search orders" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          {STATUSES.map((s) => <option key={s} value={s}>{s === "" ? "All statuses" : s}</option>)}
        </select>
        <button className="btn secondary" onClick={() => { setPage(1); load(1, search, status); }}>Search</button>
      </div>
      {loading ? <div className="admin-loading" aria-busy="true"><div className="admin-skeleton" style={{ width: "70%" }} /><div className="admin-skeleton" style={{ width: "50%" }} /></div> : orders.length === 0 ? (
        <p className="admin-empty">No orders found.</p>
      ) : (
        <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Payment</th><th style={{ textAlign: "right" }}>Total</th><th>Placed</th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><a href={`/admin/orders/${o.id}`}>{o.orderNumber || o.id}</a></td>
                <td>{o.customer?.name || "—"}<br /><span className="muted" style={{ fontSize: 13 }}>{o.customer?.phone || ""}</span></td>
                <td><span className="admin-status">{o.status}</span></td>
                <td>{o.paymentMethod || "—"} · {o.paymentStatus || "—"}</td>
                <td style={{ textAlign: "right" }}>{formatRs(Number(o.total || 0))}</td>
                <td>{o.createdAt ? new Date(o.createdAt).toLocaleString() : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {meta && (
        <div className="admin-btn-row">
          <button className="btn secondary" disabled={page <= 1} onClick={() => { const p = page - 1; setPage(p); load(p, search, status); }}>← Previous</button>
          <span className="muted">Page {meta.page || page} of {meta.totalPages || 1} · {meta.total ?? orders.length} orders</span>
          <button className="btn secondary" disabled={meta.totalPages && page >= meta.totalPages} onClick={() => { const p = page + 1; setPage(p); load(p, search, status); }}>Next →</button>
        </div>
      )}
    </div>
  );
}

export default function AdminOrders() {
  return <AdminShell>{({ store }) => <Orders store={store} />}</AdminShell>;
}
