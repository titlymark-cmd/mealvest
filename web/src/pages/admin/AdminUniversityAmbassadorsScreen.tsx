import React, { useCallback, useEffect, useState } from "react";
import { Award, GraduationCap, RefreshCw, Users, Building2, TrendingUp } from "lucide-react";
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
      <h3 style={styles.panelTitle}><TrendingUp size={18}/> University performance graph</h3>
      {data?.rankings.length ? <div style={styles.chart} role="img" aria-label="Bar graph comparing university performance scores">
        {data.rankings.map(row => <div key={row.universityId} style={styles.barRow}>
          <span style={styles.barName} title={row.name}>{row.name}</span>
          <div style={styles.barTrack}><div style={{...styles.barFill,width:`${Math.max(0,Math.min(100,row.metrics.performanceScore))}%`}} /></div>
          <b style={styles.barScore}>{row.metrics.performanceScore}</b>
        </div>)}
        <small style={styles.chartNote}>Performance score · out of 100</small>
      </div> : <p style={styles.empty}>A performance graph will appear when university performance records are available.</p>}
    </div>
    <div style={styles.panel}>
      <h3 style={styles.panelTitle}><Building2 size={18}/> University performance details</h3>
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
  chart:{display:"flex",flexDirection:"column",gap:13},
  barRow:{display:"grid",gridTemplateColumns:"minmax(90px,180px) minmax(60px,1fr) 32px",alignItems:"center",gap:10},
  barName:{fontSize:12,fontWeight:650,color:"#374151",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"},
  barTrack:{height:13,background:"#F3F4F6",borderRadius:999,overflow:"hidden"},
  barFill:{height:"100%",background:"linear-gradient(90deg,#059669,#34D399)",borderRadius:999,minWidth:0},
  barScore:{fontSize:12,color:"#111827",textAlign:"right"},
  chartNote:{fontSize:11,color:"#6B7280",marginTop:4},
  tableWrap:{overflowX:"auto"},
  table:{width:"100%",borderCollapse:"collapse",fontSize:13,textAlign:"left"},
  empty:{color:"#6B7280",padding:"18px 0"},
  error:{color:"#B91C1C"},
  center:{minHeight:280,display:"flex",alignItems:"center",justifyContent:"center",gap:12,color:"#4B5563"},
};
