"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { getMe, adminLogout } from "../lib/admin-api";

// Shared owner-admin shell. Loads /auth/me, picks the store, guards the
// area client-side: if /auth/me fails with 401 the user is shown the
// login link instead of admin content. Children receive {me, store}
// as a render prop so every admin page shares one auth/store load.
export default function AdminShell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState(null);
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);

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

  const nav = [
    ["Dashboard", "/admin"],
    ["Products", "/admin/products"],
    ["Categories", "/admin/categories"],
    ["Orders", "/admin/orders"],
    ["Settings", "/admin/settings"],
  ];

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/admin">Table <span>&amp;</span> Clay <span className="admin-brand-tag">Admin</span></a>
        <nav className="admin-nav" aria-label="Admin">
          <span className="admin-nav-label">Manage</span>
          {nav.map(([label, href]) => (
            <a key={href} href={href} className={`admin-nav-link${pathname === href ? " active" : ""}`} {...(pathname === href ? { "aria-current": "page" } : {})}>{label}</a>
          ))}
        </nav>
        <div className="admin-sidebar-foot">
          {store && (
            <div className="admin-store-card">
              <label htmlFor="admin-store-picker">Store</label>
              <select id="admin-store-picker" value={store.id} onChange={(e) => selectStore(e.target.value)} aria-label="Choose store">
                {me.stores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.slug}){s.isActive ? "" : " — inactive"}</option>
                ))}
              </select>
              <span><span className="pill">{store.role || ""}</span></span>
            </div>
          )}
          {me && <p className="admin-user">Signed in as {me.user?.email}</p>}
          <a className="btn secondary" href="/" style={{ textDecoration: "none", textAlign: "center" }}>View storefront</a>
          {me && <button className="btn secondary" onClick={logout}>Log out</button>}
        </div>
      </aside>
      <main className="admin-main">
        {loading ? (
          <div aria-busy="true">
            <p className="muted">Loading your account…</p>
            <div className="admin-skeleton" style={{ width: "60%" }} />
            <div className="admin-skeleton" style={{ width: "85%" }} />
            <div className="admin-skeleton" style={{ width: "45%" }} />
          </div>
        ) : status === 401 || !me ? (
          <div className="admin-card" style={{ maxWidth: 520 }}>
            <h1>Sign in required</h1>
            <p className="muted">{error || "Your session has ended or you are not signed in."}</p>
            <p><a className="btn" href="/admin/login" style={{ textDecoration: "none" }}>Go to owner login</a></p>
          </div>
        ) : !store ? (
          <div className="admin-card" style={{ maxWidth: 560 }}>
            <h1>No store found</h1>
            <p className="muted">Your account ({me.user?.email}) has no store membership. Ask a store owner/admin to add you, or seed the crockery store with your email in DEMO_OWNER_EMAILS.</p>
          </div>
        ) : (
          children({ me, store })
        )}
      </main>
    </div>
  );
}

export function AdminError({ error }) {
  if (!error) return null;
  return <p role="alert" className="admin-alert">{error}</p>;
}

export function AdminField({ label, children, hint }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="muted" style={{ fontSize: 13 }}>{hint}</span>}
    </div>
  );
}
