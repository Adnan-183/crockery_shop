"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AdminShell, { AdminError, AdminField } from "../../../../components/AdminShell";
import {
  getStoreOrder, updateOrderStatus, cancelOrder, reviewAdvancePayment,
} from "../../../../lib/admin-api";
import { formatRs } from "../../../../lib/products";

function OrderDetail({ store }) {
  const params = useParams();
  const orderId = params?.orderId;
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [cancelReason, setCancelReason] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      setOrder(await getStoreOrder(store.id, orderId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the order.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (orderId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id, orderId]);

  async function changeStatus(status) {
    setError(""); setNotice("");
    try {
      setOrder(await updateOrderStatus(store.id, orderId, status));
      setNotice(`Status updated to ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the status.");
    }
  }

  async function doCancel() {
    if (!window.confirm("Cancel this order? Stock will be restored where the backend recorded it.")) return;
    setError(""); setNotice("");
    try {
      setOrder(await cancelOrder(store.id, orderId, cancelReason || undefined));
      setNotice("Order cancelled.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel the order.");
    }
  }

  async function review(decision) {
    setError(""); setNotice("");
    try {
      setOrder(await reviewAdvancePayment(store.id, orderId, decision, reviewNote || undefined));
      setNotice(`Advance payment ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not review the advance payment.");
    }
  }

  if (loading) return <p className="muted">Loading…</p>;
  if (!order) return <div><AdminError error={error} /><p><a href="/admin/orders">← Back to orders</a></p></div>;

  const addr = order.shippingAddress || {};
  return (
    <div>
      <p><a href="/admin/orders">← Back to orders</a></p>
      <h1>{order.orderNumber || order.id}</h1>
      <p className="muted">Status: <b>{order.status}</b> · Payment: {order.paymentMethod || "—"} · {order.paymentStatus || "—"} · Placed: {order.createdAt ? new Date(order.createdAt).toLocaleString() : "—"}</p>
      <AdminError error={error} />
      {notice && <p style={{ color: "var(--green)", fontWeight: 600 }}>{notice}</p>}

      <h2>Customer &amp; delivery</h2>
      <p>
        {order.customer?.name}<br />
        {order.customer?.phone}<br />
        {order.customer?.email}<br />
        {addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ""}<br />
        {addr.city}{addr.stateProvince ? `, ${addr.stateProvince}` : ""}{addr.postalCode ? ` ${addr.postalCode}` : ""}{addr.country ? `, ${addr.country}` : ""}
      </p>

      <h2>Items</h2>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th align="left">Item</th><th align="right">Unit</th><th align="right">Qty</th><th align="right">Line total</th></tr></thead>
        <tbody>
          {(order.items || []).map((item) => (
            <tr key={item.id} style={{ borderTop: "1px solid var(--border)" }}>
              <td style={{ padding: "10px 8px" }}>{item.productName} — {item.variantName}<br /><span className="muted" style={{ fontSize: 13 }}>{item.sku}</span></td>
              <td align="right">{formatRs(Number(item.effectiveUnitPrice || item.baseUnitPrice || 0))}</td>
              <td align="right">{item.quantity}</td>
              <td align="right">{formatRs(Number(item.lineTotal || 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.totals && (
        <div className="totals" style={{ maxWidth: 360, marginLeft: "auto" }}>
          <div><span>Subtotal</span><span>{formatRs(Number(order.totals.subtotal || 0))}</span></div>
          <div><span>Discount</span><span>{formatRs(Number(order.totals.discountAmount || 0))}</span></div>
          <div><span>Shipping (backend)</span><span>{formatRs(Number(order.totals.shippingAmount || 0))}</span></div>
          <div className="grand"><span>Total</span><span>{formatRs(Number(order.totals.total || 0))}</span></div>
        </div>
      )}

      {order.advancePayment && (
        <div style={{ marginTop: 20 }}>
          <h2>Advance payment</h2>
          <p>Status: {order.advancePayment.status} · Method: {order.advancePayment.method} · Amount: {formatRs(Number(order.advancePayment.amount || 0))} · Reference: {order.advancePayment.reference}</p>
          {order.advancePayment.status === "SUBMITTED" && (
            <>
              <AdminField label="Review note"><input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} /></AdminField>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn" onClick={() => review("VERIFIED")}>Verify advance</button>
                <button className="btn secondary" onClick={() => review("REJECTED")}>Reject advance</button>
              </div>
            </>
          )}
        </div>
      )}

      <h2 style={{ marginTop: 24 }}>Change status</h2>
      <p className="muted">Allowed next statuses (backend rules): {(order.allowedTransitions || []).join(", ") || "none — terminal status"}. Cancel is separate and restores stock where recorded.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(order.allowedTransitions || []).map((s) => (
          <button key={s} className="btn secondary" onClick={() => changeStatus(s)}>Mark {s}</button>
        ))}
      </div>
      {order.canCancel && (
        <div style={{ marginTop: 16 }}>
          <AdminField label="Cancellation reason"><input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Optional" /></AdminField>
          <button className="btn" onClick={doCancel}>Cancel order</button>
        </div>
      )}
      {order.cancellationReason && <p className="muted">Cancellation reason: {order.cancellationReason}</p>}
    </div>
  );
}

export default function AdminOrderDetail() {
  return <AdminShell>{({ store }) => <OrderDetail store={store} />}</AdminShell>;
}
