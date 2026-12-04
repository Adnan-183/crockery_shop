"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AdminShell, {
  AdminError, AdminField, Badge, Card, Modal, OrderStatusBadge, PageHeader, PaymentBadge, Skeleton, SourceBadge, Thumb, titleCase, useToast,
} from "../../../../components/AdminShell";
import {
  getStoreOrder, updateOrderStatus, cancelOrder, reviewAdvancePayment,
} from "../../../../lib/admin-api";
import { formatRs } from "../../../../lib/products";
import { orderStatusMessage, waLink } from "../../../../lib/whatsapp";

const FLOW = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"];
const ACTION_LABEL = {
  CONFIRMED: "Confirm order", PROCESSING: "Start processing", PACKED: "Mark as packed",
  SHIPPED: "Mark as shipped", DELIVERED: "Mark as delivered", PAID: "Mark as paid",
};

function OrderDetail({ store }) {
  const params = useParams();
  const orderId = params?.orderId;
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [toast, showToast] = useToast();

  useEffect(() => {
    if (!orderId) return;
    (async () => {
      try {
        setOrder(await getStoreOrder(store.id, orderId));
        const url = new URL(window.location.href);
        if (url.searchParams.get("created")) {
          showToast("Order created");
          url.searchParams.delete("created");
          window.history.replaceState(null, "", url);
        }
      }
      catch (e) { setError(e instanceof Error ? e.message : "Could not load the order."); }
      finally { setLoading(false); }
    })();
  }, [store.id, orderId]);

  async function run(fn, done, fallback) {
    setError(""); setBusy(true);
    try { setOrder(await fn()); showToast(done); return true; }
    catch (err) { setError(err instanceof Error ? err.message : fallback); return false; }
    finally { setBusy(false); }
  }

  if (loading) return <div className="a-page"><Card><Skeleton lines={6} /></Card></div>;
  if (!order) return <div className="a-page"><PageHeader title="Order" back="/admin/orders" /><AdminError error={error || "Order not found."} /></div>;

  const addr = order.shippingAddress || {};
  const allowed = order.allowedTransitions || [];
  const [next, ...others] = allowed;
  const step = FLOW.indexOf(order.status);
  const cancelled = order.status === "CANCELLED";
  const ap = order.advancePayment;
  const placed = order.createdAt ? new Date(order.createdAt).toLocaleString(undefined, { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

  return (
    <div className="a-page">
      <PageHeader
        title={order.orderNumber || order.id}
        back="/admin/orders"
        badges={<><PaymentBadge status={order.paymentStatus} /><OrderStatusBadge status={order.status} />{order.source && order.source !== "WEBSITE" && <SourceBadge source={order.source} />}</>}
        subtitle={placed && `Placed ${placed}`}
        actions={order.canCancel && <button className="abtn abtn-secondary" onClick={() => setShowCancel(true)}>Cancel order</button>}
      />
      <AdminError error={error} />

      <div className="a-split">
        <div>
          <Card title={<span className="a-row"><OrderStatusBadge status={order.status} /> {(order.items || []).length} item{(order.items || []).length === 1 ? "" : "s"}</span>} flush>
            <div className="a-table-wrap" style={{ marginTop: 10 }}>
              <table className="a-table">
                <tbody>
                  {(order.items || []).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="a-cell-product">
                          <Thumb src={item.imageUrl || item.image} alt={item.productName} />
                          <div>
                            <div className="strong">{item.productName}</div>
                            <div className="a-small a-subdued-text">{item.variantName}{item.sku ? ` · SKU ${item.sku}` : ""}</div>
                          </div>
                        </div>
                      </td>
                      <td className="num a-subdued-text">{formatRs(Number(item.effectiveUnitPrice || item.baseUnitPrice || 0))} × {item.quantity}</td>
                      <td className="num strong">{formatRs(Number(item.lineTotal || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {order.totals && (
              <div className="a-card-body" style={{ borderTop: "1px solid var(--a-border)" }}>
                <div className="a-totals">
                  <div><span>Subtotal</span><span>{formatRs(Number(order.totals.subtotal || 0))}</span></div>
                  {Number(order.totals.discountAmount) > 0 && <div><span>Discount</span><span>−{formatRs(Number(order.totals.discountAmount))}</span></div>}
                  <div><span>Shipping</span><span>{Number(order.totals.shippingAmount) > 0 ? formatRs(Number(order.totals.shippingAmount)) : "Free"}</span></div>
                  <div className="grand"><span>Total</span><span>{formatRs(Number(order.totals.total || 0))}</span></div>
                  {ap && <div className="a-subdued-text"><span>Advance ({titleCase(ap.status)})</span><span>{formatRs(Number(ap.amount || 0))}</span></div>}
                </div>
              </div>
            )}
          </Card>

          <Card title="Fulfillment">
            {cancelled ? (
              <p className="a-subdued-text" style={{ margin: 0 }}>This order was cancelled{order.cancellationReason ? `: “${order.cancellationReason}”` : "."} Stock was returned to inventory.</p>
            ) : (
              <>
                <ol className="a-timeline" aria-label="Order progress">
                  {FLOW.map((s, i) => (
                    <li key={s} className={i < step ? "done" : i === step ? "current" : ""}>{titleCase(s)}</li>
                  ))}
                </ol>
                {allowed.length > 0 ? (
                  <div className="a-row" style={{ marginTop: 14 }}>
                    <button className="abtn abtn-primary" disabled={busy} onClick={() => run(() => updateOrderStatus(store.id, orderId, next), `Order ${titleCase(next).toLowerCase()}`, "Could not update the status.")}>{ACTION_LABEL[next] || `Mark ${titleCase(next)}`}</button>
                    {others.map((s) => (
                      <button key={s} className="abtn abtn-secondary" disabled={busy} onClick={() => run(() => updateOrderStatus(store.id, orderId, s), `Order ${titleCase(s).toLowerCase()}`, "Could not update the status.")}>{ACTION_LABEL[s] || `Mark ${titleCase(s)}`}</button>
                    ))}
                  </div>
                ) : <p className="a-subdued-text" style={{ margin: "12px 0 0" }}>This order is complete.</p>}
              </>
            )}
          </Card>
        </div>

        <div>
          <Card title="Customer">
            <dl className="a-dl">
              <div><dt>Name</dt><dd className="strong">{order.customer?.name || "—"}</dd></div>
              <div><dt>Contact</dt><dd>
                {order.customer?.phone ? <a href={`tel:${order.customer.phone}`}>{order.customer.phone}</a> : "No phone"}
                {order.customer?.email && <><br /><a href={`mailto:${order.customer.email}`}>{order.customer.email}</a></>}
              </dd></div>
              <div><dt>Shipping address</dt><dd>
                {addr.addressLine1 || "—"}{addr.addressLine2 ? <><br />{addr.addressLine2}</> : null}
                {(addr.city || addr.postalCode) && <><br />{[addr.city, addr.stateProvince].filter(Boolean).join(", ")} {addr.postalCode || ""}</>}
                {addr.country && <><br />{addr.country}</>}
              </dd></div>
            </dl>
            {order.customer?.phone && (
              <a className="abtn abtn-secondary abtn-block" style={{ marginTop: 12 }} href={waLink(order.customer.phone, orderStatusMessage(order, store.name))} target="_blank" rel="noreferrer">Message on WhatsApp</a>
            )}
            {order.source && order.source !== "WEBSITE" && <p className="a-small a-subdued-text" style={{ margin: "10px 0 0" }}>Order taken via {titleCase(order.source)}</p>}
            {order.note && <p className="a-small" style={{ margin: "8px 0 0" }}><b>Note:</b> {order.note}</p>}
          </Card>

          <Card title="Payment">
            <dl className="a-dl">
              <div><dt>Method</dt><dd>{order.paymentMethod === "COD" ? "Cash on delivery" : order.paymentMethod || "—"}</dd></div>
              <div><dt>Status</dt><dd><PaymentBadge status={order.paymentStatus} /></dd></div>
            </dl>
            {ap && (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--a-border)" }}>
                <div className="a-row" style={{ justifyContent: "space-between", marginBottom: 8 }}><b>Advance payment</b><Badge tone={ap.status === "VERIFIED" ? "success" : ap.status === "REJECTED" ? "critical" : "attention"}>{titleCase(ap.status)}</Badge></div>
                <dl className="a-dl">
                  <div><dt>Amount</dt><dd>{formatRs(Number(ap.amount || 0))} via {titleCase(ap.method)}</dd></div>
                  <div><dt>Reference</dt><dd><code>{ap.reference}</code></dd></div>
                </dl>
                {ap.status === "SUBMITTED" && (
                  <div className="a-stack" style={{ marginTop: 12 }}>
                    <AdminField label="Note (optional)"><input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} /></AdminField>
                    <div className="a-row">
                      <button className="abtn abtn-primary" disabled={busy} onClick={() => run(() => reviewAdvancePayment(store.id, orderId, "VERIFIED", reviewNote || undefined), "Advance payment verified", "Could not review the payment.")}>Verify</button>
                      <button className="abtn abtn-secondary" disabled={busy} onClick={() => run(() => reviewAdvancePayment(store.id, orderId, "REJECTED", reviewNote || undefined), "Advance payment rejected", "Could not review the payment.")}>Reject</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      {showCancel && (
        <Modal
          title="Cancel order?"
          onClose={() => setShowCancel(false)}
          onSubmit={async (e) => { e.preventDefault(); if (await run(() => cancelOrder(store.id, orderId, cancelReason || undefined), "Order cancelled", "Could not cancel the order.")) setShowCancel(false); }}
          footer={<>
            <button type="button" className="abtn abtn-secondary" onClick={() => setShowCancel(false)}>Keep order</button>
            <button className="abtn abtn-critical" disabled={busy}>Cancel order</button>
          </>}
        >
          <p style={{ margin: 0 }}>Items in <b>{order.orderNumber}</b> will be returned to inventory. This can&apos;t be undone.</p>
          <AdminField label="Reason (optional)"><input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Customer requested cancellation" /></AdminField>
        </Modal>
      )}
      {toast}
    </div>
  );
}

export default function AdminOrderDetail() {
  return <AdminShell>{({ store }) => <OrderDetail store={store} />}</AdminShell>;
}
