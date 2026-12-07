"use client";
import { useEffect, useMemo, useState } from "react";
import AdminShell, {
  AdminError, Card, EmptyState, Icon, OrderStatusBadge, Skeleton, SourceBadge, Thumb,
} from "../../components/AdminShell";
import {
  getStoreOrder, getStoreSettings, listAdminProducts, listStoreOrders,
} from "../../lib/admin-api";
import { formatRs } from "../../lib/products";

// There is no summary endpoint: every figure is computed in the browser
// from the orders and products lists. Revenue, orders and AOV exclude
// cancelled orders. Days are counted in Asia/Karachi (UTC+5, no DST).

const LOW_STOCK = 8;
const RANGES = [7, 30, 90];
const PKT_MS = 5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

const pktKey = (ts) => new Date(ts + PKT_MS).toISOString().slice(0, 10);
const pktDayStartMs = (key) => Date.parse(`${key}T00:00:00Z`) - PKT_MS;
const pktShort = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short" });
const pktLong = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long" });
const fmtKey = (key) => pktShort.format(new Date(pktDayStartMs(key) + 12 * 3600 * 1000));

function compactRs(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) < 1000) return formatRs(v);
  const k = v / 1000;
  return `Rs ${Math.abs(k) >= 100 ? Math.round(k) : Math.round(k * 10) / 10}k`;
}
const inWindow = (orders, start, end) => orders.filter((o) => {
  const ts = Date.parse(o.createdAt || "");
  return !Number.isNaN(ts) && ts >= start && ts < end;
});
function metricsFor(orders) {
  const revenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);
  return { revenue, count: orders.length, aov: orders.length ? revenue / orders.length : null };
}
// Daily buckets for 7/30 days, weekly for 90; empty days are zero-filled.
function buildBuckets(orders, startMs, days) {
  const step = days > 30 ? 7 : 1;
  const out = [];
  for (let i = 0; i < Math.ceil(days / step); i++) {
    const s = startMs + i * step * DAY_MS;
    const e = Math.min(s + step * DAY_MS, startMs + days * DAY_MS);
    const inB = inWindow(orders, s, e);
    out.push({ key: pktKey(s), label: fmtKey(pktKey(s)), revenue: inB.reduce((t, o) => t + Number(o.total || 0), 0), orders: inB.length });
  }
  return out;
}
function greeting() {
  const h = new Date(Date.now() + PKT_MS).getUTCHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Compare({ cur, prev, days }) {
  if (!prev || prev <= 0) return <div className="a-kpi-meta">No data for the previous {days} days</div>;
  const pct = ((cur - prev) / prev) * 100;
  const up = pct >= 0;
  return (
    <div className={`a-kpi-meta ${up ? "a-up" : "a-down"}`}>
      {up ? "▲" : "▼"} {Math.abs(pct) >= 100 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1)}% vs previous {days} days
    </div>
  );
}

function Sparkline({ values }) {
  const w = 84, h = 26, max = Math.max(0, ...values);
  if (max <= 0) return null;
  const pts = values.map((v, i) => `${(values.length === 1 ? w / 2 : (i / (values.length - 1)) * w).toFixed(1)},${(h - 3 - (v / max) * (h - 6)).toFixed(1)}`).join(" ");
  return <svg className="a-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts} fill="none" stroke="var(--a-brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}

function Chart({ buckets, prevBuckets, metric }) {
  const [hover, setHover] = useState(null);
  const pick = (b) => (metric === "revenue" ? b.revenue : b.orders);
  const values = buckets.map(pick);
  const prevValues = prevBuckets.map(pick);
  const hasPrev = prevValues.some((v) => v > 0);
  const W = 640, H = 220, top = 24, bottom = 190, plotH = bottom - top;
  const max = Math.max(1, ...values, ...(hasPrev ? prevValues : []));
  const xAt = (i) => 8 + (values.length <= 1 ? W / 2 : (i / (values.length - 1)) * (W - 16));
  const yAt = (v) => bottom - (v / max) * plotH;
  const line = values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
  const prevLine = prevValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
  const area = values.length ? `M ${xAt(0)},${bottom} L ${line.replaceAll(" ", " L ")} L ${xAt(values.length - 1)},${bottom} Z` : "";
  const labelIdx = values.length > 1 ? [0, Math.floor((values.length - 1) / 2), values.length - 1] : [0];
  const fmt = (v) => (metric === "revenue" ? formatRs(v) : `${v} order${v === 1 ? "" : "s"}`);
  const summary = buckets.map((b, i) => `${b.label}: ${fmt(values[i])}`).join("; ");

  return (
    <div className="a-chart" role="img" aria-label={`${metric === "revenue" ? "Revenue" : "Orders"} by ${buckets.length > 31 ? "week" : "day"}. ${summary}`}>
      <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {[0, 0.5, 1].map((f) => {
          const y = bottom - f * plotH;
          return (
            <g key={f}>
              <line x1="8" x2={W - 8} y1={y} y2={y} stroke="var(--a-border)" vectorEffect="non-scaling-stroke" />
              <text x="10" y={y - 5} fontSize="11" fill="var(--a-text-3)">{metric === "revenue" ? compactRs(max * f) : Math.round(max * f)}</text>
            </g>
          );
        })}
        {area && <path d={area} fill="var(--a-brand)" opacity="0.08" />}
        {hasPrev && <polyline points={prevLine} fill="none" stroke="var(--a-text-3)" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {values.length > 1 && <polyline points={line} fill="none" stroke="var(--a-brand)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {values.map((v, i) => (
          <circle key={buckets[i].key} cx={xAt(i)} cy={yAt(v)} r={hover === i ? 5 : 3.5} fill={hover === i ? "var(--a-brand)" : "#fff"} stroke="var(--a-brand)" strokeWidth="2"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        {labelIdx.map((i) => <text key={i} x={xAt(i)} y={H - 6} fontSize="11" fill="var(--a-text-3)" textAnchor={i === 0 ? "start" : i === values.length - 1 ? "end" : "middle"}>{buckets[i]?.label}</text>)}
      </svg>
      {hover !== null && buckets[hover] && (
        <div className="a-chart-tip" style={{ left: `${Math.min(86, Math.max(14, (xAt(hover) / W) * 100))}%` }}>
          <b>{fmt(values[hover])}</b><span>{buckets[hover].label}</span>
        </div>
      )}
    </div>
  );
}

function Dashboard({ me, store }) {
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState("revenue");
  const [topProducts, setTopProducts] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [o, p, s] = await Promise.all([
          listStoreOrders(store.id, { page: 1, limit: 100 }),
          listAdminProducts(store.id, { page: 1, limit: 100 }),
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

  const range = useMemo(() => {
    const endMs = pktDayStartMs(pktKey(Date.now())) + DAY_MS;
    const startMs = endMs - days * DAY_MS;
    const prevStartMs = startMs - days * DAY_MS;
    const counted = orders.filter((o) => o.status !== "CANCELLED");
    const cur = inWindow(counted, startMs, endMs);
    const prev = inWindow(counted, prevStartMs, startMs);
    return {
      cur: metricsFor(cur), prev: metricsFor(prev), curOrders: cur,
      buckets: buildBuckets(cur, startMs, days), prevBuckets: buildBuckets(prev, prevStartMs, days),
      label: `${fmtKey(pktKey(startMs))} – ${fmtKey(pktKey(endMs - 1))}`,
    };
  }, [orders, days]);

  // Low stock grouped by product, lowest first.
  const lowStock = useMemo(() => products
    .map((p) => ({ p, low: (p.variants || []).filter((v) => Number(v.stock) <= LOW_STOCK).sort((a, b) => Number(a.stock) - Number(b.stock)) }))
    .filter((g) => g.low.length)
    .map((g) => ({ ...g, lowest: Number(g.low[0].stock) }))
    .sort((a, b) => a.lowest - b.lowest || String(a.p.name).localeCompare(String(b.p.name))), [products]);

  const pending = orders.filter((o) => o.status === "PENDING").length;
  const recent = useMemo(() => [...orders].sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "")).slice(0, 6), [orders]);

  // Top products: the order list has no line items, so read the details of
  // up to 30 orders in the range and group their items by product.
  useEffect(() => {
    let cancelled = false;
    const targets = [...range.curOrders].sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "")).slice(0, 30);
    if (!targets.length) { setTopProducts([]); return undefined; }
    setTopProducts(null);
    (async () => {
      const details = await Promise.allSettled(targets.map((o) => getStoreOrder(store.id, o.id)));
      if (cancelled) return;
      const byName = new Map();
      for (const d of details) {
        if (d.status !== "fulfilled" || !d.value) continue;
        for (const item of d.value.items || []) {
          const name = item.productName || "Product";
          const qty = Number(item.quantity || 0);
          const row = byName.get(name) || { name, revenue: 0, units: 0, image: item.imageUrl || item.image };
          row.revenue += Number(item.lineTotal || 0) || Number(item.effectiveUnitPrice || item.baseUnitPrice || 0) * qty;
          row.units += qty;
          byName.set(name, row);
        }
      }
      setTopProducts([...byName.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5));
    })();
    return () => { cancelled = true; };
  }, [store.id, range.curOrders]);

  const name = me.user?.firstName || "";
  const topMax = topProducts?.[0]?.revenue || 0;

  return (
    <div className="a-page">
      <div className="a-dash-head">
        <div className="a-greeting">
          <h1>{greeting()}{name ? `, ${name}` : ""}</h1>
          <p>Here&apos;s how {store.name} is doing · {pktLong.format(new Date())}</p>
        </div>
        <div className="a-range" role="group" aria-label="Date range">
          {RANGES.map((d) => <button key={d} type="button" aria-pressed={days === d} className={days === d ? "active" : ""} onClick={() => setDays(d)}>{d} days</button>)}
        </div>
      </div>
      <AdminError error={error} />

      {loading ? <Card><Skeleton lines={6} /></Card> : (
        <>
          {(pending > 0 || lowStock.length > 0) && (
            <div className="a-banner a-banner-attention" role="status">
              <Icon name="alert" size={18} />
              <span>
                <b>Needs attention: </b>
                {pending > 0 && <a href="/admin/orders?status=PENDING">{pending} order{pending === 1 ? "" : "s"} to confirm</a>}
                {pending > 0 && lowStock.length > 0 && " · "}
                {lowStock.length > 0 && <a href="#low-stock">{lowStock.length} product{lowStock.length === 1 ? "" : "s"} low on stock</a>}
              </span>
            </div>
          )}

          <div className="a-kpis">
            <button type="button" className={`a-kpi a-kpi-btn${metric === "revenue" ? " active" : ""}`} aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>
              <div className="a-kpi-label">Revenue</div>
              <div className="a-kpi-row"><div className="a-kpi-value">{formatRs(range.cur.revenue)}</div><Sparkline values={range.buckets.map((b) => b.revenue)} /></div>
              <Compare cur={range.cur.revenue} prev={range.prev.revenue} days={days} />
            </button>
            <button type="button" className={`a-kpi a-kpi-btn${metric === "orders" ? " active" : ""}`} aria-pressed={metric === "orders"} onClick={() => setMetric("orders")}>
              <div className="a-kpi-label">Orders</div>
              <div className="a-kpi-row"><div className="a-kpi-value">{range.cur.count}</div><Sparkline values={range.buckets.map((b) => b.orders)} /></div>
              <Compare cur={range.cur.count} prev={range.prev.count} days={days} />
            </button>
            <div className="a-kpi">
              <div className="a-kpi-label">Average order value</div>
              <div className="a-kpi-value">{range.cur.aov === null ? "—" : formatRs(Math.round(range.cur.aov))}</div>
              {range.cur.aov === null ? <div className="a-kpi-meta">No orders in this period</div> : <Compare cur={range.cur.aov} prev={range.prev.aov || 0} days={days} />}
            </div>
            <a className="a-kpi" href="/admin/orders?status=PENDING">
              <div className="a-kpi-label">Orders to confirm</div>
              <div className="a-kpi-value">{pending}</div>
              <div className="a-kpi-meta">{pending ? "Pending — review now →" : "All caught up"}</div>
            </a>
          </div>

          <Card
            title={<span>{metric === "revenue" ? "Revenue" : "Orders"} <span className="a-subdued-text a-small" style={{ fontWeight: 400 }}>· {range.label}{range.prevBuckets.some((b) => b.orders) ? " · dashed: previous period" : ""}</span></span>}
            actions={<span className="strong">{metric === "revenue" ? formatRs(range.cur.revenue) : range.cur.count}</span>}
          >
            {range.cur.count === 0 ? (
              <EmptyState icon="orders" title="No orders in this period">{orders.length ? "Try a longer date range." : "Your first order will appear here once a customer checks out or you create one."}</EmptyState>
            ) : <Chart buckets={range.buckets} prevBuckets={range.prevBuckets} metric={metric} />}
          </Card>

          <div className="a-split">
            <div>
              <Card title="Recent orders" actions={<a className="abtn abtn-plain" href="/admin/orders">View all</a>} flush>
                {recent.length === 0 ? (
                  <EmptyState icon="orders" title="No orders yet">
                    New orders from your store will show up here.
                    <span style={{ display: "block", marginTop: 12 }}><a className="abtn abtn-secondary" href="/admin/orders/new"><Icon name="plus" size={16} />Create order</a></span>
                  </EmptyState>
                ) : (
                  <div className="a-table-wrap" style={{ marginTop: 12 }}>
                    <table className="a-table">
                      <thead><tr><th>Order</th><th className="hide-sm">Customer</th><th className="hide-sm">Channel</th><th>Status</th><th className="num">Total</th></tr></thead>
                      <tbody>
                        {recent.map((o) => (
                          <tr key={o.id} className="clickable" onClick={() => { window.location.href = `/admin/orders/${o.id}`; }}>
                            <td className="nowrap"><a className="row-link" href={`/admin/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.orderNumber || o.id}</a></td>
                            <td className="hide-sm" style={{ overflowWrap: "anywhere" }}>{o.customer?.name || "—"}</td>
                            <td className="hide-sm"><SourceBadge source={o.source} /></td>
                            <td><OrderStatusBadge status={o.status} /></td>
                            <td className="num">{formatRs(Number(o.total || 0))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card title={`Top products · last ${days} days`}>
                {topProducts === null ? <Skeleton lines={3} /> : topProducts.length === 0 ? (
                  <p className="a-subdued-text" style={{ margin: 0 }}>No sales in this period yet. Best sellers will rank here once orders arrive.</p>
                ) : (
                  <ol className="a-toplist">
                    {topProducts.map((t, i) => (
                      <li key={t.name}>
                        <span className="a-top-rank">{i + 1}</span>
                        <Thumb src={t.image} alt={t.name} />
                        <span className="a-top-main">
                          <span className="strong">{t.name}</span>
                          <span className="a-top-bar" aria-hidden="true"><span style={{ width: `${topMax ? Math.max(4, (t.revenue / topMax) * 100) : 0}%` }} /></span>
                        </span>
                        <span className="num"><span className="strong">{formatRs(t.revenue)}</span><br /><span className="a-small a-subdued-text">{t.units} sold</span></span>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </div>

            <div>
              <Card title={<span id="low-stock">Low stock</span>} actions={lowStock.length > 0 && <span className="a-badge critical">{lowStock.length}</span>} flush>
                {lowStock.length === 0 ? (
                  <div className="a-card-body a-subdued-text">Every variant has more than {LOW_STOCK} in stock.</div>
                ) : (
                  <div style={{ marginTop: 10 }}>
                    {lowStock.slice(0, 6).map(({ p, low, lowest }) => (
                      <a key={p.id} href={`/admin/products/${p.id}`} className="a-stock-row">
                        <Thumb src={(p.media || []).find((m) => m.isPrimary)?.url || p.media?.[0]?.url} alt={p.name} />
                        <span style={{ minWidth: 0 }}>
                          <span className="strong a-ellipsis">{p.name}</span>
                          <span className="a-chips">
                            {low.map((v) => <span key={v.id} className="a-chip">{[v.size, v.color].filter(Boolean).join(" · ") || v.name} — {v.stock} left</span>)}
                          </span>
                        </span>
                        <span className={lowest <= 0 ? "a-badge critical" : "a-badge warning"}>{lowest <= 0 ? "Out of stock" : `${lowest} left`}</span>
                      </a>
                    ))}
                    {lowStock.length > 6 && <div className="a-card-foot" style={{ justifyContent: "center" }}><a className="abtn abtn-plain" href="/admin/products">+{lowStock.length - 6} more low-stock products</a></div>}
                  </div>
                )}
              </Card>
              <Card title="Store">
                <dl className="a-dl">
                  <div><dt>Catalogue</dt><dd>{products.length} products</dd></div>
                  <div><dt>Currency · Timezone</dt><dd>{settings ? `${settings.currency} · ${settings.timezone}` : "—"}</dd></div>
                  <div><dt>Advance payment</dt><dd>{settings?.advancePaymentPercent ? `${settings.advancePaymentPercent}% at checkout` : "Not required (cash on delivery)"}</dd></div>
                </dl>
                <div className="a-row" style={{ marginTop: 14 }}>
                  <a className="abtn abtn-secondary" href="/admin/products?new=1"><Icon name="plus" size={16} />Add product</a>
                  <a className="abtn abtn-secondary" href="/admin/orders/new">Create order</a>
                </div>
              </Card>
            </div>
          </div>
          <p className="a-small a-subdued-text" style={{ textAlign: "center", margin: "4px 0 0" }}>
            Figures are worked out from your latest {orders.length} orders and {products.length} products. Cancelled orders are not counted. Days use Pakistan time.
          </p>
        </>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  return <AdminShell>{({ me, store }) => <Dashboard me={me} store={store} />}</AdminShell>;
}
