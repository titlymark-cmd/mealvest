import React, { useEffect, useState } from "react";
import { X, ShieldCheck, Eye, Mail, Users } from "lucide-react";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { Spinner } from "../Spinner";
import { badgeColorFor, formatKsh } from "./adminFormat";
import { fetchStudentDetail, StudentDetail } from "../../services/adminApi";
import "../../styles/admin.css";

function fmtDate(v: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** Same rule the server uses for withdrawals: a plan has ended once end_date <= today (campus day, Africa/Nairobi). */
function hasPlanEnded(endDate: string | null | undefined): boolean {
  if (!endDate) return false;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return endDate.slice(0, 10) <= today;
}

function Group({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <section className={title === "Recent orders" ? "hm-group hm-orders" : "hm-group"}>
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const TABS = [["overview", "Overview"], ["plan", "Plan details"], ["activity", "Activity"], ["orders", "Orders"]] as const;

export function StudentDetailModal({
  userId,
  fallbackName,
  onClose,
}: {
  userId: string;
  fallbackName?: string;
  onClose: () => void;
}) {
  const { authFetch } = useAuth();
  const [data, setData] = useState<StudentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchStudentDetail(authFetch, userId)
      .then((d) => active && setData(d))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load this student."));
    return () => {
      active = false;
    };
  }, [authFetch, userId]);

  const [tab, setTab] = useState<(typeof TABS)[number][0]>("overview");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const s = data?.student;
  const name = s?.full_name || fallbackName || "Student";

  const budget = data?.currentBudget ?? null;
  const planEnded = budget ? hasPlanEnded(budget.end_date) : false;
  const endedNote = budget && planEnded ? (
    <div className="hm-callout" role="status">
      <span>
        This plan reached its end date on {fmtDate(budget.end_date)}, but the student hasn&apos;t withdrawn their remaining savings yet.
        It stays active until they do.
      </span>
    </div>
  ) : null;
  const planRows: [string, React.ReactNode][] = budget
    ? [
        ["Plan amount", formatKsh(budget.total_amount)],
        ["Remaining", formatKsh(budget.remaining_amount)],
        ["Daily allowance", formatKsh(budget.daily_allowance)],
        ["Duration", `${budget.number_of_days} days`],
        ["Hotel", budget.hotel_name || "—"],
        ["Window", `${fmtDate(budget.start_date)} → ${fmtDate(budget.end_date)}`],
      ]
    : [];

  return (
    <div className="hm" onClick={onClose}>
      <div className="hm-panel hm-wide" role="dialog" aria-modal="true" aria-labelledby="hm-student-title" onClick={(e) => e.stopPropagation()}>
        <header className="hm-bar">
          <Users size={28} aria-hidden="true" />
          <div>
            <h2 id="hm-student-title">Student profile</h2>
            <p>Account, plan and order history</p>
          </div>
          <button type="button" className="hm-close" onClick={onClose} aria-label="Close" autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="hm-body">
          {error && <p className="hm-notice" role="alert">{error}</p>}
          {!data && !error && (
            <div className="hm-loading">
              <Spinner color={COLORS.primary} />
            </div>
          )}

          {data && s && (
            <div className="hm-profile">
              <aside className="hm-card">
                <span className="ah-pill" data-tone={s.account_status === "active" ? "good" : "warn"}>{s.account_status}</span>
                {s.avatar_url ? (
                  <img className="hm-face" src={s.avatar_url} alt="" />
                ) : (
                  <span className="hm-face" style={{ backgroundColor: badgeColorFor(userId) }} aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
                )}
                <strong>{name}</strong>
                <span className="hm-mail"><Mail size={14} aria-hidden="true" />{s.email}</span>
                <dl className="hm-facts">
                  <div><dt>Joined</dt><dd>{fmtDate(s.created_at)}</dd></div>
                  <div><dt>Balance</dt><dd>{budget ? formatKsh(budget.remaining_amount) : "—"}</dd></div>
                  <div><dt>Plan</dt><dd>{budget ? `${budget.number_of_days} days` : "None"}</dd></div>
                </dl>
                <button type="button" className="hm-btn hm-btn-primary" onClick={() => setTab("plan")}>
                  <Eye size={16} aria-hidden="true" /> View plan
                </button>
              </aside>

              <div className="hm-stack">
                <div className="hm-tabs" role="tablist" aria-label="Student sections">
                  {TABS.map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
                  ))}
                </div>

                {tab === "overview" && (
                  <>
                    <Group
                      title="Account information"
                      rows={[
                        ["Email", s.email],
                        ["Phone", s.phone_number || "—"],
                        ["Alternate phone", s.alternate_phone_number || "—"],
                        ["Institution", s.institution || "—"],
                        ["Admission number", s.admission_number || "—"],
                        ["Status", <span className="hm-cap">{s.account_status}</span>],
                        ["Sign-in method", s.auth_provider === "google" ? "Google" : "Password"],
                        ["Email verified", s.email_verified ? "Yes" : "No"],
                        ["Member since", fmtDate(s.created_at)],
                      ]}
                    />
                    <section className="hm-group">
                      <h3>Current plan</h3>
                      {endedNote}
                      {budget ? (
                        <div className="hm-current">
                          <span>
                            <b>{formatKsh(budget.total_amount)}</b>
                            <small>{budget.number_of_days} days{budget.hotel_name ? ` · ${budget.hotel_name}` : ""}</small>
                          </span>
                          <button type="button" className="hm-btn" onClick={() => setTab("plan")}>View plan details</button>
                        </div>
                      ) : <p className="hm-muted">No active plan.</p>}
                    </section>
                  </>
                )}
                {tab === "plan" && (budget ? <>{endedNote}<Group title="Plan details" rows={planRows} /></> : <div className="ah-empty">No active plan.</div>)}
                {tab === "activity" && (
                  <Group
                    title="Activity"
                    rows={[
                      ["Total orders", data.stats.total_orders],
                      ["Meals redeemed", data.stats.redeemed_orders],
                      ["Total spent", formatKsh(data.stats.total_spent)],
                      ["Last order", fmtDate(data.stats.last_order_at)],
                    ]}
                  />
                )}
                {tab === "orders" && (data.recentOrders.length > 0 ? (
                  <Group
                    title="Recent orders"
                    rows={data.recentOrders.map((o): [string, React.ReactNode] => [
                      o.id,
                      <span className="hm-order">
                        <span>{o.hotel_name || "—"}<small>{fmtDate(o.created_at)} · <span className="hm-cap">{o.status}</span></small></span>
                        <b>{formatKsh(o.amount)}</b>
                      </span>,
                    ])}
                  />
                ) : <div className="ah-empty">No orders yet.</div>)}
              </div>
            </div>
          )}

          <footer className="hm-foot">
            <ShieldCheck size={20} aria-hidden="true" />
            <span>
              {data ? (budget ? (planEnded ? "Student's plan has ended; savings not yet withdrawn. " : "Student is currently on an active meal plan. ") : "Student has no active meal plan. ") : ""}
              Passwords and PINs are never shown.
            </span>
            <button type="button" className="hm-btn" onClick={onClose}>Close</button>
          </footer>
        </div>
      </div>
    </div>
  );
}
