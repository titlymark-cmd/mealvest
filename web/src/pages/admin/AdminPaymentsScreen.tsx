import React, { useEffect, useState, useCallback } from "react";
import { Wallet, CheckCircle2, XCircle, TrendingUp, Search, PiggyBank, CreditCard, Hourglass, ArrowLeftRight, ArrowRight, Download, Eye, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { fetchPendingPayoutsOverview } from "../../services/hotelPayoutsApi";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { timeAgo, formatKsh, badgeColorFor } from "../../components/admin/adminFormat";
import {
  fetchDailyLedger,
  fetchWithdrawals,
  fetchTransactions,
  updateWithdrawalStatus,
  retryStudentWithdrawal,
  refreshStudentWithdrawal,
  DailyLedger,
  AdminWithdrawal,
  AdminTransaction,
  AdminTransactionTotals,
  TransactionFilters,
} from "../../services/adminApi";
import "../../styles/admin.css";

const WITHDRAWAL_TONE: Record<string, string> = { pending: "warn", processing: "warn", completed: "good", failed: "bad", rejected: "bad" };
const TX_TONE: Record<string, string> = { success: "good", pending: "warn", processing: "warn", failed: "bad" };

const TX_TYPE_LABEL: Record<string, string> = {
  budget_topup: "Plan payment",
  plan_boost: "Meal Boost",
  order_payment: "Order payment",
  refund: "Refund",
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function StatTile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <article className="an2-stat">
      <span className="an2-orb">{icon}</span>
      <div className="an2-stat-body">
        <span className="an2-stat-label">{label}</span>
        <strong>{value}</strong>
        <small>{sub}</small>
      </div>
    </article>
  );
}

const records = (count: string) => `${count} ${Number(count) === 1 ? "record" : "records"}`;

/** CSV cell, quoted; a leading =, +, - or @ is defused so spreadsheets don't run it as a formula. */
const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

function downloadCsv(rows: AdminTransaction[]) {
  const header = ["When", "Student", "Email", "Type", "Amount", "Status", "Provider", "Channel", "Reference", "Provider id", "Hotel"];
  const lines = rows.map((t) =>
    [t.created_at, t.student_name, t.student_email, TX_TYPE_LABEL[t.type] || t.type, t.amount, t.status, t.provider, t.provider_channel, t.provider_reference, t.provider_transaction_id, t.hotel_name]
      .map(csvCell)
      .join(",")
  );
  const url = URL.createObjectURL(new Blob([[header.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `mealvest-payments-${todayIso()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function TransactionDialog({ t, onClose }: { t: AdminTransaction; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rows: [string, React.ReactNode][] = [
    ["When", when(t.created_at)],
    ["Student", t.student_name || "—"],
    ["Email", t.student_email],
    ["Type", `${TX_TYPE_LABEL[t.type] || t.type}${t.number_of_days ? ` · ${t.number_of_days} days` : ""}`],
    ["Amount", formatKsh(t.amount)],
    ["Status", t.status],
    ["Provider", `${t.provider}${t.provider_channel ? ` · ${t.provider_channel.replace("_", " ")}` : ""}`],
    ["Reference", t.provider_reference || "—"],
    ["Provider id", t.provider_transaction_id || "—"],
    ["Hotel", t.hotel_name || "—"],
    ...(t.result_description ? [["Result", t.result_description] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className="hm" onClick={onClose}>
      <div className="hm-panel hm-narrow" role="dialog" aria-modal="true" aria-labelledby="tx-title" onClick={(e) => e.stopPropagation()}>
        <header className="hm-bar">
          <CreditCard size={26} aria-hidden="true" />
          <div>
            <h2 id="tx-title">Payment details</h2>
            <p>{formatKsh(t.amount)}</p>
          </div>
          <button type="button" className="hm-close" onClick={onClose} aria-label="Close" autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="hm-body">
          <section className="hm-group">
            <h3>Transaction</h3>
            <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * Admin Payments: (1) a per-day ledger with a date picker, (2) the
 * full transaction ledger with date/status/provider/type/search
 * filters and provider references, (3) savings-withdrawal follow-ups
 * with the MEALVEST fee shown separately and actions to record how
 * each request was closed. Every figure comes from the same frozen
 * server rows; nothing here is estimated.
 */
export default function AdminPaymentsScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  const [pendingPayouts, setPendingPayouts] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [openTx, setOpenTx] = useState<AdminTransaction | null>(null);

  const [ledgerDate, setLedgerDate] = useState(todayIso());
  const [ledger, setLedger] = useState<DailyLedger | null>(null);

  const [withdrawalView, setWithdrawalView] = useState<"unresolved" | "completed">("unresolved");
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawal[]>([]);
  const [actingOn, setActingOn] = useState<string | null>(null);

  const [filters, setFilters] = useState<TransactionFilters>({ from: daysAgoIso(29), to: todayIso() });
  const [search, setSearch] = useState("");
  const [transactions, setTransactions] = useState<AdminTransaction[]>([]);
  const [totals, setTotals] = useState<AdminTransactionTotals | null>(null);
  const [txLoading, setTxLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLedger = useCallback(
    async (date: string) => {
      try {
        setLedger(await fetchDailyLedger(authFetch, date));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the ledger.");
      }
    },
    [authFetch]
  );

  const loadWithdrawals = useCallback(
    async (view: "unresolved" | "completed") => {
      try {
        setWithdrawals(await fetchWithdrawals(authFetch, view));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load withdrawals.");
      }
    },
    [authFetch]
  );

  const loadTransactions = useCallback(
    async (f: TransactionFilters) => {
      setTxLoading(true);
      try {
        const data = await fetchTransactions(authFetch, f);
        setTransactions(data.transactions);
        setTotals(data.totals);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the payment ledger.");
      } finally {
        setTxLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    (async () => {
      await Promise.all([loadLedger(ledgerDate), loadWithdrawals(withdrawalView), loadTransactions(filters)]);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading) loadLedger(ledgerDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ledgerDate]);

  useEffect(() => {
    if (!loading) loadWithdrawals(withdrawalView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withdrawalView]);

  useEffect(() => {
    if (!loading) loadTransactions(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  useEffect(() => {
    // Read-only total for the top card; a failure just leaves a dash.
    fetchPendingPayoutsOverview(authFetch)
      .then((o) => setPendingPayouts(o.hotels.reduce((sum, h) => sum + Number(h.pending_amount ?? 0), 0)))
      .catch(() => setPendingPayouts(null));
  }, [authFetch]);

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      // 500 is the most the endpoint returns in one request.
      downloadCsv((await fetchTransactions(authFetch, { ...filters, limit: 500 })).transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export the payment ledger.");
    } finally {
      setExporting(false);
    }
  };

  const act = async (w: AdminWithdrawal, status: "processing" | "completed" | "failed" | "rejected") => {
    let payoutReference: string | undefined;
    let note: string | undefined;
    if (status === "completed") {
      const ref = window.prompt(
        `Mark as COMPLETED — enter the M-Pesa/bank confirmation reference for the ${formatKsh(w.student_amount)} sent to ${w.payout_destination}:`
      );
      if (!ref || !ref.trim()) return;
      payoutReference = ref.trim();
    } else if (status === "rejected" || status === "failed") {
      const n = window.prompt(`Reason to record for marking this withdrawal ${status}:`);
      if (n === null) return;
      note = n.trim() || undefined;
    }
    setActingOn(w.id);
    setError(null);
    try {
      await updateWithdrawalStatus(authFetch, w.id, { status, payoutReference, note });
      await loadWithdrawals(withdrawalView);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this withdrawal.");
    } finally {
      setActingOn(null);
    }
  };

  const retryOrRefresh = async (w: AdminWithdrawal) => {
    setActingOn(w.id);
    setError(null);
    try {
      if (w.status === "failed") await retryStudentWithdrawal(authFetch, w.id);
      else if (w.status === "processing") await refreshStudentWithdrawal(authFetch, w.id);
      await loadWithdrawals(withdrawalView);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process this withdrawal.");
    } finally {
      setActingOn(null);
    }
  };

  if (loading) {
    return (
      <div className="ah ah-center">
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Payments</h1>
          <p>Manage payments, track transactions and handle withdrawals.</p>
        </div>
      </header>

      {error && <p className="ah-toast" data-tone="bad" role="alert">{error}</p>}

      <div className="an2-stats">
        <StatTile icon={<CreditCard />} label="Payments received" value={totals ? formatKsh(totals.success_amount) : "—"} sub="Successful, in the ledger filters below" />
        <StatTile icon={<Hourglass />} label="Pending payouts" value={pendingPayouts === null ? "—" : formatKsh(pendingPayouts)} sub="Awaiting transfer to hotels" />
        <StatTile icon={<ArrowLeftRight />} label="Total transactions" value={totals ? Number(totals.count).toLocaleString() : "—"} sub="In the ledger filters below" />
      </div>

      <section className="ah-panel">
        <div className="ah-panel-head">
          <div>
            <h2>Daily ledger</h2>
            <p>Pick any day</p>
          </div>
          <input className="ah-input" style={{ width: "auto" }} type="date" aria-label="Ledger date" value={ledgerDate} max={todayIso()} onChange={(e) => setLedgerDate(e.target.value)} />
        </div>
        {ledger && (
          <div className="an2-stats">
            <StatTile icon={<Wallet />} label="Plans collected" value={formatKsh(ledger.plansCollected.amount)} sub={records(ledger.plansCollected.count)} />
            <StatTile icon={<CheckCircle2 />} label="Meals redeemed" value={formatKsh(ledger.mealsRedeemed.amount)} sub={records(ledger.mealsRedeemed.count)} />
            <StatTile icon={<XCircle />} label="Failed payments" value={formatKsh(ledger.failedPayments.amount)} sub={records(ledger.failedPayments.count)} />
            <StatTile icon={<TrendingUp />} label="Payout fees earned" value={formatKsh(ledger.commissionEarned.amount)} sub={records(ledger.commissionEarned.count)} />
          </div>
        )}
      </section>

      <div className="ah-split ah-split-flip">
        <section className="ah-panel">
          <div className="ah-panel-head">
            <div>
              <h2><PiggyBank size={18} aria-hidden="true" /> Savings withdrawals</h2>
              <p>{withdrawalView === "unresolved" ? "Requests needing action" : "Completed payouts"}</p>
            </div>
            <div className="ah-segment">
              {(["unresolved", "completed"] as const).map((v) => (
                <button type="button" key={v} aria-pressed={withdrawalView === v} onClick={() => setWithdrawalView(v)}>
                  {v === "unresolved" ? "Open" : "Done"}
                </button>
              ))}
            </div>
          </div>

          {withdrawals.length === 0 && (
            <div className="ah-empty">{withdrawalView === "unresolved" ? "No open withdrawal requests." : "No completed withdrawals yet."}</div>
          )}

          <ul className="ah-list">
            {withdrawals.map((w) => (
              <li key={w.id} className="ah-row ah-row-top">
                <span className="ah-avatar" aria-hidden="true" style={{ background: badgeColorFor(w.id) }}>{(w.student_name || w.student_email || "?").charAt(0).toUpperCase()}</span>
                <div className="ah-grow">
                  <strong>{w.student_name || w.student_email}</strong>
                  <small>
                    {w.hotel_name || "No hotel"} · {timeAgo(w.created_at)} · to {w.payout_method} {w.payout_destination}
                  </small>
                  <small>
                    Savings {formatKsh(w.gross_savings)} − MEALVEST fee {Number(w.platform_fee_percent ?? 0)}% ({formatKsh(w.platform_fee_amount ?? 0)})
                    {w.payout_reference ? ` · ref ${w.payout_reference}` : ""}
                    {w.admin_note ? ` · ${w.admin_note}` : ""}
                    {w.failure_reason ? ` · ${w.failure_reason}` : ""}
                  </small>
                  {typeof w.submission_attempts === "number" && w.submission_attempts > 0 && (
                    <small>
                      {w.submission_attempts} payout {w.submission_attempts === 1 ? "attempt" : "attempts"}
                      {w.provider ? ` · ${w.provider}` : ""}
                      {w.provider_transaction_id ? ` · provider ref ${w.provider_transaction_id}` : ""}
                    </small>
                  )}
                  {(w.status === "pending" || w.status === "processing" || w.status === "failed") && (
                    <div className="ah-actions-row">
                      {w.status === "failed" && (
                        <button type="button" className="ah-btn ah-btn-primary" onClick={() => retryOrRefresh(w)} disabled={actingOn === w.id}>Retry payout</button>
                      )}
                      {w.status === "processing" && (
                        <button type="button" className="ah-btn" onClick={() => retryOrRefresh(w)} disabled={actingOn === w.id}>Refresh status</button>
                      )}
                      <button type="button" className="ah-btn ah-btn-warn" onClick={() => act(w, "rejected")} disabled={actingOn === w.id}>Restore &amp; decline</button>
                    </div>
                  )}
                </div>
                <div className="ah-amount">
                  <b>{formatKsh(w.student_amount)}</b>
                  <span className="ah-pill" data-tone={WITHDRAWAL_TONE[w.status]}>{w.status}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="ah-panel ah-promo">
          <span className="ah-tile" aria-hidden="true"><Wallet size={26} /></span>
          <h2>Handle payouts with ease</h2>
          <p className="ah-muted">See what each hotel is owed, send payouts and track their status.</p>
          <button type="button" className="ah-btn ah-btn-primary" onClick={() => navigate("/admin/payouts")}>
            Go to Payouts <ArrowRight size={15} aria-hidden="true" />
          </button>
        </section>
      </div>

      <section className="ah-panel">
        <div className="ah-panel-head">
          <div>
            <h2>Payment ledger</h2>
            <p>Every plan payment and boost attempt, with our reference and the provider's id</p>
          </div>
          <button type="button" className="ah-reset" onClick={exportCsv} disabled={exporting}>
            <Download size={15} aria-hidden="true" /> {exporting ? "Exporting…" : "Export"}
          </button>
        </div>

        <div className="ah-form">
          <label className="ah-field">
            From
            <input type="date" value={filters.from || ""} max={filters.to || todayIso()} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value || undefined }))} />
          </label>
          <label className="ah-field">
            To
            <input type="date" value={filters.to || ""} min={filters.from} max={todayIso()} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value || undefined }))} />
          </label>
          <label className="ah-field">
            Status
            <select value={filters.status || ""} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined }))}>
              <option value="">All</option>
              {["success", "pending", "processing", "failed", "cancelled", "expired", "refunded"].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="ah-field">
            Provider
            <select value={filters.provider || ""} onChange={(e) => setFilters((f) => ({ ...f, provider: e.target.value || undefined }))}>
              <option value="">All</option>
              <option value="cyzora">Cyzora</option>
              <option value="paystack">Paystack</option>
              <option value="daraja">Daraja</option>
            </select>
          </label>
          <label className="ah-field">
            Type
            <select value={filters.type || ""} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value || undefined }))}>
              <option value="">All</option>
              <option value="budget_topup">Plan payment</option>
              <option value="plan_boost">Meal Boost</option>
            </select>
          </label>
          <form
            className="ah-search ah-field-wide"
            onSubmit={(e) => {
              e.preventDefault();
              setFilters((f) => ({ ...f, search: search.trim() || undefined }));
            }}
          >
            <Search size={15} aria-hidden="true" />
            <input
              aria-label="Search payments"
              placeholder="Reference, provider id, student email, name or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>
        </div>

        {totals && (
          <div className="ah-totals">
            <span><strong>{totals.count}</strong> records</span>
            <span><strong>{formatKsh(totals.success_amount)}</strong> successful ({totals.success_count})</span>
            <span><strong>{formatKsh(totals.failed_amount)}</strong> failed ({totals.failed_count})</span>
            <span><strong>{totals.pending_count}</strong> pending</span>
          </div>
        )}

        {txLoading ? (
          <div className="ah-empty">
            <Spinner color={COLORS.primary} />
          </div>
        ) : transactions.length === 0 ? (
          <div className="ah-empty">No payments match these filters.</div>
        ) : (
          <div className="ah-scroll">
            <table className="ah-table">
              <thead>
                <tr>
                  {["Date & time", "Student", "Amount", "Status", "Provider", "Reference", ""].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="ah-nowrap">{when(t.created_at)}</td>
                    <td>
                      {t.student_name || "—"}
                      <small>{TX_TYPE_LABEL[t.type] || t.type}</small>
                    </td>
                    <td className="ah-nowrap"><b>{formatKsh(t.amount)}</b></td>
                    <td>
                      <span className="ah-pill" data-tone={TX_TONE[t.status]}>{t.status}</span>
                      {t.status === "failed" && t.result_description && <small>{t.result_description}</small>}
                    </td>
                    <td>{t.provider}</td>
                    <td className="ah-ref">{t.provider_reference || "—"}</td>
                    <td>
                      <button type="button" className="ah-ghost" onClick={() => setOpenTx(t)}>
                        <Eye size={14} aria-hidden="true" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {openTx && <TransactionDialog t={openTx} onClose={() => setOpenTx(null)} />}
    </div>
  );
}
