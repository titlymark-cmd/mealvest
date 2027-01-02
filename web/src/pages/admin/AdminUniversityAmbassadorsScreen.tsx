import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, Bell, GraduationCap, RefreshCw, ShoppingBag, Users, X, Eye, Send, MessageCircle, Mail, Smartphone, CheckCircle2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminUniversityComparison, createAdminAmbassadorInvite, markAdminAmbassadorInviteSent, updateAdminAmbassadorMembership, createExistingAccountMembershipApproval, AdminComparisonData, UniversityItem, AdminAmbassadorInviteResult, ExistingAccountMembershipApprovalResult } from "../../services/ambassadorApi";
import { Spinner } from "../../components/Spinner";

const COLORS = ["#c94e00", "#57270d", "#e99a00", "#d9a16d", "#f5d7b9", "#a94c0b"];

export default function AdminUniversityAmbassadorsScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  const [viewingUniversity, setViewingUniversity] = useState<UniversityItem | null>(null);
  const [existingApprovalUniversity, setExistingApprovalUniversity] = useState<UniversityItem | null>(null);
  const [existingAccountName, setExistingAccountName] = useState("");
  const [existingAccountEmail, setExistingAccountEmail] = useState("");
  const [existingAccountPhone, setExistingAccountPhone] = useState("");
  const [existingApprovalReason, setExistingApprovalReason] = useState("");
  const [existingApproval, setExistingApproval] = useState<ExistingAccountMembershipApprovalResult | null>(null);
  const [existingApprovalError, setExistingApprovalError] = useState("");
  const [approvingExisting, setApprovingExisting] = useState(false);
  const [comparison, setComparison] = useState<AdminComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<UniversityItem | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteResult, setInviteResult] = useState<AdminAmbassadorInviteResult | null>(null);
  const [inviteError, setInviteError] = useState("");
  const [inviteStatus, setInviteStatus] = useState<"not_sent" | "pending" | "active">("not_sent");
  const [markingSent, setMarkingSent] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try { setComparison(await fetchAdminUniversityComparison(authFetch)); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load university analytics."); }
    finally { setLoading(false); }
  }, [authFetch]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Keep the pending badge current while the admin invitation dialog remains open.
  useEffect(() => {
    if (!inviteResult?.userId || inviteStatus !== "pending") return;
    const timer = window.setInterval(async () => {
      try {
        const result = await markAdminAmbassadorInviteSent(authFetch, inviteResult.userId);
        if (result.status === "active") setInviteStatus("active");
      } catch {
        // A temporary network failure must not change the saved pending state.
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [authFetch, inviteResult?.userId, inviteStatus]);

  const rankings = useMemo(() => comparison?.rankings ?? [], [comparison]);
  const partnered = rankings.filter(r => r.metrics.activeHotels > 0 || r.metrics.totalOrders > 0);
  const partnerUniversities = rankings.filter(r => r.ambassadorAssignedCount > 0).length;
  const assigned = rankings.reduce((sum, r) => sum + r.ambassadorAssignedCount, 0);
  const activated = rankings.reduce((sum, r) => sum + r.ambassadorActivatedCount, 0);
  const signedIn = rankings.reduce((sum, r) => sum + r.ambassadorLoggedInCount, 0);
  const orders = partnered.reduce((sum, r) => sum + r.metrics.totalOrders, 0);
  const redeemed = partnered.reduce((sum, r) => sum + r.metrics.completedOrders, 0);
  const gmv = partnered.reduce((sum, r) => sum + r.metrics.totalGmvKes, 0);
  const students = partnered.reduce((sum, r) => sum + r.metrics.registeredStudents, 0);
  const unassignedStudents = comparison?.unassignedStudentAccounts ?? 0;
  const maxOrders = Math.max(1, ...rankings.map(r => r.metrics.totalOrders));
  const directory = useMemo(() => rankings.map(r => ({
    id: r.universityId, name: r.name, slug: r.slug, county: r.county, town: r.town, ambassadorAssignedCount: r.ambassadorAssignedCount, ambassadorMembershipCount: r.ambassadorMembershipCount
  })), [rankings]);

  const inviteMessage = selected
    ? `Hello ${contactName.trim() || "there"}! 👋

You have been invited to become the MealVest University Ambassador for ${selected.name}.

Activate your personal dashboard securely using this link: ${inviteResult?.inviteUrl || "[create the invitation first]"}

This personal link expires in 72 hours and can only be used once. You will set your password and PIN during first sign-in.

MealVest Team`
    : "";

  const createInvite = async () => {
    if (!selected || creatingInvite) return;
    setCreatingInvite(true);
    setInviteError("");
    setInviteResult(null);
    try {
      const result = await createAdminAmbassadorInvite(authFetch, {
        universityId: selected.id,
        fullName: contactName,
        email: contactEmail,
        phoneNumber: contactPhone,
      });
      setInviteResult(result);
      setInviteStatus("not_sent");
      if (!result.emailSent) setInviteError(result.emailError || "The account was created, but email delivery failed. Share the activation link manually.");
      await refresh();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Could not create the ambassador invitation.");
    } finally {
      setCreatingInvite(false);
    }
  };

  const markInviteSent = async () => {
    if (!inviteResult || markingSent) return;
    setMarkingSent(true);
    setInviteError("");
    try {
      const result = await markAdminAmbassadorInviteSent(authFetch, inviteResult.userId);
      setInviteStatus(result.status);
      await refresh();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Could not confirm the invitation was sent.");
    } finally {
      setMarkingSent(false);
    }
  };



  const approveExistingAccount = async () => {
    if (!existingApprovalUniversity || approvingExisting) return;
    setApprovingExisting(true);
    setExistingApprovalError("");
    setExistingApproval(null);
    try {
      const result = await createExistingAccountMembershipApproval(authFetch, {
        universityId: existingApprovalUniversity.id,
        fullName: existingAccountName,
        email: existingAccountEmail,
        reason: existingApprovalReason,
      });
      setExistingApproval(result);
      await refresh();
    } catch (err) {
      setExistingApprovalError(err instanceof Error ? err.message : "Could not approve existing student account.");
    } finally {
      setApprovingExisting(false);
    }
  };
  const existingApprovalMessage = existingApproval
    ? `Hello ${existingApproval.fullName},\\n\\nMealVest has approved your existing student account for University Ambassador membership at ${existingApproval.universityName}.\\n\\nTo accept, first sign in to your existing MealVest student account, then open this personal one-time link: ${existingApproval.approvalUrl}\\n\\nYour student account, wallet and transaction history remain unchanged. This link expires in 72 hours and can only be used by the approved account while signed in.\\n\\nMealVest Team`
    : "";
  const shareExistingApproval = (channel: "whatsapp" | "gmail" | "sms") => {
    if (!existingApproval) return;
    if (channel === "gmail") {
      window.open("https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(existingApproval.email) + "&su=" + encodeURIComponent("MealVest Ambassador Membership Approval") + "&body=" + encodeURIComponent(existingApprovalMessage), "_blank", "noopener,noreferrer");
      return;
    }
    const phone = normalisePhone(existingAccountPhone);
    if (!phone.startsWith("254") || phone.length !== 12) { window.alert("Enter a valid Kenyan mobile number to share by WhatsApp or SMS."); return; }
    if (channel === "whatsapp") window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(existingApprovalMessage), "_blank", "noopener,noreferrer");
    else window.location.href = "sms:+" + phone + "?body=" + encodeURIComponent(existingApprovalMessage);
  };

  const manageMembership = async (item: UniversityItem, action: "suspend" | "revoke" | "restore") => {
    const labels = { suspend: "suspend", revoke: "permanently revoke", restore: "restore" };
    const reason = window.prompt(`Reason to ${labels[action]} the ambassador membership at ${item.name} (minimum 8 characters):`);
    if (!reason || reason.trim().length < 8) return;
    if (!window.confirm(`Confirm ${labels[action]} for the ambassador assigned to ${item.name}? The existing student account and ledger will be preserved.`)) return;
    try {
      await updateAdminAmbassadorMembership(authFetch, item.id, action, reason.trim());
      await refresh();
      window.alert(`Ambassador membership ${action === "restore" ? "restored" : action === "suspend" ? "suspended" : "revoked"} successfully. The underlying account and ledger were not deleted.`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not update ambassador membership.");
    }
  };

  const normalisePhone = (value: string) => {
    let digits = value.replace(/\D/g, "");
    if (digits.startsWith("0")) digits = "254" + digits.slice(1);
    if (digits.startsWith("7") || digits.startsWith("1")) digits = "254" + digits;
    return digits;
  };
  const openWhatsApp = () => {
    const phone = normalisePhone(contactPhone);
    if (!phone.startsWith("254") || phone.length !== 12) { window.alert("Enter a valid Kenyan mobile number, e.g. 07XX XXX XXX."); return; }
    window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(inviteMessage), "_blank", "noopener,noreferrer");
  };
  const openEmail = () => {
    if (!contactEmail.trim()) { window.alert("Add the ambassador's email address first."); return; }
    window.open("https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(contactEmail.trim()) + "&su=" + encodeURIComponent("MealVest University Ambassador Invitation") + "&body=" + encodeURIComponent(inviteMessage), "_blank", "noopener,noreferrer");
  };
  const openSms = () => {
    const phone = normalisePhone(contactPhone);
    if (!phone.startsWith("254") || phone.length !== 12) { window.alert("Enter a valid Kenyan mobile number first."); return; }
    window.location.href = "sms:+" + phone + "?body=" + encodeURIComponent(inviteMessage);
  };

  return (
    <div className="uac-page">
      <style>{`
        .uac-page{color:#432718;display:flex;flex-direction:column;gap:14px;width:100%;min-width:0;padding-bottom:22px}
        .uac-hero{position:relative;border-radius:0 0 20px 20px;margin:-16px -12px 0;padding:25px 18px 22px;background:radial-gradient(ellipse at 88% 5%,rgba(255,139,0,.48),transparent 42%),linear-gradient(120deg,#32170c,#8e3100 72%,#b64a00);color:#fff8ee}
        .uac-kicker{font-size:10px;letter-spacing:1.5px;font-weight:850;color:#ffc477}.uac-hero h1{font-size:clamp(24px,6vw,32px);line-height:1.12;margin:7px 0 8px;font-weight:900}.uac-hero p{font-size:13px;line-height:1.5;color:#f1d6bf;margin:0;max-width:520px}
        .uac-bell{position:absolute;right:18px;top:18px;width:44px;height:44px;border:0;border-radius:50%;background:#2b170f;color:#fff;display:grid;place-items:center}.uac-refresh{margin-top:17px;border:0;border-radius:12px;background:#fffaf2;color:#452414;padding:11px 15px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:800;min-height:42px}
        .uac-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.uac-kpi{background:#fffdf9;border:1px solid #f1e6d9;border-radius:18px;padding:14px;display:flex;align-items:center;gap:10px;min-width:0;min-height:78px;box-shadow:0 4px 14px #4a2a1010}.uac-kpi-icon{width:43px;height:43px;flex:0 0 43px;border-radius:50%;display:grid;place-items:center;background:#fff0df;color:#b84c08}.uac-kpi-label{font-size:11px;color:#927d6d;display:block;margin-bottom:3px}.uac-kpi-value{font-size:25px;line-height:1.05;font-weight:900;color:#492817;overflow-wrap:anywhere}.uac-kpi-sub{font-size:10px;color:#a94c0b;background:#fff0df;border-radius:20px;padding:4px 7px;display:inline-block;margin-top:5px}
        .uac-card{background:#fffdf9;border:1px solid #f1e6d9;border-radius:18px;padding:15px;box-shadow:0 4px 14px #4a2a1010;min-width:0}.uac-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}.uac-head h2{font-size:15px;font-weight:850;margin:0;color:#432718!important}.uac-name{color:#432718!important}.uac-note{color:#765b47!important}.uac-row .uac-meta{color:#806b59!important}.uac-pill{font-size:10px;color:#986e4e;background:#fff0df;padding:6px 9px;border-radius:20px;white-space:nowrap}.uac-chart{width:100%;height:auto;display:block}.uac-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:stretch}
        .uac-donut-wrap{display:flex;align-items:center;gap:8px;min-height:118px}.uac-donut{width:88px;height:88px;flex:0 0 88px}.uac-legend{display:grid;gap:7px;min-width:0;flex:1}.uac-legend-row{display:flex;align-items:center;gap:5px;font-size:9px;color:#654832;min-width:0}.uac-legend-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.uac-swatch{width:8px;height:8px;border-radius:50%;flex:0 0 8px}
        .uac-list{display:flex;flex-direction:column}.uac-row{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:9px;padding:12px 0;border-bottom:1px solid #f1e8de;min-width:0}.uac-row>div:nth-child(2){min-width:0}.uac-row .uac-name{overflow-wrap:anywhere;word-break:normal;white-space:normal}.uac-row .uac-meta{overflow-wrap:anywhere}.uac-actions{flex-wrap:nowrap;align-items:center}.uac-actions .uac-action{white-space:nowrap;min-height:38px}.uac-row:last-child{border-bottom:0}.uac-rank{width:27px;height:27px;border-radius:8px;background:#f7d8bd;color:#8c3a08;display:grid;place-items:center;font-size:12px;font-weight:900}.uac-rank.first{background:#ce5200;color:white}.uac-name{font-size:11px;font-weight:850;line-height:1.3}.uac-meta{font-size:9px;color:#9a8574;margin-top:2px}.uac-score{display:flex;align-items:center;gap:6px;font-size:10px;font-weight:850;color:#70452b}.uac-track{width:70px;height:8px;background:#eee5d9;border-radius:20px;overflow:hidden}.uac-fill{height:100%;background:#ce5200;border-radius:20px}
        .uac-actions{display:flex;gap:5px}.uac-action{border:1px solid #efd9c4;border-radius:9px;background:#fffaf4;color:#8d3c0b;padding:7px 8px;display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800}.uac-action.primary{background:#b84b08;border-color:#b84b08;color:#fff}.uac-note{font-size:11px;color:#917c6c;line-height:1.5;margin:4px 0 12px}.uac-error{padding:11px 13px;border-radius:11px;background:#fff0ea;color:#a62e1b;font-size:12px}
        .uac-backdrop{position:fixed;inset:0;background:#1d100bcc;z-index:1000;display:flex;align-items:flex-end;justify-content:center;padding:14px}.uac-modal{width:min(100%,480px);background:#fffaf3;border-radius:20px;padding:18px;color:#432718;box-shadow:0 20px 70px #0005;max-height:90vh;overflow:auto}.uac-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.uac-modal h3{font-size:18px;margin:0 0 6px}.uac-modal p{font-size:12px;line-height:1.5;color:#8b7564;margin:0}.uac-close{border:0;background:#f4e8dc;border-radius:50%;width:34px;height:34px;display:grid;place-items:center;color:#56331f}.uac-form{display:grid;gap:10px;margin-top:15px}.uac-field{display:grid;gap:5px;font-size:11px;font-weight:750;color:#79563f}.uac-field input{width:100%;box-sizing:border-box;border:1px solid #ead9c8;background:#fff;border-radius:10px;padding:11px 12px;color:#432718;font:inherit;font-size:13px}.uac-send-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:13px}.uac-send{border:0;border-radius:11px;padding:11px 5px;display:flex;align-items:center;justify-content:center;gap:5px;font-size:11px;font-weight:850;min-height:42px}.uac-send.whatsapp{background:#168b4b;color:white}.uac-send.email{background:#fff0df;color:#80400f}.uac-send.sms{background:#eee9ff;color:#563c9d}.uac-message{white-space:pre-wrap;margin-top:12px;padding:11px;border:1px solid #efdfcf;border-radius:10px;background:#fff;font-size:11px;line-height:1.5;color:#70513b;max-height:150px;overflow:auto}
        @media(min-width:760px){.uac-hero{border-radius:18px;margin:0;padding:25px}.uac-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}.uac-two{grid-template-columns:1fr 1fr}.uac-donut{width:112px;height:112px;flex-basis:112px}.uac-track{width:130px}}
        @media(max-width:520px){.uac-row{grid-template-columns:28px minmax(0,1fr) auto;gap:7px}.uac-actions .uac-action:not(.uac-view){display:none}.uac-actions .uac-view{padding:9px 10px;font-size:11px}.uac-name{font-size:12px;line-height:1.35}.uac-meta{font-size:10px}}\n        @media(max-width:380px){.uac-two{grid-template-columns:1fr}.uac-donut{width:92px;height:92px;flex-basis:92px}.uac-track{width:45px}.uac-actions{gap:3px}.uac-action{padding:6px;font-size:9px}}
      `}</style>
      <section className="uac-hero">
        <span className="uac-kicker">CENTRAL ADMINISTRATION</span>
        <button className="uac-bell" type="button" aria-label="Notifications"><Bell size={19}/></button>
        <h1>University Analytics</h1>
        <p>Verified performance across partnered campuses. Unpartnered universities remain at zero.</p>
        <button className="uac-refresh" type="button" onClick={() => void refresh()} disabled={loading}><RefreshCw size={17}/> {loading ? "Refreshing…" : "Refresh"}</button>
      </section>

      {error && <div className="uac-error" role="alert">{error}</div>}
      {loading && !comparison ? <div className="uac-card" style={{display:"flex",justifyContent:"center",padding:30}}><Spinner size="large" color="#c94e00"/></div> : <>
        <div className="uac-kpis">
          <div className="uac-kpi"><span className="uac-kpi-icon"><GraduationCap size={22}/></span><div><span className="uac-kpi-label">Partnered universities</span><div className="uac-kpi-value">{partnerUniversities}</div></div></div>
          <div className="uac-kpi"><span className="uac-kpi-icon"><Users size={22}/></span><div><span className="uac-kpi-label">Ambassadors assigned</span><div className="uac-kpi-value">{assigned}</div><span className="uac-kpi-sub">{activated} activated · {signedIn} signed in</span></div></div>
          <div className="uac-kpi"><span className="uac-kpi-icon"><Activity size={22}/></span><div><span className="uac-kpi-label">Verified students</span><div className="uac-kpi-value">{students}</div><span className="uac-kpi-sub">{unassignedStudents} accounts without campus</span></div></div>
          <div className="uac-kpi"><span className="uac-kpi-icon"><ShoppingBag size={22}/></span><div><span className="uac-kpi-label">Orders</span><div className="uac-kpi-value">{orders.toLocaleString("en-KE")}</div><span className="uac-kpi-sub">{redeemed} redeemed · KSh {Math.round(gmv).toLocaleString("en-KE")} GMV</span></div></div>
        </div>

        <section className="uac-card">
          <div className="uac-head"><h2>Orders by University</h2><span className="uac-pill">Verified totals</span></div>
          <svg className="uac-chart" viewBox="0 0 640 190" role="img" aria-label="Orders recorded per university">
            {Array.from({ length: 4 }, (_, i) => <g key={i}><line x1="35" y1={145-i*38} x2="625" y2={145-i*38} stroke="#eee7df" strokeDasharray="3 4"/><text x="26" y={148-i*38} textAnchor="end" fontSize="9" fill="#9a8b7d">{Math.round(maxOrders*i/3)}</text></g>)}
            {rankings.length ? rankings.slice(0,7).map((r,i) => <g key={r.universityId}><rect x={39+i*86} y={145-(r.metrics.totalOrders/maxOrders)*112} width="26" height={(r.metrics.totalOrders/maxOrders)*112} rx="5" fill={r.metrics.totalOrders ? COLORS[i%COLORS.length] : "#e7ddd2"}/><text x={52+i*86} y="166" textAnchor="middle" fontSize="10" fill="#8e7a69">{r.name.split(" ")[0]}</text></g>) : <text x="320" y="92" textAnchor="middle" fontSize="12" fill="#8e7a69">No university records yet</text>}
          </svg>
        </section>

        <div className="uac-two">
          <section className="uac-card"><div className="uac-head"><div><h2>University Share</h2><div className="uac-meta">By recorded transaction value</div></div></div>
            <div className="uac-donut-wrap">
              <svg className="uac-donut" viewBox="0 0 120 120" role="img" aria-label="University transaction value share">
                <circle cx="60" cy="60" r="43" fill="none" stroke="#f1e5d8" strokeWidth="15"/>
                {(() => {let offset=0;return partnered.map((r,i)=>{const pct=gmv>0?r.metrics.totalGmvKes/gmv:0;const dash=pct*270;const node=<circle key={r.universityId} cx="60" cy="60" r="43" fill="none" stroke={COLORS[i%COLORS.length]} strokeWidth="15" strokeDasharray={dash+" 270"} strokeDashoffset={-offset} transform="rotate(-90 60 60)"/>;offset+=dash;return node;});})()}
                <text x="60" y="57" textAnchor="middle" fontSize="14" fontWeight="800" fill="#492817">{Math.round(gmv).toLocaleString("en-KE")}</text><text x="60" y="70" textAnchor="middle" fontSize="8" fill="#8b7564">KES GMV</text>
              </svg>
              <div className="uac-legend">{partnered.length ? partnered.map((r,i)=><div className="uac-legend-row" key={r.universityId}><i className="uac-swatch" style={{background:COLORS[i%COLORS.length]}}/><span>{r.name}</span><b>{gmv?Math.round(r.metrics.totalGmvKes/gmv*100):0}%</b></div>) : <span className="uac-meta">No partnered activity yet.</span>}</div>
            </div>
          </section>
          <section className="uac-card"><div className="uac-head"><div><h2>Ambassadors</h2><div className="uac-meta">Assigned vs unassigned partner campuses</div></div></div>
            <div className="uac-donut-wrap">
              <svg className="uac-donut" viewBox="0 0 120 120" role="img" aria-label="Ambassador assignment share">
                <circle cx="60" cy="60" r="43" fill="none" stroke="#57270d" strokeWidth="15"/>
                {partnered.length>0 && <circle cx="60" cy="60" r="43" fill="none" stroke="#c94e00" strokeWidth="15" strokeDasharray={(assigned/partnered.length*270)+" 270"} transform="rotate(-90 60 60)"/>}
                <text x="60" y="57" textAnchor="middle" fontSize="18" fontWeight="800" fill="#492817">{assigned}</text><text x="60" y="70" textAnchor="middle" fontSize="8" fill="#8b7564">Assigned</text>
              </svg>
              <div className="uac-legend"><div className="uac-legend-row"><i className="uac-swatch" style={{background:"#c94e00"}}/><span>Assigned</span><b>{assigned}</b></div><div className="uac-legend-row"><i className="uac-swatch" style={{background:"#57270d"}}/><span>Unassigned</span><b>{Math.max(0,partnered.length-assigned)}</b></div></div>
            </div>
          </section>
        </div>

        <section className="uac-card"><div className="uac-head"><h2>Partner Activity</h2><span className="uac-pill">{partnered.length} partnered</span></div>
          <div className="uac-list">{partnered.length ? partnered.map((r,i)=><div className="uac-row" key={r.universityId}><span className={"uac-rank "+(i===0?"first":"")}>{i+1}</span><div><div className="uac-name">{r.name}</div><div className="uac-meta">{[r.town,r.county].filter(Boolean).join(", ") || "Kenya"} · {r.metrics.activeHotels} active hotels · {r.metrics.totalOrders} orders</div></div><div className="uac-score"><span className="uac-track"><i className="uac-fill" style={{display:"block",width:(r.metrics.totalOrders/maxOrders*100)+"%"}}/></span>{r.metrics.totalOrders}</div></div>) : <p className="uac-meta">No partnered university activity has been recorded yet.</p>}</div>
        </section>
      </>}

      <section className="uac-card"><div className="uac-head"><h2>University Directory</h2><span className="uac-pill">{directory.length} listed</span></div><p className="uac-note">Invite a campus representative. Unpartnered universities are listed here but are not counted as partners.</p>
        <div className="uac-list">{directory.map((item,index)=>{const isPartner=partnered.some(r=>r.universityId===item.id);return <div className="uac-row" key={item.id}><span className={"uac-rank "+(isPartner?"first":"")}>{index+1}</span><div><div className="uac-name" style={{display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>{item.name}{item.ambassadorAssignedCount > 0 && <span title="Partnered university" aria-label="Partnered university" style={{display:"inline-flex",alignItems:"center",gap:3,color:"#16834a",fontSize:9,fontWeight:850}}><CheckCircle2 size={13} strokeWidth={2.8}/> Partnered</span>}</div><div className="uac-meta">{[item.town,item.county].filter(Boolean).join(", ") || "Not yet partnered"}</div></div><div className="uac-actions"><button className="uac-action uac-view" type="button" onClick={()=>setViewingUniversity(item)}><Eye size={13}/> View</button><button className="uac-action primary" type="button" onClick={()=>{setSelected(item);setContactName("");setContactPhone("");setContactEmail("");setInviteResult(null);setInviteError("");setInviteStatus("not_sent");}}><Send size={13}/> Invite</button></div></div>;})}</div>
      </section>

      {viewingUniversity && <div className="uac-backdrop" role="presentation" onClick={()=>setViewingUniversity(null)}><section className="uac-modal" role="dialog" aria-modal="true" aria-label="University ambassador controls" onClick={e=>e.stopPropagation()}>
        <div className="uac-modal-head"><div><h3>{viewingUniversity.name}</h3><p>University ambassador administration</p></div><button className="uac-close" type="button" onClick={()=>setViewingUniversity(null)} aria-label="Close"><X size={17}/></button></div>
        <div className="uac-form">
          <button className="uac-send email" type="button" onClick={()=>navigate(`/ambassador/overview?universityId=${encodeURIComponent(viewingUniversity.id)}&adminView=1`)}>Open ambassador dashboard</button>
          {(viewingUniversity.ambassadorAssignedCount ?? 0) === 0 && <button className="uac-send email" type="button" onClick={()=>{const item=viewingUniversity;setViewingUniversity(null);setExistingApprovalUniversity(item);setExistingAccountName("");setExistingAccountEmail("");setExistingAccountPhone("");setExistingApprovalReason("");setExistingApproval(null);setExistingApprovalError("");}}>Approve existing student account</button>}
          {(viewingUniversity.ambassadorAssignedCount ?? 0) === 0 && <button className="uac-send email" type="button" onClick={()=>{const item=viewingUniversity;setViewingUniversity(null);setSelected(item);setContactName("");setContactPhone("");setContactEmail("");setInviteResult(null);setInviteError("");setInviteStatus("not_sent");}}>Invite ambassador · WhatsApp / Gmail / SMS</button>}
          {(viewingUniversity.ambassadorMembershipCount ?? 0) > 0 && <>
            <button className="uac-send email" type="button" onClick={()=>{void manageMembership(viewingUniversity,"suspend");}}>Suspend membership</button>
            <button className="uac-send email" type="button" onClick={()=>{void manageMembership(viewingUniversity,"revoke");}}>Revoke membership</button>
            <button className="uac-send email" type="button" onClick={()=>{void manageMembership(viewingUniversity,"restore");}}>Restore membership</button>
          </>}
          <button className="uac-send" style={{background:"#eee5dc",color:"#432718"}} type="button" onClick={()=>setViewingUniversity(null)}>Back to university directory</button>
          <p className="uac-note">Membership controls preserve the existing MealVest account and ledger. Each change requires an administrator reason.</p>
        </div>
      </section></div>}

      {existingApprovalUniversity && <div className="uac-backdrop" role="presentation" onClick={()=>setExistingApprovalUniversity(null)}><section className="uac-modal" role="dialog" aria-modal="true" aria-label="Approve existing student account" onClick={e=>e.stopPropagation()}>
        <div className="uac-modal-head"><div><h3>Approve existing student account</h3><p>{existingApprovalUniversity.name}</p></div><button className="uac-close" type="button" onClick={()=>setExistingApprovalUniversity(null)} aria-label="Close"><X size={17}/></button></div>
        <p className="uac-note">Use this when the student already has a MealVest login but has no meal plan or profile access. No duplicate account is created and no phone-number match is required.</p>
        <div className="uac-form">
          <label className="uac-field">Student's full name<input value={existingAccountName} onChange={e=>setExistingAccountName(e.target.value)} placeholder="Full name"/></label>
          <label className="uac-field">Email on their existing MealVest account<input type="email" value={existingAccountEmail} onChange={e=>setExistingAccountEmail(e.target.value)} placeholder="Existing login email"/></label>
          <label className="uac-field">WhatsApp / SMS number for sharing (optional)<input type="tel" value={existingAccountPhone} onChange={e=>setExistingAccountPhone(e.target.value)} placeholder="07XX XXX XXX"/></label>
          <label className="uac-field">Administrator approval reason<textarea value={existingApprovalReason} onChange={e=>setExistingApprovalReason(e.target.value)} placeholder="Why is this existing student being approved?" rows={3}/></label>
          <button className="uac-send email" style={{width:"100%"}} type="button" onClick={()=>void approveExistingAccount()} disabled={approvingExisting || !existingAccountName.trim() || !existingAccountEmail.trim() || existingApprovalReason.trim().length<8}>{approvingExisting ? "Issuing secure approval…" : "Approve account & issue acceptance link"}</button>
          {existingApprovalError && <div className="uac-error" role="alert">{existingApprovalError}</div>}
          {existingApproval && <>
            <div className="uac-message"><b>{existingApproval.fullName}</b> · {existingApproval.universityName}<br/>Existing account located. Administrator approval recorded.<br/>Membership is still pending until the student signs in and accepts.<br/>Expires: {new Date(existingApproval.expiresAt).toLocaleString()}<br/><br/>{existingApproval.approvalUrl}</div>
            <div className="uac-send-grid"><button className="uac-send whatsapp" type="button" onClick={()=>shareExistingApproval("whatsapp")} disabled={!existingAccountPhone.trim()}><MessageCircle size={15}/> WhatsApp</button><button className="uac-send email" type="button" onClick={()=>shareExistingApproval("gmail")}><Mail size={15}/> Gmail</button><button className="uac-send sms" type="button" onClick={()=>shareExistingApproval("sms")} disabled={!existingAccountPhone.trim()}><Smartphone size={15}/> Messages</button></div>
            <div className="uac-message">{existingApprovalMessage}</div>
          </>}
          <p className="uac-note">The link is single-use and expires after 72 hours. Acceptance requires the approved student to be signed in to the matching existing MealVest account. Their student role, wallet and ledger are preserved.</p>
        </div>
      </section></div>}
      {selected && <div className="uac-backdrop" role="presentation" onClick={()=>setSelected(null)}><section className="uac-modal" role="dialog" aria-modal="true" aria-label="Invite university ambassador" onClick={e=>e.stopPropagation()}>
        <div className="uac-modal-head"><div><h3>Invite an ambassador</h3><p>{selected.name}</p></div><button className="uac-close" type="button" onClick={()=>setSelected(null)} aria-label="Close"><X size={17}/></button></div>
        <p className="uac-note">Create the ambassador account first. A personal, single-use activation link will then be available to share by WhatsApp, Gmail or SMS.</p>
        <div className="uac-form">
          <label className="uac-field">Full name<input value={contactName} onChange={e=>setContactName(e.target.value)} placeholder="Ambassador's name"/></label>
          <label className="uac-field">WhatsApp / mobile number<input type="tel" value={contactPhone} onChange={e=>setContactPhone(e.target.value)} placeholder="07XX XXX XXX"/></label>
          <label className="uac-field">Email address<input type="email" value={contactEmail} onChange={e=>setContactEmail(e.target.value)} placeholder="name@example.com"/></label>
          <button className="uac-send email" style={{width:"100%",marginTop:4}} type="button" onClick={() => void createInvite()} disabled={creatingInvite || !contactName.trim() || !contactPhone.trim() || !contactEmail.trim()}>{creatingInvite ? "Creating secure account…" : "Create account & issue activation link"}</button>
          {inviteError && <div className="uac-error" role="alert">{inviteError}</div>}
          {inviteResult && <><div className="uac-message"><b>{inviteResult.fullName}</b> · {inviteResult.universityName}<br/>{inviteResult.emailSent ? "Activation email sent." : "Email not sent."}<br/>{inviteResult.inviteUrl ? inviteResult.inviteUrl : "No active link is available. Use resend after resolving email configuration."}<br/><b>Invitation status: {inviteStatus === "active" ? "ACTIVE — activation verified" : inviteStatus === "pending" ? "PENDING — awaiting ambassador activation" : "LINK ISSUED — awaiting your confirmation"}</b></div><button className="uac-send email" style={{width:"100%",marginTop:8}} type="button" onClick={() => void markInviteSent()} disabled={markingSent || !inviteResult.inviteUrl}>{markingSent ? "Saving…" : inviteStatus === "not_sent" ? "Done — I have sent the link" : "Check activation status"}</button></>}
          <div className="uac-send-grid"><button className="uac-send whatsapp" type="button" onClick={openWhatsApp} disabled={!contactPhone.trim() || !inviteResult?.inviteUrl}><MessageCircle size={15}/> WhatsApp</button><button className="uac-send email" type="button" onClick={openEmail} disabled={!contactEmail.trim() || !inviteResult?.inviteUrl}><Mail size={15}/> Gmail</button><button className="uac-send sms" type="button" onClick={openSms} disabled={!contactPhone.trim() || !inviteResult?.inviteUrl}><Smartphone size={15}/> Messages</button></div>
          <div className="uac-message">{inviteMessage}</div>
          <p className="uac-note">Activation links are single-use and expire after 72 hours. The ambassador sets their own password and PIN; no credentials are sent in messages.</p>
        </div>
      </section></div>}
    </div>
  );
}
