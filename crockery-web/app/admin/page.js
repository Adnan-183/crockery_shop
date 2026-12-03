"use client";
import { useEffect, useMemo, useState } from "react";
import AdminShell, { AdminError } from "../../components/AdminShell";
import {
  listStoreOrders, listAdminProducts, getStoreSettings, getStoreOrder,
} from "../../lib/admin-api";
import { formatRs } from "../../lib/products";

// Dashboard redesign. There is NO summary endpoint in the backend, so
// every figure here is computed in the browser from the list endpoints
// (orders + products) and labelled as such.
//
// Verified in code before this redesign:
// - Order statuses seen in the orders list: PENDING, CONFIRMED,
//   PROCESSING, PACKED, SHIPPED, DELIVERED, CANCELLED, PAID. Revenue /
//   Orders / AOV count every order EXCEPT CANCELLED, and the cards say
//   so. Variant stock is the stock recorded on the variant; the
//   low-stock rule in the previous dashboard was variant stock <= 8
//   and is kept unchanged, stated in the UI.
// - The product list returns no image URL (images live behind the
//   per-product media endpoint), so dashboard rows use an initial
//   tile instead of a broken or guessed image.
// - The order list returns no line items, so Top products fetches the
//   existing order-detail endpoint for orders in the selected range
//   (capped at 30) and groups its items by product name.
// - There is no separate "new product" page: "+ Add product" links to
//   /admin/products, where the create form lives.

const LOW_STOCK_MAX = 8;
const RANGES = [7, 30, 90];
const PKT_MS = 5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

// Asia/Karachi is UTC+5 all year (no daylight saving), so shifting by
// 5 hours and reading the UTC date gives the correct PKT calendar day.
function pktKey(ts) {
  return new Date(ts + PKT_MS).toISOString().slice(0, 10);
}
function pktDayStartMs(key) {
  return Date.parse(`${key}T00:00:00Z`) - PKT_MS;
}
const pktFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", day: "numeric", month: "short",
});
const pktFmtLong = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const pktTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hour12: false,
});
function fmtDayKey(key) {
  return pktFmt.format(new Date(pktDayStartMs(key) + 12 * 3600 * 1000));
}
function fmtOrderDate(ts) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "—" : pktFmt.format(d);
}
function compactRs(n) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  if (abs >= 1000) {
    const k = v / 1000;
    const rounded = Math.abs(k) >= 100 ? Math.round(k) : Math.round(k * 10) / 10;
    return `Rs ${rounded}k`;
  }
  return formatRs(v);
}
function pctChange(cur, prev) {
  if (!prev || prev <= 0) return null;
  return ((cur - prev) / prev) * 100;
}
function countedOrders(orders) {
  return orders.filter((o) => o.status !== "CANCELLED");
}
function inWindow(orders, startMs, endMs) {
  return orders.filter((o) => {
    const ts = Date.parse(o.createdAt || "");
    return !Number.isNaN(ts) && ts >= startMs && ts < endMs;
  });
}
function metricsFor(orders) {
  const revenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);
  return { revenue, count: orders.length, aov: orders.length ? revenue / orders.length : null };
}
// Daily buckets for 7/30 days, weekly buckets for 90 days. Every
// calendar bucket exists even with zero orders (zero-filled).
function buildBuckets(orders, startMs, days) {
  const weekly = days > 30;
  const bucketDays = weekly ? 7 : 1;
  const count = Math.ceil(days / bucketDays);
  const buckets = [];
  for (let i = 0; i < count; i++) {
    const bStart = startMs + i * bucketDays * DAY_MS;
    const bEnd = Math.min(bStart + bucketDays * DAY_MS, startMs + days * DAY_MS);
    const inBucket = orders.filter((o) => {
      const ts = Date.parse(o.createdAt || "");
      return !Number.isNaN(ts) && ts >= bStart && ts < bEnd;
    });
    buckets.push({
      key: pktKey(bStart),
      label: fmtDayKey(pktKey(bStart)),
      revenue: inBucket.reduce((s, o) => s + Number(o.total || 0), 0),
      orders: inBucket.length,
    });
  }
  return buckets;
}
function stripProductName(productName, variantName) {
  let n = String(variantName || "");
  if (productName && n.toLowerCase().startsWith(String(productName).toLowerCase())) {
    n = n.slice(String(productName).length).replace(/^[\s–—-]+/, "");
  }
  return n;
}
function variantChipLabel(product, variant) {
  const stripped = stripProductName(product.name, variant.name);
  if (stripped) return stripped;
  return [variant.size, variant.color].filter(Boolean).join(" · ") || "Standard";
}

const STATUS_PILL = {
  PENDING: ["!", "amber"],
  CONFIRMED: ["●", "brown"],
  PROCESSING: ["◐", "brown"],
  PACKED: ["●", "brown"],
  SHIPPED: ["→", "brown"],
  DELIVERED: ["✓", "green"],
  CANCELLED: ["✕", "red"],
  PAID: ["✓", "green"],
};
function StatusPill({ status }) {
  const [icon, tone] = STATUS_PILL[status] || ["●", "brown"];
  return <span className={`dash-pill dash-pill-${tone}`}>{icon} {status || "—"}</span>;
}

function Compare({ cur, prev, days, suffix }) {
  const pct = pctChange(cur, prev);
  if (pct === null) {
    return <span className="dash-compare">— · No previous-period data</span>;
  }
  const up = pct >= 0;
  return (
    <span className={`dash-compare ${up ? "dash-up" : "dash-down"}`}>
      {up ? "▲" : "▼"} {Math.abs(pct) >= 100 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1)}% {suffix || `vs previous ${days} days`}
    </span>
  );
}

function Sparkline({ values }) {
  const w = 96;
  const h = 28;
  const max = Math.max(0, ...values);
  if (max <= 0) return null;
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * w;
    const y = h - 3 - (v / max) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return (
    <svg className="dash-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Chart({ buckets, prevBuckets, metric, days, rangeLabel, emptyKind, onResetRange }) {
  const [hover, setHover] = useState(null);
  const values = buckets.map((b) => (metric === "revenue" ? b.revenue : b.orders));
  const prevValues = prevBuckets.map((b) => (metric === "revenue" ? b.revenue : b.orders));
  const hasPrev = prevValues.some((v) => v > 0);
  const total = values.reduce((s, v) => s + v, 0);
  const W = 640;
  const H = 220;
  const top = 28;
  const bottom = 188;
  const plotH = bottom - top;
  const max = Math.max(1, ...values, ...(hasPrev ? prevValues : []));
  const xAt = (i) => 8 + (values.length <= 1 ? W / 2 : (i / (values.length - 1)) * (W - 16));
  const yAt = (v) => bottom - (v / max) * plotH;
  const line = values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
  const prevLine = prevValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(" ");
  const area = values.length
    ? `M ${xAt(0).toFixed(1)},${bottom} L ${line.replaceAll(" ", " L ")} L ${xAt(values.length - 1).toFixed(1)},${bottom} Z`
    : "";
  const labelIdx = values.length > 1 ? [0, Math.floor((values.length - 1) / 2), values.length - 1] : [0];
  const headline = metric === "revenue" ? formatRs(total) : String(total);
  const trendText = total === 0
    ? `${metric === "revenue" ? "Revenue" : "Orders"} flat at zero over ${rangeLabel}.`
    : `${metric === "revenue" ? "Revenue" : "Orders"} total ${headline} over ${rangeLabel}; first bucket ${buckets[0]?.label} ${metric === "revenue" ? formatRs(values[0] || 0) : values[0] || 0}, last bucket ${buckets[buckets.length - 1]?.label} ${metric === "revenue" ? formatRs(values[values.length - 1] || 0) : values[values.length - 1] || 0}.`;

  return (
    <div className="dash-chart">
      <div className="dash-chart-head">
        <div>
          <h2>{metric === "revenue" ? "Revenue" : "Orders"} — {rangeLabel}</h2>
          <p className="muted dash-chart-sub">{rangeLabel} · Asia/Karachi{hasPrev ? " · dashed line: previous period" : ""}</p>
        </div>
        <p className="dash-chart-total">{headline}</p>
      </div>
      <div className="dash-plot" role="img" aria-label={trendText}>
        <p className="dash-sr">
          {trendText} {buckets.map((b, i) => `${b.label}: ${metric === "revenue" ? formatRs(values[i]) : values[i]}`).join("; ")}.
        </p>
        <svg width="100%" height="220" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {[0, 0.5, 1].map((f) => {
            const y = bottom - f * plotH;
            return (
              <g key={f}>
                <line x1="8" x2={W - 8} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                <text x="10" y={y - 5} fontSize="11" fill="var(--muted)">
                  {metric === "revenue" ? compactRs(max * f) : Math.round(max * f)}
                </text>
              </g>
            );
          })}
          <line x1="8" x2={W - 8} y1={bottom} y2={bottom} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {area && <path d={area} fill="var(--accent)" opacity="0.08" />}
          {hasPrev && <polyline points={prevLine} fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
          {values.length > 1 && <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {values.length === 1 && <circle cx={xAt(0)} cy={yAt(values[0])} r="4" fill="var(--accent)" />}
          {values.map((v, i) => (
            <circle
              key={buckets[i].key}
              cx={xAt(i)}
              cy={yAt(v)}
              r="5"
              fill={hover === i ? "var(--accent)" : "var(--surface)"}
              stroke="var(--accent)"
              strokeWidth="2"
              tabIndex="0"
              role="button"
              aria-label={`${buckets[i].label}: ${metric === "revenue" ? formatRs(v) : `${v} orders`}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onBlur={() => setHover(null)}
              onClick={() => setHover(i)}
            >
              <title>{`${buckets[i].label}: ${metric === "revenue" ? formatRs(v) : `${v} orders`}`}</title>
            </circle>
          ))}
          {labelIdx.map((i) => (
            <text key={i} x={xAt(i)} y={H - 6} fontSize="11" fill="var(--muted)" textAnchor="middle">{buckets[i]?.label}</text>
          ))}
        </svg>
        {hover !== null && buckets[hover] && (
          <div className="dash-tip" style={{ left: `${Math.min(86, Math.max(14, (xAt(hover) / W) * 100))}%` }}>
            <b>{metric === "revenue" ? formatRs(values[hover]) : `${values[hover]} order${values[hover] === 1 ? "" : "s"}`}</b>
            <span>{buckets[hover].label}</span>
          </div>
        )}
        {emptyKind && (
          <div className="dash-empty-overlay">
            <b>No orders in this period yet.</b>
            {emptyKind === "first" ? (
              <span>Your first order will appear here once a customer checks out.</span>
            ) : (
              <span>No orders were placed in the selected range.</span>
            )}
            <span className="dash-empty-actions">
              <a className="btn secondary" href="/admin/products">View products</a>
              {emptyKind === "range" && days !== 30 && (
                <button type="button" className="btn secondary" onClick={onResetRange}>Show last 30 days</button>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Dashboard({ me, store }) {
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadKey, setLoadKey] = useState(0);
  const [loadedAt, setLoadedAt] = useState(null);
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState("revenue");
  const [topProducts, setTopProducts] = useState(null);
  const [topError, setTopError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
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
        setLoadedAt(Date.now());
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the dashboard.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [store.id, loadKey]);

  const range = useMemo(() => {
    const endKey = pktKey(Date.now());
    const endMs = pktDayStartMs(endKey) + DAY_MS;
    const startMs = endMs - days * DAY_MS;
    const prevEndMs = startMs;
    const prevStartMs = prevEndMs - days * DAY_MS;
    const counted = countedOrders(orders);
    const cur = inWindow(counted, startMs, endMs);
    const prev = inWindow(counted, prevStartMs, prevEndMs);
    return {
      endKey,
      startKey: pktKey(startMs),
      startMs,
      endMs,
      cur: metricsFor(cur),
      prev: metricsFor(prev),
      curOrders: cur,
      prevOrders: prev,
      allInRange: inWindow(orders, startMs, endMs),
      buckets: buildBuckets(cur, startMs, days),
      prevBuckets: buildBuckets(prev, prevStartMs, days),
    };
  }, [orders, days]);

  const lowStockGroups = useMemo(() => {
    const groups = [];
    for (const p of products) {
      const low = (p.variants || [])
        .filter((v) => Number(v.stock) <= LOW_STOCK_MAX)
        .sort((a, b) => Number(a.stock) - Number(b.stock));
      if (low.length) {
        groups.push({ product: p, variants: low, lowest: Number(low[0].stock) });
      }
    }
    return groups.sort((a, b) => a.lowest - b.lowest || String(a.product.name).localeCompare(String(b.product.name)));
  }, [products]);

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === "PENDING").length,
    [orders],
  );
  const recentOrders = useMemo(
    () => [...range.allInRange].sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "")).slice(0, 5),
    [range],
  );

  // Top products: group order-detail items by product name, revenue desc.
  useEffect(() => {
    let cancelled = false;
    setTopProducts(null);
    setTopError("");
    const targets = [...range.curOrders]
      .sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""))
      .slice(0, 30);
    if (targets.length === 0) {
      setTopProducts([]);
      return () => { cancelled = true; };
    }
    (async () => {
      try {
        const details = await Promise.allSettled(
          targets.map((o) => getStoreOrder(store.id, o.id)),
        );
        if (cancelled) return;
        const byName = new Map();
        for (const d of details) {
          if (d.status !== "fulfilled" || !d.value) continue;
          for (const item of d.value.items || []) {
            const name = item.productName || "Product";
            const qty = Number(item.quantity || 0);
            const line = Number(item.lineTotal || 0)
              || Number(item.effectiveUnitPrice || item.baseUnitPrice || 0) * qty;
            const cur = byName.get(name) || { name, revenue: 0, units: 0 };
            cur.revenue += line;
            cur.units += qty;
            byName.set(name, cur);
          }
        }
        setTopProducts([...byName.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5));
      } catch {
        if (!cancelled) setTopError("Top products could not be loaded.");
      }
    })();
    return () => { cancelled = true; };
  }, [store.id, range.curOrders]);

  const rangeLabel = `Last ${days} days`;
  const todayLong = pktFmtLong.format(new Date());
  const emptyKind = range.cur.count === 0 ? (orders.length === 0 ? "first" : "range") : null;
  const revenueSpark = range.buckets.map((b) => b.revenue);
  const ordersSpark = range.buckets.map((b) => b.orders);
  const maxTopRevenue = topProducts && topProducts.length ? topProducts[0].revenue : 0;

  if (loading) {
    return (
      <div className="dash-wrap" aria-busy="true">
        <div className="dash-head">
          <div><h1>Dashboard</h1><p className="muted">{todayLong} · Asia/Karachi</p></div>
        </div>
        <div className="dash-kpi-grid">
          {[0, 1, 2, 3].map((i) => <div key={i} className="dash-skel dash-kpi-skel" />)}
        </div>
        <div className="dash-skel dash-chart-skel" />
        <div className="dash-cols">
          <div className="dash-skel dash-panel-skel" />
          <div className="dash-skel dash-panel-skel" />
        </div>
      </div>
    );
  }

  return (
    <div className="dash-wrap">
      <div className="dash-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted dash-date">{todayLong} · Asia/Karachi · {store.name}</p>
        </div>
        <div className="dash-actions">
          <div className="dash-range" role="group" aria-label="Date range">
            {RANGES.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => setDays(d)}
              >
                {d} days
              </button>
            ))}
          </div>
          <a className="btn" href="/admin/products" style={{ textDecoration: "none" }}>+ Add product</a>
          <a className="btn secondary" href="/admin/orders" style={{ textDecoration: "none" }}>View orders</a>
        </div>
      </div>

      <p className="muted dash-meta">
        Signed in as {me.user?.email} · Role: {store.role} · Store: {store.slug}{store.isActive ? "" : " (inactive)"}
        {settings ? ` · ${settings.currency} · ${settings.timezone}` : ""}.
        Figures below are computed in your browser from the orders and products lists — there is no backend summary endpoint.
      </p>
      <AdminError error={error} />
      {error && orders.length === 0 && products.length === 0 && (
        <p><button type="button" className="btn secondary" onClick={() => setLoadKey((k) => k + 1)}>Retry</button></p>
      )}

      {(pendingCount > 0 || lowStockGroups.length > 0) && (
        <p className="dash-attention" role="status">
          <span className="dash-attention-title">Needs attention:</span>
          {pendingCount > 0 && (
            <a href="/admin/orders">{pendingCount} order{pendingCount === 1 ? "" : "s"} awaiting confirmation</a>
          )}
          {pendingCount > 0 && lowStockGroups.length > 0 && <span aria-hidden="true">·</span>}
          {lowStockGroups.length > 0 && (
            <a href="/admin/products">{lowStockGroups.length} product{lowStockGroups.length === 1 ? "" : "s"} low on stock</a>
          )}
        </p>
      )}

      <div className="dash-kpi-grid">
        <button
          type="button"
          className={`dash-kpi${metric === "revenue" ? " active" : ""}`}
          aria-pressed={metric === "revenue"}
          onClick={() => setMetric("revenue")}
          aria-label={`Revenue, ${formatRs(range.cur.revenue)}, ${rangeLabel}. Show revenue chart.`}
        >
          <span className="dash-kpi-label">Revenue · excludes cancelled orders</span>
          <span className="dash-kpi-value">{formatRs(range.cur.revenue)}</span>
          <Compare cur={range.cur.revenue} prev={range.prev.revenue} days={days} />
          <span className="dash-kpi-foot">
            {range.buckets.some((b) => b.revenue > 0)
              ? <Sparkline values={revenueSpark} />
              : <span className="dash-icon-tile" aria-hidden="true">Rs</span>}
            <span className="dash-kpi-hint">Chart ↓</span>
          </span>
        </button>

        <button
          type="button"
          className={`dash-kpi${metric === "orders" ? " active" : ""}`}
          aria-pressed={metric === "orders"}
          onClick={() => setMetric("orders")}
          aria-label={`Orders, ${range.cur.count}, ${rangeLabel}. Show orders chart.`}
        >
          <span className="dash-kpi-label">Orders · excludes cancelled</span>
          <span className="dash-kpi-value">{range.cur.count}</span>
          <Compare cur={range.cur.count} prev={range.prev.count} days={days} />
          <span className="dash-kpi-foot">
            {range.buckets.some((b) => b.orders > 0)
              ? <Sparkline values={ordersSpark} />
              : <span className="dash-icon-tile" aria-hidden="true">#</span>}
            <span className="dash-kpi-hint">Chart ↓</span>
          </span>
        </button>

        <a className="dash-kpi" href="/admin/orders" aria-label={`Average order value, ${range.cur.aov === null ? "no orders in this period" : formatRs(Math.round(range.cur.aov))}. View orders.`}>
          <span className="dash-kpi-label">Average order value</span>
          <span className="dash-kpi-value">{range.cur.aov === null ? "—" : formatRs(Math.round(range.cur.aov))}</span>
          {range.cur.aov === null ? (
            <span className="dash-compare">No orders in this period</span>
          ) : (
            <Compare cur={range.cur.aov} prev={range.prev.aov || 0} days={days} />
          )}
          <span className="dash-kpi-foot">
            <span className="dash-icon-tile" aria-hidden="true">÷</span>
            <span className="dash-kpi-hint">Orders →</span>
          </span>
        </a>

        <a className="dash-kpi attention" href="/admin/products" aria-label={`${lowStockGroups.length} low-stock products. View products.`}>
          <span className="dash-kpi-label">Low-stock products · variant stock ≤ {LOW_STOCK_MAX}</span>
          <span className="dash-kpi-value">{lowStockGroups.length}</span>
          <span className="dash-compare">{lowStockGroups.length === 0 ? "All stock healthy" : "Restock from the product page"}</span>
          <span className="dash-kpi-foot">
            <span className="dash-icon-tile dash-icon-amber" aria-hidden="true">!</span>
            <span className="dash-kpi-hint">Products →</span>
          </span>
        </a>
      </div>

      <div role="group" aria-label="Chart metric" className="dash-metric-tabs">
        <button type="button" aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>Revenue</button>
        <button type="button" aria-pressed={metric === "orders"} onClick={() => setMetric("orders")}>Orders</button>
      </div>
      <Chart
        buckets={range.buckets}
        prevBuckets={range.prevBuckets}
        metric={metric}
        days={days}
        rangeLabel={`${fmtDayKey(range.startKey)} – ${fmtDayKey(range.endKey)}`}
        emptyKind={emptyKind}
        onResetRange={() => setDays(30)}
      />

      <div className="dash-cols">
        <section className="dash-card" aria-labelledby="dash-recent">
          <div className="dash-card-head">
            <h2 id="dash-recent">Recent orders</h2>
            <a href="/admin/orders">View all orders →</a>
          </div>
          {recentOrders.length === 0 ? (
            <p className="dash-empty">No orders in the last {days} days. Orders placed on your store will appear here.</p>
          ) : (
            <ul className="dash-order-list">
              {recentOrders.map((o) => {
                const items = Number(o.itemCount ?? o.totalQuantity ?? 0);
                return (
                  <li key={o.id}>
                    <a className="dash-order" href={`/admin/orders/${o.id}`}>
                      <span className="dash-order-main">
                        <b>{o.orderNumber || o.id}</b>
                        <span className="muted">{o.customer?.name || "Customer"} · {fmtOrderDate(o.createdAt)} · {items} item{items === 1 ? "" : "s"}</span>
                      </span>
                      <span className="dash-order-side">
                        <b>{formatRs(Number(o.total || 0))}</b>
                        <StatusPill status={o.status} />
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="dash-card" aria-labelledby="dash-low">
          <div className="dash-card-head">
            <h2 id="dash-low">Low stock</h2>
            <a href="/admin/products">View all products →</a>
          </div>
          {lowStockGroups.length === 0 ? (
            <p className="dash-empty">✓ All stock healthy — every variant is above the low-stock threshold of {LOW_STOCK_MAX} left.</p>
          ) : (
            <>
              <ul className="dash-stock-list">
                {lowStockGroups.slice(0, 5).map(({ product, variants, lowest }) => (
                  <li key={product.id}>
                    <a className="dash-stock" href={`/admin/products/${product.id}`}>
                      <span className="dash-thumb" aria-hidden="true">{String(product.name || "?").slice(0, 1).toUpperCase()}</span>
                      <span className="dash-stock-main">
                        <b>{product.name}</b>
                        <span className="dash-chips">
                          {variants.map((v) => (
                            <span key={v.id || v.name} className="dash-chip">{variantChipLabel(product, v)} — {v.stock} left</span>
                          ))}
                        </span>
                      </span>
                      <span className={`dash-pill ${lowest === 0 ? "dash-pill-red" : "dash-pill-amber"}`}>
                        {lowest === 0 ? "✕ Out of stock" : `! ${lowest} left`}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              {lowStockGroups.length > 5 && (
                <p className="muted dash-more">+{lowStockGroups.length - 5} more low in stock.</p>
              )}
              <p className="muted dash-rule">Low = a variant at {LOW_STOCK_MAX} or fewer left. Restock from the product page.</p>
            </>
          )}
        </section>
      </div>

      <section className="dash-card" aria-labelledby="dash-top">
        <div className="dash-card-head">
          <h2 id="dash-top">Top products — {rangeLabel}</h2>
          <a href="/admin/products">View all products →</a>
        </div>
        {topError ? (
          <p className="dash-empty">{topError}</p>
        ) : topProducts === null ? (
          <div aria-busy="true"><div className="dash-skel" style={{ height: 28 }} /><div className="dash-skel" style={{ height: 28 }} /><div className="dash-skel" style={{ height: 28 }} /></div>
        ) : topProducts.length === 0 ? (
          <p className="dash-empty">No sales yet — your best sellers will rank here once orders arrive.</p>
        ) : (
          <ol className="dash-top-list">
            {topProducts.map((t, i) => (
              <li key={t.name} className="dash-top-row">
                <span className="dash-rank">{i + 1}</span>
                <span className="dash-thumb" aria-hidden="true">{String(t.name).slice(0, 1).toUpperCase()}</span>
                <span className="dash-top-main">
                  <b>{t.name}</b>
                  <span className="dash-bar" aria-hidden="true"><span style={{ width: `${maxTopRevenue ? Math.max(4, (t.revenue / maxTopRevenue) * 100) : 0}%` }} /></span>
                </span>
                <span className="dash-top-value">
                  <b>{formatRs(t.revenue)}</b>
                  <span className="muted">{t.units} sold</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <p className="muted dash-fresh">
        Computed from {orders.length} order{orders.length === 1 ? "" : "s"} and {products.length} product{products.length === 1 ? "" : "s"} loaded
        {loadedAt ? ` · Updated ${pktTimeFmt.format(new Date(loadedAt))} PKT` : ""} · Asia/Karachi.
      </p>
    </div>
  );
}

export default function AdminDashboard() {
  return <AdminShell>{({ me, store }) => <Dashboard me={me} store={store} />}</AdminShell>;
}
