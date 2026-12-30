import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Bell, GraduationCap, RefreshCw, ShoppingBag, Users, X, Eye, Send, MessageCircle, Mail, Smartphone } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminUniversityComparison, AdminComparisonData, UniversityItem } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

const DIRECTORY = [
  "University of Nairobi",
  "Kenyatta University",
  "Jomo Kenyatta University of Agriculture and Technology",
  "Moi University",
  "Maseno University",
  "Egerton University",
  "Jaramogi Oginga Odinga University of Science and Technology",
  "Technical University of Kenya",
  "Technical University of Mombasa",
  "Strathmore University",
  "United States International University-Africa",
  "Mount Kenya University",
  "Daystar University",
  "Catholic University of Eastern Africa",
  "KCA University",
  "Africa Nazarene University",
  "Kabarak University",
  "University of Eldoret",
  "Kisii University",
  "Chuka University",
  "Pwani University",
  "Murang'a University of Technology",
  "Dedan Kimathi University of Technology",
  "South Eastern Kenya University",
  "Maasai Mara University",
  "Laikipia University",
  "Tom Mboya University",
  "Rongo University",
  "Kaimosi Friends University",
  "Co-operative University of Kenya",
];

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const [universities, setUniversities] = useState<UniversityItem[]>([]);
  const [comparison, setComparison] = useState<AdminComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<UniversityItem | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const inviteMessage = selected ? "Hello " + (contactName.trim() || "there") + "! 👋\n\nYou are invited to become the MealVest University Ambassador for " + selected.name + ". Help students on your campus discover easier meal planning, hotel subscriptions and smarter student spending.\n\nGet started at https://mealvest.co.ke\n\nReply here if you are interested and we will guide you through onboarding.\n\nMealVest Team" : "";
  const normalisePhone = (value: string) => { let digits = value.replace(/\D/g, ""); if (digits.startsWith("0")) digits = "254" + digits.slice(1); if (digits.startsWith("7") || digits.startsWith("1")) digits = "254" + digits; return digits; };
  const openWhatsApp = () => { const phone = normalisePhone(contactPhone); if (phone.length < 11 || !phone.startsWith("254")) { window.alert("Enter a valid Kenyan mobile number, e.g. 07XX XXX XXX."); return; } window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(inviteMessage), "_blank", "noopener,noreferrer"); };
  const openEmail = () => { if (!contactEmail.trim()) { window.alert("Add the ambassador's email address first."); return; } window.location.href = "mailto:" + contactEmail.trim() + "?subject=" + encodeURIComponent("MealVest University Ambassador Invitation") + "&body=" + encodeURIComponent(inviteMessage); };
  const openSms = () => { const phone = normalisePhone(contactPhone); if (!phone) { window.alert("Add a mobile number first."); return; } window.location.href = "sms:+" + phone + "?body=" + encodeURIComponent(inviteMessage); };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminUniversityComparison(authFetch);
      setComparison(data);
      setUniversities(data.rankings.map((r) => ({ id: r.universityId, name: r.name, slug: r.slug, county: r.county, town: r.town })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load universities.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  const rankings = comparison?.rankings || [];
  const assigned = rankings.filter((r) => r.metrics.activeHotels > 0 && r.ambassadorName && r.ambassadorName !== "Unassigned").length;
  const totalGmv = rankings.reduce((sum, r) => sum + (r.metrics.totalGmvKes || 0), 0);
  const totalOrders = rankings.reduce((sum, r) => sum + (r.metrics.totalOrders || 0), 0);
  const verifiedStudents = rankings.reduce((sum, r) => sum + (r.metrics.registeredStudents || 0), 0);
  const unassignedStudentAccounts = comparison?.unassignedStudentAccounts ?? 0;
  const shareTotal = totalGmv;
  const maxOrders = Math.max(1, ...rankings.map((r) => r.metrics.totalOrders || 0));
  const chartPoints = rankings.slice(0, 7).map((r, i) => ({ label: r.name.split(" ")[0], orders: r.metrics.totalOrders || 0, x: 34 + i * 88 }));
  const pathPoints = chartPoints.map((p) => p.x + "," + (145 - (p.orders / maxOrders) * 112)).join(" ");
  const rows = useMemo(() => {
    const byId = new Map(rankings.map((r) => [r.universityId, r]));
    return DIRECTORY.map((name) => {
      const found = rankings.find((r) => r.name.trim().toLowerCase() === name.toLowerCase());
      return found ? { id: found.universityId, name: found.name, slug: found.slug, county: found.county, town: found.town } : {
        id: "directory-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      };
    });
  }, [rankings]);
    <style>{`
      .uac-page{--ink:#432718;--muted:#8b7564;display:flex;flex-direction:column;gap:14px;width:100%;min-width:0;color:var(--ink);padding-bottom:18px}
      .uac-hero{position:relative;overflow:hidden;border-radius:0 0 20px 20px;margin:-16px -16px 0;padding:25px 18px 22px;background:radial-gradient(ellipse at 88% 5%,rgba(255,139,0,.48),transparent 42%),linear-gradient(120deg,#32170c,#8e3100 72%,#b64a00);color:#fff8ee}
      .uac-kicker{font-size:10px;letter-spacing:1.5px;font-weight:850;color:#ffc477}.uac-hero h1{font-size:clamp(24px,6vw,32px);line-height:1.12;margin:7px 0 8px;font-weight:900}.uac-hero p{font-size:13px;line-height:1.5;color:#f1d6bf;margin:0}
      .uac-bell{position:absolute;right:18px;top:18px;width:46px;height:46px;border:0;border-radius:50%;background:#2b170f;color:#fff;display:grid;place-items:center}.uac-refresh{margin-top:17px;border:0;border-radius:12px;background:#fffaf2;color:#452414;padding:11px 15px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:800;min-height:42px}
      .uac-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.uac-kpi{background:#fffdf9;border:1px solid #f1e6d9;border-radius:17px;padding:13px;display:flex;align-items:center;gap:10px;min-width:0;min-height:76px;box-shadow:0 4px 14px #4a2a1010}
      .uac-kpi-icon{width:43px;height:43px;flex:0 0 43px;border-radius:50%;display:grid;place-items:center;background:#fff0df;color:#b84c08}.uac-kpi-label{font-size:11px;color:#927d6d;display:block;margin-bottom:3px}.uac-kpi-value{font-size:25px;line-height:1.05;font-weight:900;color:#492817}.uac-kpi-sub{font-size:10px;color:#a94c0b;background:#fff0df;border-radius:20px;padding:4px 7px;display:inline-block;margin-top:5px}
      .uac-card{background:#fffdf9;border:1px solid #f1e6d9;border-radius:17px;padding:14px;box-shadow:0 4px 14px #4a2a1010;min-width:0}.uac-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}.uac-section-head h2{font-size:15px;font-weight:850;margin:0}.uac-pill{font-size:10px;color:#986e4e;background:#fff0df;padding:6px 9px;border-radius:20px;white-space:nowrap}.uac-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:10px;color:#8c7767;margin:8px 0}.uac-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;background:#ce5200}.uac-graph{width:100%;height:auto;display:block}
      .uac-two{display:grid;grid-template-columns:1fr;gap:12px}.uac-donut-wrap{display:flex;align-items:center;gap:10px;min-height:130px}.uac-donut{width:118px;height:118px;flex:0 0 118px}.uac-legend-list{display:grid;gap:7px;min-width:0;flex:1}.uac-legend-row{display:flex;align-items:center;gap:6px;font-size:10px;color:#654832;min-width:0}.uac-legend-row span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.uac-swatch{width:8px;height:8px;border-radius:50%;flex:0 0 8px}.uac-legend-row b{font-size:10px}
      .uac-board{display:flex;flex-direction:column}.uac-board-row{display:grid;grid-template-columns:27px minmax(0,1fr) auto;align-items:center;gap:9px;padding:10px 0;border-bottom:1px solid #f1e8de}.uac-board-row:last-child{border-bottom:0}.uac-rank{width:27px;height:27px;border-radius:8px;background:#f7d8bd;color:#8c3a08;display:grid;place-items:center;font-size:12px;font-weight:900}.uac-rank.first{background:#ce5200;color:white}.uac-board-name{font-size:11px;font-weight:850;line-height:1.3}.uac-board-meta{font-size:9px;color:#9a8574;margin-top:2px}.uac-score-wrap{display:flex;align-items:center;gap:6px}.uac-score-bar{width:70px;height:9px;background:#eee5d9;border-radius:20px;overflow:hidden}.uac-score-fill{height:100%;border-radius:20px;background:#ce5200}.uac-score{font-size:10px;font-weight:850;min-width:32px;text-align:right;color:#70452b}
      .uac-directory{margin-top:0}.uac-directory-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}.uac-directory-top p{font-size:11px;color:#917c6c;margin:4px 0 0}.uac-count{font-size:10px;font-weight:800;color:#a94c0b;background:#fff0df;padding:5px 8px;border-radius:20px;white-space:nowrap}.uac-list{display:flex;flex-direction:column}.uac-row{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #f1e8de;min-width:0}.uac-row:last-child{border-bottom:0}.uac-school{min-width:0;flex:1}.uac-school strong{display:block;font-size:12px;line-height:1.35;color:#4a2a19;overflow-wrap:anywhere}.uac-school span{display:block;font-size:10px;color:#9a8574;margin-top:2px}.uac-actions{display:flex;gap:5px;flex:0 0 auto}.uac-action{border:1px solid #efd9c4;border-radius:9px;background:#fffaf4;color:#8d3c0b;padding:7px 8px;display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800}.uac-action.invite{background:#b84b08;border-color:#b84b08;color:#fff}.uac-error{padding:10px 12px;border-radius:10px;background:#fff0ea;color:#a62e1b;font-size:12px}
      .uac-modal-backdrop{position:fixed;inset:0;background:#1d100bcc;z-index:1000;display:flex;align-items:flex-end;justify-content:center;padding:14px}.uac-modal{width:min(100%,480px);background:#fffaf3;border-radius:20px;padding:18px;color:#432718;box-shadow:0 20px 70px #0005}.uac-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.uac-modal h3{font-size:18px;margin:0 0 6px}.uac-modal p{font-size:12px;line-height:1.5;color:#8b7564;margin:0}.uac-close{border:0;background:#f4e8dc;border-radius:50%;width:34px;height:34px;display:grid;place-items:center;color:#56331f}.uac-note{margin-top:14px;border-radius:12px;background:#fff0df;padding:12px;font-size:12px;line-height:1.5;color:#81400f}.uac-form{display:grid;gap:10px;margin-top:15px}.uac-field{display:grid;gap:5px;font-size:11px;font-weight:750;color:#79563f}.uac-field input{width:100%;box-sizing:border-box;border:1px solid #ead9c8;background:#fff;border-radius:10px;padding:11px 12px;color:#432718;font:inherit;font-size:13px}.uac-send-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:13px}.uac-send{border:0;border-radius:11px;padding:11px 7px;display:flex;align-items:center;justify-content:center;gap:5px;font-size:11px;font-weight:850;min-height:42px}.uac-send.whatsapp{background:#168b4b;color:white}.uac-send.email{background:#fff0df;color:#80400f}.uac-send.sms{background:#eee9ff;color:#563c9d}.uac-send:disabled{opacity:.45}.uac-message{white-space:pre-wrap;margin-top:12px;padding:11px;border:1px solid #efdfcf;border-radius:10px;background:#fff;font-size:11px;line-height:1.5;color:#70513b;max-height:150px;overflow:auto}
      @media(min-width:760px){.uac-hero{border-radius:18px;margin:0;padding:25px}.uac-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}.uac-two{grid-template-columns:1fr 1fr}.uac-score-bar{width:150px}}
      @media(max-width:380px){.uac-donut{width:95px;height:95px;flex-basis:95px}.uac-score-bar{width:45px}.uac-row{gap:7px}.uac-actions{gap:3px}.uac-action{padding:6px;font-size:9px}}
    `}</style> { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Bell, GraduationCap, RefreshCw, ShoppingBag, Users, X, Eye, Send, MessageCircle, Mail, Smartphone } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminUniversityComparison, AdminComparisonData, UniversityItem } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

const DIRECTORY = [
  "University of Nairobi",
  "Kenyatta University",
  "Jomo Kenyatta University of Agriculture and Technology",
  "Moi University",
  "Maseno University",
  "Egerton University",
  "Jaramogi Oginga Odinga University of Science and Technology",
  "Technical University of Kenya",
  "Technical University of Mombasa",
  "Strathmore University",
  "United States International University-Africa",
  "Mount Kenya University",
  "Daystar University",
  "Catholic University of Eastern Africa",
  "KCA University",
  "Africa Nazarene University",
  "Kabarak University",
  "University of Eldoret",
  "Kisii University",
  "Chuka University",
  "Pwani University",
  "Murang'a University of Technology",
  "Dedan Kimathi University of Technology",
  "South Eastern Kenya University",
  "Maasai Mara University",
  "Laikipia University",
  "Tom Mboya University",
  "Rongo University",
  "Kaimosi Friends University",
  "Co-operative University of Kenya",
];

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const [universities, setUniversities] = useState<UniversityItem[]>([]);
  const [comparison, setComparison] = useState<AdminComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<UniversityItem | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const inviteMessage = selected ? "Hello " + (contactName.trim() || "there") + "! 👋\n\nYou are invited to become the MealVest University Ambassador for " + selected.name + ". Help students on your campus discover easier meal planning, hotel subscriptions and smarter student spending.\n\nGet started at https://mealvest.co.ke\n\nReply here if you are interested and we will guide you through onboarding.\n\nMealVest Team" : "";
  const normalisePhone = (value: string) => { let digits = value.replace(/\D/g, ""); if (digits.startsWith("0")) digits = "254" + digits.slice(1); if (digits.startsWith("7") || digits.startsWith("1")) digits = "254" + digits; return digits; };
  const openWhatsApp = () => { const phone = normalisePhone(contactPhone); if (phone.length < 11 || !phone.startsWith("254")) { window.alert("Enter a valid Kenyan mobile number, e.g. 07XX XXX XXX."); return; } window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(inviteMessage), "_blank", "noopener,noreferrer"); };
  const openEmail = () => { if (!contactEmail.trim()) { window.alert("Add the ambassador's email address first."); return; } window.location.href = "mailto:" + contactEmail.trim() + "?subject=" + encodeURIComponent("MealVest University Ambassador Invitation") + "&body=" + encodeURIComponent(inviteMessage); };
  const openSms = () => { const phone = normalisePhone(contactPhone); if (!phone) { window.alert("Add a mobile number first."); return; } window.location.href = "sms:+" + phone + "?body=" + encodeURIComponent(inviteMessage); };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminUniversityComparison(authFetch);
      setComparison(data);
      setUniversities(data.rankings.map((r) => ({ id: r.universityId, name: r.name, slug: r.slug, county: r.county, town: r.town })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load universities.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  const rankings = comparison?.rankings || [];
  const assigned = rankings.filter((r) => r.ambassadorName && r.ambassadorName !== "Unassigned").length;
  const totalGmv = rankings.reduce((sum, r) => sum + (r.metrics.totalGmvKes || 0), 0);
  const avgScore = rankings.length ? Math.round(rankings.reduce((sum, r) => sum + r.metrics.performanceScore, 0) / rankings.length) : 0;
  const topScore = rankings[0]?.metrics.performanceScore || 0;
  const maxScore = Math.max(1, ...rankings.map((r) => r.metrics.performanceScore));
  const shareTotal = rankings.reduce((sum, r) => sum + r.metrics.totalGmvKes, 0);
  const chartPoints = rankings.slice(0, 7).map((r, i) => ({ label: r.name.split(" ")[0], score: r.metrics.performanceScore, x: 34 + i * 88 }));
  const pathPoints = chartPoints.map((p) => p.x + "," + (145 - (p.score / 100) * 112)).join(" ");
  const rows = useMemo(() => {
    const byId = new Map(rankings.map((r) => [r.universityId, r]));
    return DIRECTORY.map((name) => {
      const found = rankings.find((r) => r.name.trim().toLowerCase() === name.toLowerCase());
      return found ? { id: found.universityId, name: found.name, slug: found.slug, county: found.county, town: found.town } : {
        id: "directory-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      };
    });
  }, [rankings]);
    {error && <div className="uac-error" role="alert">{error}</div>}
    {loading && !comparison ? <div className="uac-card" style={{padding:32,display:"flex",justifyContent:"center"}}><Spinner size="large" color="#c94e00"/></div> : <>
      <div className="uac-kpis">
        <div className="uac-kpi"><span className="uac-kpi-icon"><GraduationCap size={22}/></span><div><span className="uac-kpi-label">Partnered universities</span><div className="uac-kpi-value">{comparison?.totalUniversities ?? 0}</div></div></div>
        <div className="uac-kpi"><span className="uac-kpi-icon"><Users size={22}/></span><div><span className="uac-kpi-label">Ambassadors assigned</span><div className="uac-kpi-value">{assigned}</div><span className="uac-kpi-sub">{Math.max(0,(comparison?.totalUniversities ?? 0)-assigned)} partner unassigned</span></div></div>
        <div className="uac-kpi"><span className="uac-kpi-icon"><Activity size={22}/></span><div><span className="uac-kpi-label">Verified students</span><div className="uac-kpi-value">{verifiedStudents}</div><span className="uac-kpi-sub">{unassignedStudentAccounts} accounts have no campus recorded</span></div></div>
        <div className="uac-kpi"><span className="uac-kpi-icon"><ShoppingBag size={22}/></span><div><span className="uac-kpi-label">Orders</span><div className="uac-kpi-value">{totalOrders.toLocaleString("en-KE")}</div><span className="uac-kpi-sub">{rankings.reduce((sum,r)=>sum+r.metrics.completedOrders,0)} redeemed</span></div></div>
      </div>
      <section className="uac-card">
        <div className="uac-section-head"><h2>Orders by University</h2><span className="uac-pill">Verified database totals</span></div>
        <div className="uac-legend"><span><i className="uac-dot"/> Orders</span><span><i className="uac-dot" style={{background:"#e9b77d"}}/> Only Maseno currently has recorded activity</span></div>
        <svg className="uac-graph" viewBox="0 0 640 190" role="img" aria-label="Orders recorded per university">
          {[25,65,105,145].map((y,i)=><g key={y}><line x1="35" y1={y} x2="625" y2={y} stroke="#eee7df" strokeDasharray="3 4"/><text x="26" y={y+3} textAnchor="end" fontSize="9" fill="#9a8b7d">{Math.round(maxOrders*(1-i/3))}</text></g>)}
          <polyline points={pathPoints} fill="none" stroke="#c94e00" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
          {chartPoints.map(p=><g key={p.label}><circle cx={p.x} cy={145-(p.orders/maxOrders)*112} r="5" fill="#fff" stroke="#c94e00" strokeWidth="3"/><text x={p.x} y="169" textAnchor="middle" fontSize="10" fill="#8e7a69">{p.label}</text></g>)}
        </svg>
      </section>
      <div className="uac-two">
        <section className="uac-card">
          <div className="uac-section-head"><div><h2>University Share</h2><div style={{fontSize:10,color:"#927d6d",marginTop:3}}>By transaction value</div></div></div>
          <div className="uac-donut-wrap">
            <svg className="uac-donut" viewBox="0 0 120 120" role="img" aria-label="University transaction value share">
              <circle cx="60" cy="60" r="43" fill="none" stroke="#f1e5d8" strokeWidth="15"/>
              {rankings.slice(0,6).reduce((acc,r,i)=>{const pct=shareTotal>0?r.metrics.totalGmvKes/shareTotal:0;const dash=pct*270;const node=<circle key={r.universityId} cx="60" cy="60" r="43" fill="none" stroke={["#c94e00","#57270d","#e99a00","#d9a16d","#f5d7b9","#a94c0b"][i]} strokeWidth="15" strokeDasharray={dash+" 270"} strokeDashoffset={-acc.offset} transform="rotate(-90 60 60)"/>;return {offset:acc.offset+dash,nodes:[...acc.nodes,node]};},{offset:0,nodes:[] as React.ReactNode[]}).nodes}
              <text x="60" y="57" textAnchor="middle" fontSize="14" fontWeight="800" fill="#492817">{Math.round(totalGmv/1000)}k</text><text x="60" y="70" textAnchor="middle" fontSize="8" fill="#8b7564">KES GMV</text>
            </svg>
            <div className="uac-legend-list">{rankings.slice(0,5).map((r,i)=><div className="uac-legend-row" key={r.universityId}><i className="uac-swatch" style={{background:["#c94e00","#57270d","#e99a00","#d9a16d","#f5d7b9"][i]}}/><span>{r.name}</span><b>{shareTotal?Math.round(r.metrics.totalGmvKes/shareTotal*100):0}%</b></div>)}</div>
          </div>
        </section>
        <section className="uac-card">
          <div className="uac-section-head"><div><h2>Ambassadors</h2><div style={{fontSize:10,color:"#927d6d",marginTop:3}}>Assigned vs unassigned</div></div></div>
          <div className="uac-donut-wrap">
            <svg className="uac-donut" viewBox="0 0 120 120" role="img" aria-label="Assigned and unassigned universities">
              <circle cx="60" cy="60" r="43" fill="none" stroke="#57270d" strokeWidth="15"/>
              {comparison?.totalUniversities ? <circle cx="60" cy="60" r="43" fill="none" stroke="#c94e00" strokeWidth="15" strokeDasharray={(assigned/comparison.totalUniversities*270)+" 270"} transform="rotate(-90 60 60)"/> : null}
              <text x="60" y="57" textAnchor="middle" fontSize="18" fontWeight="800" fill="#492817">{assigned}</text><text x="60" y="70" textAnchor="middle" fontSize="8" fill="#8b7564">Assigned</text>
            </svg>
            <div className="uac-legend-list"><div className="uac-legend-row"><i className="uac-swatch" style={{background:"#c94e00"}}/><span>Assigned</span><b>{assigned}</b></div><div className="uac-legend-row"><i className="uac-swatch" style={{background:"#57270d"}}/><span>Unassigned</span><b>{Math.max(0,(comparison?.totalUniversities ?? 0)-assigned)}</b></div></div>
          </div>
        </section>
      </div>
      <section className="uac-card">
        <div className="uac-section-head"><h2>Partner Activity</h2><span className="uac-pill">{comparison?.totalUniversities ?? 0} partnered</span></div>
        <div className="uac-board">{rankings.slice(0,8).map((r,i)=><div className="uac-board-row" key={r.universityId}><span className={"uac-rank "+(i===0?"first":"")}>{i+1}</span><div><div className="uac-board-name">{r.name}</div><div className="uac-board-meta">{r.metrics.activeHotels > 0 ? "Partnered pilot · " + r.metrics.activeHotels + " active hotel" : "Not partnered"} · {r.metrics.totalOrders} orders</div></div><div className="uac-score-wrap"><div className="uac-score-bar"><div className="uac-score-fill" style={{width:(maxOrders ? r.metrics.totalOrders/maxOrders*100 : 0)+"%",background:r.metrics.totalOrders>0?"#ce5200":"#d9d0c5"}}/></div><span className="uac-score">{r.metrics.totalOrders} orders</span></div></div>)}</div>
      </section>
    </>}
    <section className="uac-card uac-directory">
      <div className="uac-directory-top"><div><div className="uac-section-head" style={{marginBottom:0}}><h2>University Directory</h2></div><p>Inspect universities and invite campus representatives.</p></div><span className="uac-count">{rows.length} universities</span></div>
      <div className="uac-list">{rows.map((item,index)=><article className="uac-row" key={item.id}><span className="uac-rank">{index+1}</span><div className="uac-school"><strong>{item.name}</strong><span>{item.town || item.county || "Kenya"}</span></div><div className="uac-actions"><button className="uac-action" type="button" onClick={()=>setSelected(item)}><Eye size={12}/> Inspect</button><button className="uac-action invite" type="button" onClick={()=>setSelected(item)}><Send size={12}/> Invite</button></div></article>)}</div>
    </section>

