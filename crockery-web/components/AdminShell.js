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
    <div>
      <header className="header">
        <div className="wrap header-inner">
          <a className="brand" href="/admin">Table <span>&amp;</span> Clay <span style={{ fontSize: 14, fontWeight: 600 }}>— Owner admin</span></a>
          <div className="header-actions">
            <a className="icon-btn" href="/" style={{ textDecoration: "none", color: "inherit" }}>View storefront</a>
            {me && <button className="icon-btn" onClick={logout}>Log out</button>}
          </div>
        </div>
      </header>
      <main className="wrap" style={{ paddingTop: 24, paddingBottom: 48 }}>
        {loading ? (
          <p className="muted">Loading your account…</p>
        ) : status === 401 || !me ? (
          <div>
            <h1>Sign in required</h1>
            <p className="muted">{error || "Your session has ended or you are not signed in."}</p>
            <p><a className="btn" href="/admin/login" style={{ textDecoration: "none" }}>Go to owner login</a></p>
          </div>
        ) : !store ? (
          <div>
            <h1>No store found</h1>
            <p className="muted">Your account ({me.user?.email}) has no store membership. Ask a store owner/admin to add you, or seed the crockery store with your email in DEMO_OWNER_EMAILS.</p>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
              {nav.map(([label, href]) => (
                <a key={href} href={href} className="chip" style={{ textDecoration: "none", color: "inherit", background: pathname === href ? "var(--text)" : undefined, ...(pathname === href ? { color: "#fff" } : {}) }}>{label}</a>
              ))}
              <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
                <label className="muted" style={{ fontSize: 13 }}>Store</label>
                <select value={store.id} onChange={(e) => selectStore(e.target.value)} aria-label="Choose store">
                  {me.stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.slug}){s.isActive ? "" : " — inactive"}</option>
                  ))}
                </select>
                <span className="pill">{store.role || ""}</span>
              </span>
            </div>
            {children({ me, store })}
          </>
        )}
      </main>
    </div>
  );
}

export function AdminError({ error }) {
  if (!error) return null;
  return <p role="alert" style={{ color: "var(--red)", fontWeight: 600 }}>{error}</p>;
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
