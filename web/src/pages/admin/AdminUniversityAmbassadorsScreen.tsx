import React, { useCallback, useEffect, useState } from "react";
import { GraduationCap, RefreshCw, Check, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchUniversities, UniversityItem } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const [universities, setUniversities] = useState<UniversityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchUniversities(authFetch);
      setUniversities(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load universities.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  const partnered = (item: UniversityItem) => {
    const row = item as UniversityItem & { partnered?: boolean; isPartnered?: boolean; partnershipStatus?: string };
    return row.partnered === true || row.isPartnered === true || ["partnered", "active", "approved"].includes(String(row.partnershipStatus || "").toLowerCase());
  };

  return <section className="ua-page">
    <style>{`
      .ua-page{box-sizing:border-box;display:flex;flex-direction:column;gap:16px;width:100%;max-width:100%;min-width:0;overflow:hidden;color:#342016}
      .ua-intro{box-sizing:border-box;width:100%;min-width:0;padding:20px 22px;border-radius:18px;background:radial-gradient(ellipse at 90% 0%,rgba(255,145,39,.45),transparent 45%),linear-gradient(125deg,#24130D,#71300D);color:#fff8ee;display:flex;align-items:center;justify-content:space-between;gap:14px}
      .ua-intro-copy{min-width:0;flex:1}
      .ua-kicker{font-size:10px;font-weight:850;letter-spacing:1.4px;color:#ffc16b}
      .ua-intro h2{font-size:clamp(22px,3vw,30px);line-height:1.2;margin:7px 0;color:#fff8ee;overflow-wrap:break-word;word-break:normal}
      .ua-intro p{font-size:13px;line-height:1.55;color:rgba(255,248,238,.78);margin:0;max-width:680px;overflow-wrap:break-word;word-break:normal}
      .ua-refresh{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:10px 14px;border:1px solid rgba(255,255,255,.24);border-radius:12px;background:#fff9f0;color:#49230f;font-weight:750;white-space:nowrap}
      .ua-list{box-sizing:border-box;width:100%;min-width:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .ua-row{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;width:100%;padding:15px 16px;border:1px solid #eee2d5;border-radius:14px;background:#fffdf9;box-shadow:0 4px 14px rgba(60,35,18,.05)}
      .ua-row-main{display:flex;align-items:center;gap:11px;min-width:0;flex:1}
      .ua-row-icon{width:36px;height:36px;flex:0 0 36px;display:grid;place-items:center;border-radius:11px;background:#fff0df;color:#a94b12}
      .ua-row-name{min-width:0;flex:1;font-size:14px;line-height:1.45;font-weight:750;color:#402719;white-space:normal;overflow-wrap:anywhere;word-break:normal}
      .ua-status{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:0 0 auto;font-size:11px;font-weight:750;white-space:nowrap}
      .ua-status.yes{color:#168044}.ua-status.no{color:#c53b32}
      .ua-empty{padding:18px;border:1px dashed #d9cabb;border-radius:14px;background:#fffdf9;color:#806e60;font-size:13px;line-height:1.5}
      .ua-error{padding:12px 14px;border-radius:10px;background:#fff0ea;border:1px solid #f3c5b5;color:#a62e1b;font-size:13px;line-height:1.5}
      .ua-loading{min-height:180px;display:flex;align-items:center;justify-content:center;gap:10px;color:#806e60}
      @media(max-width:680px){.ua-page{gap:12px}.ua-intro{padding:16px;align-items:flex-start;flex-direction:column}.ua-intro-copy{width:100%}.ua-intro p{font-size:13px}.ua-refresh{align-self:flex-start}.ua-list{grid-template-columns:minmax(0,1fr)}.ua-row{padding:14px}.ua-row-name{font-size:14px}}
      @media(min-width:681px){.ua-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `}</style>
    <header className="ua-intro">
      <div className="ua-intro-copy">
        <div className="ua-kicker">CENTRAL ADMINISTRATION</div>
        <h2>University Partnerships</h2>
        <p>Universities available on MealVest and their current partnership status.</p>
      </div>
      <button className="ua-refresh" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>{loading ? "Refreshing…" : "Refresh"}</button>
    </header>
    {error && <p className="ua-error" role="alert">{error}</p>}
    {loading && universities.length === 0 ? <div className="ua-loading"><Spinner size="large" color="#D85B0B"/><span>Loading universities…</span></div> :
      universities.length === 0 ? <p className="ua-empty">No universities are currently available in the university directory.</p> :
      <div className="ua-list">
        {universities.map(item => {
          const hasPartner = partnered(item);
          return <article className="ua-row" key={item.id}>
            <div className="ua-row-main"><span className="ua-row-icon"><GraduationCap size={19}/></span><span className="ua-row-name">{item.name}</span></div>
            <span className={`ua-status ${hasPartner ? "yes" : "no"}`} aria-label={hasPartner ? "Partnered" : "Not partnered"}>
              {hasPartner ? <><Check size={16} strokeWidth={3}/> Partnered</> : <><X size={16} strokeWidth={3}/> Not partnered</>}
            </span>
          </article>;
        })}
      </div>}
  </section>;
}
