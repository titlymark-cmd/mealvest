import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { Users, CheckCircle2, XCircle, RefreshCw, UserPlus, Share2 } from "lucide-react";

type FamilyRequest = { id: string; parent_name: string; parent_email: string; parent_phone: string; relationship_label: string; created_at: string };

export default function StudentFamilyRequestsScreen() {
  const { authFetch } = useAuth();
  const [requests, setRequests] = useState<FamilyRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await authFetch("/api/family/requests");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not load family requests.");
      setRequests(data.requests || []);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load family requests."); }
    finally { setLoading(false); }
  }, [authFetch]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let cancelled = false;
    authFetch("/api/student/profile").then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not load your contact details.");
      if (!cancelled) setStudentPhone(data.profile?.phone_number || "");
    }).catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : "Could not load your phone number."); });
    return () => { cancelled = true; };
  }, [authFetch]);

  const inviteParent = async () => {
    if (!studentPhone) { setError("Add a mobile number to your student profile before inviting a parent."); return; }
    setInviteBusy(true); setError("");
    const url = new URL("/register/parent", window.location.origin);
    url.searchParams.set("studentPhone", studentPhone);
    try {
      const message = "Join me on MealVest as my parent so you can help fund my meal plan: " + url.toString();
      if (navigator.share) await navigator.share({ title: "Join me on MealVest", text: message, url: url.toString() });
      else {
        await navigator.clipboard.writeText(message);
        setMessage("Parent invitation link copied. Share it with your parent.");
      }
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") setError("Could not share the invitation. Please try again.");
    } finally { setInviteBusy(false); }
  };

  const respond = async (id: string, action: "accept" | "decline") => {
    setBusy(id); setError(""); setMessage("");
    try {
      const response = await authFetch("/api/family/requests/" + id, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not update this request.");
      setMessage(action === "accept" ? "Family link accepted. Your parent can now fund and manage your wallet." : "Family link declined.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update this request."); }
    finally { setBusy(null); }
  };

  return <div style={s.page}>
    <div style={s.header}><Users size={23}/><div><p style={s.eyebrow}>MEALVEST FAMILY</p><h1 style={s.title}>Family requests</h1><p style={s.muted}>Review who can connect to your student wallet.</p></div></div>
    <section style={s.card}>
      <div style={{display:"flex",gap:10,alignItems:"center"}}><UserPlus size={20}/><b>Invite a parent</b></div>
      <p style={s.muted}>Share an invitation with your parent now, or do it later. They can create a parent account, connect to your student wallet, and help fund it.</p>
      <button type="button" style={s.accept} disabled={inviteBusy || !studentPhone} onClick={()=>void inviteParent()}><Share2 size={16}/>{inviteBusy ? "Preparing invite…" : "Invite parent"}</button>
    </section>
    {message && <p role="status" style={s.success}>{message}</p>}
    {error && <p role="alert" style={s.error}>{error}</p>}
    {loading ? <p style={s.muted}>Loading requests…</p> : requests.length === 0 ? <section style={s.card}><b>No pending requests</b><p style={s.muted}>When a parent requests to connect, you can review it here.</p><button style={s.button} onClick={() => void load()}><RefreshCw size={15}/> Refresh</button></section> :
      requests.map(request => <section key={request.id} style={s.card}>
        <b>{request.parent_name}</b><p style={s.muted}>{request.relationship_label} · {request.parent_email} · {request.parent_phone}</p>
        <p style={s.muted}>Only accept if you recognise this person and agree to connect your wallet.</p>
        <div style={s.actions}>
          <button disabled={busy === request.id} style={s.accept} onClick={() => void respond(request.id, "accept")}><CheckCircle2 size={16}/> Accept</button>
          <button disabled={busy === request.id} style={s.decline} onClick={() => void respond(request.id, "decline")}><XCircle size={16}/> Decline</button>
        </div>
      </section>)}
  </div>;
}
const s: Record<string, React.CSSProperties> = {
  page:{maxWidth:680,margin:"0 auto",padding:"28px 18px 70px",color:"#f4fff6"},
  header:{display:"flex",gap:13,alignItems:"flex-start",marginBottom:22}, eyebrow:{margin:0,fontSize:11,letterSpacing:1.5,color:"#c6f135",fontWeight:800},
  title:{margin:"6px 0",fontSize:27}, muted:{color:"#9db4a1",fontSize:13,lineHeight:1.5},
  card:{padding:20,marginBottom:14,borderRadius:18,background:"rgba(255,255,255,.045)",border:"1px solid rgba(198,241,53,.18)"},
  actions:{display:"flex",gap:10,marginTop:16}, accept:{display:"flex",alignItems:"center",gap:7,padding:"11px 16px",border:0,borderRadius:10,background:"#c6f135",color:"#10200d",fontWeight:800},
  decline:{display:"flex",alignItems:"center",gap:7,padding:"11px 16px",border:"1px solid #694c43",borderRadius:10,background:"transparent",color:"#ffc2b3",fontWeight:700},
  button:{display:"flex",alignItems:"center",gap:7,padding:"10px 14px",borderRadius:10,border:"1px solid #4a6348",background:"transparent",color:"#d9f5b0"},
  success:{color:"#c6f135",fontSize:13},error:{color:"#ff9d8b",fontSize:13},
};
