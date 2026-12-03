"use client";
import { useEffect, useState } from "react";
import AdminShell, { AdminError } from "../../components/AdminShell";
import { listStoreOrders, listAdminProducts, getStoreSettings } from "../../lib/admin-api";
import { formatRs } from "../../lib/products";

// Dashboard. There is NO summary endpoint in the backend, so today's
// figures are computed here from the list endpoints (orders + products)
// and labelled as such. Variant `stock` is the initial stock recorded
// on the variant; live inventory quantity comes from the inventory
// ledger (adjust stock on the product page).
function Dashboard({ me, store }) {
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [o, p, s] = await Promise.all([
          listStoreOrders(store.id, { page: 1, limit: 50 }),
          listAdminProducts(store.id, { page: 1, limit: 50 }),
          getStoreSettings(store.id).catch(() => null),
        ]);
        if (cancelled) return;
        setOrders(o.data || []);
        setProducts(p.data || []);
        setSettings(s);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the dashboard.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [store.id]);

  const todayKey = new Date().toISOString().slice(0, 10);
  const todayOrders = orders.filter((o) => String(o.createdAt || "").slice(0, 10) === todayKey);
  const todaySales = todayOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const lowStock = [];
  for (const p of products) {
    for (const v of p.variants || []) {
      if (Number(v.stock) <= 8) lowStock.push(`${p.name} — ${v.name} (stock ${v.stock})`);
    }
  }

  return (
    <div>
      <div className="admin-page-head">
        <h1>{store.name}</h1>
        <p className="muted">Signed in as {me.user?.email} · Role: {store.role} · Store: {store.slug}{store.isActive ? "" : " (inactive)"} · Figures below are computed from the orders/products lists — there is no backend summary endpoint.</p>
      </div>
      <AdminError error={error} />
      {loading ? <div aria-busy="true"><div className="admin-skeleton" style={{ width: "70%" }} /><div className="admin-skeleton" style={{ width: "50%" }} /></div> : (
        <>
          <div className="admin-stat-grid">
            <div className="admin-stat"><span className="admin-stat-label">Today&apos;s sales (from list)</span><b>{formatRs(todaySales)}</b></div>
            <div className="admin-stat"><span className="admin-stat-label">Orders today</span><b>{todayOrders.length}</b></div>
            <div className="admin-stat"><span className="admin-stat-label">Average order today</span><b>{todayOrders.length ? formatRs(Math.round(todaySales / todayOrders.length)) : formatRs(0)}</b></div>
            <div className="admin-stat"><span className="admin-stat-label">Products in catalogue</span><b>{products.length}</b></div>
            <div className="admin-stat"><span className="admin-stat-label">Currency / timezone</span><b>{settings ? `${settings.currency} · ${settings.timezone}` : "—"}</b></div>
            <div className="admin-stat"><span className="admin-stat-label">Advance payment</span><b>{settings?.advancePaymentPercent ? `${settings.advancePaymentPercent}% required` : "Not required"}</b></div>
          </div>
          <div className="admin-panel">
            <h2>Low stock (variant stock ≤ 8)</h2>
            {lowStock.length === 0 ? <p className="muted">No low-stock variants in the first 50 products.</p> : (
              <ul className="admin-list">{lowStock.map((l) => <li key={l}>{l}</li>)}</ul>
            )}
          </div>
          <div className="admin-panel">
            <h2>Recent orders</h2>
            {orders.length === 0 ? <p className="muted">No orders yet.</p> : (
              <ul className="admin-list">
                {orders.slice(0, 8).map((o) => (
                  <li key={o.id}><a href={`/admin/orders/${o.id}`}>{o.orderNumber || o.id}</a> — <span className="admin-status">{o.status}</span> · {formatRs(Number(o.total || 0))} · {o.customer?.name || "Customer"}</li>
                ))}
              </ul>
            )}
            <p style={{ marginTop: 12 }}><a href="/admin/orders">View all orders →</a></p>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  return <AdminShell>{({ me, store }) => <Dashboard me={me} store={store} />}</AdminShell>;
}
