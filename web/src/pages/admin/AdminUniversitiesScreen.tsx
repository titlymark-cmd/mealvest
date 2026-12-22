import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, GraduationCap, Users, Building2, Wallet, TrendingUp } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { Spinner } from "../../components/Spinner";
import "../../styles/admin.css";

type University = {
  rank: number; universityId: string; name: string; slug: string; county: string; town: string; ambassadorName: string;
  metrics: { registeredStudents: number; activeStudents: number; activeHotels: number; totalGmvKes: number; totalCommissionKes: number; csatScore: number; performanceScore: number; growthStatus: string };
};
type Comparison = { totalUniversities: number; rankings: University[] };

const money = (n: number) => new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES", maximumFractionDigits: 0 }).format(Number(n || 0));

export default function AdminUniversitiesScreen() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<Comparison | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const response = await authFetch("/api/ambassador/admin/comparison");
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || body.error || "Could not load university analytics.");
      setData(body as Comparison);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load university analytics.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (data?.rankings ?? []).filter((u) =>
    [u.name, u.town, u.county, u.ambassadorName].some((v) => (v || "").toLowerCase().includes(query.toLowerCase()))
  ), [data, query]);

  const totals = useMemo(() => rows.reduce((a, u) => ({
    students: a.students + u.metrics.registeredStudents,
    active: a.active + u.metrics.activeStudents,
    hotels: a.hotels + u.metrics.activeHotels,
    gmv: a.gmv + u.metrics.totalGmvKes,
    commission: a.commission + u.metrics.totalCommissionKes,
  }), { students: 0, active: 0, hotels: 0, gmv: 0, commission: 0 }), [rows]);

  if (loading) return <div style={{ padding: 32 }}><Spinner /></div>;

  return <section style={{ display: "grid", gap: 18, color: "var(--text-primary, #f4f5f2)" }}>
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
      <div><p style={{ margin: 0, opacity: .65 }}>CENTRAL ADMINISTRATION</p><h2 style={{ margin: "5px 0" }}>University performance</h2><p style={{ margin: 0, opacity: .7 }}>Compare student adoption, hotel coverage and commercial activity across campuses.</p></div>
      <button type="button" onClick={() => void load(true)} disabled={refreshing} className="admin-btn-secondary"><RefreshCw size={16} /> {refreshing ? "Refreshing…" : "Refresh data"}</button>
    </div>
    {error && <div role="alert" style={{ padding: 14, border: "1px solid #b45309", borderRadius: 12 }}> {error} <button type="button" onClick={() => void load()}>Try again</button></div>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(155px,1fr))", gap: 12 }}>
      {[
        { label: "Universities", value: String(data?.totalUniversities ?? 0), icon: <GraduationCap size={19}/> },
        { label: "Registered students", value: totals.students.toLocaleString(), icon: <Users size={19}/> },
        { label: "Active students", value: totals.active.toLocaleString(), icon: <TrendingUp size={19}/> },
        { label: "Active hotels", value: totals.hotels.toLocaleString(), icon: <Building2 size={19}/> },
        { label: "Gross meal value", value: money(totals.gmv), icon: <Wallet size={19}/> },
      ].map((x) => <article key={x.label} style={{ padding: 16, borderRadius: 16, border: "1px solid rgba(148,163,184,.2)", background: "rgba(15,35,27,.65)" }}><div style={{ display: "flex", justifyContent: "space-between", opacity: .7 }}>{x.label}{x.icon}</div><strong style={{ display: "block", fontSize: 22, marginTop: 10 }}>{x.value}</strong></article>)}
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid rgba(148,163,184,.25)", borderRadius: 12, padding: "10px 12px", maxWidth: 420 }}><Search size={17}/><input aria-label="Search universities" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search university, town or ambassador" style={{ border: 0, outline: 0, background: "transparent", color: "inherit", width: "100%" }}/></div>
    <div style={{ overflowX: "auto", border: "1px solid rgba(148,163,184,.2)", borderRadius: 16 }}>
      <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse", textAlign: "left" }}>
        <thead><tr>{["Rank / university","Ambassador","Students","Active","Hotels","GMV","Commission","Score"].map(h => <th key={h} style={{ padding: 13, fontSize: 12, opacity: .65, borderBottom: "1px solid rgba(148,163,184,.2)" }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(u => <tr key={u.universityId}>
          <td style={{ padding: 13, borderBottom: "1px solid rgba(148,163,184,.12)" }}><b>#{u.rank} · {u.name}</b><div style={{ opacity: .6, fontSize: 12 }}>{[u.town,u.county].filter(Boolean).join(", ")}</div></td>
          <td style={{ padding: 13 }}>{u.ambassadorName}</td><td style={{ padding: 13 }}>{u.metrics.registeredStudents.toLocaleString()}</td><td style={{ padding: 13 }}>{u.metrics.activeStudents.toLocaleString()}</td><td style={{ padding: 13 }}>{u.metrics.activeHotels}</td><td style={{ padding: 13 }}>{money(u.metrics.totalGmvKes)}</td><td style={{ padding: 13 }}>{money(u.metrics.totalCommissionKes)}</td>
          <td style={{ padding: 13 }}><b>{u.metrics.performanceScore}/100</b><div style={{ opacity: .65, fontSize: 12 }}>{u.metrics.growthStatus}</div></td>
        </tr>)}{rows.length === 0 && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", opacity: .65 }}>No universities match this search.</td></tr>}</tbody>
      </table>
    </div>
    <p style={{ margin: 0, fontSize: 12, opacity: .6 }}>Figures reflect the existing university comparison service. Gross meal value and commission are cumulative totals, not date-filtered values.</p>
  </section>;
}
