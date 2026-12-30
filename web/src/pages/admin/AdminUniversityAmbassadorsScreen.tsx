import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Award, Building2, GraduationCap, RefreshCw, TrendingUp, Users, UserCheck, MapPin } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminUniversityComparison, AdminComparisonData, AdminUniversityRanking } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

const number = (value: number) => Number(value || 0).toLocaleString();
const money = (value: number) => `KSh ${Number(value || 0).toLocaleString()}`;
const palette = ["#D85B0B", "#71320F", "#F0A000", "#A96A3B", "#E7B887", "#F6DCC0"];

function Donut({ values, total, label }: { values: number[]; total: number; label: string }) {
  const safeTotal = Math.max(1, total);
  let offset = 0;
  const circumference = 2 * Math.PI * 42;
  return <div className="ua-donut-wrap">
    <svg viewBox="0 0 120 120" className="ua-donut" role="img" aria-label={label}>
      <circle cx="60" cy="60" r="42" fill="none" stroke="#F2E7D9" strokeWidth="14" />
      {values.map((value, index) => {
        const length = (Math.max(0, value) / safeTotal) * circumference;
        const node = <circle key={index} cx="60" cy="60" r="42" fill="none" stroke={palette[index % palette.length]} strokeWidth="14" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />;
        offset += length;
        return node;
      })}
      <text x="60" y="56" textAnchor="middle" className="ua-donut-number">{number(total)}</text>
      <text x="60" y="70" textAnchor="middle" className="ua-donut-caption">{label}</text>
    </svg>
  </div>;
}

function ScoreRing({ score }: { score: number }) {
  const value = Math.max(0, Math.min(100, score));
  return <span className="ua-score-ring" style={{ background: `conic-gradient(#D85B0B ${value * 3.6}deg,#F1E5D7 0deg)` }}>
    <span><b>{number(value)}</b><small>/100</small></span>
  </span>;
}

function UniversityRow({ row, index }: { row: AdminUniversityRanking; index: number }) {
  const score = Math.max(0, Math.min(100, row.metrics.performanceScore));
  return <article className="ua-leader-row">
    <span className={`ua-rank ua-rank-${Math.min(index + 1, 4)}`}>{row.rank}</span>
    <div className="ua-uni-name">
      <b>{row.name}</b>
      <small><MapPin size={11}/>{[row.town, row.county].filter(Boolean).join(", ") || "Location not set"}</small>
    </div>
    <div className="ua-score-bar-wrap"><span>{score}/100</span><div className="ua-score-track"><i style={{ width: `${score}%` }}/></div></div>
    <ScoreRing score={score}/>
  </article>;
}

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<AdminComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setData(await fetchAdminUniversityComparison(authFetch)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load university ambassador data."); }
    finally { setLoading(false); }
  }, [authFetch]);
  useEffect(() => { void load(); }, [load]);

  const rankings = data?.rankings ?? [];
  const assigned = rankings.filter(row => Boolean(row.ambassadorName && row.ambassadorName !== "Not assigned")).length;
  const unassigned = Math.max(0, rankings.length - assigned);
  const totalStudents = rankings.reduce((sum, row) => sum + row.metrics.registeredStudents, 0);
  const top = rankings[0];
  const studentShares = useMemo(() => rankings.map(row => row.metrics.registeredStudents), [rankings]);

  if (loading && !data) return <div className="ua-loading"><Spinner size="large" color="#D85B0B"/><span>Loading university performance…</span></div>;

  return <section className="ua-page">
    <style>{`
      .ua-page{--ua-ink:#382014;--ua-muted:#8A7668;--ua-orange:#D85B0B;--ua-gold:#F0A000;color:var(--ua-ink);display:flex;flex-direction:column;gap:16px;width:100%;max-width:1280px;margin:0 auto;min-width:0}
      .ua-hero{position:relative;overflow:hidden;border-radius:20px;padding:22px 24px;background:radial-gradient(ellipse at 85% 0%,rgba(255,145,39,.58),transparent 42%),linear-gradient(125deg,#24130D 0%,#55210D 55%,#8D3307 100%);color:#FFF8EE;display:flex;justify-content:space-between;align-items:flex-end;gap:16px}
      .ua-kicker{display:flex;align-items:center;gap:7px;color:#FFC16B;font-size:10px;font-weight:900;letter-spacing:1.5px}
      .ua-hero h2{font-size:clamp(24px,4vw,34px);line-height:1.1;margin:8px 0 6px;color:#FFF8EE;font-weight:850}
      .ua-hero p{font-size:13px;color:rgba(255,248,238,.72);margin:0}
      .ua-refresh{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid rgba(255,255,255,.24);border-radius:12px;background:#FFF9F0;color:#49230F;padding:11px 15px;font-weight:750;white-space:nowrap;min-height:42px}
      .ua-refresh:disabled{opacity:.65}
      .ua-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
      .ua-stat{display:flex;align-items:center;gap:12px;min-width:0;background:#FFFCF7;border:1px solid #F0E5D8;border-radius:16px;padding:15px;box-shadow:0 5px 16px rgba(75,43,19,.06)}
      .ua-stat-icon{width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:grid;place-items:center;background:#FCE9D7;color:#B94B08}
      .ua-stat span{display:block;color:#8A7668;font-size:12px}
      .ua-stat strong{display:block;color:#45220F;font-size:25px;line-height:1.15;margin-top:3px}
      .ua-stat small{font-size:11px;color:#A06B42}
      .ua-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
      .ua-panel{min-width:0;background:#FFFCF7;border:1px solid #F0E5D8;border-radius:17px;padding:17px;box-shadow:0 5px 16px rgba(75,43,19,.05)}
      .ua-panel h3{font-size:16px;margin:0 0 5px;color:#4B2816}
      .ua-panel-sub{font-size:11px;color:#947E6E;margin:0 0 14px}
      .ua-trend{display:flex;flex-direction:column;gap:13px}
      .ua-trend-row{display:grid;grid-template-columns:minmax(80px,145px) minmax(40px,1fr) 28px;align-items:center;gap:9px}
      .ua-trend-name{font-size:11px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .ua-trend-track{height:12px;border-radius:20px;background:#F0E5D8;overflow:hidden}
      .ua-trend-track i{height:100%;display:block;border-radius:20px;background:linear-gradient(90deg,#F0A000,#D85B0B)}
      .ua-trend-score{font-size:11px;text-align:right;font-weight:800}
      .ua-donut-row{display:flex;align-items:center;gap:12px;min-width:0}
      .ua-donut-wrap{width:126px;flex:0 0 126px}
      .ua-donut{width:100%;display:block}
      .ua-donut-number{font-size:17px;font-weight:850;fill:#4B2816}
      .ua-donut-caption{font-size:7px;fill:#927B6B}
      .ua-legend{display:flex;flex-direction:column;gap:9px;min-width:0;flex:1}
      .ua-legend-item{display:grid;grid-template-columns:9px minmax(0,1fr) auto;align-items:center;gap:7px;font-size:11px;color:#765F4E}
      .ua-legend-item i{width:8px;height:8px;border-radius:50%}
      .ua-legend-item b{color:#4B2816}
      .ua-leaderboard{background:#FFFCF7;border:1px solid #F0E5D8;border-radius:17px;padding:17px;box-shadow:0 5px 16px rgba(75,43,19,.05)}
      .ua-leader-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
      .ua-leader-head h3{font-size:16px;margin:0}
      .ua-leader-row{display:grid;grid-template-columns:28px minmax(100px,1.2fr) minmax(70px,1fr) 42px;align-items:center;gap:10px;padding:11px 0;border-bottom:1px solid #F2E9E0;min-width:0}
      .ua-leader-row:last-child{border-bottom:0}
      .ua-rank{width:25px;height:25px;border-radius:7px;background:#FCE4C9;color:#8E3D0A;display:grid;place-items:center;font-weight:850;font-size:12px}
      .ua-rank-1{background:#D85B0B;color:white}.ua-rank-2{background:#F4D5B1}.ua-rank-3{background:#F8E7D4}
      .ua-uni-name{min-width:0}.ua-uni-name b{display:block;font-size:12px;overflow-wrap:anywhere}.ua-uni-name small{display:flex;align-items:center;gap:3px;color:#987F6D;font-size:10px;margin-top:3px}
      .ua-score-bar-wrap{display:flex;align-items:center;gap:7px;min-width:0}.ua-score-bar-wrap>span{font-size:10px;color:#765F4E;white-space:nowrap}.ua-score-track{height:9px;flex:1;background:#EFE4D7;border-radius:20px;overflow:hidden}.ua-score-track i{display:block;height:100%;background:#D85B0B;border-radius:20px}
      .ua-score-ring{width:39px;height:39px;border-radius:50%;display:grid;place-items:center;padding:4px}.ua-score-ring>span{width:100%;height:100%;border-radius:50%;background:#FFFCF7;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}.ua-score-ring b{font-size:11px}.ua-score-ring small{font-size:7px;color:#9B8575}
      .ua-empty{font-size:12px;color:#8A7668;padding:14px 0}
      .ua-error{color:#A62E1B;background:#FFF0EA;border:1px solid #F3C5B5;padding:10px 12px;border-radius:10px;font-size:12px}
      .ua-loading{min-height:240px;display:flex;align-items:center;justify-content:center;gap:12px;color:#8A7668}
      @media(max-width:650px){.ua-page{gap:12px}.ua-hero{padding:18px 16px;border-radius:16px;align-items:flex-start;flex-direction:column}.ua-refresh{align-self:flex-start}.ua-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.ua-stat{padding:12px;gap:9px}.ua-stat-icon{width:35px;height:35px;flex-basis:35px}.ua-stat strong{font-size:21px}.ua-grid{grid-template-columns:1fr;gap:11px}.ua-panel,.ua-leaderboard{padding:14px}.ua-leader-row{grid-template-columns:25px minmax(0,1fr) 38px;gap:8px}.ua-score-bar-wrap{grid-column:2;grid-row:2}.ua-score-ring{grid-column:3;grid-row:1/3}.ua-uni-name b{font-size:12px}}
      @media(max-width:370px){.ua-stats{grid-template-columns:1fr}.ua-stat{padding:11px}.ua-donut-row{gap:5px}.ua-donut-wrap{width:112px;flex-basis:112px}}
    `}</style>
    <header className="ua-hero">
      <div><div className="ua-kicker"><GraduationCap size={14}/> CENTRAL ADMINISTRATION</div><h2>University Analytics</h2><p>Performance across campuses at a glance.</p></div>
      <button className="ua-refresh" onClick={load} disabled={loading}><RefreshCw size={15}/>{loading ? "Refreshing…" : "Refresh"}</button>
    </header>
    {error && <p className="ua-error" role="alert">{error}</p>}
    <div className="ua-stats">
      <article className="ua-stat"><span className="ua-stat-icon"><GraduationCap size={20}/></span><div><span>Universities</span><strong>{number(data?.totalUniversities ?? 0)}</strong></div></article>
      <article className="ua-stat"><span className="ua-stat-icon"><Users size={20}/></span><div><span>Ambassadors</span><strong>{number(assigned)}</strong><small>{number(unassigned)} unassigned</small></div></article>
      <article className="ua-stat"><span className="ua-stat-icon"><Award size={20}/></span><div><span>Top Score</span><strong>{number(top?.metrics.performanceScore ?? 0)}<small> /100</small></strong><small>{top?.name ?? "No ranking yet"}</small></div></article>
    </div>
    <div className="ua-grid">
      <section className="ua-panel"><h3>University performance</h3><p className="ua-panel-sub">Performance score by campus · out of 100</p>
        {rankings.length ? <div className="ua-trend">{rankings.map(row=><div className="ua-trend-row" key={row.universityId}><span className="ua-trend-name" title={row.name}>{row.name}</span><div className="ua-trend-track"><i style={{width:`${Math.max(0,Math.min(100,row.metrics.performanceScore))}%`}}/></div><b className="ua-trend-score">{number(row.metrics.performanceScore)}</b></div>)}</div> : <p className="ua-empty">No university performance records are available yet.</p>}
      </section>
      <section className="ua-panel"><h3>University share</h3><p className="ua-panel-sub">By registered students</p>
        {totalStudents > 0 ? <div className="ua-donut-row"><Donut values={studentShares} total={totalStudents} label="Students"/><div className="ua-legend">{rankings.map((row,index)=><div className="ua-legend-item" key={row.universityId}><i style={{background:palette[index%palette.length]}}/><span>{row.name}</span><b>{Math.round(row.metrics.registeredStudents/totalStudents*100)}%</b></div>)}</div></div> : <p className="ua-empty">Student share will appear when registrations are recorded.</p>}
      </section>
      <section className="ua-panel"><h3>Ambassador assignments</h3><p className="ua-panel-sub">Assigned vs unassigned university branches</p>
        <div className="ua-donut-row"><Donut values={[assigned,unassigned]} total={rankings.length} label="Branches"/><div className="ua-legend"><div className="ua-legend-item"><i style={{background:palette[0]}}/><span>Assigned</span><b>{assigned}</b></div><div className="ua-legend-item"><i style={{background:palette[1]}}/><span>Unassigned</span><b>{unassigned}</b></div></div></div>
      </section>
      <section className="ua-panel"><h3>Network snapshot</h3><p className="ua-panel-sub">Combined activity across listed universities</p>
        <div className="ua-legend"><div className="ua-legend-item"><span>Registered students</span><b>{number(totalStudents)}</b></div><div className="ua-legend-item"><span>Active students</span><b>{number(rankings.reduce((sum,row)=>sum+row.metrics.activeStudents,0))}</b></div><div className="ua-legend-item"><span>Active hotels</span><b>{number(rankings.reduce((sum,row)=>sum+row.metrics.activeHotels,0))}</b></div><div className="ua-legend-item"><span>Total GMV</span><b>{money(rankings.reduce((sum,row)=>sum+row.metrics.totalGmvKes,0))}</b></div><div className="ua-legend-item"><span>Commission</span><b>{money(rankings.reduce((sum,row)=>sum+row.metrics.totalCommissionKes,0))}</b></div></div>
      </section>
    </div>
    <section className="ua-leaderboard"><div className="ua-leader-head"><h3>Branch leaderboard</h3><span className="ua-panel-sub">{rankings.length} universities</span></div>
      {rankings.length ? rankings.map((row,index)=><UniversityRow key={row.universityId} row={row} index={index}/>) : <p className="ua-empty">No university performance records are available yet.</p>}
    </section>
  </section>;
}
