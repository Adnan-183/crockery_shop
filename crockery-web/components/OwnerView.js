"use client";
import { PRODUCTS, formatRs } from "../lib/products";

// Sample owner view. In production, fetch these from your backend:
// GET /admin/summary  -> { todaySales, ordersToday, lowStock[] }
export default function OwnerView({ products }) {
  const low = products.filter((p) => p.stock <= 8);
  const todaySales = 86400;
  const ordersToday = 14;
  return (
    <div className="owner reveal in">
      <span className="eyebrow">Owner view — sample data</span>
      <h2>Today at a glance</h2>
      <p className="muted">Connect this panel to your backend admin summary endpoint to show live figures.</p>
      <div className="stats">
        <div className="stat"><span className="muted">Today&apos;s sales</span><b>{formatRs(todaySales)}</b></div>
        <div className="stat"><span className="muted">Orders today</span><b>{ordersToday}</b></div>
        <div className="stat"><span className="muted">Average order</span><b>{formatRs(Math.round(todaySales / ordersToday))}</b></div>
      </div>
      <h3 style={{ marginTop: 22 }}>Low stock / breakage alerts</h3>
      {low.length === 0 ? <p className="muted">No low-stock items.</p> : (
        <ul>
          {low.map((p) => <li key={p.id}>{p.name} — only {p.stock} left</li>)}
        </ul>
      )}
      <p className="muted" style={{ fontSize: 13 }}>Total products in catalogue: {PRODUCTS.length}</p>
    </div>
  );
}
