"use client";
import { useEffect, useState } from "react";
import AdminShell, {
  AdminError, Card, EmptyState, Icon, OrderStatusBadge, PageHeader, Pagination, PaymentBadge, Skeleton, SourceBadge,
} from "../../../components/AdminShell";
import { listStoreOrders, ORDER_SOURCES } from "../../../lib/admin-api";
import { formatRs } from "../../../lib/products";

const TABS = [
  ["", "All"],
  ["PENDING", "Pending"],
  ["CONFIRMED", "Confirmed"],
  ["PROCESSING", "Processing"],
  ["PACKED", "Packed"],
  ["SHIPPED", "Shipped"],
  ["DELIVERED", "Delivered"],
  ["CANCELLED", "Cancelled"],
];

function formatDate(d) {
  if (!d) return "—";
  const date = new Date(d);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? `Today at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function Orders({ store }) {
  const [orders, setOrders] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(null);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(p, q, s, src = source) {
    setLoading(true);
    setError("");
    try {
      const res = await listStoreOrders(store.id, { page: p, limit: 20, search: q, status: s || undefined, source: src || undefined });
      setOrders(res.data || []);
      setMeta(res.meta || null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get("status") || "";
    const src = params.get("source") || "";
    setStatus(s);
    setSource(src);
    load(1, "", s, src);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [store.id]);

  function pickTab(s) {
    setStatus(s);
    setPage(1);
    const url = new URL(window.location.href);
    if (s) url.searchParams.set("status", s); else url.searchParams.delete("status");
    window.history.replaceState(null, "", url);
    load(1, query, s);
  }

  function pickSource(src) {
    setSource(src);
    setPage(1);
    const url = new URL(window.location.href);
    if (src) url.searchParams.set("source", src); else url.searchParams.delete("source");
    window.history.replaceState(null, "", url);
    load(1, query, status, src);
  }

  return (
    <div className="a-page">
      <PageHeader title="Orders" actions={<a className="abtn abtn-primary" href="/admin/orders/new"><Icon name="plus" size={16} />Create order</a>} />
      <AdminError error={error} />
      <Card flush>
        <div className="a-tabs" role="tablist" aria-label="Filter orders by status">
          {TABS.map(([s, label]) => (
            <button key={s || "all"} role="tab" aria-selected={status === s} className={`a-tab${status === s ? " active" : ""}`} onClick={() => pickTab(s)}>{label}</button>
          ))}
        </div>
        <form className="a-filterbar" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(search); setPage(1); load(1, search, status); }}>
          <div className="a-search">
            <Icon name="search" size={16} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by order number, customer name or phone" aria-label="Search orders" />
          </div>
          <select className="a-select-sm" value={source} onChange={(e) => pickSource(e.target.value)} aria-label="Filter by channel">
            <option value="">All channels</option>
            <option value="WEBSITE">Website</option>
            {ORDER_SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className="abtn abtn-secondary">Search</button>
          {query && <button type="button" className="abtn abtn-plain" onClick={() => { setSearch(""); setQuery(""); setPage(1); load(1, "", status); }}>Clear</button>}
        </form>

        {loading || status === null ? <div className="a-card-body"><Skeleton lines={6} /></div> : orders.length === 0 ? (
          <EmptyState icon="orders" title={query || status || source ? "No orders match" : "No orders yet"}>
            {query || status || source ? "Try a different status, channel or search term." : "When customers check out, their orders appear here. Orders from WhatsApp or phone can be added with Create order."}
          </EmptyState>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <thead><tr><th>Order</th><th className="hide-sm">Date</th><th>Customer</th><th className="hide-sm">Channel</th><th className="hide-sm">Payment</th><th>Status</th><th className="hide-sm hide-md num">Items</th><th className="num">Total</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="clickable" onClick={() => { window.location.href = `/admin/orders/${o.id}`; }}>
                    <td className="nowrap"><a className="row-link" href={`/admin/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.orderNumber || o.id}</a></td>
                    <td className="hide-sm nowrap a-subdued-text">{formatDate(o.createdAt)}</td>
                    <td style={{ overflowWrap: "anywhere", minWidth: 120 }}>{o.customer?.name || "—"}{o.customer?.phone && <div className="a-small a-subdued-text">{o.customer.phone}</div>}</td>
                    <td className="hide-sm"><SourceBadge source={o.source} /></td>
                    <td className="hide-sm"><PaymentBadge status={o.paymentStatus} />{o.paymentMethod && <div className="a-small a-subdued-text" style={{ marginTop: 3 }}>{o.paymentMethod === "COD" ? "Cash on delivery" : o.paymentMethod}</div>}</td>
                    <td><OrderStatusBadge status={o.status} /></td>
                    <td className="hide-sm hide-md num">{o.totalQuantity ?? o.itemCount ?? "—"}</td>
                    <td className="num strong">{formatRs(Number(o.total || 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && orders.length > 0 && (
          <Pagination page={page} totalPages={meta.totalPages} total={meta.total} noun="orders" onChange={(p) => { setPage(p); load(p, query, status); }} />
        )}
      </Card>
    </div>
  );
}

export default function AdminOrders() {
  return <AdminShell>{({ store }) => <Orders store={store} />}</AdminShell>;
}
