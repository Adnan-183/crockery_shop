"use client";
import { useEffect, useState } from "react";
import AdminShell, {
  AdminError, AdminField, Badge, Card, Icon, PageHeader, Skeleton, titleCase, useToast,
} from "../../../components/AdminShell";
import { getStoreSettings, updateStoreSettings } from "../../../lib/admin-api";

// This endpoint exposes only currency, timezone, pre-order and
// advance-payment fields; contact/branding fields aren't editable here.
const METHODS = [["BANK_TRANSFER", "Bank transfer"], ["JAZZCASH", "JazzCash"], ["EASYPAISA", "Easypaisa"]];
const TIMEZONES = ["Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Europe/London", "America/New_York", "UTC"];
const NEW_ACCOUNT = { method: "BANK_TRANSFER", accountTitle: "", accountNumber: "", bankName: "" };

function Section({ title, description, children }) {
  return (
    <div className="a-annotated">
      <div><h2>{title}</h2><p>{description}</p></div>
      <div>{children}</div>
    </div>
  );
}

function Settings({ me, store }) {
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ currency: "PKR", timezone: "Asia/Karachi", preorderShipsFrom: "", advancePaymentPercent: "", advancePaymentAccounts: [] });
  const [account, setAccount] = useState(NEW_ACCOUNT);
  const [showAccount, setShowAccount] = useState(false);
  const [toast, showToast] = useToast();

  async function load() {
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
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load settings.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [store.id]);

  const update = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };

  async function save(e) {
    e.preventDefault();
    setError("");
    const payload = {
      currency: form.currency.toUpperCase(),
      timezone: form.timezone,
      preorderShipsFrom: form.preorderShipsFrom ? new Date(form.preorderShipsFrom).toISOString() : null,
      advancePaymentPercent: form.advancePaymentPercent === "" ? null : Number(form.advancePaymentPercent),
      advancePaymentAccounts: form.advancePaymentAccounts.length ? form.advancePaymentAccounts : null,
    };
    if (payload.advancePaymentPercent !== null && !payload.advancePaymentAccounts) {
      setError("Add at least one payment account to require an advance payment.");
      return;
    }
    setSaving(true);
    try {
      await updateStoreSettings(store.id, payload);
      showToast("Settings saved");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  function addAccount() {
    if (!account.accountTitle || !account.accountNumber) { setError("Account title and number are required."); return; }
    setError("");
    update({ advancePaymentAccounts: [...form.advancePaymentAccounts, { method: account.method, accountTitle: account.accountTitle, accountNumber: account.accountNumber, ...(account.bankName ? { bankName: account.bankName } : {}) }] });
    setAccount(NEW_ACCOUNT);
    setShowAccount(false);
  }

  if (loading) return <div className="a-page narrow"><Card><Skeleton lines={6} /></Card></div>;
  if (!settings) return <div className="a-page narrow"><PageHeader title="Settings" /><AdminError error={error} /></div>;

  return (
    <div className="a-page narrow">
      <PageHeader
        title="Settings"
        actions={<button className="abtn abtn-primary" form="settings-form" disabled={!dirty || saving}>{saving ? "Saving…" : "Save"}</button>}
      />
      <AdminError error={error} />

      <form id="settings-form" onSubmit={save}>
        <Section title="Store details" description="Your store's name and web address.">
          <Card>
            <dl className="a-dl">
              <div><dt>Store name</dt><dd className="strong">{store.name}</dd></div>
              <div><dt>Store handle</dt><dd><code>{store.slug}</code></dd></div>
              <div><dt>Your role</dt><dd>{titleCase(store.role)} · {me.user?.email}</dd></div>
            </dl>
          </Card>
        </Section>

        <Section title="Store defaults" description="Currency used for prices and the timezone used for order dates and reports.">
          <Card>
            <div className="a-grid-2">
              <AdminField label="Currency" hint="Changing this doesn't convert existing prices"><input value={form.currency} onChange={(e) => update({ currency: e.target.value.toUpperCase() })} required maxLength={3} pattern="[A-Za-z]{3}" /></AdminField>
              <AdminField label="Timezone">
                <select value={form.timezone} onChange={(e) => update({ timezone: e.target.value })} required>
                  {[...new Set([form.timezone, ...TIMEZONES])].map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
                </select>
              </AdminField>
            </div>
          </Card>
        </Section>

        <Section title="Pre-orders" description="Let customers book now for stock that ships later. Leave empty to sell from stock only.">
          <Card>
            <AdminField label="Pre-orders ship from" hint={form.preorderShipsFrom ? "Pre-booking is on" : "Pre-booking is off"}>
              <input type="datetime-local" value={form.preorderShipsFrom} onChange={(e) => update({ preorderShipsFrom: e.target.value })} />
            </AdminField>
            {form.preorderShipsFrom && <button type="button" className="abtn abtn-plain" style={{ marginTop: 6 }} onClick={() => update({ preorderShipsFrom: "" })}>Turn off pre-orders</button>}
          </Card>
        </Section>

        <Section title="Advance payment" description="Ask customers to pay part of the order up front (by bank transfer or mobile wallet) before you ship. The rest is paid on delivery.">
          <Card>
            <AdminField label="Advance required" hint="Leave empty for full cash on delivery">
              <input type="number" min="1" max="100" step="1" value={form.advancePaymentPercent} onChange={(e) => update({ advancePaymentPercent: e.target.value })} placeholder="e.g. 20" style={{ maxWidth: 140 }} />
            </AdminField>
          </Card>
          <Card title="Payment accounts" actions={!showAccount && <button type="button" className="abtn abtn-plain" onClick={() => setShowAccount(true)}><Icon name="plus" size={14} />Add account</button>} flush>
            <div style={{ marginTop: 10 }}>
              {form.advancePaymentAccounts.length === 0 && !showAccount && <div className="a-card-body a-subdued-text">No accounts yet. Customers will see these details at checkout.</div>}
              {form.advancePaymentAccounts.map((a, i) => (
                <div key={`${a.accountNumber}-${i}`} className="a-variant-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto", borderTop: "1px solid var(--a-border)" }}>
                  <div>
                    <div className="name">{a.accountTitle} <Badge tone="neutral" plain>{METHODS.find(([m]) => m === a.method)?.[1] || a.method}</Badge></div>
                    <div className="meta">{a.accountNumber}{a.bankName ? ` · ${a.bankName}` : ""}</div>
                  </div>
                  <button type="button" className="abtn abtn-critical-plain" onClick={() => update({ advancePaymentAccounts: form.advancePaymentAccounts.filter((_, j) => j !== i) })} aria-label={`Remove ${a.accountTitle}`}><Icon name="trash" size={16} /></button>
                </div>
              ))}
              {showAccount && (
                <div className="a-variant-edit a-stack" style={{ paddingTop: 14 }}>
                  <div className="a-grid-2">
                    <AdminField label="Method">
                      <select value={account.method} onChange={(e) => setAccount({ ...account, method: e.target.value })}>
                        {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </AdminField>
                    <AdminField label="Bank name"><input value={account.bankName} onChange={(e) => setAccount({ ...account, bankName: e.target.value })} placeholder={account.method === "BANK_TRANSFER" ? "e.g. Meezan Bank" : "Optional"} /></AdminField>
                    <AdminField label="Account title"><input value={account.accountTitle} onChange={(e) => setAccount({ ...account, accountTitle: e.target.value })} /></AdminField>
                    <AdminField label="Account number / IBAN / wallet"><input value={account.accountNumber} onChange={(e) => setAccount({ ...account, accountNumber: e.target.value })} /></AdminField>
                  </div>
                  <div className="a-row"><button type="button" className="abtn abtn-primary" onClick={addAccount}>Add account</button><button type="button" className="abtn abtn-secondary" onClick={() => { setShowAccount(false); setAccount(NEW_ACCOUNT); }}>Cancel</button></div>
                </div>
              )}
            </div>
          </Card>
          {dirty && <p className="a-small a-subdued-text" style={{ margin: "-6px 0 0" }}>Unsaved changes — click Save at the top.</p>}
        </Section>
      </form>
      {toast}
    </div>
  );
}

export default function AdminSettings() {
  return <AdminShell>{({ me, store }) => <Settings me={me} store={store} />}</AdminShell>;
}
