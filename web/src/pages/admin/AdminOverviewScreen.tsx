import { cols, dot, panel, pill, well, skin } from "../../components/admin/adminSkin";
import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Users, ShoppingBag, Wallet, AlertTriangle, TrendingUp, Zap, CreditCard, UtensilsCrossed, ChevronRight, LogOut, Phone, Megaphone, Trash2 } from "lucide-react";
import { Card } from "../../components/Card";
import { Spinner } from "../../components/Spinner";
import { COLORS, FONTS, RADIUS, GRADIENT } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { timeAgo, formatKsh } from "../../components/admin/adminFormat";
import {
  fetchAdminOverview,
  fetchDailyLedger,
  fetchAdminAlerts,
  fetchTopHotels,
  fetchRevenueAnalytics,
  approveHotel,
  AdminOverview,
  DailyLedger,
  AdminAlerts,
  TopHotel,
  RevenueAnalytics,
} from "../../services/adminApi";
import { fetchCustomerCarePhone, updateCustomerCarePhone } from "../../services/settingsApi";
import {
  fetchAllAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  AdminAnnouncement,
} from "../../services/announcementsApi";
import "../../styles/admin.css";

function Stat({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub: string; tone: "cream" | "fire" }) {
  return (
    <article className="nm ov2-stat">
      <span className={`ov2-orb ${tone}`}>{icon}</span>
      <div><span>{label}</span><strong>{value}</strong><small>{sub}</small></div>
    </article>
  );
}

function AreaChart({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 600},${190 - (v / max) * 170}`).join(" ");
  return (
    <div className="nm-in ov2-chart">
      <span>{formatKsh(max === 1 ? 0 : max)} peak day</span>
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" role="img" aria-label="Daily gross revenue">
        <defs><linearGradient id="ov2fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FF8A3D" stopOpacity=".65" /><stop offset="1" stopColor="#E5482E" stopOpacity="0" /></linearGradient></defs>
        {[20, 62, 105, 147, 190].map((y) => <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="rgba(255,225,199,.1)" />)}
        <polygon points={`0,190 ${pts} 600,190`} fill="url(#ov2fill)" />
        <polyline points={pts} fill="none" stroke="#FF8A3D" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

export default function AdminOverviewScreen() {
  const { authFetch, logout } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [ledger, setLedger] = useState<DailyLedger | null>(null);
  const [alerts, setAlerts] = useState<AdminAlerts | null>(null);
  const [topHotels, setTopHotels] = useState<TopHotel[]>([]);
  const [revenueTrend, setRevenueTrend] = useState<RevenueAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<string | null>(null);

  const [carePhone, setCarePhone] = useState<string | null>(null);
  const [careDraft, setCareDraft] = useState("");
  const [careEditing, setCareEditing] = useState(false);
  const [careSaving, setCareSaving] = useState(false);
  const [careError, setCareError] = useState<string | null>(null);

  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [newAnnouncement, setNewAnnouncement] = useState("");
  const [postingAnnouncement, setPostingAnnouncement] = useState(false);
  const [announcementError, setAnnouncementError] = useState<string | null>(null);
  const [announcementBusyId, setAnnouncementBusyId] = useState<string | null>(null);

  const [days, setDays] = useState(30);

  const load = useCallback(async () => {
    try {
      const [ov, led, al, top, trend, care, ann] = await Promise.all([
        fetchAdminOverview(authFetch),
        fetchDailyLedger(authFetch),
        fetchAdminAlerts(authFetch),
        fetchTopHotels(authFetch, "today"),
        fetchRevenueAnalytics(authFetch, { days: 30 }),
        fetchCustomerCarePhone(),
        fetchAllAnnouncements(authFetch),
      ]);
      setOverview(ov);
      setLedger(led);
      setAlerts(al);
      setTopHotels(top);
      setRevenueTrend(trend);
      setCarePhone(care);
      setCareDraft(care || "");
      setAnnouncements(ann);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the admin overview.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  const postAnnouncement = async () => {
    const message = newAnnouncement.trim();
    if (!message) return;
    setPostingAnnouncement(true);
    setAnnouncementError(null);
    try {
      const created = await createAnnouncement(authFetch, message);
      setAnnouncements((prev) => [created, ...prev]);
      setNewAnnouncement("");
    } catch (err) {
      setAnnouncementError(err instanceof Error ? err.message : "Could not post the announcement.");
    } finally {
      setPostingAnnouncement(false);
    }
  };

  const toggleAnnouncementActive = async (a: AdminAnnouncement) => {
    setAnnouncementBusyId(a.id);
    try {
      const updated = await updateAnnouncement(authFetch, a.id, { isActive: !a.is_active });
      setAnnouncements((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      setAnnouncementError(err instanceof Error ? err.message : "Could not update the announcement.");
    } finally {
      setAnnouncementBusyId(null);
    }
  };

  const removeAnnouncement = async (id: string) => {
    if (!window.confirm("Delete this announcement? This can't be undone.")) return;
    setAnnouncementBusyId(id);
    try {
      await deleteAnnouncement(authFetch, id);
      setAnnouncements((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setAnnouncementError(err instanceof Error ? err.message : "Could not delete the announcement.");
    } finally {
      setAnnouncementBusyId(null);
    }
  };

  const saveCustomerCare = async () => {
    setCareSaving(true);
    setCareError(null);
    try {
      const phone = await updateCustomerCarePhone(authFetch, careDraft.trim());
      setCarePhone(phone);
      setCareDraft(phone);
      setCareEditing(false);
    } catch (err) {
      setCareError(err instanceof Error ? err.message : "Could not update the customer care number.");
    } finally {
      setCareSaving(false);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async (hotelId: string) => {
    setActingOn(hotelId);
    try {
      await approveHotel(authFetch, hotelId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve this hotel.");
    } finally {
      setActingOn(null);
    }
  };

  // Combine both alert kinds into one recency-sorted list and cap the
  // card at 4 rows — the full count still shows in the subtitle above
  // and via "View all orders" below, this just keeps the card compact.
  const visibleAlerts = useMemo(() => {
    if (!alerts) return [];
    const hotels = alerts.pendingHotels.map((h) => ({ kind: "hotel" as const, hotel: h, at: h.created_at }));
    const payments = alerts.failedPayments.map((p) => ({ kind: "payment" as const, payment: p, at: p.created_at }));
    return [...hotels, ...payments].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 4);
  }, [alerts]);

  // Both blocks are derived from the same 30-day fetch — "this week" is
  // just the trailing 7 days of the same series, not a second request.
  const weekTrend = useMemo(() => {
    if (!revenueTrend) return null;
    const last7 = revenueTrend.daily.slice(-7);
    return {
      revenue: last7.reduce((sum, d) => sum + Number(d.gross), 0),
      commission: last7.reduce((sum, d) => sum + Number(d.commission), 0),
      values: last7.map((d) => Number(d.gross)),
    };
  }, [revenueTrend]);

  const monthTrend = useMemo(() => {
    if (!revenueTrend) return null;
    return {
      revenue: revenueTrend.daily.reduce((sum, d) => sum + Number(d.gross), 0),
      commission: revenueTrend.daily.reduce((sum, d) => sum + Number(d.commission), 0),
      values: revenueTrend.daily.map((d) => Number(d.gross)),
    };
  }, [revenueTrend]);

  if (loading) {
    return (
      <div style={styles.center}>
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  const needsAttentionCount = alerts?.totalCount ?? 0;
  const maxRevenue = Math.max(1, ...topHotels.map((h) => Number(h.revenue)));

  const trend = days === 7 ? weekTrend : monthTrend;
  const actions = [
    { label: "Students", to: "/admin/students", Icon: Users },
    { label: "Hotels", to: "/admin/hotels", Icon: Building2 },
    { label: "Manage Menu", to: "/admin/default-menu", Icon: UtensilsCrossed },
    { label: "View Payments", to: "/admin/payments", Icon: CreditCard },
  ];

  return (
    <div className="admin-overview ov2">
      {error && <p role="alert">{error}</p>}
      <header className="ov2-hello">
        <div><h1>Welcome back, Admin</h1><p>Here’s what’s happening with Mealvest today.</p></div>
        <button type="button" className="nm ov2-pill" onClick={() => logout()}><LogOut size={16} /> Log out</button>
      </header>

      <div className="ov2-stats">
        {overview && <Stat tone="cream" icon={<Users />} label="Total Students" value={String(overview.students)} sub="Registered" />}
        {overview && <Stat tone="fire" icon={<Building2 />} label="Total Hotels" value={String(overview.hotels.total)} sub={`${needsAttentionCount} waiting on you`} />}
        {ledger && <Stat tone="cream" icon={<ShoppingBag />} label="Meals redeemed" value={String(ledger.mealsRedeemed.count)} sub="Today" />}
        {ledger && <Stat tone="fire" icon={<Wallet />} label="Revenue today" value={formatKsh(ledger.mealsRedeemed.amount)} sub={`${formatKsh(ledger.commissionEarned.amount)} payout fee`} />}
      </div>

      <div className="ov2-row">
        <section className="nm">
          <div className="ov2-head">
            <h2><TrendingUp size={22} /> Overview Analytics</h2>
            <select className="nm ov2-pill" aria-label="Chart range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </div>
          {trend && <p><b>{formatKsh(trend.revenue)}</b> gross meal revenue · {formatKsh(trend.commission)} payout fee</p>}
          {trend && <AreaChart values={trend.values} />}
          {ledger && <p>Plans collected today: <b>{formatKsh(ledger.plansCollected.amount)}</b> ({ledger.plansCollected.count} payments)</p>}
        </section>

        <nav className="nm" aria-label="Quick actions">
          <div className="ov2-head"><h2><Zap size={22} /> Quick Actions</h2></div>
          <div className="ov2-actions">
            {actions.map(({ label, to, Icon }) => (
              <button key={to} type="button" className="nm" onClick={() => navigate(to)}>
                <Icon size={28} /><span>{label}</span><i aria-hidden="true">→</i>
              </button>
            ))}
          </div>
        </nav>
      </div>

      <div className="ov2-row">
        <section className="nm">
          <div className="ov2-head">
            <h2><AlertTriangle size={22} /> Needs attention</h2>
            <button type="button" className="nm ov2-pill" onClick={() => navigate("/admin/orders")}>View all orders <ChevronRight size={14} /></button>
          </div>
          {needsAttentionCount === 0 && <p>Nothing needs attention right now.</p>}
          {visibleAlerts.map((item) => {
            const hotel = item.kind === "hotel" ? item.hotel : null;
            const pay = item.kind === "payment" ? item.payment : null;
            return (
              <div className="ov2-item" key={hotel ? `h-${hotel.id}` : `p-${pay!.id}`}>
                <span className={`ov2-orb small ${hotel ? "cream" : "fire"}`}>{hotel ? <Building2 size={18} /> : <CreditCard size={18} />}</span>
                <div>
                  <b>{hotel ? hotel.name : `Failed payment · ${pay!.student_name || pay!.student_email}`}</b>
                  <small>{hotel ? `${hotel.location || "No location set"} · Requested ${timeAgo(hotel.created_at)}` : `${formatKsh(pay!.amount)} · ${pay!.hotel_name || "No hotel"} · ${timeAgo(pay!.created_at)}`}</small>
                </div>
                {hotel ? (
                  <button type="button" className="ov2-pill ov2-go" disabled={actingOn === hotel.id} onClick={() => handleApprove(hotel.id)}>Approve</button>
                ) : (
                  <button type="button" className="nm ov2-pill" onClick={() => navigate("/admin/payments")}>Follow up</button>
                )}
              </div>
            );
          })}
        </section>

        <section className="nm">
          <div className="ov2-head"><h2><ShoppingBag size={22} /> Busiest partners today</h2></div>
          {topHotels.length === 0 && <p>No meals have been redeemed yet today.</p>}
          {topHotels.map((h, i) => (
            <div className="ov2-item" key={h.id}>
              <span className="ov2-orb small cream">{i + 1}</span>
              <div><b>{h.name}</b><meter min={0} max={maxRevenue} value={Number(h.revenue)} /></div>
              <b>{formatKsh(h.revenue)}</b>
            </div>
          ))}
        </section>
      </div>

      <div className="admin-v2-grid" style={styles.twoCol}>
        <Card className="admin-v2-panel" style={styles.panelCard}>
          <div style={styles.panelHeaderRow}>
            <Phone size={16} color={COLORS.primary} />
            <div>
              <span style={styles.panelTitle}>Customer Care</span>
              <span style={styles.panelSubtitle}>The support number students see across the app</span>
            </div>
          </div>

          {careEditing ? (
            <>
              <input
                style={styles.careInput}
                value={careDraft}
                onChange={(e) => setCareDraft(e.target.value.replace(/[^\d]/g, ""))}
                inputMode="numeric"
                maxLength={10}
                placeholder="0798180082"
                autoFocus
              />
              {careError && <p style={styles.careError}>{careError}</p>}
              <div style={styles.careBtnRow}>
                <button
                  onClick={() => {
                    setCareEditing(false);
                    setCareDraft(carePhone || "");
                    setCareError(null);
                  }}
                  style={styles.careCancelBtn}
                >
                  <span style={styles.careCancelText}>Cancel</span>
                </button>
                <button onClick={saveCustomerCare} disabled={careSaving} style={styles.careSaveBtn}>
                  <span style={styles.careSaveText}>{careSaving ? "Saving…" : "Save"}</span>
                </button>
              </div>
            </>
          ) : (
            <div style={styles.careDisplayRow}>
              <span style={styles.careDisplayValue}>{carePhone || "Not set"}</span>
              <button onClick={() => setCareEditing(true)} style={styles.careEditBtn}>
                <span style={styles.careEditText}>Change</span>
              </button>
            </div>
          )}
        </Card>

        <Card className="admin-v2-panel" style={styles.panelCard}>
          <div style={styles.panelHeaderRow}>
            <Megaphone size={16} color={COLORS.primary} />
            <div>
              <span style={styles.panelTitle}>Announcements</span>
              <span style={styles.panelSubtitle}>Pops up on every signed-in student and hotel screen</span>
            </div>
          </div>

          <textarea
            style={styles.announcementInput}
            value={newAnnouncement}
            onChange={(e) => setNewAnnouncement(e.target.value)}
            placeholder="Type an announcement to broadcast to everyone…"
            rows={3}
          />
          {announcementError && <p style={styles.careError}>{announcementError}</p>}
          <button
            onClick={postAnnouncement}
            disabled={postingAnnouncement || !newAnnouncement.trim()}
            style={{
              ...styles.careSaveBtn,
              flex: undefined,
              marginTop: 10,
              opacity: postingAnnouncement || !newAnnouncement.trim() ? 0.6 : 1,
            }}
          >
            <span style={styles.careSaveText}>{postingAnnouncement ? "Posting…" : "Post announcement"}</span>
          </button>

          {announcements.length > 0 && (
            <div style={styles.announcementList}>
              {announcements.map((a) => (
                <div key={a.id} style={styles.announcementRow}>
                  <div style={{ flex: 1 }}>
                    <span style={styles.announcementMessage}>{a.message}</span>
                    <span style={styles.attentionMeta}>
                      {a.is_active ? "Active" : "Inactive"} · {timeAgo(a.created_at)}
                    </span>
                  </div>
                  <div style={styles.announcementActions}>
                    <button
                      onClick={() => toggleAnnouncementActive(a)}
                      disabled={announcementBusyId === a.id}
                      style={styles.announcementToggleBtn}
                    >
                      <span style={styles.announcementToggleText}>{a.is_active ? "Deactivate" : "Activate"}</span>
                    </button>
                    <button
                      onClick={() => removeAnnouncement(a.id)}
                      disabled={announcementBusyId === a.id}
                      style={styles.announcementDeleteBtn}
                      aria-label="Delete announcement"
                    >
                      <Trash2 size={14} color={COLORS.danger} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { flex: 1, minHeight: "100vh", backgroundColor: COLORS.bg, padding: 24, display: "flex", flexDirection: "column" },
  errorText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.danger, marginBottom: 12 },
  center: { flex: 1, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: COLORS.bg },
  banner: {
    position: "relative",
    borderRadius: RADIUS.lg,
    overflow: "hidden",
    padding: 28,
    marginBottom: 20,
    display: "flex",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    background: `linear-gradient(135deg, ${GRADIENT[0]}, ${GRADIENT[1]})`,
    minHeight: 150,
  },
  bannerTint: {
    position: "absolute",
    inset: 0,
    background: "radial-gradient(circle at 85% 30%, rgba(255,255,255,0.18), transparent 55%)",
  },
  bannerContent: { position: "relative", display: "flex", flexDirection: "column", gap: 8 },
  bannerEyebrow: { fontFamily: FONTS.bodySemibold, fontWeight: 700, fontSize: 11, color: "rgba(255,255,255,0.85)", letterSpacing: 1 },
  bannerTitle: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 28, color: "#fff", margin: 0 },
  chipRow: { display: "flex", flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" },
  chip: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#fff",
    borderRadius: RADIUS.pill,
    padding: "6px 12px",
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    fontSize: 12,
    color: COLORS.text,
  },
  bannerRightGroup: { position: "relative", display: "flex", flexDirection: "row", alignItems: "center", gap: 12 },
  collectedPill: {
    backgroundColor: "rgba(0,0,0,0.25)",
    borderRadius: RADIUS.md,
    padding: "14px 20px",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
  },
  bannerLogoutBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(0,0,0,0.25)",
    border: "1px solid rgba(255,255,255,0.35)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  collectedLabel: { fontFamily: FONTS.body, fontSize: 11, color: "rgba(255,255,255,0.8)" },
  collectedValue: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 20, color: "#fff", marginTop: 2 },
  statsGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14, marginBottom: 20 },
  statCard: { display: "flex", flexDirection: "column", padding: 16 },
  statIcon: { marginBottom: 8 },
  statLabel: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.textMuted },
  statValue: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 20, color: COLORS.text, marginTop: 2 },
  statSub: { fontFamily: FONTS.body, fontSize: 11, color: COLORS.textFaint, marginTop: 4 },
  trendCard: { display: "flex", flexDirection: "column", padding: 18, marginBottom: 16 },
  trendRow: { display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 24 },
  trendDivider: { width: 1, backgroundColor: COLORS.borderSoft, alignSelf: "stretch" },
  trendBlock: { display: "flex", flexDirection: "column", flex: 1, minWidth: 180 },
  trendBlockLabel: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: COLORS.textMuted },
  trendBlockValue: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 22, color: COLORS.text, marginTop: 4 },
  trendBlockSub: { fontFamily: FONTS.body, fontSize: 11, color: COLORS.textFaint, marginTop: 2 },
  trendSparkline: { marginTop: 10 },
  twoCol: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, alignItems: "start" },
  panelCard: { display: "flex", flexDirection: "column", padding: 18 },
  panelHeaderRow: { display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 14 },
  panelTitle: { display: "block", fontFamily: FONTS.displaySemibold, fontWeight: 700, fontSize: 15, color: COLORS.text },
  panelSubtitle: { display: "block", fontFamily: FONTS.body, fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  emptyText: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.textFaint, textAlign: "center", padding: "16px 0" },
  attentionRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: "10px 0",
    borderTop: `1px solid ${COLORS.borderSoft}`,
  },
  attentionName: { display: "block", fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.text },
  attentionMeta: { display: "block", fontFamily: FONTS.body, fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  attentionBtn: { borderRadius: RADIUS.sm, padding: "7px 12px", flexShrink: 0 },
  attentionBtnText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: "#fff" },
  viewAllRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginTop: 12,
    paddingTop: 12,
    borderTop: `1px solid ${COLORS.borderSoft}`,
    width: "100%",
  },
  viewAllText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: COLORS.primary },
  topHotelRow: { marginTop: 12 },
  topHotelHeader: { display: "flex", flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  topHotelRank: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.accentSoft,
    color: COLORS.primaryDark,
    fontFamily: FONTS.bodySemibold,
    fontWeight: 700,
    fontSize: 11,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  topHotelName: { flex: 1, fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.text },
  topHotelValue: { fontFamily: FONTS.bodySemibold, fontWeight: 700, fontSize: 13, color: COLORS.primary },
  topHotelBarTrack: { height: 6, borderRadius: RADIUS.pill, backgroundColor: COLORS.borderSoft, overflow: "hidden" },
  topHotelBarFill: { height: "100%", borderRadius: RADIUS.pill, background: `linear-gradient(90deg, ${GRADIENT[0]}, ${GRADIENT[1]})` },
  careDisplayRow: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  careDisplayValue: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 16, color: COLORS.text },
  careEditBtn: { backgroundColor: "rgba(0,0,0,0.05)", borderRadius: RADIUS.sm, padding: "7px 12px" },
  careEditText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: COLORS.primary },
  careInput: {
    backgroundColor: COLORS.cardWhite,
    borderRadius: RADIUS.sm,
    border: `1px solid ${COLORS.borderSoft}`,
    padding: "11px 14px",
    fontSize: 15,
    fontFamily: FONTS.bodyMedium,
    fontWeight: 500,
    color: COLORS.text,
    outline: "none",
    width: "100%",
  },
  careError: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: COLORS.danger, margin: "6px 0 0 0" },
  careBtnRow: { display: "flex", flexDirection: "row", gap: 8, marginTop: 10 },
  careCancelBtn: { flex: 1, backgroundColor: "rgba(0,0,0,0.05)", borderRadius: RADIUS.sm, padding: "9px 12px" },
  careCancelText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: COLORS.textMuted, textAlign: "center", display: "block" },
  careSaveBtn: { flex: 1, backgroundColor: COLORS.primary, borderRadius: RADIUS.sm, padding: "9px 12px" },
  careSaveText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: "#fff", textAlign: "center", display: "block" },
  announcementInput: {
    backgroundColor: COLORS.cardWhite,
    borderRadius: RADIUS.sm,
    border: `1px solid ${COLORS.borderSoft}`,
    padding: "11px 14px",
    fontSize: 13,
    fontFamily: FONTS.body,
    color: COLORS.text,
    outline: "none",
    width: "100%",
    resize: "vertical",
  },
  announcementList: { display: "flex", flexDirection: "column", gap: 0, marginTop: 14 },
  announcementRow: {
    display: "flex",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: "10px 0",
    borderTop: `1px solid ${COLORS.borderSoft}`,
  },
  announcementMessage: { display: "block", fontFamily: FONTS.bodyMedium, fontWeight: 500, fontSize: 13, color: COLORS.text, wordBreak: "break-word" },
  announcementActions: { display: "flex", flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  announcementToggleBtn: { backgroundColor: "rgba(0,0,0,0.05)", borderRadius: RADIUS.sm, padding: "6px 10px" },
  announcementToggleText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: COLORS.primary },
  announcementDeleteBtn: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.sm,
    backgroundColor: "rgba(0,0,0,0.05)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
};

skin(styles, {
  statsGrid: cols(220), statIcon: dot, statValue: { fontSize: 28 },
  twoCol: cols(360), trendCard: panel, panelCard: panel,
  trendRow: cols(220), trendBlock: well, trendDivider: { display: "none" },
  attentionRow: { ...well, marginBottom: 10 }, attentionBtn: pill,
  topHotelRow: { ...well, marginBottom: 10 }, announcementRow: { ...well, marginBottom: 10 },
});