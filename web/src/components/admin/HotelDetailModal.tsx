import React, { useEffect, useState } from "react";
import { X, Trash2, AlertTriangle, ShieldCheck, Store } from "lucide-react";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { Spinner } from "../Spinner";
import { formatKsh, badgeColorFor } from "./adminFormat";
import { formatPayoutTime12 } from "../../utils/payoutMode";
import {
  fetchHotelDetail,
  deleteHotel,
  HotelDetail,
  fetchPaymentVerification,
  verifyHotelPaymentDetails,
  PaymentVerification,
  initializeDefaultMenuForHotel,
} from "../../services/adminApi";
import "../../styles/admin.css";

function fmtDate(v: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  pending_verification: "Pending review",
  suspended: "Suspended",
  expired: "Expired",
};

const VERIFICATION_LABEL: Record<string, string> = {
  pending: "Pending verification",
  verified: "Verified",
  rejected: "Rejected",
  requires_correction: "Needs correction",
};

function Group({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <section className="hm-group">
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

/** How far through the contract we are; null unless both dates are usable. */
function contractProgress(start: string | null, end: string | null) {
  const from = start ? new Date(start).getTime() : NaN;
  const to = end ? new Date(end).getTime() : NaN;
  if (!(to > from)) return null;
  const now = Date.now();
  return {
    percent: Math.min(100, Math.max(0, ((now - from) / (to - from)) * 100)),
    note: now < from ? "Not started yet" : now > to ? "Contract ended" : `${Math.ceil((to - now) / 86400000)} days left`,
  };
}

export function HotelDetailModal({
  hotelId,
  onClose,
  onRemoved,
}: {
  hotelId: string;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { authFetch } = useAuth();
  const [data, setData] = useState<HotelDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [verification, setVerification] = useState<PaymentVerification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [initializingMenu, setInitializingMenu] = useState(false);
  const [tab, setTab] = useState<"profile" | "payouts">("profile");
  const [failedImage, setFailedImage] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    fetchHotelDetail(authFetch, hotelId)
      .then((d) => active && setData(d))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load this hotel."));
    return () => {
      active = false;
    };
  }, [authFetch, hotelId]);

  useEffect(() => {
    let active = true;
    fetchPaymentVerification(authFetch, hotelId)
      .then((v) => active && setVerification(v))
      .catch(() => {
        /* the rest of the profile still works without this section */
      });
    return () => {
      active = false;
    };
  }, [authFetch, hotelId]);

  const handleVerify = async () => {
    setVerifying(true);
    setError(null);
    try {
      setVerification(await verifyHotelPaymentDetails(authFetch, hotelId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify the payout details.");
    } finally {
      setVerifying(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    setError(null);
    try {
      await deleteHotel(authFetch, hotelId);
      onRemoved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove this hotel.");
      setConfirming(false);
    } finally {
      setRemoving(false);
    }
  };

  const handleInitializeMenu = async () => {
    setInitializingMenu(true);
    setError(null);
    try {
      const result = await initializeDefaultMenuForHotel(authFetch, hotelId);
      if (result.initialized) {
        setData((prev) => prev ? { ...prev, counts: { ...prev.counts, menu_count: String(Number(prev.counts.menu_count) + result.cloned) } } : prev);
      }
      setError(result.initialized ? `Default menu initialized: ${result.cloned} item${result.cloned === 1 ? "" : "s"}.` : result.reason === "already_populated" ? "Skipped: this hotel already has menu items." : "Skipped: no default items available.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not initialize the default menu.");
    } finally {
      setInitializingMenu(false);
    }
  };

  const h = data?.hotel;
  const contract = h ? contractProgress(h.contract_start_date, h.contract_end_date) : null;
  const needsVerification = !!verification && verification.payment_verification_status !== "verified";
  const link = (scheme: "tel" | "mailto", v?: string | null) => (v ? <a href={`${scheme}:${v}`}>{v}</a> : "—");

  return (
    <div className="hm" onClick={onClose}>
      <div className="hm-panel" role="dialog" aria-modal="true" aria-labelledby="hm-title" onClick={(e) => e.stopPropagation()}>
        <header className="hm-hero">
          <div className="hm-photo">
            {h?.image_url && h.image_url !== failedImage ? (
              <img src={h.image_url} alt="" onError={() => setFailedImage(h.image_url)} />
            ) : (
              <Store size={32} aria-hidden="true" />
            )}
            {h && (
              <span className="hm-initial" style={{ backgroundColor: badgeColorFor(hotelId) }} aria-hidden="true">
                {h.name.trim().charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="hm-heading">
            {h && (
              <span className="ah-badge hm-status" data-status={h.status}>{STATUS_LABEL[h.status] || h.status}</span>
            )}
            <h2 id="hm-title">{h?.name || "Hotel"}</h2>
            <p>{h ? h.location || "No location set" : "Hotel profile"}</p>
          </div>
          <button type="button" className="hm-close" onClick={onClose} aria-label="Close" autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="hm-body">
          {/* Also carries the "menu initialized / skipped" confirmations. */}
          {error && <p className="hm-notice" role="status">{error}</p>}
          {!data && !error && (
            <div className="hm-loading">
              <Spinner color={COLORS.primary} />
            </div>
          )}

          {data && h && (
            <>
              <div className="hm-stats">
                <div><span>Meals redeemed</span><b>{data.stats.redeemed_orders}</b><small>of {data.stats.total_orders} orders</small></div>
                <div><span>Gross redeemed</span><b>{formatKsh(data.stats.gross_redeemed)}</b><small>all-time</small></div>
                <div><span>Staff</span><b>{data.counts.staff_count}</b><small>accounts</small></div>
                <div><span>Menu items</span><b>{data.counts.menu_count}</b><small>listed</small></div>
              </div>

              {Number(data.counts.menu_count) === 0 && (
                <div className="hm-callout">
                  <span>This hotel has no menu items yet.</span>
                  <button type="button" className="hm-btn hm-btn-primary" onClick={handleInitializeMenu} disabled={initializingMenu}>
                    {initializingMenu ? "Initializing…" : "Initialize default menu"}
                  </button>
                </div>
              )}

              <div className="hm-tabs" role="tablist" aria-label="Hotel sections">
                <button type="button" role="tab" aria-selected={tab === "profile"} onClick={() => setTab("profile")}>Profile</button>
                <button type="button" role="tab" aria-selected={tab === "payouts"} onClick={() => setTab("payouts")}>
                  Contract &amp; payouts
                  {needsVerification && <i className="hm-dot" title="Payout details not verified" />}
                </button>
              </div>

              {tab === "profile" ? (
                <div className="hm-groups" role="tabpanel">
                  <Group
                    title="Business"
                    rows={[
                      ["Type", <span className="hm-cap">{(h.business_type || "—").replace("_", " ")}</span>],
                      ["Address", h.address || "—"],
                      ["Phone", link("tel", h.contact_phone)],
                      ["Email", link("mailto", h.contact_email)],
                      ["Registered", fmtDate(h.created_at)],
                    ]}
                  />
                  <Group
                    title="Owner"
                    rows={[
                      ["Contact name", data.owner?.full_name || h.owner_contact_name || "—"],
                      ["Owner email", link("mailto", data.owner?.email)],
                      ["Owner phone", link("tel", data.owner?.phone_number)],
                      ["Login username", h.admin_username || "—"],
                    ]}
                  />
                </div>
              ) : (
                <div role="tabpanel" className="hm-stack">
                  {contract && (
                    <section className="hm-contract">
                      <div><b>Contract</b><span>{contract.note}</span></div>
                      <div className="hm-track"><span style={{ width: `${contract.percent}%` }} /></div>
                      <div><small>{fmtDate(h.contract_start_date)}</small><small>{fmtDate(h.contract_end_date)}</small></div>
                    </section>
                  )}
                  <div className="hm-groups">
                    <Group
                      title="Commercial"
                      rows={[
                        ["Settlement method", <span className="hm-cap">{(h.payment_method || "—").replace(/_/g, " ")}</span>],
                        ["Payout schedule", `Daily at ${formatPayoutTime12(h.payout_time)} (EAT)`],
                        ["MEALVEST payout fee", `${h.payout_fee_percent}% (fixed)`],
                        ["Loyalty incentive", `${h.loyalty_incentive_percent}%`],
                        ["Registration fee", formatKsh(h.registration_fee)],
                        ...(contract ? [] : [["Contract", `${fmtDate(h.contract_start_date)} → ${fmtDate(h.contract_end_date)}`] as [string, React.ReactNode]]),
                        ["Terms accepted", h.terms_accepted ? fmtDate(h.terms_accepted_at) : "No"],
                      ]}
                    />
                    {verification && (
                      <div className="hm-stack">
                        <Group
                          title="Payout verification"
                          rows={[
                            ["Status", VERIFICATION_LABEL[verification.payment_verification_status] || verification.payment_verification_status],
                            ...Object.entries(verification.payment_details || {})
                              .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
                              .map(([k, v]): [string, React.ReactNode] => [k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toLowerCase(), String(v)]),
                            ...(needsVerification ? [] : [["Verified on", fmtDate(verification.payment_verified_at)] as [string, React.ReactNode]]),
                          ]}
                        />
                        {needsVerification && (
                          <button type="button" className="hm-btn hm-btn-primary" onClick={handleVerify} disabled={verifying}>
                            <ShieldCheck size={16} aria-hidden="true" />
                            {verifying ? "Verifying…" : "Verify payout details"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <footer className="hm-danger">
                {!data.removable ? (
                  <p className="hm-locked">
                    <AlertTriangle size={16} aria-hidden="true" />
                    Has order/payout history — suspend it instead to keep records intact.
                  </p>
                ) : confirming ? (
                  <>
                    <p>
                      Permanently remove <strong>{h.name}</strong> and its owner/staff logins? This can't be undone.
                    </p>
                    <div className="hm-confirm">
                      <button type="button" className="hm-btn" onClick={() => setConfirming(false)} disabled={removing}>Cancel</button>
                      <button type="button" className="hm-btn hm-btn-danger" onClick={handleRemove} disabled={removing}>
                        {removing ? "Removing…" : "Yes, remove"}
                      </button>
                    </div>
                  </>
                ) : (
                  <button type="button" className="hm-btn hm-btn-remove" onClick={() => setConfirming(true)}>
                    <Trash2 size={16} aria-hidden="true" /> Remove hotel
                  </button>
                )}
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
