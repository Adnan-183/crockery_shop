"use client";
import { useEffect, useState } from "react";
import AdminShell, {
  AdminError, Card, EmptyState, OrderStatusBadge, PaymentBadge, Skeleton, Thumb, Icon,
} from "../../components/AdminShell";
import { listStoreOrders, listAdminProducts, getStoreSettings } from "../../lib/admin-api";
import { formatRs } from "../../lib/products";

const LOW_STOCK = 8;

/** YYYY-MM-DD of a date in the store's timezone (falls back to the browser's). */
function dayKey(date, timeZone) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date); }
  catch { return new Intl.DateTimeFormat("en-CA").format(date); }
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Dashboard({ me, store }) {
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [o, p, s, pend] = await Promise.all([
          listStoreOrders(store.id, { page: 1, limit: 50 }),
          listAdminProducts(store.id, { page: 1, limit: 100 }),
          getStoreSettings(store.id).catch(() => null),
          listStoreOrders(store.id, { page: 1, limit: 1, status: "PENDING" }).catch(() => null),
        ]);
        if (cancelled) return;
        setOrders(o.data || []);
        setProducts(p.data || []);
        setSettings(s);
        setPendingTotal(pend?.meta?.total ?? 0);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the dashboard.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [store.id]);

  const tz = settings?.timezone || undefined;
  const today = dayKey(new Date(), tz);
  const todayOrders = orders.filter((o) => o.createdAt && o.status !== "CANCELLED" && dayKey(new Date(o.createdAt), tz) === today);
  const todaySales = todayOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const aov = todayOrders.length ? Math.round(todaySales / todayOrders.length) : 0;

  const lowStock = products
    .flatMap((p) => (p.variants || []).map((v) => ({ p, v, stock: Number(v.stock) })))
    .filter((x) => x.stock <= LOW_STOCK)
    .sort((a, b) => a.stock - b.stock);
  const outOfStock = lowStock.filter((x) => x.stock <= 0).length;

  const name = me.user?.firstName || "";
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) });

  return (
    <div className="a-page">
      <div className="a-greeting">
        <h1>{greeting()}{name ? `, ${name}` : ""}</h1>
        <p>Here&apos;s what&apos;s happening with {store.name} today · {dateLabel}</p>
      </div>
      <AdminError error={error} />

      {loading ? <Card><Skeleton lines={5} /></Card> : (
        <>
          <div className="a-kpis">
            <div className="a-kpi">
              <div className="a-kpi-label">Sales today</div>
              <div className="a-kpi-value">{formatRs(todaySales)}</div>
              <div className="a-kpi-meta">Excludes cancelled orders</div>
            </div>
            <div className="a-kpi">
              <div className="a-kpi-label">Orders today</div>
              <div className="a-kpi-value">{todayOrders.length}</div>
              <div className="a-kpi-meta">{orders.length} recent in total</div>
            </div>
            <div className="a-kpi">
              <div className="a-kpi-label">Average order value</div>
              <div className="a-kpi-value">{formatRs(aov)}</div>
              <div className="a-kpi-meta">Today</div>
            </div>
            <a className="a-kpi" href="/admin/orders?status=PENDING">
              <div className="a-kpi-label">Orders to confirm</div>
              <div className="a-kpi-value">{pendingTotal}</div>
              <div className="a-kpi-meta">{pendingTotal ? "Pending — review now →" : "All caught up"}</div>
            </a>
          </div>

          <div className="a-split">
            <Card title="Recent orders" actions={<a className="abtn abtn-plain" href="/admin/orders">View all</a>} flush>
              {orders.length === 0 ? (
                <EmptyState icon="orders" title="No orders yet">New orders from your store will show up here.</EmptyState>
              ) : (
                <div className="a-table-wrap" style={{ marginTop: 12 }}>
                  <table className="a-table">
                    <thead><tr><th>Order</th><th className="hide-sm">Customer</th><th className="hide-sm">Payment</th><th>Status</th><th className="num">Total</th></tr></thead>
                    <tbody>
                      {orders.slice(0, 8).map((o) => (
                        <tr key={o.id} className="clickable" onClick={() => { window.location.href = `/admin/orders/${o.id}`; }}>
                          <td className="nowrap"><a className="row-link" href={`/admin/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.orderNumber || o.id}</a></td>
                          <td className="hide-sm">{o.customer?.name || "—"}</td>
                          <td className="hide-sm"><PaymentBadge status={o.paymentStatus} /></td>
                          <td><OrderStatusBadge status={o.status} /></td>
                          <td className="num">{formatRs(Number(o.total || 0))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <div>
              <Card title="Inventory alerts" actions={lowStock.length > 0 && <span className="a-badge critical">{lowStock.length}</span>} flush>
                {lowStock.length === 0 ? (
                  <div className="a-card-body a-subdued-text">All variants have more than {LOW_STOCK} in stock.</div>
                ) : (
                  <div style={{ marginTop: 10 }}>
                    {lowStock.slice(0, 6).map(({ p, v, stock }) => (
                      <a key={v.id} href={`/admin/products/${p.id}`} className="a-variant-row" style={{ gridTemplateColumns: "auto minmax(0,1fr) auto", textDecoration: "none", color: "inherit", borderTop: "1px solid var(--a-border)", padding: "10px 16px" }}>
                        <Thumb src={p.media?.[0]?.url} alt={p.name} />
                        <span style={{ minWidth: 0 }}>
                          <span className="name" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                          <span className="meta">{[v.size, v.color].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className={stock <= 0 ? "a-badge critical" : "a-badge warning"}>{stock <= 0 ? "Out of stock" : `${stock} left`}</span>
                      </a>
                    ))}
                    {lowStock.length > 6 && <div className="a-card-foot" style={{ justifyContent: "center" }}><a className="abtn abtn-plain" href="/admin/products">+{lowStock.length - 6} more low-stock variants</a></div>}
                  </div>
                )}
              </Card>
              <Card title="Store">
                <dl className="a-dl">
                  <div><dt>Catalogue</dt><dd>{products.length} products{outOfStock ? ` · ${outOfStock} variants out of stock` : ""}</dd></div>
                  <div><dt>Currency · Timezone</dt><dd>{settings ? `${settings.currency} · ${settings.timezone}` : "—"}</dd></div>
                  <div><dt>Advance payment</dt><dd>{settings?.advancePaymentPercent ? `${settings.advancePaymentPercent}% at checkout` : "Not required (cash on delivery)"}</dd></div>
                </dl>
                <div className="a-row" style={{ marginTop: 14 }}>
                  <a className="abtn abtn-secondary" href="/admin/products?new=1"><Icon name="plus" size={16} />Add product</a>
                  <a className="abtn abtn-secondary" href="/admin/settings">Settings</a>
                </div>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  return <AdminShell>{({ me, store }) => <Dashboard me={me} store={store} />}</AdminShell>;
}
