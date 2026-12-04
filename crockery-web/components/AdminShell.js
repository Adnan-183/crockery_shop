"use client";
import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { getMe, adminLogout, listStoreOrders } from "../lib/admin-api";

// Shared owner-admin shell + UI kit. Loads /auth/me once, picks the store
// and guards the area client-side (401 → sign-in prompt). Children receive
// {me, store} as a render prop so every admin page shares one auth load.

/* ------------------------------------------------------------------ */
/* Icons (inline, 20px, stroke)                                        */
/* ------------------------------------------------------------------ */
const PATHS = {
  home: "M3 10.5 10 4l7 6.5M5 9v7h4v-4h2v4h4V9",
  orders: "M4 4h12l-1 12H5L4 4Zm3 0V3a3 3 0 0 1 6 0v1",
  products: "M10 2 3 5.5v9L10 18l7-3.5v-9L10 2Zm0 0v16M3 5.5l7 3.5 7-3.5",
  categories: "M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z",
  settings: "M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm6.5-3a6.5 6.5 0 0 0-.1-1.1l1.8-1.4-1.7-3-2.2.8a6.6 6.6 0 0 0-1.9-1.1L12 2h-4l-.4 2.2c-.7.3-1.3.6-1.9 1.1l-2.2-.8-1.7 3 1.8 1.4a6.5 6.5 0 0 0 0 2.2l-1.8 1.4 1.7 3 2.2-.8c.6.5 1.2.8 1.9 1.1L8 18h4l.4-2.2c.7-.3 1.3-.6 1.9-1.1l2.2.8 1.7-3-1.8-1.4c.1-.4.1-.7.1-1.1Z",
  store: "M3 8h14M4 8l1-4h10l1 4M4 8v8h12V8M8 16v-4h4v4",
  menu: "M3 6h14M3 10h14M3 14h14",
  back: "M12 4 6 10l6 6",
  search: "M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm8 2-3.5-3.5",
  close: "M5 5l10 10M15 5 5 15",
  trash: "M4 6h12M8 6V4h4v2m-6 0 1 10h6l1-10",
  plus: "M10 4v12M4 10h12",
  alert: "M10 7v4m0 3h.01M10 2 1.5 17h17L10 2Z",
  image: "M3 4h14v12H3zM3 13l4-4 3 3 2-2 5 5M13 8.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  logout: "M8 4H4v12h4M12 6l4 4-4 4M16 10H8",
  external: "M11 4h5v5M16 4l-7 7M14 12v4H4V6h4",
  box: "M3 6l7-3 7 3v8l-7 3-7-3V6Zm0 0 7 3 7-3M10 9v8",
  check: "M4 10.5 8 14l8-8",
  chevL: "M12 5 7 10l5 5",
  chevR: "M8 5l5 5-5 5",
  chat: "M4 15.5 3 18l3-1.2A7.5 7.5 0 1 0 4 15.5Zm3.5-7.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a3.6 3.6 0 0 1-1.8-1.8l.8-1-1-2L7.5 8Z",
  phone: "M5 3h3l1.5 4-2 1.2a9 9 0 0 0 4.3 4.3L13 10.5l4 1.5v3a2 2 0 0 1-2 2A13 13 0 0 1 3 5a2 2 0 0 1 2-2Z",
  minus: "M4 10h12",
};
export function Icon({ name, size = 18, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */
const NAV = [
  ["Home", "/admin", "home"],
  ["Orders", "/admin/orders", "orders"],
  ["Products", "/admin/products", "products"],
  ["Categories", "/admin/categories", "categories"],
];

function isActive(pathname, href) {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname?.startsWith(`${href}/`);
}

export default function AdminShell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState(null);
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [pending, setPending] = useState(null);
  const userRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((data) => {
        if (cancelled) return;
        setMe(data);
        const stores = data.stores || [];
        let saved = null;
        try { saved = localStorage.getItem("admin-store-id"); } catch { saved = null; }
        setStore(stores.find((s) => s.id === saved) || stores[0] || null);
      })
      .catch((e) => {
        if (cancelled) return;
        setStatus(e.status || null);
        setError(e instanceof Error ? e.message : "Could not load your account.");
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Pending-order count for the nav badge (like "Orders 3" in Shopify).
  useEffect(() => {
    if (!store) return;
    let cancelled = false;
    listStoreOrders(store.id, { page: 1, limit: 1, status: "PENDING" })
      .then((r) => { if (!cancelled) setPending(r.meta?.total ?? null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [store, pathname]);

  useEffect(() => { setNavOpen(false); setUserOpen(false); }, [pathname]);

  useEffect(() => {
    if (!userOpen) return;
    const close = (e) => { if (!userRef.current?.contains(e.target)) setUserOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setUserOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [userOpen]);

  function selectStore(id) {
    const s = (me?.stores || []).find((x) => x.id === id);
    if (!s) return;
    setStore(s);
    try { localStorage.setItem("admin-store-id", id); } catch { /* ignore */ }
  }

  async function logout() {
    try { await adminLogout(); } catch { /* already signed out */ }
    try { localStorage.removeItem("admin-store-id"); } catch { /* ignore */ }
    router.push("/admin/login");
  }

  const email = me?.user?.email || "";
  const initials = (me?.user?.firstName?.[0] || email[0] || "?").toUpperCase();

  return (
    <>
      <header className="a-top">
        <button className="a-icon-btn a-menu-toggle" onClick={() => setNavOpen((o) => !o)} aria-label="Toggle navigation" aria-expanded={navOpen}>
          <Icon name="menu" />
        </button>
        <a className="a-top-brand" href="/admin">
          <span className="a-logo">T&amp;C</span>
          <span>Table &amp; Clay <small>Admin</small></span>
        </a>
        {store && (me?.stores || []).length > 1 && (
          <div className="a-top-store">
            <label htmlFor="admin-store-picker" className="sr-only">Store</label>
            <select id="admin-store-picker" value={store.id} onChange={(e) => selectStore(e.target.value)}>
              {me.stores.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive ? "" : " (inactive)"}</option>)}
            </select>
          </div>
        )}
        <span className="a-top-spacer" />
        <a className="a-top-link" href="/" target="_blank" rel="noreferrer"><Icon name="external" size={16} /><span>View store</span></a>
        {me && (
          <div className="a-user" ref={userRef}>
            <button className="a-avatar" onClick={() => setUserOpen((o) => !o)} aria-label="Account menu" aria-expanded={userOpen} aria-haspopup="menu">{initials}</button>
            {userOpen && (
              <div className="a-popover" role="menu">
                <div className="a-popover-head"><b>{email}</b><span>{store?.name}{store?.role ? ` · ${titleCase(store.role)}` : ""}</span></div>
                <a role="menuitem" href="/admin/settings"><Icon name="settings" size={16} /> Store settings</a>
                <button role="menuitem" onClick={logout}><Icon name="logout" size={16} /> Log out</button>
              </div>
            )}
          </div>
        )}
      </header>

      <div className="a-body">
        <nav className={`a-side${navOpen ? " open" : ""}`} aria-label="Admin">
          {NAV.map(([label, href, icon]) => (
            <a key={href} href={href} className={`a-nav-item${isActive(pathname, href) ? " active" : ""}`} {...(isActive(pathname, href) ? { "aria-current": "page" } : {})}>
              <Icon name={icon} />{label}
              {href === "/admin/orders" && pending > 0 && <span className="a-nav-count" aria-label={`${pending} pending`}>{pending}</span>}
            </a>
          ))}
          <div className="a-side-sep" />
          <span className="a-side-label">Sales channels</span>
          <a className="a-nav-item" href="/" target="_blank" rel="noreferrer"><Icon name="store" />Online store</a>
          <div className="a-side-sep" />
          <a href="/admin/settings" className={`a-nav-item${isActive(pathname, "/admin/settings") ? " active" : ""}`}><Icon name="settings" />Settings</a>
          {store && <div className="a-side-foot">{store.name}<br />{store.slug}</div>}
        </nav>
        <div className={`a-backdrop${navOpen ? " open" : ""}`} onClick={() => setNavOpen(false)} />

        <main className="a-main">
          {loading ? (
            <div className="a-page" aria-busy="true"><Skeleton lines={4} /></div>
          ) : status === 401 || !me ? (
            <div className="a-page narrow">
              <Card>
                <div className="a-empty">
                  <h3>Sign in required</h3>
                  <p>{status === 401 ? "Your session has ended. Please sign in again." : error || "You are not signed in."}</p>
                  <a className="abtn abtn-primary" href="/admin/login">Go to sign in</a>
                </div>
              </Card>
            </div>
          ) : !store ? (
            <div className="a-page narrow">
              <Card>
                <div className="a-empty">
                  <h3>No store yet</h3>
                  <p>{email} isn&apos;t a member of any store. Ask a store owner to invite you.</p>
                </div>
              </Card>
            </div>
          ) : (
            children({ me, store })
          )}
        </main>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* UI kit                                                              */
/* ------------------------------------------------------------------ */
export function titleCase(s) {
  return String(s || "").toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function PageHeader({ title, back, subtitle, actions, badges }) {
  return (
    <div className="a-head">
      {back && <a className="a-head-back" href={back} aria-label="Back"><Icon name="back" /></a>}
      <div className="a-head-title">
        <h1>{title}{badges}</h1>
        {subtitle && <div className="a-head-sub">{subtitle}</div>}
      </div>
      {actions && <div className="a-head-actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, footer, flush, className = "" }) {
  return (
    <section className={`a-card ${className}`}>
      {(title || actions) && <div className="a-card-head">{title && <h2>{title}</h2>}{actions}</div>}
      {flush ? children : <div className="a-card-body">{children}</div>}
      {footer && <div className="a-card-foot">{footer}</div>}
    </section>
  );
}

const ORDER_TONE = { PENDING: "attention", CONFIRMED: "info", PROCESSING: "info", PACKED: "info", SHIPPED: "brand", DELIVERED: "success", PAID: "success", CANCELLED: "neutral" };
const PAYMENT_TONE = { UNPAID: "attention", PENDING: "attention", PAID: "success", PARTIALLY_PAID: "warning", REFUNDED: "neutral", FAILED: "critical", VERIFIED: "success", SUBMITTED: "attention", REJECTED: "critical" };
const PAYMENT_LABEL = { UNPAID: "Payment pending", PAID: "Paid", PARTIALLY_PAID: "Partially paid", REFUNDED: "Refunded", FAILED: "Failed" };

export function Badge({ tone = "neutral", children, plain }) {
  return <span className={`a-badge ${tone}${plain ? " plain" : ""}`}>{children}</span>;
}
export function OrderStatusBadge({ status }) {
  return <Badge tone={ORDER_TONE[status] || "neutral"}>{titleCase(status)}</Badge>;
}
export function PaymentBadge({ status }) {
  return <Badge tone={PAYMENT_TONE[status] || "neutral"}>{PAYMENT_LABEL[status] || titleCase(status || "unknown")}</Badge>;
}

const SOURCE_META = {
  WEBSITE: ["Website", "store", "neutral"],
  WHATSAPP: ["WhatsApp", "chat", "success"],
  PHONE: ["Phone", "phone", "info"],
  IN_STORE: ["In-store", "store", "brand"],
};
export function SourceBadge({ source }) {
  const [label, icon, tone] = SOURCE_META[source] || SOURCE_META.WEBSITE;
  return <span className={`a-badge plain ${tone}`}><Icon name={icon} size={13} />{label}</span>;
}

export function Skeleton({ lines = 3 }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <div key={i} className="a-skel" style={{ width: `${[72, 56, 88, 40, 64][i % 5]}%` }} />)}
    </div>
  );
}

export function EmptyState({ icon = "box", title, children, action }) {
  return (
    <div className="a-empty">
      <Icon name={icon} size={40} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Pagination({ page, totalPages, total, noun, onChange }) {
  const pages = Math.max(1, totalPages || 1);
  return (
    <div className="a-pager">
      <div className="a-pager-btns">
        <button className="abtn abtn-secondary" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page"><Icon name="chevL" size={16} /></button>
        <button className="abtn abtn-secondary" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page"><Icon name="chevR" size={16} /></button>
      </div>
      <span>Page {page} of {pages}{total != null ? ` · ${total} ${noun}` : ""}</span>
    </div>
  );
}

export function Thumb({ src, alt = "", lg }) {
  return (
    <span className={`a-thumb${lg ? " lg" : ""}`} style={src ? { backgroundImage: `url("${String(src).replace(/"/g, "%22")}")` } : undefined} role={src ? "img" : undefined} aria-label={src ? alt : undefined}>
      {!src && <Icon name="image" size={18} />}
    </span>
  );
}

export function AdminError({ error }) {
  if (!error) return null;
  return <div role="alert" className="a-banner a-banner-critical"><Icon name="alert" /> <div>{error}</div></div>;
}

/** Transient confirmation at the bottom of the screen ("Product saved"). */
export function useToast() {
  const [msg, setMsg] = useState("");
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  function show(text) {
    setMsg(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 3200);
  }
  const node = msg ? <div className="a-toast" role="status"><Icon name="check" size={16} />{msg}</div> : null;
  return [node, show];
}

export function Modal({ title, onClose, children, footer, onSubmit }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const Body = onSubmit ? "form" : "div";
  return (
    <div className="a-modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <Body className="a-modal" role="dialog" aria-modal="true" aria-label={title} {...(onSubmit ? { onSubmit } : {})}>
        <div className="a-modal-head"><h2>{title}</h2><button type="button" className="a-icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="a-modal-body">{children}</div>
        {footer && <div className="a-modal-foot">{footer}</div>}
      </Body>
    </div>
  );
}

/**
 * Labelled form field. The label is wired to the control (htmlFor/id) so
 * screen readers announce it; `prefix` renders e.g. "Rs" inside the input.
 */
export function AdminField({ label, children, hint, prefix }) {
  const id = useId();
  const only = Children.only(children);
  const control = isValidElement(only) ? cloneElement(only, { id: only.props.id || id, ...(hint ? { "aria-describedby": `${id}-hint` } : {}) }) : only;
  return (
    <div className="a-field">
      {label && <label htmlFor={only.props?.id || id}>{label}</label>}
      {prefix ? <div className="a-prefix"><span>{prefix}</span>{control}</div> : control}
      {hint && <span className="a-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}
