import React, { useCallback, useEffect, useState } from "react";
import { Award, GraduationCap, RefreshCw, Users, Building2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminUniversityComparison, AdminComparisonData } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<AdminComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await fetchAdminUniversityComparison(authFetch)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load university ambassador data."); }
    finally { setLoading(false); }
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  if (loading && !data) return <div style={styles.center}><Spinner size="large" color="#059669" /><span>Loading university performance...</span></div>;
  if (error && !data) return <div style={styles.panel}><p>{error}</p><button onClick={load}>Try again</button></div>;

  return <section style={styles.wrap}>
    <header style={styles.header}>
      <div><div style={styles.eyebrow}><GraduationCap size={16}/> CENTRAL UNIVERSITY NETWORK</div><h2 style={styles.title}>University Ambassadors</h2><p style={styles.sub}>Monitor campus branches, ambassador assignments and performance across universities.</p></div>
      <button style={styles.refresh} onClick={load} disabled={loading}><RefreshCw size={16}/>{loading ? "Refreshing" : "Refresh"}</button>
    </header>
    <div style={styles.stats}>
      <div style={styles.stat}><GraduationCap/><span>Universities</span><strong>{data?.totalUniversities ?? 0}</strong></div>
      <div style={styles.stat}><Users/><span>Ambassador records</span><strong>{data?.rankings.length ?? 0}</strong></div>
      <div style={styles.stat}><Award/><span>Top branch score</span><strong>{data?.rankings[0]?.metrics.performanceScore ?? 0}/100</strong></div>
    </div>
    <div style={styles.panel}>
      <h3 style={styles.panelTitle}><Building2 size={18}/> University performance</h3>
      {data?.rankings.length ? <div style={styles.tableWrap}><table style={styles.table}>
        <thead><tr><th>Rank / University</th><th>Ambassador</th><th>Students</th><th>Hotels</th><th>GMV (KES)</th><th>Score</th></tr></thead>
        <tbody>{data.rankings.map(row=><tr key={row.universityId}>
          <td><b>#{row.rank} {row.name}</b><small>{[row.town,row.county].filter(Boolean).join(", ")}</small></td>
          <td>{row.ambassadorName || "Not assigned"}</td><td>{row.metrics.registeredStudents.toLocaleString()}</td><td>{row.metrics.activeHotels.toLocaleString()}</td><td>{row.metrics.totalGmvKes.toLocaleString()}</td><td><b>{row.metrics.performanceScore}/100</b></td>
        </tr>)}</tbody>
      </table></div> : <p style={styles.empty}>No university performance records are available yet.</p>}
      {error && <p role="alert" style={styles.error}>{error}</p>}
    </div>
  </section>;
}
const styles: Record<string, React.CSSProperties> = {
  wrap:{display:"flex",flexDirection:"column",gap:20,maxWidth:1280,margin:"0 auto"},
  header:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,flexWrap:"wrap"},
  eyebrow:{display:"flex",alignItems:"center",gap:8,color:"#059669",fontSize:11,fontWeight:800,letterSpacing:1.2},
  title:{fontSize:26,fontWeight:800,color:"#111827",margin:"8px 0"},
  sub:{fontSize:14,color:"#6B7280",margin:0},
  refresh:{display:"flex",alignItems:"center",gap:8,padding:"10px 14px",border:"1px solid #D1D5DB",borderRadius:10,background:"#fff",cursor:"pointer"},
  stats:{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:14},
  stat:{display:"flex",flexDirection:"column",gap:8,padding:18,border:"1px solid #E5E7EB",borderRadius:14,background:"#fff",color:"#4B5563"},
  panel:{background:"#fff",border:"1px solid #E5E7EB",borderRadius:16,padding:20,overflow:"hidden"},
  panelTitle:{display:"flex",alignItems:"center",gap:8,fontSize:17,color:"#111827",margin:"0 0 16px"},
  tableWrap:{overflowX:"auto"},
  table:{width:"100%",borderCollapse:"collapse",fontSize:13,textAlign:"left"},
  empty:{color:"#6B7280",padding:"18px 0"},
  error:{color:"#B91C1C"},
  center:{minHeight:280,display:"flex",alignItems:"center",justifyContent:"center",gap:12,color:"#4B5563"},
};
