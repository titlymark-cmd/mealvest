import React, { useCallback, useEffect, useState } from "react";
import { formatPayoutTime12 } from "../../utils/payoutMode";
import { Wallet, Send, RefreshCw, Check, X, Hourglass, Landmark, Store, KeyRound } from "lucide-react";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import {
  fetchPendingPayoutsOverview,
  fetchPayoutHistory,
  triggerHotelPayout,
  retryFailedPayout,
  refreshPayoutStatus,
  approvePayout,
  cancelPayout,
  fetchCyzoraWalletBalances,
  AdminPayoutFinancialSummary,
  CyzoraWalletBalances,
  HotelPendingBalance,
  HotelPayout,
} from "../../services/hotelPayoutsApi";
import "../../styles/admin.css";

/** How often the screen re-reads payouts while any are still in flight (the final status arrives later, via the provider's webhook). */
export const PAYOUT_POLL_MS = 15000;

/** Statuses that are not final and will change without any admin action. */
const IN_FLIGHT = ["pending", "approved", "processing", "unknown"];

const STATUS_LABEL: Record<string, string> = {
  unknown: "needs reconciliation",
};

const BLOCKED_REASON: Record<string, string> = {
  payout_pending: "a payout is waiting to be sent",
  payout_review: "a payout is awaiting approval",
  payout_approved: "a payout is approved and about to send",
  payout_unknown: "a previous payout's outcome is unconfirmed",
  payout_processing: "a Cyzora payout is awaiting confirmation",
  failure_cooldown: "waiting after a recent failure",
  repeated_failures: "paused after repeated failures — retry manually",
  destination_unavailable: "Cyzora has paused this settlement destination — retry only after it is restored",
};

type Filter = "all" | "attention" | "inprogress" | "successful" | "failed";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "attention", label: "Needs attention" },
  { key: "inprogress", label: "In progress" },
  { key: "successful", label: "Successful" },
  { key: "failed", label: "Failed" },
];

function matchesFilter(p: HotelPayout, f: Filter): boolean {
  if (f === "all") return true;
  if (f === "attention") return Boolean(p.needs_attention) || p.status === "unknown" || p.status === "review";
  if (f === "inprogress") return IN_FLIGHT.includes(p.status);
  if (f === "successful") return p.status === "successful";
  return p.status === "failed";
}

const STATUS_TONE: Record<string, string> = {
  processing: "warn",
  successful: "good",
  failed: "bad",
  review: "warn",
  approved: "warn",
  unknown: "bad",
};

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString();
}

function formatKes(value: number): string {
  return value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * HOTEL PAYOUT COMPLETED is a separate event from PAYMENT RECEIVED.
 * Payouts are now created AUTOMATICALLY by the server once a hotel's
 * unpaid earnings reach the payout threshold, so this screen is for
 * MONITORING (status, failures, reconciliation) plus a manual "Pay out"
 * retry only for a confirmed failed payout. Payouts in flight are re-read on a timer because
 * their final status arrives later via the provider's webhook — without
 * that, a payout that succeeded would keep showing "processing" until
 * the page was reloaded.
 */
function Balance({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <article className="an2-stat">
      <span className="an2-orb">{icon}</span>
      <div className="an2-stat-body">
        <span className="an2-stat-label">{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

export default function AdminPayoutsScreen() {
  const { authFetch } = useAuth();
  const [pending, setPending] = useState<HotelPendingBalance[]>([]);
  const [thresholdKes, setThresholdKes] = useState<number | null>(null);
  const [autoEnabled, setAutoEnabled] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [days, setDays] = useState("");
  const [history, setHistory] = useState<HotelPayout[]>([]);
  const [financialSummary, setFinancialSummary] = useState<AdminPayoutFinancialSummary | null>(null);
  const [cyzoraWallets, setCyzoraWallets] = useState<CyzoraWalletBalances | null>(null);
  const [loadingCyzoraWallets, setLoadingCyzoraWallets] = useState(false);
  const [cyzoraWalletError, setCyzoraWalletError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `silent` = background refresh: never flips the loading spinner or
  // replaces the screen's error with a transient network blip.
  const load = useCallback(
    async (silent = false) => {
      try {
        const [overview, payoutData] = await Promise.all([fetchPendingPayoutsOverview(authFetch), fetchPayoutHistory(authFetch)]);
        setPending(overview.hotels);
        setThresholdKes(overview.thresholdKes);
        setAutoEnabled(overview.autoPayoutsEnabled);
        setHistory(payoutData.payouts);
        setFinancialSummary(payoutData.financialSummary);
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : "Could not load payouts.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    load();
  }, [load]);

  const hasInFlight = history.some((p) => IN_FLIGHT.includes(p.status));
  useEffect(() => {
    if (!hasInFlight) return;
    const tick = () => {
      if (document.visibilityState === "visible") load(true);
    };
    const id = window.setInterval(tick, PAYOUT_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [hasInFlight, load]);

  const confirmAction = (question: string): boolean => {
    if (typeof window === "undefined" || typeof window.confirm !== "function") return true;
    try {
      return window.confirm(question);
    } catch {
      return true;
    }
  };

  const handleRefresh = async (payoutId: string) => {
    setActingOn(payoutId);
    try {
      await refreshPayoutStatus(authFetch, payoutId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh this payout.");
    } finally {
      setActingOn(null);
    }
  };

  const handleRefreshCyzoraWallets = async () => {
    setLoadingCyzoraWallets(true);
    setCyzoraWalletError(null);
    try {
      setCyzoraWallets(await fetchCyzoraWalletBalances(authFetch));
    } catch (err) {
      setCyzoraWalletError(err instanceof Error ? err.message : "Could not read Cyzora wallet balances.");
    } finally {
      setLoadingCyzoraWallets(false);
    }
  };

  const handleDecision = async (payoutId: string, decision: "approve" | "cancel") => {
    const p = history.find((x) => x.id === payoutId);
    const question =
      decision === "approve"
        ? `Approve and send KSh ${Number(p?.amount ?? 0).toLocaleString()} to ${p?.hotel_name ?? "this hotel"}?`
        : "Cancel this payout? Its orders go back to the unpaid balance.";
    if (!confirmAction(question)) return;
    setError(null);
    setActingOn(payoutId);
    try {
      await (decision === "approve" ? approvePayout(authFetch, payoutId) : cancelPayout(authFetch, payoutId));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this payout.");
    } finally {
      setActingOn(null);
    }
  };

  const handleRetry = async (payoutId: string) => {
    const p = history.find((x) => x.id === payoutId);
    if (!confirmAction(`Retry the confirmed failed payout for ${p?.hotel_name ?? "this hotel"}?`)) return;
    setError(null);
    setActingOn(payoutId);
    try {
      await retryFailedPayout(authFetch, payoutId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retry this failed payout.");
    } finally {
      setActingOn(null);
    }
  };

  const handleManualPayout = async (hotelId: string) => {
    const hotel = pending.find((h) => h.hotel_id === hotelId);
    if (!hotel) return;
    if (!confirmAction(`Pay out KSh ${Number(hotel.pending_amount ?? 0).toLocaleString()} for ${hotel.hotel_name}?`)) return;
    setError(null);
    setActingOn(hotelId);
    try {
      await triggerHotelPayout(authFetch, hotelId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start this payout.");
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

  const since = days ? Date.now() - Number(days) * 86400000 : 0;
  const shownHistory = history.filter((p) => matchesFilter(p, filter) && (!since || new Date(p.created_at).getTime() >= since));
  const net = Number(financialSummary?.mealvest_net_confirmed ?? 0);

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Hotel Payouts</h1>
          <p>
            {autoEnabled === false
              ? "The daily payout scheduler is currently disabled in this environment."
              : thresholdKes !== null
              ? `Eligible balances are processed at each hotel's daily payout time once they reach KSh ${thresholdKes.toLocaleString()}. Monitor status here; failed payouts can be retried after review.`
              : "Review what each hotel is owed and monitor payout status."}
          </p>
        </div>
      </header>

      {error && <p className="ah-toast" data-tone="bad" role="alert">{error}</p>}

      <section className="ah-panel">
        <div className="ah-panel-head">
          <div>
            <h2>Cyzora wallet balances</h2>
            <p>Read directly from Cyzora using the server-configured API key. This does not initiate a payout.</p>
          </div>
          <button type="button" className="ah-btn" onClick={handleRefreshCyzoraWallets} disabled={loadingCyzoraWallets}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>{loadingCyzoraWallets ? "Checking..." : "Refresh balance"}</span>
          </button>
        </div>
        {cyzoraWalletError && <p role="alert" className="ah-toast" data-tone="bad">{cyzoraWalletError}</p>}
        {cyzoraWallets ? (
          <>
            <div className="an2-stats">
              <Balance icon={<Wallet />} label="Collections" value={<>KES {formatKes(cyzoraWallets.collectionsKes)}</>} />
              <Balance icon={<Hourglass />} label="Collections pending" value={<>KES {formatKes(cyzoraWallets.collectionsPendingKes)}</>} />
              <Balance icon={<Landmark />} label="Payouts" value={<>KES {formatKes(cyzoraWallets.payoutsKes)}</>} />
              <Balance icon={<KeyRound />} label="API payout wallet" value={cyzoraWallets.apiPayoutWallet} />
            </div>
            <p className="ah-muted">Checked {new Date(cyzoraWallets.checked_at).toLocaleString()}</p>
          </>
        ) : !cyzoraWalletError ? (
          <div className="ah-empty">Refresh to read the current Cyzora wallet balances.</div>
        ) : null}
      </section>

      {financialSummary && (
        <section className="ah-panel">
          <h2>Successful payout totals</h2>
          <div className="ah-figures">
            <div>
              <span>Total hotel payouts</span>
              <strong>KES {formatKes(Number(financialSummary.total_hotel_payouts))}</strong>
            </div>
            <div>
              <span>Total Mealvest commission</span>
              <strong>KES {formatKes(Number(financialSummary.total_mealvest_commission))}</strong>
            </div>
            <div>
              <span>Confirmed Cyzora fees</span>
              <strong>KES {formatKes(Number(financialSummary.total_confirmed_cyzora_fees))}</strong>
            </div>
            <div>
              <span>Mealvest net (confirmed fees)</span>
              <strong style={net < 0 ? { color: "#b3261e" } : undefined}>
                {net < 0 ? "-KES " : "KES "}
                {formatKes(Math.abs(net))}
              </strong>
            </div>
          </div>
          {financialSummary.unknown_provider_fee_payout_count > 0 && (
            <p className="ah-muted">
              Actual provider fees are unknown for {financialSummary.unknown_provider_fee_payout_count} successful payout
              {financialSummary.unknown_provider_fee_payout_count === 1 ? "" : "s"}; the net total is incomplete. Fee previews are not counted as actual fees.
            </p>
          )}
        </section>
      )}

      <section className="ah-panel">
        <div className="ah-panel-head">
          <div>
            <h2>Pending payouts</h2>
            <p>What each hotel is owed and not yet paid.</p>
          </div>
        </div>
        {pending.length === 0 && <div className="ah-empty">No hotel currently has an unpaid balance.</div>}
        <ul className="ah-list">
        {pending.map((h) => {
          // Server decides per the ACTIVE provider (Paystack vs Cyzora
          // automate different settlement methods); the hardcoded list
          // is only a fallback for an older server response.
          const supported =
            typeof h.payout_supported === "boolean"
              ? h.payout_supported
              : Boolean(h.payment_method && ["mpesa_till", "send_money", "pochi_la_biashara"].includes(h.payment_method));
          const gross = Number(h.pending_gross_amount ?? 0);
          const fee = Number(h.pending_payout_fee_amount ?? 0);
          const pendingAmount = Number(h.pending_amount ?? 0);
          const payoutTimeText = h.payout_time ? `Daily payout at ${formatPayoutTime12(h.payout_time)} EAT` : "Daily payout is scheduled";
          const isDailyMode = h.payout_mode === "daily" || h.payout_mode == null;
          const blocked = h.below_threshold || !supported || h.auto_payout_blocked_reason === "destination_unavailable" || actingOn === h.hotel_id;
          return (
            <li key={h.hotel_id} className="ah-row">
              <span className="ah-tile" aria-hidden="true"><Store size={22} /></span>
              <span className="ah-grow">
                <strong>{h.hotel_name}</strong>
                <small>
                  {h.pending_order_count} redeemed order{h.pending_order_count === "1" ? "" : "s"} awaiting payout
                  {` — ${payoutTimeText}`}
                  {isDailyMode && h.below_threshold && thresholdKes !== null && ` — below KSh ${thresholdKes.toLocaleString()}, carries forward`}
                  {!h.below_threshold && h.auto_payout_blocked_reason && ` — automatic payout paused: ${BLOCKED_REASON[h.auto_payout_blocked_reason] ?? h.auto_payout_blocked_reason}`}
                  {!supported && " — settlement method is not enabled for automatic daily payout; update it with support"}
                  {Number.isFinite(gross) && Number.isFinite(fee) && gross > 0 && fee >= 0 ? ` · Gross KSh ${gross.toLocaleString()} · Fee KSh ${fee.toLocaleString()}` : ""}
                  {Number(h.pending_fractional_carry_amount ?? 0) > 0 ? ` · Fractional carry KSh ${Number(h.pending_fractional_carry_amount).toFixed(2)}` : ""}
                </small>
              </span>
              <b className="ah-nowrap">KSh {pendingAmount.toLocaleString()}</b>
              <button type="button" className="ah-btn ah-btn-primary" onClick={() => handleManualPayout(h.hotel_id)} disabled={blocked} aria-label="Pay out">
                <Wallet size={15} aria-hidden="true" />
                <span>Pay out</span>
              </button>
            </li>
          );
        })}
        </ul>
      </section>

      <section className="ah-panel">
        <div className="ah-panel-head">
          <div>
            <h2>Payout history</h2>
            <p>Recent payouts and their status.</p>
          </div>
          <select className="ah-input" style={{ width: "auto" }} aria-label="Payout date range" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>
        <div className="ah-segment ah-segment-wrap">
          {FILTERS.map((f) => (
            <button type="button" key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}>
              {f.label}
            </button>
          ))}
        </div>
        {history.length === 0 && <div className="ah-empty">No payouts sent yet.</div>}
        {history.length > 0 && shownHistory.length === 0 && <div className="ah-empty">No payouts match this filter.</div>}
        <ul className="ah-list">
        {shownHistory.map((p) => {
          const providerFeeConfirmed = p.provider_fee_status === "confirmed" && p.provider_fee_amount != null;
          const mealvestNet = p.mealvest_net_amount == null ? null : Number(p.mealvest_net_amount);
          const providerFeeLabel = p.provider === "cyzora" ? "Cyzora fee" : "Provider fee";
          return (
          <li key={p.id} className="ah-row ah-row-top">
            <span className="ah-tile" aria-hidden="true"><Store size={22} /></span>
            <div className="ah-grow">
              <strong>{p.hotel_name}</strong>
              <small>
                {p.transfer_reference} · started {timeAgo(p.created_at)}
                {(p.status === "successful" || p.status === "failed" || p.status === "cancelled") && ` · ${p.status} ${timeAgo(p.updated_at)}`}
                {p.transfer_code && ` · provider ref ${p.transfer_code}`}
                {p.automated ? " · automatic daily payout" : " · admin initiated"}
                {p.needs_attention && p.status === "processing" && " — still processing; check the provider dashboard / webhook delivery"}
                {p.review_reason && p.status === "review" && ` — needs approval: ${p.review_reason}`}
                {p.failure_reason && ` — ${p.failure_reason}`}
              </small>
              <details className="ah-details">
                <summary>View breakdown</summary>
              <div className="ah-breakdown">
                <span>Hotel payout: KES {formatKes(Number(p.amount))}</span>
                {Number(p.fractional_carry_in ?? 0) > 0 && <span>Fractional carry in: KES {formatKes(Number(p.fractional_carry_in))}</span>}
                {Number(p.fractional_carry_out ?? 0) > 0 && <span>Fractional carry out: KES {formatKes(Number(p.fractional_carry_out))}</span>}
                <span>Mealvest commission: KES {formatKes(Number(p.payout_fee_amount ?? 0))}</span>
                <span>
                  {providerFeeLabel}:{" "}
                  {providerFeeConfirmed ? `KES ${formatKes(Number(p.provider_fee_amount))} (actual)` : "Unknown (not confirmed)"}
                </span>
                <span style={mealvestNet != null && mealvestNet < 0 ? { color: "#ff9b8a" } : undefined}>
                  Mealvest net:{" "}
                  {mealvestNet == null
                    ? "Unknown"
                    : `${mealvestNet < 0 ? "-KES " : "KES "}${formatKes(Math.abs(mealvestNet))}`}
                </span>
                {providerFeeConfirmed && Number(p.provider_fee_shortfall_amount ?? 0) > 0 && (
                  <span>
                    Provider-fee shortfall: KES {formatKes(Number(p.provider_fee_shortfall_amount))}
                  </span>
                )}
              </div>
              </details>
            </div>
            <div className="ah-amount">
              <b>KSh {Number(p.amount).toLocaleString()}</b>
              <span className="ah-pill" data-tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status] ?? p.status}</span>
              <div className="ah-actions-row">
                {p.status === "review" && (
                  <>
                    <button type="button" className="ah-iconbtn" onClick={() => handleDecision(p.id, "approve")} disabled={actingOn === p.id} aria-label="Approve and send" title="Approve and send">
                      <Check size={16} />
                    </button>
                    <button type="button" className="ah-iconbtn ah-red" onClick={() => handleDecision(p.id, "cancel")} disabled={actingOn === p.id} aria-label="Cancel payout" title="Cancel payout">
                      <X size={16} />
                    </button>
                  </>
                )}
                {(p.status === "processing" || p.status === "unknown") && (
                  <button type="button" className="ah-iconbtn" onClick={() => handleRefresh(p.id)} disabled={actingOn === p.id} aria-label="Refresh status" title="Refresh status">
                    <RefreshCw size={16} />
                  </button>
                )}
                {p.status === "failed" && (
                  <button type="button" className="ah-iconbtn" onClick={() => handleRetry(p.id)} disabled={actingOn === p.id} aria-label="Retry failed payout" title="Retry payout">
                    <Send size={16} />
                  </button>
                )}
              </div>
            </div>
          </li>
          );
        })}
        </ul>
      </section>
    </div>
  );
}
