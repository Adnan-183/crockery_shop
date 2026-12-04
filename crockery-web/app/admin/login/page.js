"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { adminLogin, getMe } from "../../../lib/admin-api";
import { AdminError, AdminField, Skeleton } from "../../../components/AdminShell";

// Owner login. POST /auth/login sets httpOnly cookies; no token is stored
// in the browser. There is no self-signup here — owner accounts come from
// the backend seed or a store invitation (see RUNBOOK.md).
export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    getMe()
      .then(() => router.replace("/admin"))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [router]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await adminLogin(email, password);
      router.push("/admin");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
      setBusy(false);
    }
  }

  return (
    <main className="a-login">
      <div className="a-login-card">
        <span className="a-logo">T&amp;C</span>
        {checking ? <Skeleton lines={3} /> : (
          <>
            <h1>Log in</h1>
            <p>Continue to Table &amp; Clay admin</p>
            <AdminError error={error} />
            <form onSubmit={submit} className="a-stack">
              <AdminField label="Email">
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus />
              </AdminField>
              <AdminField label="Password">
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
              </AdminField>
              <button className="abtn abtn-primary abtn-lg abtn-block" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
            </form>
          </>
        )}
        <div className="a-login-foot"><a href="/">← Back to the store</a></div>
      </div>
    </main>
  );
}
