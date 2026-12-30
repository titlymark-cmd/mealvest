import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Bell, GraduationCap, RefreshCw, ShoppingBag, Users, X, Eye, Send, MessageCircle, Mail, Smartphone } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchUniversities, UniversityItem } from "../../services/ambassadorApi";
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
      setUniversities(await fetchUniversities(authFetch));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load universities.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const byName = new Map(universities.map((u) => [u.name.trim().toLowerCase(), u]));
    return DIRECTORY.map((name) => byName.get(name.toLowerCase()) || {
      id: `directory-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    });
  }, [universities]);

  return <section className="uac-page">
    <style>{`
      .uac-page{--ink:#432718;--muted:#8b7564;--orange:#cf5100;--cream:#fff8ec;display:flex;flex-direction:column;gap:15px;width:100%;min-width:0;color:var(--ink);padding-bottom:18px}
      .uac-hero{position:relative;overflow:hidden;border-radius:0 0 20px 20px;margin:-16px -16px 0;padding:22px 18px 20px;background:radial-gradient(ellipse at 88% 5%,rgba(255,139,0,.48),transparent 42%),linear-gradient(120deg,#32170c,#8e3100 72%,#b64a00);color:#fff8ee}
      .uac-kicker{font-size:10px;letter-spacing:1.5px;font-weight:850;color:#ffc477}
      .uac-hero h1{font-size:clamp(22px,5vw,30px);line-height:1.12;margin:7px 0 5px;font-weight:850}
      .uac-hero p{font-size:13px;line-height:1.5;color:#f1d6bf;margin:0;max-width:520px}
      .uac-bell{position:absolute;right:18px;top:18px;width:46px;height:46px;border:0;border-radius:50%;background:#2b170f;color:#fff;display:grid;place-items:center;box-shadow:0 5px 15px #1c0d0870}
      .uac-refresh{margin-top:15px;border:0;border-radius:12px;background:#fffaf2;color:#452414;padding:11px 15px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:800;min-height:42px}
      .uac-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .uac-kpi{background:#fffdf9;border:1px solid #f1e6d9;border-radius:15px;padding:13px;display:flex;align-items:center;gap:10px;min-width:0;box-shadow:0 4px 14px #4a2a1010}
      .uac-kpi-icon{width:40px;height:40px;flex:0 0 40px;border-radius:50%;display:grid;place-items:center;background:#fff0df;color:#b84c08}
      .uac-kpi-label{font-size:11px;color:#927d6d;display:block;margin-bottom:2px}
      .uac-kpi-value{font-size:23px;line-height:1.05;font-weight:850;color:#492817}
      .uac-chart,.uac-directory{background:#fffdf9;border:1px solid #f1e6d9;border-radius:16px;padding:14px;box-shadow:0 4px 14px #4a2a1010}
      .uac-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
      .uac-section-head h2{font-size:15px;font-weight:850;margin:0}
      .uac-zero{font-size:10px;color:#986e4e;background:#fff0df;padding:5px 8px;border-radius:20px;white-space:nowrap}
      .uac-chart-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:10px;color:#8c7767;margin:8px 0}
      .uac-dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px;background:#ce5200}
      .uac-graph{width:100%;height:auto;display:block}
      .uac-directory-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}
      .uac-directory-top p{font-size:11px;color:#917c6c;margin:4px 0 0}
      .uac-count{font-size:10px;font-weight:800;color:#a94c0b;background:#fff0df;padding:5px 8px;border-radius:20px;white-space:nowrap}
      .uac-list{display:flex;flex-direction:column}
      .uac-row{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #f1e8de;min-width:0}
      .uac-row:last-child{border-bottom:0}
      .uac-rank{width:25px;height:25px;flex:0 0 25px;border-radius:8px;background:#fff0df;color:#b94c08;display:grid;place-items:center;font-size:11px;font-weight:850}
      .uac-school{min-width:0;flex:1}
      .uac-school strong{display:block;font-size:12px;line-height:1.35;color:#4a2a19;overflow-wrap:anywhere}
      .uac-school span{display:block;font-size:10px;color:#9a8574;margin-top:2px}
      .uac-actions{display:flex;gap:5px;flex:0 0 auto}
      .uac-action{border:1px solid #efd9c4;border-radius:9px;background:#fffaf4;color:#8d3c0b;padding:7px 8px;display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800}
      .uac-action.invite{background:#b84b08;border-color:#b84b08;color:#fff}
      .uac-error{padding:10px 12px;border-radius:10px;background:#fff0ea;color:#a62e1b;font-size:12px}
      .uac-modal-backdrop{position:fixed;inset:0;background:#1d100bcc;z-index:1000;display:flex;align-items:flex-end;justify-content:center;padding:14px}
      .uac-modal{width:min(100%,480px);background:#fffaf3;border-radius:20px;padding:18px;color:#432718;box-shadow:0 20px 70px #0005}
      .uac-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
      .uac-modal h3{font-size:18px;margin:0 0 6px}
      .uac-modal p{font-size:12px;line-height:1.5;color:#8b7564;margin:0}
      .uac-close{border:0;background:#f4e8dc;border-radius:50%;width:34px;height:34px;display:grid;place-items:center;color:#56331f}
      .uac-note{margin-top:14px;border-radius:12px;background:#fff0df;padding:12px;font-size:12px;line-height:1.5;color:#81400f}
      .uac-form{display:grid;gap:10px;margin-top:15px}.uac-field{display:grid;gap:5px;font-size:11px;font-weight:750;color:#79563f}.uac-field input{width:100%;box-sizing:border-box;border:1px solid #ead9c8;background:#fff;border-radius:10px;padding:11px 12px;color:#432718;font:inherit;font-size:13px}
      .uac-send-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:13px}.uac-send{border:0;border-radius:11px;padding:11px 7px;display:flex;align-items:center;justify-content:center;gap:5px;font-size:11px;font-weight:850;min-height:42px}.uac-send.whatsapp{background:#168b4b;color:white}.uac-send.email{background:#fff0df;color:#80400f}.uac-send.sms{background:#eee9ff;color:#563c9d}.uac-send:disabled{opacity:.45}.uac-message{white-space:pre-wrap;margin-top:12px;padding:11px;border:1px solid #efdfcf;border-radius:10px;background:#fff;font-size:11px;line-height:1.5;color:#70513b;max-height:150px;overflow:auto}
      @media(min-width:760px){.uac-hero{border-radius:18px;margin:0;padding:24px}.uac-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}.uac-row{padding:13px 2px}}
      @media(max-width:380px){.uac-action{padding:7px 6px;font-size:9px}.uac-row{gap:7px}.uac-school strong{font-size:11px}}
    `}</style>

    <header className="uac-hero">
      <button className="uac-bell" type="button" aria-label="Notifications"><Bell size={20}/></button>
      <div className="uac-kicker">CENTRAL ADMINISTRATION</div>
      <h1>University Analytics</h1>
      <p>Performance across campuses at a glance.</p>
      <button className="uac-refresh" type="button" onClick={() => void load()} disabled={loading}>
        <RefreshCw size={15}/>{loading ? "Refreshing…" : "Refresh"}
      </button>
    </header>

    {error && <div className="uac-error" role="alert">{error}</div>}

    <div className="uac-kpis">
      <div className="uac-kpi"><span className="uac-kpi-icon"><GraduationCap size={21}/></span><div><span className="uac-kpi-label">Universities</span><div className="uac-kpi-value">0</div></div></div>
      <div className="uac-kpi"><span className="uac-kpi-icon"><Users size={21}/></span><div><span className="uac-kpi-label">Ambassadors</span><div className="uac-kpi-value">0</div></div></div>
      <div className="uac-kpi"><span className="uac-kpi-icon"><Activity size={21}/></span><div><span className="uac-kpi-label">Top Score</span><div className="uac-kpi-value">0<small style={{fontSize:11,fontWeight:650}}> /100</small></div></div></div>
      <div className="uac-kpi"><span className="uac-kpi-icon"><ShoppingBag size={21}/></span><div><span className="uac-kpi-label">Orders</span><div className="uac-kpi-value">0</div></div></div>
    </div>

    <section className="uac-chart">
      <div className="uac-section-head"><h2>Orders Trend</h2><span className="uac-zero">No activity yet</span></div>
      <div className="uac-chart-legend"><span><i className="uac-dot"/> Orders</span><span><i className="uac-dot" style={{background:"#e9b77d"}}/> Students</span></div>
      <svg className="uac-graph" viewBox="0 0 640 190" role="img" aria-label="Orders and students trend, currently zero">
        {[25,65,105,145].map((y)=><g key={y}><line x1="42" y1={y} x2="620" y2={y} stroke="#eee7df" strokeDasharray="3 4"/><text x="30" y={y+3} textAnchor="end" fontSize="9" fill="#9a8b7d">0</text></g>)}
        <line x1="42" y1="145" x2="620" y2="145" stroke="#d8c8b9"/>
        <path d="M42 145 L620 145" fill="none" stroke="#c94e00" strokeWidth="2.5" strokeLinecap="round"/>
        <path d="M42 145 L620 145" fill="none" stroke="#e9b77d" strokeWidth="2" strokeDasharray="5 5"/>
        {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=><text key={d} x={42+i*96} y="169" textAnchor="middle" fontSize="10" fill="#8e7a69">{d}</text>)}
      </svg>
    </section>

    <section className="uac-directory">
      <div className="uac-directory-top">
        <div><div className="uac-section-head" style={{marginBottom:0}}><h2>University Directory</h2></div><p>Inspect university details and invite campus representatives.</p></div>
        <span className="uac-count">30 universities</span>
      </div>
      {loading && universities.length === 0 ? <div style={{padding:20,display:"flex",justifyContent:"center"}}><Spinner size="large" color="#c94e00"/></div> : (
        <div className="uac-list">
          {rows.map((item,index)=><article className="uac-row" key={item.id}>
            <span className="uac-rank">{index+1}</span>
            <div className="uac-school"><strong>{item.name}</strong><span>{item.town || item.county || "Kenya"}</span></div>
            <div className="uac-actions">
              <button className="uac-action" type="button" onClick={()=>setSelected(item)}><Eye size={12}/> Inspect</button>
              <button className="uac-action invite" type="button" onClick={()=>setSelected(item)}><Send size={12}/> Invite</button>
            </div>
          </article>)}
        </div>
      )}
    </section>

    {selected && <div className="uac-modal-backdrop" role="presentation" onClick={()=>setSelected(null)}>
      <section className="uac-modal" role="dialog" aria-modal="true" aria-label={selected.name} onClick={e=>e.stopPropagation()}>
        <div className="uac-modal-head"><div><h3>Invite an ambassador</h3><p>{selected.name}</p></div><button className="uac-close" onClick={()=>setSelected(null)} aria-label="Close"><X size={17}/></button></div>
        <div className="uac-note">Add their contact details. WhatsApp is the active invitation channel for now; Gmail and Messages are available as alternatives.</div>
        <div className="uac-form">
          <label className="uac-field">Full name<input value={contactName} onChange={e=>setContactName(e.target.value)} placeholder="Ambassador's name"/></label>
          <label className="uac-field">WhatsApp / mobile number<input type="tel" value={contactPhone} onChange={e=>setContactPhone(e.target.value)} placeholder="07XX XXX XXX"/></label>
          <label className="uac-field">Email address<input type="email" value={contactEmail} onChange={e=>setContactEmail(e.target.value)} placeholder="name@example.com"/></label>
          <div className="uac-send-grid">
            <button className="uac-send whatsapp" type="button" onClick={openWhatsApp} disabled={!contactPhone.trim()}><MessageCircle size={15}/> WhatsApp</button>
            <button className="uac-send email" type="button" onClick={openEmail} disabled={!contactEmail.trim()}><Mail size={15}/> Gmail</button>
            <button className="uac-send sms" type="button" onClick={openSms} disabled={!contactPhone.trim()}><Smartphone size={15}/> Messages</button>
          </div>
          <div className="uac-message">{inviteMessage}</div>
          <p style={{fontSize:10,color:"#927d6d",lineHeight:1.4,margin:"2px 0 0"}}>WhatsApp opens a pre-filled chat. Tap Send in WhatsApp to deliver it. Automatic background sending requires an approved WhatsApp Business API integration.</p>
        </div>
      </section>
    </div>}
  </section>;
}
