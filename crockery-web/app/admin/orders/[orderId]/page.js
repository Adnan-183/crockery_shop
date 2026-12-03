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

  if (loading) return <div className="admin-loading" aria-busy="true"><div className="admin-skeleton" style={{ width: "70%" }} /><div className="admin-skeleton" style={{ width: "50%" }} /></div>;
  if (!order) return <div><AdminError error={error} /><p><a href="/admin/orders">← Back to orders</a></p></div>;

  const addr = order.shippingAddress || {};
  return (
    <div>
      <p><a href="/admin/orders">← Back to orders</a></p>
      <div className="admin-page-head">
        <h1>{order.orderNumber || order.id}</h1>
        <p className="muted">Status: <span className="admin-status">{order.status}</span> · Payment: {order.paymentMethod || "—"} · {order.paymentStatus || "—"} · Placed: {order.createdAt ? new Date(order.createdAt).toLocaleString() : "—"}</p>
      </div>
      <AdminError error={error} />
      {notice && <p className="admin-notice">{notice}</p>}

      <div className="admin-card">
      <h2>Customer &amp; delivery</h2>
      <p>
        {order.customer?.name}<br />
        {order.customer?.phone}<br />
        {order.customer?.email}<br />
        {addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ""}<br />
        {addr.city}{addr.stateProvince ? `, ${addr.stateProvince}` : ""}{addr.postalCode ? ` ${addr.postalCode}` : ""}{addr.country ? `, ${addr.country}` : ""}
      </p>
      </div>

      <h2>Items</h2>
      <div className="admin-table-wrap">
      <table className="admin-table">
        <thead><tr><th>Item</th><th style={{ textAlign: "right" }}>Unit</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Line total</th></tr></thead>
        <tbody>
          {(order.items || []).map((item) => (
            <tr key={item.id}>
              <td>{item.productName} — {item.variantName}<br /><span className="muted" style={{ fontSize: 13 }}>{item.sku}</span></td>
              <td style={{ textAlign: "right" }}>{formatRs(Number(item.effectiveUnitPrice || item.baseUnitPrice || 0))}</td>
              <td style={{ textAlign: "right" }}>{item.quantity}</td>
              <td style={{ textAlign: "right" }}>{formatRs(Number(item.lineTotal || 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {order.totals && (
        <div className="totals" style={{ maxWidth: 360, marginLeft: "auto" }}>
          <div><span>Subtotal</span><span>{formatRs(Number(order.totals.subtotal || 0))}</span></div>
          <div><span>Discount</span><span>{formatRs(Number(order.totals.discountAmount || 0))}</span></div>
          <div><span>Shipping (backend)</span><span>{formatRs(Number(order.totals.shippingAmount || 0))}</span></div>
          <div className="grand"><span>Total</span><span>{formatRs(Number(order.totals.total || 0))}</span></div>
        </div>
      )}

      {order.advancePayment && (
        <div className="admin-card" style={{ marginTop: 20 }}>
          <h2>Advance payment</h2>
          <p>Status: {order.advancePayment.status} · Method: {order.advancePayment.method} · Amount: {formatRs(Number(order.advancePayment.amount || 0))} · Reference: {order.advancePayment.reference}</p>
          {order.advancePayment.status === "SUBMITTED" && (
            <>
              <AdminField label="Review note"><input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} /></AdminField>
              <div className="admin-btn-row">
                <button className="btn" onClick={() => review("VERIFIED")}>Verify advance</button>
                <button className="btn secondary" onClick={() => review("REJECTED")}>Reject advance</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="admin-panel">
      <h2>Change status</h2>
      <p className="muted">Allowed next statuses (backend rules): {(order.allowedTransitions || []).join(", ") || "none — terminal status"}. Cancel is separate and restores stock where recorded.</p>
      <div className="admin-btn-row">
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
    </div>
  );
}

export default function AdminOrderDetail() {
  return <AdminShell>{({ store }) => <OrderDetail store={store} />}</AdminShell>;
}
