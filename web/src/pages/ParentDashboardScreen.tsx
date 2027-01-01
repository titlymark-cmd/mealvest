import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/authApi";
import { Wallet, ArrowRight, CheckCircle2, Clock3, AlertCircle, Users, ShieldCheck, Plus, Eye, EyeOff, Smartphone, Pause, Play, ChevronRight, LogOut, Copy } from "lucide-react";
import logo from "../assets/mealvest-logo.png";

type Relationship = {
  id: string; relationship_label: string; status: "pending" | "active" | "declined" | "revoked";
  student_name: string; student_phone: string; institution?: string | null;
  remaining_amount?: string | null; amount_spent?: string | null;
  daily_limit: string | number; paused: boolean; low_balance_alert: boolean; low_balance_threshold: string | number;
};
type PaymentStart = { reference: string; displayText?: string; studentName: string; amount: number };
type ParentProfile = { full_name: string; email: string; phone_number: string };

async function readBody(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error?.code || "REQUEST_FAILED", data.error?.message || "Request failed.");
  return data;
}
const kes = (value: unknown) => Number(value || 0).toLocaleString("en-KE");

export default function ParentDashboardScreen() {
  const { authFetch, user, logout } = useAuth();
  const [searchParams] = useSearchParams();
  const invitedHotelId = searchParams.get("hotelId") || null;
  const invitedPlanDays = Math.max(1, Math.min(365, Number(searchParams.get("planDays") || 30)));
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [showLink, setShowLink] = useState(false);
  const [studentPhone, setStudentPhone] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const studentPhoneRef = useRef(studentPhone);
  studentPhoneRef.current = studentPhone;
  const [relationship, setRelationship] = useState("Guardian");
  const [editingLimit, setEditingLimit] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [amount, setAmount] = useState(searchParams.get("planAmount") || "500");
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<PaymentStart | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dailyLimit, setDailyLimit] = useState(1000);
  const dailyLimitInputRef = useRef<HTMLInputElement>(null);
  const [paused, setPaused] = useState(false);
  const [lowBalanceAlert, setLowBalanceAlert] = useState(true);
  const [controlsBusy, setControlsBusy] = useState(false);
  const [controlsNotice, setControlsNotice] = useState("");
  const [balanceVisible, setBalanceVisible] = useState(true);
  const [paymentFinished, setPaymentFinished] = useState(false);
  const [parentProfile, setParentProfile] = useState<ParentProfile | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);

  const active = relationships.filter((item) => item.status === "active");
  const selected = active.find((item) => item.student_phone === studentPhone) || active[0] || null;

  const loadRelationships = useCallback(async () => {
    try {
      const data = await readBody(await authFetch("/api/family/relationships"));
      const rows: Relationship[] = data.relationships || [];
      setRelationships(rows);
      const current = rows.find((item) => item.status === "active" && item.student_phone === studentPhoneRef.current)
        || rows.find((item) => item.status === "active");
      if (current) {
        setStudentPhone(current.student_phone);
        setDailyLimit(Number(current.daily_limit ?? 1000));
        setPaused(Boolean(current.paused));
        setLowBalanceAlert(Boolean(current.low_balance_alert));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load family links.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]); // The selected relationship is refreshed after each server action.

  useEffect(() => { void loadRelationships(); }, [loadRelationships]);

  useEffect(() => {
    const invitedPhone = searchParams.get("studentPhone");
    if (!invitedPhone) return;
    setStudentPhone(invitedPhone);
    setShowLink(true);
    setStatus("Your student invited you to MealVest. Confirm their number below to connect your accounts." + (searchParams.get("hotelName") ? " Their selected hotel is " + searchParams.get("hotelName") + "." : ""));
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    authFetch("/api/family/profile").then(readBody).then(data => {
      if (cancelled) return;
      const p: ParentProfile = data.profile;
      setParentProfile(p); setProfileName(p.full_name || user?.fullName || ""); setProfilePhone(p.phone_number || "");
    }).catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : "Could not load parent settings."); });
    return () => { cancelled = true; };
  }, [authFetch, user?.fullName]);

  useEffect(() => {
    if (!payment || paymentFinished) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const data = await readBody(await authFetch("/api/payments/verify/" + encodeURIComponent(payment.reference)));
        if (cancelled) return;
        if (data.status === "success") {
          setStatus("Payment confirmed by the provider. The student's wallet has been credited.");
          setPaymentFinished(true);
          await loadRelationships();
        } else if (data.status === "failed" || data.status === "cancelled" || data.status === "expired") {
          setStatus("The M-PESA request was declined, cancelled or expired. No wallet credit was made.");
          setPaymentFinished(true);
        } else {
          setStatus("M-PESA prompt sent. Waiting for the parent's PIN approval or cancellation…");
          timer = window.setTimeout(poll, 5000);
        }
      } catch (err) {
        if (!cancelled) {
          setStatus(err instanceof Error ? err.message : "Could not confirm the M-PESA request yet.");
          timer = window.setTimeout(poll, 8000);
        }
      }
    };
    timer = window.setTimeout(poll, 4000);
    return () => { cancelled = true; if (timer) window.clearTimeout(timer); };
  }, [payment, paymentFinished, authFetch, loadRelationships]);

  const saveParentProfile = async () => {
    setProfileBusy(true); setError(""); setStatus("");
    try {
      const data = await readBody(await authFetch("/api/family/profile", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: profileName.trim(), phoneNumber: profilePhone.trim() }),
      }));
      setParentProfile(data.profile); setProfileName(data.profile.full_name); setProfilePhone(data.profile.phone_number);
      setProfileEditing(false); setStatus("Parent contact details updated. A changed phone number must be verified before sensitive actions.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update parent contact details."); }
    finally { setProfileBusy(false); }
  };

  const requestLink = async (event: React.FormEvent) => {
    event.preventDefault();
    setLinkBusy(true); setError(""); setStatus("");
    try {
      const data = await readBody(await authFetch("/api/family/relationships", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentPhone, relationship }),
      }));
      setInviteUrl(data.inviteUrl || "");
      setInviteCopied(false);
      setStatus((data.invitationType === "new_student" ? "Invitation saved for an unregistered student. " : "Family request sent to a registered student. ") + (data.sms?.sent ? "MobileSasa accepted the SMS request; confirm delivery on the receiving phone." : "SMS was not accepted: " + (data.sms?.error || "SMS provider is not configured.") + " You can copy the registration link below."));
      await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send the family request."); }
    finally { setLinkBusy(false); }
  };

  const selectStudent = (item: Relationship) => {
    setStudentPhone(item.student_phone);
    setDailyLimit(Number(item.daily_limit ?? 1000));
    setPaused(Boolean(item.paused));
    setLowBalanceAlert(Boolean(item.low_balance_alert));
    setControlsNotice("");
    setPayment(null);
  };

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!selected) { setError("Link a student first, then you can fund their wallet."); return; }
    const amountKes = Number(amount);
    if (!Number.isInteger(amountKes) || amountKes < 100 || amountKes > 50000) {
      setError("Enter an amount between KSh 100 and KSh 50,000.");
      return;
    }
    setBusy(true); setError(""); setStatus(""); setPayment(null); setPaymentFinished(false);
    try {
      const response = await authFetch("/api/payments/family/initialize", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentPhone: selected.student_phone, amount: amountKes, hotelId: invitedHotelId, numberOfDays: invitedPlanDays }),
      });
      const data = await readBody(response);
      if (!data.reference) throw new Error("Cyzora did not return a payment reference. No payment prompt was confirmed.");
      setPayment(data);
      setStatus(data.displayText || "M-PESA request submitted. Check the parent's phone and enter the M-PESA PIN to approve.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start payment. Please try again.");
    } finally { setBusy(false); }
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
      if (data.status === "success") { setPaymentFinished(true); await loadRelationships(); }
      else if (data.status === "failed" || data.status === "cancelled" || data.status === "expired") setPaymentFinished(true);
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
      setEditingLimit(false);
      await loadRelationships();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save wallet controls."); }
    finally { setControlsBusy(false); }
  };

  return <div className="mv-parent-dashboard" style={s.page}>
    <style>{`
      .mv-parent-dashboard { position:relative; isolation:isolate; width:100%; max-width:820px; min-width:0; overflow-x:clip; padding-left:clamp(12px,3.5vw,24px)!important; padding-right:clamp(12px,3.5vw,24px)!important; }
      .mv-parent-dashboard .mv-parent-primary { transition:transform .14s ease,filter .14s ease,box-shadow .14s ease; -webkit-tap-highlight-color:transparent; }
      .mv-parent-dashboard .mv-parent-primary:active:not(:disabled) { transform:scale(.97); filter:brightness(1.12); box-shadow:0 3px 10px rgba(238,76,28,.24); }
      .mv-parent-dashboard .mv-parent-primary:disabled { opacity:.58; }
      .mv-parent-dashboard .mv-parent-watermark { position:absolute; z-index:-1; top:12px; right:12px; width:96px; height:96px; object-fit:contain; opacity:.055; pointer-events:none; filter:grayscale(1); }
      .mv-parent-dashboard .mv-parent-logout { display:grid; place-items:center; width:38px; height:38px; padding:0; border:1px solid rgba(255,174,116,.28); border-radius:50%; background:rgba(255,138,61,.08); color:#ffb16e; cursor:pointer; }
      .mv-parent-dashboard main,.mv-parent-dashboard section,.mv-parent-dashboard form { min-width:0; max-width:100%; }
      .mv-parent-dashboard h1 { font-size:clamp(27px,6vw,42px)!important; overflow-wrap:anywhere; }
      .mv-parent-dashboard h2 { font-size:clamp(19px,4.8vw,25px)!important; line-height:1.2; }
      .mv-parent-dashboard input,.mv-parent-dashboard select { max-width:100%; min-width:0; }
      .mv-parent-dashboard button { max-width:100%; }
      .mv-parent-dashboard .mv-parent-wallet-stats { gap:12px!important; min-width:0; }
      .mv-parent-dashboard .mv-parent-wallet-body { min-width:0; padding:18px clamp(14px,4vw,20px) 20px!important; }
      .mv-parent-dashboard .mv-parent-student-head { min-width:0; flex-wrap:wrap; padding:16px!important; }
      .mv-parent-dashboard .mv-parent-student-name { font-size:clamp(17px,4.5vw,23px)!important; white-space:normal!important; overflow-wrap:anywhere; }
      .mv-parent-dashboard .mv-parent-balance { font-size:clamp(32px,9vw,52px)!important; }
      .mv-parent-dashboard .mv-parent-primary { min-width:0; font-size:clamp(13px,3.6vw,16px)!important; padding:0 14px!important; gap:8px; }
      .mv-parent-dashboard .mv-parent-mini-card { min-width:0; padding:clamp(12px,3.5vw,16px)!important; }
      .mv-parent-dashboard .mv-parent-mini-value { font-size:clamp(18px,5vw,23px)!important; }
      .mv-parent-dashboard .mv-parent-section-head { flex-wrap:wrap; align-items:flex-start!important; }
      .mv-parent-dashboard .mv-parent-link-row { min-width:0; flex-wrap:wrap; gap:10px; }
      .mv-parent-dashboard .mv-parent-link-identity { min-width:0; flex:1 1 180px; }
      .mv-parent-dashboard .mv-parent-link-actions { min-width:0; flex-wrap:wrap; }
      .mv-parent-dashboard .mv-parent-student-select { max-width:100%!important; }
      .mv-parent-dashboard .mv-parent-wallet-stats > div { min-width:0; flex:1 1 135px; }
      
      
      
      
      
      
      .mv-parent-dashboard .mv-parent-section-card { padding:clamp(14px,4vw,18px)!important; }
      @media(max-width:520px) {
        .mv-parent-dashboard { padding-top:0!important; padding-bottom:32px!important; }
        .mv-parent-dashboard header { margin-bottom:4px!important; min-height:38px; }
        .mv-parent-dashboard header { margin-bottom:20px!important; }
        .mv-parent-dashboard .mv-parent-student-head { padding:15px!important; gap:10px!important; flex-wrap:wrap; }
        .mv-parent-dashboard .mv-parent-avatar { width:44px!important; height:44px!important; }
        .mv-parent-dashboard .mv-parent-student-name { font-size:18px!important; }
        .mv-parent-dashboard .mv-parent-wallet-body { padding:15px!important; }
        .mv-parent-dashboard .mv-parent-balance { font-size:clamp(32px,9vw,42px)!important; }
        .mv-parent-dashboard .mv-parent-wallet-stats { display:grid!important; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px!important; }
        .mv-parent-dashboard .mv-parent-wallet-stats > div { display:flex; align-items:flex-start; gap:7px; font-size:12px; }
        .mv-parent-dashboard .mv-parent-wallet-stats b { font-size:13px; }
        .mv-parent-dashboard .mv-parent-wallet-stats small { display:block; font-size:11px; }
        .mv-parent-dashboard .mv-parent-primary { height:49px!important; }
        .mv-parent-dashboard .mv-parent-action-grid { grid-template-columns:1fr!important; gap:10px!important; }
        .mv-parent-dashboard .mv-parent-mini-card { padding:14px!important; }
        .mv-parent-dashboard .mv-parent-mini-value { margin-bottom:6px!important; }
        .mv-parent-dashboard .mv-parent-section-head { flex-wrap:wrap; }
        .mv-parent-dashboard .mv-parent-link-row { align-items:flex-start!important; }
        .mv-parent-dashboard .mv-parent-link-actions { padding-left:46px; }
        .mv-parent-dashboard .mv-parent-student-select { max-width:100%!important; flex:1 1 100%; }
      }
    `}</style>
    <img className="mv-parent-watermark" src={logo} alt="" aria-hidden="true" />
    <header style={s.header}>
      <button className="mv-parent-logout" type="button" aria-label="Log out" title="Log out" onClick={() => void logout()}><LogOut size={18}/></button>
    </header>

    <main>
      <section style={s.intro}>
        <div><small style={s.eyebrow}>PARENT WALLET</small><h1 style={s.h1}>Hi, {user?.fullName?.split(" ")[0] || "Parent"}</h1><p style={s.muted}>Manage student funding and family wallet controls.</p></div>
        <div style={s.introMark}><Users size={25}/></div>
      </section>

      <section style={s.walletCard}>
        <div className="mv-parent-student-head" style={s.studentHead}>
          <div className="mv-parent-avatar" style={s.avatar}><Users size={25}/></div>
          <div style={{minWidth:0,flex:1}}>
            <div className="mv-parent-student-name" style={s.studentName}>{selected?.student_name || "Your student"}</div>
            <div style={s.studentMeta}>{selected ? (selected.institution || "MealVest student") : "Link a student to get started"}</div>
            {selected && <span style={s.linked}><CheckCircle2 size={13}/> Linked</span>}
          </div>
          {active.length > 1 && <select aria-label="Choose student" value={selected?.student_phone || ""} onChange={e => { const item = active.find(row => row.student_phone === e.target.value); if (item) selectStudent(item); }} className="mv-parent-student-select" style={s.studentSelect}>{active.map(item => <option key={item.id} value={item.student_phone}>{item.student_name}</option>)}</select>}
        </div>
        <div className="mv-parent-wallet-body" style={s.walletBody}>
          <div style={s.walletLabel}><Wallet size={18}/> {selected ? selected.student_name + "'s Wallet" : "Student Wallet"}<button type="button" style={s.eye} aria-label={balanceVisible ? "Hide balance" : "Show balance"} onClick={() => setBalanceVisible(v => !v)}>{balanceVisible ? <Eye size={18}/> : <EyeOff size={18}/>}</button></div>
          <div style={s.balanceLabel}>Available balance</div>
          <div className="mv-parent-balance" style={s.balance}>{selected ? (balanceVisible ? "KSh " + kes(selected.remaining_amount) : "KSh ••••••") : "—"}</div>
          <div className="mv-parent-wallet-stats" style={s.walletStats}>
            <div><ShieldCheck size={19}/><span><b>KSh {kes(selected?.daily_limit ?? dailyLimit)}</b><small>Daily limit</small></span></div>
            <div><Wallet size={19}/><span><b>{selected?.paused ? "Paused" : "Active"}</b><small>Wallet status</small></span></div>
          </div>
          <form onSubmit={start}>
            <label style={s.srOnly} htmlFor="parent-fund-amount">Amount in Kenyan shillings</label>
            <input id="parent-fund-amount" type="number" required min="100" max="50000" step="1" value={amount} onChange={e => setAmount(e.target.value)} style={s.amountInput} />
            <button className="mv-parent-primary" type="submit" disabled={busy || !selected || !amount.trim()} style={{...s.primary,opacity:busy || !selected ? .62 : 1,cursor:busy || !selected ? "not-allowed" : "pointer"}}><Smartphone size={20}/>{busy ? "Sending M-PESA prompt…" : "Send via M-PESA"}<ArrowRight size={21}/></button>
          </form>
          <p style={s.hint}>M-PESA prompt is sent to your registered parent phone. Minimum KSh 100 · Maximum KSh 50,000.</p>
          {payment && <div style={s.result}><b>Payment request created</b><p>{payment.studentName} · KSh {kes(payment.amount)}</p><small>Reference: {payment.reference}</small><button type="button" disabled={busy} onClick={verify} style={s.verify}><CheckCircle2 size={16}/> Verify payment</button></div>}
          {(error || status) && <div role="status" aria-live="polite" style={error ? s.error : s.status}>{error ? <AlertCircle size={17}/> : <Clock3 size={17}/>}<span>{error || status}</span></div>}
          {!selected && <p style={s.hint}>Accept a student family-link request before sending an M-PESA payment.</p>}
        </div>
      </section>

      <div className="mv-parent-action-grid" style={s.actionGrid}>
        <section className="mv-parent-mini-card" style={s.miniCard}>
          <div style={s.miniIcon}><ShieldCheck size={21}/></div><div style={s.miniLabel}>Daily spending limit</div>
          {editingLimit && selected ? <>
            <label style={s.label}>Amount per day (KSh)</label>
            <input ref={dailyLimitInputRef} aria-label="Daily spending limit in Kenyan shillings" type="number" inputMode="numeric" min="0" max="50000" step="50" value={dailyLimit} onChange={e => setDailyLimit(Math.min(50000, Math.max(0, Number(e.target.value) || 0)))} style={s.input}/>
            <input aria-label="Adjust daily spending limit" type="range" min="0" max="50000" step="50" value={dailyLimit} onChange={e => setDailyLimit(Number(e.target.value))} style={s.range}/>
            <div style={s.controlRow}><span>Low balance alerts</span><input aria-label="Low balance alerts" type="checkbox" checked={lowBalanceAlert} onChange={e => setLowBalanceAlert(e.target.checked)}/></div>
            <div style={s.controlRow}><span>Pause wallet spending</span><input aria-label="Pause wallet spending" type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)}/></div>
            <button type="button" disabled={controlsBusy} style={s.secondary} onClick={saveControls}>{controlsBusy ? "Saving…" : "Save daily limit"}</button>
            <button type="button" style={s.cancelEdit} disabled={controlsBusy} onClick={() => {setEditingLimit(false);setDailyLimit(Number(selected.daily_limit ?? 1000));}}>Cancel</button>
          </> : <>
            <strong className="mv-parent-mini-value" style={s.miniValue}>KSh {kes(dailyLimit)}</strong>
            <button type="button" style={s.textAction} disabled={!selected} onClick={() => setEditingLimit(true)}>Edit limit <ArrowRight size={15}/></button>
          </>}
        </section>
        <section style={s.miniCard}>
          <div style={s.miniIcon}>{paused ? <Pause size={21}/> : <Play size={21}/>}</div><div style={s.miniLabel}>Wallet funding & spending</div>
          <strong style={s.miniValue}>{paused ? "Paused" : "Active"}</strong>
          <button type="button" style={s.textAction} onClick={() => { setPaused(value => !value); setControlsNotice("Save wallet controls to apply this change."); }}> {paused ? "Resume" : "Pause"} <ArrowRight size={15}/></button>
        </section>
      </div>

      <section id="parent-wallet-controls" className="mv-parent-section-card" style={s.sectionCard}>
        <div className="mv-parent-section-head" style={s.sectionHead}><div><h2>Wallet controls</h2><p>Changes are enforced by MealVest before meal reservations.</p></div><ShieldCheck size={22}/></div>
        {selected ? <>
          {!editingLimit ? <div style={s.controlSummary}><span>Current daily spending limit</span><strong>KSh {kes(dailyLimit)}</strong><button type="button" style={s.secondary} onClick={() => setEditingLimit(true)}>Edit daily limit</button></div> : <>
            <p style={s.hint}>Adjust the daily limit below, then save to apply it to this student wallet.</p>
            <label style={s.label}>Daily spending limit <strong>KSh {kes(dailyLimit)}</strong></label>
            <input ref={dailyLimitInputRef} aria-label="Daily spending limit in Kenyan shillings" type="number" inputMode="numeric" min="0" max="50000" step="50" value={dailyLimit} onChange={e => setDailyLimit(Math.min(50000, Math.max(0, Number(e.target.value) || 0)))} style={s.input}/>
            <input aria-label="Adjust daily spending limit" type="range" min="0" max="50000" step="50" value={dailyLimit} onChange={e => setDailyLimit(Number(e.target.value))} style={s.range}/>
            <div style={s.controlRow}><span>Low balance alerts</span><input aria-label="Low balance alerts" type="checkbox" checked={lowBalanceAlert} onChange={e => setLowBalanceAlert(e.target.checked)}/></div>
            <div style={s.controlRow}><span>Pause wallet spending</span><input aria-label="Pause wallet spending" type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)}/></div>
            <button type="button" disabled={controlsBusy} style={s.secondary} onClick={saveControls}>{controlsBusy ? "Saving…" : "Save wallet controls"}</button>
            <button type="button" style={s.cancelEdit} onClick={() => { setEditingLimit(false); setDailyLimit(Number(selected.daily_limit ?? 1000)); }}>Cancel</button>
          </>}
        </> : <p style={s.hint}>Accept a student link before setting wallet controls.</p>}
      </section>

      <section className="mv-parent-section-card" style={s.sectionCard}>
        <div style={s.sectionHead}><div><h2>Students</h2><p>Linked accounts and approval requests.</p></div><button type="button" style={s.addButton} onClick={() => setShowLink(v => !v)}><Plus size={16}/> Link student</button></div>
        {showLink && <form onSubmit={requestLink} style={s.linkForm}>
          <label style={s.label}>Student's mobile number (registered or not)</label>
          <input required value={studentPhone} onChange={e => setStudentPhone(e.target.value)} placeholder="Student mobile e.g. 07xx xxx xxx" type="tel" style={s.input}/>
          <label style={s.label}>Your relationship</label>
          <select value={relationship} onChange={e => setRelationship(e.target.value)} style={s.input}><option>Mother</option><option>Father</option><option>Guardian</option><option>Other</option></select>
          <button disabled={linkBusy || !studentPhone.trim()} style={s.secondary}>{linkBusy ? "Preparing invitation…" : "Send student invitation"}</button>
          {inviteUrl && <div style={s.inviteLink}><span>Registration link (phone prefilled)</span><button type="button" onClick={() => { void navigator.clipboard.writeText(inviteUrl).then(() => { setInviteCopied(true); setStatus("Registration link copied. Share it with the student."); }).catch(() => setStatus("Copy failed. Long-press the link to copy it.")); }}><Copy size={15}/>{inviteCopied ? "Copied" : "Copy link"}</button><small>{inviteUrl}</small></div>}
        </form>}
        {loading ? <p style={s.hint}>Loading family links…</p> : relationships.length === 0 ? <p style={s.hint}>No family links yet. You can invite a student using their mobile number, even if they have not registered with MealVest.</p> :
          relationships.map(item => <div key={item.id} className="mv-parent-link-row" style={s.linkRow}>
            <div className="mv-parent-link-identity" style={s.linkIdentity}><div style={s.smallAvatar}><Users size={17}/></div><div><b>{item.student_name}</b><small>{item.institution || "MealVest student"} · {item.relationship_label}</small></div></div>
            <div className="mv-parent-link-actions" style={s.linkActions}><span style={{...s.pill,color:item.status==="active"?"#ff9b3d":"#ffc17d"}}>{item.status}</span>{item.status==="active" && <button type="button" onClick={() => void revokeLink(item.id)} style={s.unlink}>Disconnect</button>}<ChevronRight size={16}/></div>
          </div>)}
      </section>

      <section className="mv-parent-section-card" style={s.sectionCard}>
        <div className="mv-parent-section-head" style={s.sectionHead}><div><h2>Profile & contact settings</h2><p>Manage the name and phone number used for parent notifications and M-PESA prompts.</p></div></div>
        {parentProfile && <div style={{display:"grid",gap:10}}>
          <div style={s.controlSummary}><span>Email address</span><strong>{parentProfile.email}</strong><small>Email is your sign-in identifier and cannot be changed here.</small></div>
          {profileEditing ? <>
            <label style={s.label}>Full name</label><input style={s.input} value={profileName} onChange={e=>setProfileName(e.target.value)} autoComplete="name"/>
            <label style={s.label}>Parent mobile number (M-PESA)</label><input style={s.input} type="tel" inputMode="tel" value={profilePhone} onChange={e=>setProfilePhone(e.target.value)} placeholder="07xx xxx xxx" autoComplete="tel"/>
            <button type="button" disabled={profileBusy || !profileName.trim() || !profilePhone.trim()} style={s.secondary} onClick={saveParentProfile}>{profileBusy ? "Saving…" : "Save contact details"}</button>
            <button type="button" style={s.cancelEdit} disabled={profileBusy} onClick={()=>{setProfileEditing(false);setProfileName(parentProfile.full_name);setProfilePhone(parentProfile.phone_number);}}>Cancel</button>
          </> : <>
            <div style={s.controlSummary}><span>Parent name</span><strong>{parentProfile.full_name || "Not set"}</strong><span>Phone number</span><strong>{parentProfile.phone_number || "Not set"}</strong></div>
            <button type="button" style={s.secondary} onClick={()=>setProfileEditing(true)}>Edit contact details</button>
          </>}
        </div>}
      </section>

      {(status || error || controlsNotice) && <div aria-live="polite" style={error ? s.error : s.status}>{error ? <AlertCircle size={17}/> : <Clock3 size={17}/>}<span>{error || status || controlsNotice}</span></div>}
      <p style={s.disclaimer}>Only approve an M-PESA prompt you initiated. MealVest credits a student's wallet only after Cyzora confirms the payment with the provider.</p>
    </main>
  </div>;
}

const s: Record<string, React.CSSProperties> = {
  page:{minHeight:"100%",padding:"0 16px 52px",maxWidth:820,margin:"0 auto",color:"#fcf4ea",background:"radial-gradient(ellipse at 88% 15%,rgba(229,72,46,.16),transparent 42%),linear-gradient(145deg,#1d1511,#2c1610 70%,#1d1511)",fontFamily:"Poppins,system-ui,sans-serif"},
  header:{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:12,marginBottom:4,minHeight:38},
  intro:{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,marginBottom:22},
  eyebrow:{fontSize:11,letterSpacing:2.6,color:"#ff8a3d",fontWeight:800},
  h1:{margin:"5px 0 3px",fontSize:"clamp(32px,7vw,48px)",lineHeight:1.05,fontWeight:850,letterSpacing:-1.2},
  muted:{margin:"5px 0 0",color:"#c4a995",fontSize:13,lineHeight:1.5},
  introMark:{width:48,height:48,borderRadius:16,display:"grid",placeItems:"center",color:"#ff9a48",background:"rgba(255,138,61,.12)",border:"1px solid rgba(255,138,61,.28)"},
  walletCard:{overflow:"hidden",border:"1px solid rgba(255,174,116,.42)",borderRadius:24,background:"linear-gradient(145deg,rgba(75,35,20,.92),rgba(37,23,17,.94))",boxShadow:"0 18px 50px rgba(0,0,0,.28),inset 0 1px rgba(255,225,199,.12)",marginBottom:18},
  studentHead:{display:"flex",alignItems:"center",gap:14,padding:"20px 20px 17px",borderBottom:"1px solid rgba(255,138,61,.2)"},
  avatar:{width:58,height:58,flexShrink:0,borderRadius:"50%",display:"grid",placeItems:"center",color:"#ffe1c7",background:"linear-gradient(145deg,#9c431e,#3b2117)",border:"2px solid #ff8a3d",boxShadow:"0 0 0 4px rgba(255,138,61,.12)"},
  studentName:{fontSize:23,fontWeight:800,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"},
  studentMeta:{fontSize:13,color:"#c4a995",marginTop:2},
  linked:{display:"inline-flex",alignItems:"center",gap:4,fontSize:11,fontWeight:750,color:"#ffb16e",marginTop:5},
  studentSelect:{maxWidth:130,minWidth:90,padding:"8px 6px",borderRadius:10,border:"1px solid rgba(255,138,61,.28)",background:"#2c1b14",color:"#fcf4ea"},
  walletBody:{padding:"18px 20px 20px"},
  walletLabel:{display:"flex",alignItems:"center",gap:9,color:"#ffe1c7",fontWeight:700,fontSize:15},
  eye:{marginLeft:"auto",display:"grid",placeItems:"center",border:0,background:"transparent",color:"#d9b79e",padding:5},
  balanceLabel:{marginTop:20,color:"#d2b8a5",fontSize:14},
  balance:{fontSize:"clamp(38px,10vw,58px)",fontWeight:900,lineHeight:1.12,letterSpacing:-1.5,margin:"2px 0 16px",overflowWrap:"anywhere"},
  walletStats:{display:"flex",flexWrap:"wrap",gap:22,marginBottom:18},
  walletStatsItem:{display:"flex",alignItems:"center",gap:9},
  amountInput:{width:"100%",height:44,boxSizing:"border-box",padding:"0 13px",borderRadius:11,border:"1px solid rgba(255,138,61,.24)",background:"rgba(20,13,10,.55)",color:"#fcf4ea",fontSize:16},
  primary:{marginTop:10,width:"100%",height:56,border:0,borderRadius:999,background:"linear-gradient(100deg,#ff9b22,#f04420)",color:"#fff8ed",fontSize:17,fontWeight:850,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0 18px",boxShadow:"0 8px 24px rgba(238,76,28,.3)"},
  hint:{fontSize:12,color:"#c4a995",lineHeight:1.55},
  result:{marginTop:16,padding:14,borderRadius:14,background:"rgba(255,138,61,.1)",border:"1px solid rgba(255,138,61,.25)"},
  verify:{display:"flex",alignItems:"center",gap:8,marginTop:10,padding:"10px 13px",border:0,borderRadius:10,background:"#ff8a3d",color:"#27150f",fontWeight:800},
  actionGrid:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12,marginBottom:18},
  miniCard:{minWidth:0,padding:16,borderRadius:19,border:"1px solid rgba(255,174,116,.25)",background:"rgba(55,31,22,.75)",boxShadow:"0 10px 24px rgba(0,0,0,.2)"},
  miniIcon:{width:38,height:38,borderRadius:13,display:"grid",placeItems:"center",color:"#ff9b3d",background:"rgba(255,138,61,.13)",marginBottom:10},
  miniLabel:{fontSize:12,color:"#d2b8a5"},
  miniValue:{display:"block",fontSize:23,margin:"3px 0 10px",overflowWrap:"anywhere"},
  textAction:{display:"inline-flex",alignItems:"center",gap:7,padding:"7px 12px",borderRadius:999,border:"1px solid rgba(255,138,61,.38)",background:"transparent",color:"#ff9b3d",fontWeight:750},
  sectionCard:{padding:18,borderRadius:20,border:"1px solid rgba(255,174,116,.23)",background:"rgba(49,29,21,.78)",marginBottom:14},
  sectionHead:{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:12},
  sectionTitle:{fontSize:18,margin:0}, label:{display:"flex",justifyContent:"space-between",gap:12,fontSize:13,fontWeight:700,margin:"14px 0 8px"},
  range:{width:"100%",accentColor:"#ff8a3d"},
  controlRow:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"13px 0",borderBottom:"1px solid rgba(255,225,199,.1)",fontSize:14},
  secondary:{marginTop:14,width:"100%",height:46,border:0,borderRadius:12,background:"linear-gradient(100deg,#ff9b22,#f04420)",color:"#fff8ed",fontWeight:800},
  controlSummary:{display:"grid",gap:10,padding:14,borderRadius:13,background:"rgba(255,138,61,.08)",border:"1px solid rgba(255,138,61,.18)",fontSize:13,color:"#d2b8a5"},
  cancelEdit:{marginTop:8,width:"100%",height:42,border:"1px solid rgba(255,174,116,.25)",borderRadius:11,background:"transparent",color:"#ffcfaa",fontWeight:750},
  inviteLink:{display:"grid",gap:8,marginTop:12,padding:12,borderRadius:12,background:"rgba(255,138,61,.08)",border:"1px solid rgba(255,138,61,.22)",fontSize:12,color:"#ffcfaa"},
  addButton:{display:"inline-flex",alignItems:"center",gap:5,padding:"8px 11px",borderRadius:999,border:"1px solid rgba(255,138,61,.38)",background:"rgba(255,138,61,.08)",color:"#ff9b3d",fontWeight:750,whiteSpace:"nowrap"},
  linkForm:{padding:"4px 0 14px"},
  input:{boxSizing:"border-box",width:"100%",height:46,padding:"0 13px",borderRadius:11,border:"1px solid rgba(255,138,61,.25)",background:"#21150f",color:"#fcf4ea",fontSize:16},
  linkRow:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,padding:"13px 0",borderTop:"1px solid rgba(255,225,199,.09)"},
  linkIdentity:{display:"flex",alignItems:"center",gap:10,minWidth:0},
  smallAvatar:{width:36,height:36,flexShrink:0,borderRadius:"50%",display:"grid",placeItems:"center",color:"#ff9b3d",background:"rgba(255,138,61,.13)"},
  linkActions:{display:"flex",alignItems:"center",gap:8,flexShrink:0},
  pill:{fontSize:11,textTransform:"capitalize",fontWeight:800},
  unlink:{border:"1px solid rgba(255,138,61,.3)",borderRadius:8,padding:"6px 8px",background:"transparent",color:"#ffb58a",fontSize:11},
  status:{display:"flex",gap:9,alignItems:"flex-start",padding:12,borderRadius:12,color:"#ffb16e",background:"rgba(255,138,61,.1)",fontSize:13,lineHeight:1.5},
  error:{display:"flex",gap:9,alignItems:"flex-start",padding:12,borderRadius:12,color:"#ff9b8b",background:"rgba(229,72,46,.12)",fontSize:13,lineHeight:1.5},
  disclaimer:{fontSize:11,lineHeight:1.6,color:"#a98e7b",marginTop:18},
  srOnly:{position:"absolute",width:1,height:1,padding:0,margin:-1,overflow:"hidden",clip:"rect(0,0,0,0)",whiteSpace:"nowrap",border:0},
};
