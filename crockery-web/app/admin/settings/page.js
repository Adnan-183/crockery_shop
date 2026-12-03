"use client";
import { useEffect, useState } from "react";
import AdminShell, { AdminError, AdminField } from "../../../components/AdminShell";
import { getStoreSettings, updateStoreSettings } from "../../../lib/admin-api";

// Settings contract is deliberately small (STORE_SETTINGS_SELECT): only
// currency, timezone, preorderShipsFrom and advance-payment fields are
// readable/writable here. Contact email/phone, WhatsApp, address and
// branding fields exist on StoreSettings but are NOT exposed by this
// endpoint — they are shown as read-only context only if the storefront
// API returns them, and are never sent in the PATCH body.
function Settings({ store }) {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    currency: "PKR", timezone: "Asia/Karachi", preorderShipsFrom: "",
    advancePaymentPercent: "", advancePaymentAccounts: [],
  });
  const [account, setAccount] = useState({ method: "BANK_TRANSFER", accountTitle: "", accountNumber: "", bankName: "" });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const s = await getStoreSettings(store.id);
      setSettings(s);
      setForm({
        currency: s.currency || "PKR",
        timezone: s.timezone || "Asia/Karachi",
        preorderShipsFrom: s.preorderShipsFrom ? new Date(s.preorderShipsFrom).toISOString().slice(0, 16) : "",
        advancePaymentPercent: s.advancePaymentPercent ?? "",
        advancePaymentAccounts: Array.isArray(s.advancePaymentAccounts) ? s.advancePaymentAccounts : [],
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load settings.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  async function save(e) {
    e.preventDefault();
    setError(""); setNotice("");
    const payload = {
      currency: form.currency,
      timezone: form.timezone,
      preorderShipsFrom: form.preorderShipsFrom ? new Date(form.preorderShipsFrom).toISOString() : null,
      advancePaymentPercent: form.advancePaymentPercent === "" ? null : Number(form.advancePaymentPercent),
      advancePaymentAccounts: form.advancePaymentAccounts.length ? form.advancePaymentAccounts : null,
    };
    if (payload.advancePaymentPercent !== null && !payload.advancePaymentAccounts) {
      setError("An advance percent needs at least one payment account.");
      return;
    }
    try {
      await updateStoreSettings(store.id, payload);
      setNotice("Settings updated. Changing currency does not convert existing prices.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update settings.");
    }
  }

  if (loading) return <div className="admin-loading" aria-busy="true"><div className="admin-skeleton" style={{ width: "70%" }} /><div className="admin-skeleton" style={{ width: "50%" }} /></div>;
  if (!settings) return <AdminError error={error} />;

  return (
    <div>
      <div className="admin-page-head">
        <h1>Store settings — {store.name}</h1>
        <p className="muted">Only currency, timezone, pre-booking and advance-payment settings are editable here. Contact/WhatsApp/branding are not part of this endpoint — change them in the seed data or via the store settings the backend exposes elsewhere, not here.</p>
      </div>
      <AdminError error={error} />
      {notice && <p className="admin-notice">{notice}</p>}
      <form onSubmit={save} className="admin-card">
        <AdminField label="Currency (3-letter code) *"><input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} required hint="Changing this does NOT convert existing prices." /></AdminField>
        <AdminField label="Timezone (IANA) *"><input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} required placeholder="Asia/Karachi" /></AdminField>
        <AdminField label="Pre-order ships from (leave blank to stop pre-booking)"><input type="datetime-local" value={form.preorderShipsFrom} onChange={(e) => setForm({ ...form, preorderShipsFrom: e.target.value })} /></AdminField>
        <AdminField label="Advance payment percent (1–100, leave blank for none)"><input type="number" min="1" max="100" step="1" value={form.advancePaymentPercent} onChange={(e) => setForm({ ...form, advancePaymentPercent: e.target.value })} hint="When set, checkout requires advancePayment {method, reference}." /></AdminField>

        <h2>Advance payment accounts</h2>
        {form.advancePaymentAccounts.length === 0 ? <p className="admin-empty">No accounts. Add one below if you set an advance percent.</p> : (
          <ul className="admin-list">
            {form.advancePaymentAccounts.map((a, i) => (
              <li key={`${a.accountNumber}-${i}`}>{a.method}: {a.accountTitle} — {a.accountNumber}{a.bankName ? ` (${a.bankName})` : ""}
                {" "}<button type="button" className="btn ghost" onClick={() => setForm({ ...form, advancePaymentAccounts: form.advancePaymentAccounts.filter((_, j) => j !== i) })}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <div className="admin-form-grid">
          <AdminField label="Method">
            <select value={account.method} onChange={(e) => setAccount({ ...account, method: e.target.value })}>
              <option>BANK_TRANSFER</option><option>JAZZCASH</option><option>EASYPAISA</option>
            </select>
          </AdminField>
          <AdminField label="Account title"><input value={account.accountTitle} onChange={(e) => setAccount({ ...account, accountTitle: e.target.value })} /></AdminField>
          <AdminField label="Account number / IBAN / wallet"><input value={account.accountNumber} onChange={(e) => setAccount({ ...account, accountNumber: e.target.value })} /></AdminField>
          <AdminField label="Bank name"><input value={account.bankName} onChange={(e) => setAccount({ ...account, bankName: e.target.value })} /></AdminField>
        </div>
        <button type="button" className="btn secondary" onClick={() => {
          if (!account.accountTitle || !account.accountNumber) { setError("Account title and number are required."); return; }
          setError("");
          setForm({ ...form, advancePaymentAccounts: [...form.advancePaymentAccounts, { method: account.method, accountTitle: account.accountTitle, accountNumber: account.accountNumber, ...(account.bankName ? { bankName: account.bankName } : {}) }] });
          setAccount({ method: "BANK_TRANSFER", accountTitle: "", accountNumber: "", bankName: "" });
        }}>Add account</button>
        <div className="admin-btn-row"><button className="btn">Save settings</button></div>
      </form>
    </div>
  );
}

export default function AdminSettings() {
  return <AdminShell>{({ store }) => <Settings store={store} />}</AdminShell>;
}
