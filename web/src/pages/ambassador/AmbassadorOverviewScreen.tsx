import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Bell,
  Building2,
  Copy,
  GraduationCap,
  Plus,
  Share2,
  ShoppingBag,
  Users,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useAmbassador } from "../../components/ambassador/AmbassadorShell";
import {
  AmbassadorAnalyticsData,
  AmbassadorOverviewData,
  HotelDepartmentData,
  fetchAmbassadorAnalytics,
  fetchAmbassadorOverview,
  fetchHotelDepartmentData,
} from "../../services/ambassadorApi";

const KES = (value: number | string) =>
  `KSh ${Number(value || 0).toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

function makeChart(values: number[]) {
  if (values.length < 2 || values.every((value) => value <= 0)) return null;
  const width = 320;
  const height = 116;
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => ({
    x: (index / (values.length - 1)) * width,
    y: height - (value / max) * (height - 12) - 6,
  }));
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  return { line, area: `${line} L ${width} ${height} L 0 ${height} Z` };
}

export default function AmbassadorOverviewScreen() {
  const { authFetch } = useAuth();
  const { currentUniversity } = useAmbassador();
  const [overview, setOverview] = useState<AmbassadorOverviewData | null>(null);
  const [today, setToday] = useState<AmbassadorOverviewData | null>(null);
  const [analytics, setAnalytics] = useState<AmbassadorAnalyticsData | null>(null);
  const [hotels, setHotels] = useState<HotelDepartmentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!currentUniversity?.id) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [monthData, todayData, analyticsData, hotelData] = await Promise.all([
        fetchAmbassadorOverview(authFetch, { universityId: currentUniversity.id, range: "30d" }),
        fetchAmbassadorOverview(authFetch, { universityId: currentUniversity.id, range: "today" }),
        fetchAmbassadorAnalytics(authFetch, { universityId: currentUniversity.id, range: "30d" }),
        fetchHotelDepartmentData(authFetch, currentUniversity.id),
      ]);
      setOverview(monthData);
      setToday(todayData);
      setAnalytics(analyticsData);
      setHotels(hotelData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load live branch data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authFetch, currentUniversity?.id]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(true), 30000);
    const onFocus = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  const topHotels = useMemo(
    () => [...(hotels?.partners || [])].sort((a, b) => b.gmvKes - a.gmvKes || b.ordersCount - a.ordersCount).slice(0, 3),
    [hotels]
  );
  const chart = useMemo(
    () => makeChart((analytics?.financialAnalytics.dailyTrend || []).map((point) => point.commission)),
    [analytics]
  );
  const revenue = Number(overview?.kpis.totalCommissionGenerated.value || 0);
  const studentCount = Number(overview?.kpis.totalRegisteredStudents.value || 0);
  const hotelCount = Number(overview?.kpis.totalHotelsOnboarded.value || 0);
  const ordersToday = Number(today?.kpis.totalMealOrders.value || 0);

  const shareBranch = async () => {
    const url = window.location.origin;
    try {
      if (navigator.share) {
        await navigator.share({ title: "MealVest", text: "Join MealVest at your university.", url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setShareMessage("Link copied");
        window.setTimeout(() => setShareMessage(""), 2200);
      } else {
        setShareMessage("Sharing is not available on this browser");
        window.setTimeout(() => setShareMessage(""), 2200);
      }
    } catch {
      // User cancellation is not an error.
    }
  };

  if (loading && !overview) {
    return <div style={styles.state}>Loading live dashboard…</div>;
  }

  if (error && !overview) {
    return (
      <div style={styles.state}>
        <p>{error}</p>
        <button type="button" style={styles.retry} onClick={() => void load()}>Try again</button>
      </div>
    );
  }

  if (!overview) return <div style={styles.state}>No branch data available.</div>;

  return (
    <div style={styles.page}>
      <div style={styles.topline}>
        <div style={styles.university}>
          <GraduationCap size={18} color="#15966D" />
          <span>{currentUniversity?.name || overview.universityName}</span>
        </div>
        <div style={styles.topActions}>
          <span title={refreshing ? "Refreshing" : "Live data"} style={styles.liveDot} />
          <span style={styles.srOnly}>{refreshing ? "Refreshing data" : "Live data"}</span>
          <Link to="/ambassador/announcements" aria-label="Notifications" style={styles.iconButton}><Bell size={19} /></Link>
        </div>
      </div>

      <section style={styles.revenueCard}>
        <div style={styles.revenueTop}>
          <div>
            <div style={styles.eyebrow}>COMMISSION · LAST 30 DAYS</div>
            <div style={styles.revenueValue}>{KES(revenue)}</div>
            <div style={styles.revenueSub}>MealVest revenue</div>
          </div>
          <div style={styles.revenueIcon}><ShoppingBag size={20} /></div>
        </div>
        <div style={styles.chartWrap}>
          {chart ? (
            <svg viewBox="0 0 320 116" preserveAspectRatio="none" role="img" aria-label="Daily commission trend for the last 30 days" style={styles.chart}>
              <defs>
                <linearGradient id="mvRevenueFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFF5D8" stopOpacity="0.82" />
                  <stop offset="100%" stopColor="#FFF5D8" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <path d={chart.area} fill="url(#mvRevenueFill)" />
              <path d={chart.line} fill="none" stroke="#FFF8E8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <div style={styles.chartEmpty}>No commission activity recorded yet</div>
          )}
        </div>
        <div style={styles.chartFoot}><span>30 days ago</span><span>Today</span></div>
      </section>

      <section style={styles.statGrid}>
        <div style={styles.statCard}>
          <div style={styles.statTop}><span style={styles.statIconOrange}><Users size={17} /></span></div>
          <strong style={styles.statValue}>{studentCount.toLocaleString("en-KE")}</strong>
          <span style={styles.statLabel}>Students</span>
        </div>
        <div style={styles.statCard}>
          <div style={styles.statTop}><span style={styles.statIconGreen}><Building2 size={17} /></span></div>
          <strong style={styles.statValue}>{hotelCount.toLocaleString("en-KE")}</strong>
          <span style={styles.statLabel}>Hotels</span>
        </div>
      </section>

      <Link to="/ambassador/analytics" style={styles.ordersCard}>
        <span style={styles.ordersIcon}><ShoppingBag size={20} /></span>
        <span style={styles.ordersText}><small>ORDERS TODAY</small><strong>{ordersToday.toLocaleString("en-KE")}</strong></span>
        <ArrowUpRight size={19} />
      </Link>

      <section style={styles.hotelsSection}>
        <div style={styles.sectionHeading}>
          <h2>Top hotels</h2>
          <Link to="/ambassador/hotels">See all <ArrowUpRight size={14} /></Link>
        </div>
        <div style={styles.hotelList}>
          {topHotels.length === 0 ? (
            <div style={styles.emptyHotels}>No hotels linked to this university yet.</div>
          ) : topHotels.map((hotel, index) => (
            <div key={hotel.id} style={styles.hotelRow}>
              <span style={{ ...styles.hotelRank, background: index === 0 ? "#F4A51C" : "#F1D9A4" }}>{index + 1}</span>
              <div style={styles.hotelInfo}>
                <strong>{hotel.name}</strong>
                <span>{hotel.ordersCount.toLocaleString("en-KE")} orders</span>
              </div>
              <strong style={styles.hotelRevenue}>{KES(hotel.gmvKes)}</strong>
            </div>
          ))}
        </div>
      </section>

      <section style={styles.quickActions}>
        <Link to="/ambassador/acquisition" style={styles.quickAction}>
          <span style={styles.quickIconOrange}><Users size={19} /></span><span>Invite</span>
        </Link>
        <Link to="/ambassador/hotels" style={styles.quickAction}>
          <span style={styles.quickIconGreen}><Plus size={20} /></span><span>Add hotel</span>
        </Link>
        <button type="button" onClick={() => void shareBranch()} style={styles.quickAction}>
          <span style={styles.quickIconCream}><Share2 size={18} /></span><span>{shareMessage || "Share link"}</span>
        </button>
      </section>

      <p style={styles.dataNote}>Only activity linked to this university is shown. Updates automatically every 30 seconds.</p>
      {error && <p style={styles.refreshError}>Live refresh failed: {error}</p>}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: { width: "100%", maxWidth: 720, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16, paddingBottom: 12 },
  state: { minHeight: 260, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "#F9EAD8", textAlign: "center" },
  retry: { border: 0, borderRadius: 12, background: "#F6A51A", color: "#2C170F", padding: "10px 18px", fontWeight: 700 },
  topline: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 2 },
  university: { display: "flex", alignItems: "center", gap: 8, background: "#FFF5E8", color: "#2D1A12", borderRadius: 24, padding: "10px 14px", fontWeight: 700, fontSize: 14, maxWidth: "80%" },
  topActions: { display: "flex", alignItems: "center", gap: 10 },
  liveDot: { width: 8, height: 8, borderRadius: "50%", background: "#31C48D", boxShadow: "0 0 0 4px rgba(49,196,141,.12)" },
  iconButton: { width: 40, height: 40, borderRadius: "50%", display: "grid", placeItems: "center", background: "rgba(255,244,226,.08)", color: "#FFF5E8", border: "1px solid rgba(255,244,226,.12)" },
  srOnly: { position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap", border: 0 },
  revenueCard: { position: "relative", overflow: "hidden", borderRadius: 22, padding: "20px 20px 12px", minHeight: 250, background: "linear-gradient(128deg,#F18A16 0%,#FFB31B 58%,#F5A20F 100%)", color: "#2D1A12", boxShadow: "0 12px 30px rgba(0,0,0,.14)" },
  revenueTop: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" },
  eyebrow: { fontSize: 11, letterSpacing: ".12em", fontWeight: 800, opacity: .7 },
  revenueValue: { fontSize: "clamp(30px,8vw,48px)", lineHeight: 1.15, fontWeight: 850, letterSpacing: "-.045em", marginTop: 8 },
  revenueSub: { fontSize: 13, marginTop: 6, fontWeight: 600, opacity: .78 },
  revenueIcon: { width: 42, height: 42, borderRadius: "50%", display: "grid", placeItems: "center", background: "rgba(63,35,10,.2)", color: "#FFF4D9" },
  chartWrap: { height: 116, marginTop: 10 },
  chart: { width: "100%", height: "100%", overflow: "visible" },
  chartEmpty: { height: "100%", display: "grid", placeItems: "center", fontSize: 12, color: "rgba(45,26,18,.65)", borderBottom: "1px solid rgba(45,26,18,.2)" },
  chartFoot: { display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, opacity: .62, padding: "2px 2px 0" },
  statGrid: { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12 },
  statCard: { borderRadius: 18, background: "#FFF2E1", color: "#2D1A12", padding: 16, minHeight: 132, display: "flex", flexDirection: "column", gap: 5, boxShadow: "0 6px 18px rgba(0,0,0,.08)" },
  statTop: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 },
  statIconOrange: { width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: "50%", background: "#FFE0B7", color: "#D66B00" },
  statIconGreen: { width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: "50%", background: "#D8F1DF", color: "#16885F" },
  statValue: { fontSize: 30, lineHeight: 1.1, fontWeight: 850, letterSpacing: "-.04em" },
  statLabel: { fontSize: 13, color: "#806D5E", fontWeight: 600 },
  ordersCard: { minHeight: 78, borderRadius: 18, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "#2D1A12", background: "#FFF2E1" },
  ordersIcon: { width: 42, height: 42, borderRadius: "50%", background: "#F08B19", color: "#FFF7E9", display: "grid", placeItems: "center" },
  ordersText: { flex: 1, display: "flex", flexDirection: "column", gap: 2 },
  ordersTextSmall: { fontSize: 10 },
  ordersText: { flex: 1, display: "flex", flexDirection: "column", gap: 2 },
  hotelsSection: { display: "flex", flexDirection: "column", gap: 10 },
  sectionHeading: { display: "flex", alignItems: "center", justifyContent: "space-between", color: "#FFF2E1" },
  sectionHeadingH2: { fontSize: 18 },
  hotelList: { borderRadius: 18, overflow: "hidden", background: "#FFF2E1", color: "#2D1A12" },
  emptyHotels: { padding: 22, textAlign: "center", color: "#887667", fontSize: 13 },
  hotelRow: { minHeight: 70, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, borderBottom: "1px solid rgba(65,43,27,.08)" },
  hotelRank: { width: 30, height: 30, borderRadius: 9, display: "grid", placeItems: "center", color: "#4C2B12", fontWeight: 800, flexShrink: 0 },
  hotelInfo: { flex: 1, display: "flex", flexDirection: "column", gap: 3, minWidth: 0 },
  hotelInfoStrong: { fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  hotelInfoSpan: { fontSize: 11, color: "#887667" },
  hotelRevenue: { fontSize: 12, whiteSpace: "nowrap" },
  quickActions: { display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 },
  quickAction: { minHeight: 86, borderRadius: 16, border: "1px solid rgba(255,225,188,.12)", background: "rgba(88,49,28,.28)", color: "#FFF1DE", textDecoration: "none", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 7, fontSize: 12, fontWeight: 600, cursor: "pointer" },
  quickIconOrange: { width: 38, height: 38, borderRadius: "50%", display: "grid", placeItems: "center", background: "linear-gradient(135deg,#FFB323,#F18A17)", color: "#2D1A12" },
  quickIconGreen: { width: 38, height: 38, borderRadius: "50%", display: "grid", placeItems: "center", background: "#B8E8C8", color: "#17583D" },
  quickIconCream: { width: 38, height: 38, borderRadius: "50%", display: "grid", placeItems: "center", background: "#FFF0D5", color: "#4C2B12" },
  dataNote: { margin: 0, color: "rgba(255,242,225,.55)", fontSize: 10, textAlign: "center", lineHeight: 1.5 },
  refreshError: { margin: 0, color: "#FFC7A8", fontSize: 11, textAlign: "center" },
};
