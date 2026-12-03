"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { adminLogin, getMe, API_URL } from "../../../lib/admin-api";

// Owner login. POST /auth/login sets httpOnly cookies; there is no token
// to store. Signup is NOT offered here: backend signup requires a
// verified email OTP first (AuthService.ensureEmailVerifiedForSignup),
// so use an existing owner account — e.g. the default user created by
// `npm run seed` in the backend, made an owner by the crockery seed.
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
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <main className="admin-login-wrap"><div className="admin-login-card"><p className="muted">Checking your session…</p><div className="admin-skeleton" /><div className="admin-skeleton" style={{ width: "60%" }} /></div></main>;

  return (
    <main className="admin-login-wrap">
      <div className="admin-login-card">
        <p className="admin-login-brand">Table <span>&amp;</span> Clay</p>
        <span className="eyebrow">Owner admin</span>
        <h1>Welcome back</h1>
        <p className="muted">Sign in with the owner account for your store. Backend: {API_URL}. Cookies are used for sign-in — no token is stored in the browser.</p>
        {error && <p role="alert" className="admin-alert">{error}</p>}
        <form onSubmit={submit}>
          <div className="field"><label>Email *</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></div>
          <div className="field"><label>Password *</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></div>
          <button className="btn full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
          No account yet? Create the default user with the backend seed
          (<code>npm run seed</code> with DEFAULT_USER_EMAIL /
          DEFAULT_USER_PASSWORD), then seed the crockery store with that
          email in DEMO_OWNER_EMAILS. See RUNBOOK.md.
        </p>
        <p><a href="/">← Back to storefront</a></p>
      </div>
    </main>
  );
}
