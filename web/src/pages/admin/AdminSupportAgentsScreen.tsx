import React, { useCallback, useEffect, useState } from "react";
import { Headset, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { Card } from "../../components/Card";
import { Switch } from "../../components/Switch";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Spinner } from "../../components/Spinner";
import { COLORS, FONTS, RADIUS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import {
  createSupportAgent,
  listSupportAgents,
  SupportAgent,
  updateSupportAgent,
} from "../../services/supportAgentsApi";

const EMPTY_FORM = { fullName: "", email: "", phoneNumber: "", password: "" };

/**
 * Admin -> Support team.
 *
 * Creates and disables support_agent logins. The account can reach only
 * /api/support-desk (the ticket queue); every /api/admin route stays closed to
 * it, so this screen is the one place the role is handed out. The password
 * shown here is temporary in the practical sense: the agent sets a PIN on
 * first login, and can change the password from Account & security.
 */
export default function AdminSupportAgentsScreen() {
  const { authFetch } = useAuth();

  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAgents(await listSupportAgents(authFetch));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the support team.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const agent = await createSupportAgent(authFetch, form);
      setAgents((prev) => [agent, ...prev]);
      setForm(EMPTY_FORM);
      setShowForm(false);
      setNotice(
        `${agent.fullName} can now sign in at /login with ${agent.email}. Share the temporary password privately; they will set a PIN on first login.`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create the support agent.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (agent: SupportAgent) => {
    setBusyId(agent.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSupportAgent(authFetch, agent.id, { isActive: !agent.isActive });
      setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setNotice(
        updated.isActive
          ? `${updated.fullName} can sign in again.`
          : `${updated.fullName} is disabled and was signed out on their next request.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the support agent.");
    } finally {
      setBusyId(null);
    }
  };

  const set = (key: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <div style={styles.container}>
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.title}>
            <Headset size={20} aria-hidden /> Support team
          </h1>
          <p style={styles.subtitle}>
            Support agents see the ticket queue and nothing else: no hotels, students, orders, payments or payouts.
          </p>
        </div>
        <button type="button" onClick={load} style={styles.iconBtn} aria-label="Reload the support team" title="Reload">
          <RefreshCw size={16} aria-hidden />
        </button>
      </div>

      {notice && <div style={styles.notice}>{notice}</div>}
      {error && <div style={styles.errorBox}>{error}</div>}

      <Card style={styles.card}>
        <div style={styles.cardHead}>
          <div>
            <h2 style={styles.cardTitle}>Agents</h2>
            <p style={styles.cardSub}>
              {agents.length} account{agents.length === 1 ? "" : "s"} · {agents.filter((a) => a.isActive).length} active
            </p>
          </div>
          <button type="button" onClick={() => setShowForm((v) => !v)} style={styles.addBtn}>
            {showForm ? <X size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
            {showForm ? "Cancel" : "Add agent"}
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} style={styles.form}>
            <div style={styles.formGrid}>
              <label style={styles.field}>
                <span style={styles.fieldLabel}>Full name</span>
                <input style={styles.input} value={form.fullName} onChange={set("fullName")} autoComplete="off" required />
              </label>
              <label style={styles.field}>
                <span style={styles.fieldLabel}>Email</span>
                <input style={styles.input} type="email" value={form.email} onChange={set("email")} autoComplete="off" required />
              </label>
              <label style={styles.field}>
                <span style={styles.fieldLabel}>Phone</span>
                <input
                  style={styles.input}
                  type="tel"
                  inputMode="tel"
                  placeholder="07xx xxx xxx"
                  value={form.phoneNumber}
                  onChange={set("phoneNumber")}
                  autoComplete="off"
                  required
                />
              </label>
              <label style={styles.field}>
                <span style={styles.fieldLabel}>Temporary password</span>
                <input
                  style={styles.input}
                  type="text"
                  value={form.password}
                  onChange={set("password")}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
            </div>
            <p style={styles.hint}>
              <ShieldCheck size={14} aria-hidden /> At least 8 characters. The agent sets a PIN on first login and can change the
              password from Account &amp; security.
            </p>
            {formError && <div style={styles.errorBox}>{formError}</div>}
            <PrimaryButton type="submit" loading={saving} disabled={saving} showArrow={false}>
              Create agent account
            </PrimaryButton>
          </form>
        )}

        {loading ? (
          <div style={styles.loading}>
            <Spinner size="small" color={COLORS.primary} />
          </div>
        ) : agents.length === 0 ? (
          <p style={styles.empty}>No support agents yet. Add one to give the support team a login that stops at the queue.</p>
        ) : (
          <ul style={styles.list}>
            {agents.map((agent) => (
              <li key={agent.id} style={styles.row}>
                <div style={styles.rowMain}>
                  <span style={styles.name}>{agent.fullName}</span>
                  <span style={styles.meta}>
                    {agent.email} · {agent.phoneNumber}
                  </span>
                </div>
                <div style={styles.rowSide}>
                  <span style={{ ...styles.state, color: agent.isActive ? COLORS.success : COLORS.textFaint }}>
                    {agent.isActive ? "Active" : "Disabled"}
                  </span>
                  <Switch
                    value={agent.isActive}
                    onValueChange={() => toggleActive(agent)}
                    disabled={busyId === agent.id}
                    label={`${agent.isActive ? "Disable" : "Enable"} ${agent.fullName}`}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    minHeight: "100vh",
    backgroundColor: COLORS.bg,
    padding: 24,
    maxWidth: 760,
    display: "flex",
    flexDirection: "column",
  },
  headerRow: { display: "flex", flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  title: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontFamily: FONTS.displayBold,
    fontWeight: 800,
    fontSize: 22,
    color: COLORS.textOnDark,
    margin: 0,
  },
  subtitle: { fontFamily: FONTS.body, fontSize: 13, lineHeight: "19px", color: COLORS.textOnDarkMuted, marginTop: 6, marginBottom: 18, maxWidth: 560 },
  iconBtn: {
    backgroundColor: "var(--mv-surface-dark)",
    border: "1px solid var(--mv-hairline)",
    borderRadius: RADIUS.sm,
    width: 36,
    height: 36,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: COLORS.textOnDark,
    cursor: "pointer",
    flexShrink: 0,
  },
  notice: {
    backgroundColor: "rgba(46,160,90,0.14)",
    border: "1px solid rgba(46,160,90,0.4)",
    borderRadius: RADIUS.sm,
    padding: "10px 12px",
    marginBottom: 14,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: "19px",
    color: COLORS.textOnDark,
  },
  errorBox: {
    backgroundColor: "rgba(229,72,46,0.14)",
    border: "1px solid rgba(229,72,46,0.4)",
    borderRadius: RADIUS.sm,
    padding: "10px 12px",
    marginBottom: 14,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: "19px",
    color: COLORS.textOnDark,
  },
  card: { display: "flex", flexDirection: "column", gap: 14, marginBottom: 18 },
  cardHead: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" },
  cardTitle: { fontFamily: FONTS.displaySemibold, fontWeight: 700, fontSize: 15, color: COLORS.text, margin: 0 },
  cardSub: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.textMuted, margin: "4px 0 0" },
  addBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    border: "none",
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.cardWhite,
    color: COLORS.text,
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    fontSize: 13,
    padding: "9px 14px",
    cursor: "pointer",
    boxShadow: "var(--neu-cream-raised)",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 14,
    borderRadius: RADIUS.sm,
    backgroundColor: "rgba(44,22,16,0.05)",
    border: `1px solid ${COLORS.borderSoft}`,
  },
  formGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 },
  field: { display: "flex", flexDirection: "column", gap: 5 },
  fieldLabel: {
    fontSize: 11,
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    color: COLORS.textFaint,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  input: {
    backgroundColor: COLORS.cardWhite,
    borderRadius: RADIUS.sm,
    border: `1px solid ${COLORS.borderSoft}`,
    padding: "10px 12px",
    fontSize: 14,
    fontFamily: FONTS.bodyMedium,
    fontWeight: 500,
    color: COLORS.text,
    outline: "none",
    width: "100%",
  },
  hint: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    margin: 0,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: "17px",
    color: COLORS.textMuted,
  },
  loading: { padding: 24, display: "flex", justifyContent: "center" },
  empty: { fontFamily: FONTS.body, fontSize: 13, lineHeight: "20px", color: COLORS.textMuted, margin: "6px 0" },
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
  row: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "12px 0",
    borderTop: `1px solid ${COLORS.borderSoft}`,
    flexWrap: "wrap",
  },
  rowMain: { display: "flex", flexDirection: "column", gap: 3, minWidth: 200 },
  name: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 14, color: COLORS.text },
  meta: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.textMuted },
  rowSide: { display: "flex", flexDirection: "row", alignItems: "center", gap: 10 },
  state: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12 },
};
