import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/authApi";
import { Wallet, ArrowUpRight, CheckCircle2, Clock3, AlertCircle, Users, ShieldCheck } from "lucide-react";

type Relationship = {
  id: string; relationship_label: string; status: "pending" | "active" | "declined" | "revoked";
  student_name: string; student_phone: string; institution?: string | null;
  remaining_amount?: string | null; amount_spent?: string | null;
  daily_limit: string | number; paused: boolean; low_balance_alert: boolean; low_balance_threshold: string | number;
};
type PaymentStart = { reference: string; displayText?: string; studentName: string; amount: number };

async function readBody(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error?.code || "REQUEST_FAILED", data.error?.message || "Request failed.");
  return data;
}

export default function ParentDashboardScreen() {
  const { authFetch, user, logout } = useAuth();
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [studentPhone, setStudentPhone] = useState("");
  const [relationship, setRelationship] = useState("Mother");
  const [linkBusy, setLinkBusy] = useState(false);
  const [amount, setAmount] = useState("500");
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<PaymentStart | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dailyLimit, setDailyLimit] = useState(1000);
  const [paused, setPaused] = useState(false);
  const [lowBalanceAlert, setLowBalanceAlert] = useState(true);
  const [controlsBusy, setControlsBusy] = useState(false);
  const [controlsNotice, setControlsNotice] = useState("");

  const active = relationships.filter((item) => item.status === "active");
  const selected = active.find((item) => item.student_phone === studentPhone) || active[0] || null;

  const loadRelationships = useCallback(async () => {
    try {
      const data = await readBody(await authFetch("/api/family/relationships"));
      const rows: Relationship[] = data.relationships || [];
      setRelationships(rows);
      const firstActive = rows.find((item) => item.status === "active");
      if (firstActive) {
        setStudentPhone((current) => current || firstActive.student_phone);
        setDailyLimit(Number(firstActive.daily_limit ?? 1000));
        setPaused(Boolean(firstActive.paused));
        setLowBalanceAlert(Boolean(firstActive.low_balance_alert));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load family links.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void loadRelationships(); }, [loadRelationships]);

  const requestLink = async (event: React.FormEvent) => {
    event.preventDefault();
    setLinkBusy(true); setError(""); setStatus("");
    try {
      const data = await readBody(await authFetch("/api/family/relationships", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentPhone, relationship }),
      }));
      setStatus(data.relationship.status === "active" ? "This student is already linked." : "Request sent. The student must accept it before you can fund or manage the wallet.");
      setStudentPhone("");
      await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send the family request."); }
    finally { setLinkBusy(false); }
  };

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) { setError("Link a student and wait for them to accept before sending money."); return; }
    setBusy(true); setError(""); setStatus(""); setPayment(null);
    try {
      const data = await readBody(await authFetch("/api/payments/family/initialize", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentPhone: selected.student_phone, amount: Number(amount) }),
      }));
      setPayment(data);
      setStatus("M-PESA prompt sent. Enter your M-PESA PIN on your phone to approve the payment.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to start payment."); }
    finally { setBusy(false); }
  };

  const verify = async () => {
    if (!payment) return;
    setBusy(true); setError("");
    try {
      const data = await readBody(await authFetch("/api/payments/verify/" + encodeURIComponent(payment.reference)));
      setStatus(data.needsReview ? "Payment received but needs MealVest review before wallet credit." :
        data.status === "success" ? "Payment confirmed. The student's wallet has been credited." :
        data.status === "failed" ? "Payment failed. No wallet credit was made." :
        "Payment is still pending. Complete the M-PESA prompt and check again.");
      if (data.status === "success") await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Verification failed."); }
    finally { setBusy(false); }
  };

  const revokeLink = async (relationshipId: string) => {
    if (!window.confirm("Disconnect this student from your family wallet? Their parent controls will be cleared.")) return;
    setError(""); setStatus("");
    try {
      await readBody(await authFetch("/api/family/relationships/" + relationshipId + "/revoke", { method: "PATCH" }));
      setStatus("Family link disconnected. Wallet controls were cleared.");
      await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not disconnect this family link."); }
  };

  const saveControls = async () => {
    if (!selected) return;
    setControlsBusy(true); setControlsNotice(""); setError("");
    try {
      await readBody(await authFetch("/api/family/relationships/" + selected.id + "/controls", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dailyLimit, paused, lowBalanceAlert, lowBalanceThreshold: 300 }),
      }));
      setControlsNotice("Wallet controls saved and enforced by MealVest.");
      await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save wallet controls."); }
    finally { setControlsBusy(false); }
  };

  return <div style={s.page}>
    <header style={s.header}><div><small style={s.eyebrow}>MEALVEST FAMILY</small><h1 style={s.h1}>Parent dashboard</h1><p style={s.muted}>Welcome, {user?.fullName || "Parent"}</p></div><button style={s.logout} onClick={() => void logout()}>Sign out</button></header>
    <section style={s.card}>
      <div style={s.cardHead}><Users size={20}/><div><b>Link a student</b><p style={s.muted}>A student must approve your request before you can view or fund their wallet.</p></div></div>
      <form onSubmit={requestLink}>
        <label style={s.label}>Student's registered MealVest phone number</label>
        <input required value={studentPhone} onChange={e => setStudentPhone(e.target.value)} placeholder="07xx xxx xxx" type="tel" style={s.input}/>
        <label style={s.label}>Relationship</label>
        <select value={relationship} onChange={e => setRelationship(e.target.value)} style={s.input}>
          <option>Mother</option><option>Father</option><option>Guardian</option><option>Other</option>
        </select>
        <button disabled={linkBusy || !studentPhone.trim()} style={s.secondary}>{linkBusy ? "Sending…" : "Send link request"}</button>
      </form>
      <div style={s.links}>
        <b>Family links</b>
        {loading ? <p style={s.muted}>Loading…</p> : relationships.length === 0 ? <p style={s.muted}>No family links yet.</p> :
          relationships.map(item => <div key={item.id} style={s.linkRow}>
            <div><strong>{item.student_name}</strong><small style={s.muted}>{item.institution || "MealVest student"} · {item.relationship_label}</small><small style={s.muted}>Wallet: {item.remaining_amount == null ? "No active plan" : "KSh " + Number(item.remaining_amount).toLocaleString("en-KE")}</small></div>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <span style={{...s.pill, color:item.status==="active"?"#c6f135":"#f4bd70"}}>{item.status}</span>
              {item.status === "active" && <button type="button" onClick={() => void revokeLink(item.id)} style={s.unlink}>Disconnect</button>}
            </div>
          </div>)}
      </div>
    </section>

    <section style={s.card}>
      <div style={s.cardHead}><Wallet size={20}/><div><b>Send money to a linked student</b><p style={s.muted}>Funds go directly into the student's MealVest food wallet after provider verification.</p></div></div>
      {active.length > 0 ? <form onSubmit={start}>
        <label style={s.label}>Student</label>
        <select value={selected?.student_phone || ""} onChange={e => { const phone = e.target.value; setStudentPhone(phone); const choice = active.find(item => item.student_phone === phone); if (choice) { setDailyLimit(Number(choice.daily_limit ?? 1000)); setPaused(Boolean(choice.paused)); setLowBalanceAlert(Boolean(choice.low_balance_alert)); } }} style={s.input}>
          {active.map(item => <option key={item.id} value={item.student_phone}>{item.student_name}</option>)}
        </select>
        <label style={s.label}>Amount (KES)</label>
        <input required min="100" max="50000" step="1" type="number" value={amount} onChange={e => setAmount(e.target.value)} style={s.input}/>
        <p style={s.hint}>Minimum KSh 100 · Maximum KSh 50,000. The M-PESA prompt goes to your registered parent phone.</p>
        <button disabled={busy} style={s.primary}><ArrowUpRight size={17}/>{busy ? "Please wait…" : "Send via M-PESA"}</button>
      </form> : <p style={s.hint}>No accepted student links yet. Send a link request above and ask the student to approve it in their MealVest account.</p>}
      {payment && <div style={s.result}><b>Payment request created</b><p>{payment.studentName} · KSh {payment.amount.toLocaleString("en-KE")}</p><small>Reference: {payment.reference}</small><button disabled={busy} onClick={verify} style={s.verify}><CheckCircle2 size={16}/> Verify payment</button></div>}
      {status && <p role="status" style={s.status}><Clock3 size={16}/>{status}</p>}
      {error && <p role="alert" style={s.error}><AlertCircle size={16}/>{error}</p>}
    </section>

    {selected && <section style={s.card}>
      <div style={s.cardHead}><ShieldCheck size={20}/><div><b>Wallet controls · {selected.student_name}</b><p style={s.muted}>These controls are checked by the server before every meal reservation.</p></div></div>
      <label style={s.label}>Daily spending limit · KSh {dailyLimit.toLocaleString("en-KE")}</label>
      <input aria-label="Daily spending limit" type="range" min="0" max="5000" step="100" value={dailyLimit} onChange={e => setDailyLimit(Number(e.target.value))} style={{width:"100%"}}/>
      <div style={s.controlRow}><span>Low balance alerts</span><input aria-label="Low balance alerts" type="checkbox" checked={lowBalanceAlert} onChange={e => setLowBalanceAlert(e.target.checked)}/></div>
      <div style={s.controlRow}><span>Pause wallet spending</span><input aria-label="Pause wallet spending" type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)}/></div>
      <button disabled={controlsBusy} style={s.secondary} onClick={saveControls}>{controlsBusy ? "Saving…" : "Save wallet controls"}</button>
      {controlsNotice && <p role="status" style={s.status}>{controlsNotice}</p>}
    </section>}
    <p style={s.disclaimer}>Only approve an M-PESA prompt you initiated. MealVest credits a student only after Cyzora confirms the payment with the provider.</p>
  </div>;
}

const s: Record<string, React.CSSProperties> = {
  page:{minHeight:"100%",padding:"28px 18px 60px",maxWidth:760,margin:"0 auto",color:"#f6fff8"},
  header:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:16,marginBottom:24},
  eyebrow:{fontSize:11,letterSpacing:1.5,color:"#a6cf42",fontWeight:700},
  h1:{margin:"8px 0 4px",fontSize:28}, muted:{margin:"4px 0 0",color:"#a6b8aa",fontSize:13},
  logout:{border:"1px solid #36513e",background:"transparent",color:"#dce9df",padding:"9px 14px",borderRadius:10},
  card:{background:"rgba(255,255,255,.045)",border:"1px solid rgba(166,207,66,.2)",borderRadius:20,padding:22,marginBottom:18,boxShadow:"0 16px 40px rgba(0,0,0,.2)"},
  cardHead:{display:"flex",gap:12,alignItems:"center",marginBottom:16},
  label:{display:"block",fontSize:13,fontWeight:650,margin:"16px 0 7px"},
  input:{boxSizing:"border-box",width:"100%",height:48,padding:"0 14px",borderRadius:11,border:"1px solid #3a5741",background:"#0b1b10",color:"#fff",fontSize:16},
  hint:{fontSize:12,color:"#9db4a1",lineHeight:1.5},
  primary:{marginTop:14,width:"100%",height:48,border:0,borderRadius:12,background:"#c6f135",color:"#12200c",fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center",gap:8},
  secondary:{marginTop:14,width:"100%",height:46,border:"1px solid #536c44",borderRadius:12,background:"rgba(198,241,53,.12)",color:"#dfff9a",fontWeight:750},
  result:{marginTop:20,padding:16,borderRadius:12,background:"rgba(198,241,53,.08)",border:"1px solid rgba(198,241,53,.2)"},
  verify:{display:"flex",alignItems:"center",gap:8,marginTop:12,padding:"10px 14px",border:0,borderRadius:9,background:"#c6f135",color:"#12200c",fontWeight:700},
  status:{display:"flex",gap:8,alignItems:"flex-start",color:"#c6f135",fontSize:13,lineHeight:1.5},
  error:{display:"flex",gap:8,color:"#ff9d8b",fontSize:13}, disclaimer:{fontSize:12,lineHeight:1.5,color:"#8da394",marginTop:18},
  links:{marginTop:20,display:"grid",gap:10}, linkRow:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,padding:"12px 0",borderTop:"1px solid rgba(255,255,255,.08)"},
  pill:{fontSize:11,textTransform:"capitalize",fontWeight:800}, unlink:{border:"1px solid #694c43",borderRadius:8,padding:"6px 9px",background:"transparent",color:"#ffc2b3",fontSize:11}, controlRow:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 0",borderBottom:"1px solid rgba(255,255,255,.08)"},
};
