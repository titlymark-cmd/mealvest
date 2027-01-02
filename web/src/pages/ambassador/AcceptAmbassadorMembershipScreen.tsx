import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { acceptExistingAccountMembership } from "../../services/ambassadorApi";

export default function AcceptAmbassadorMembershipScreen() {
  const { authFetch, user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"working" | "success" | "error">("working");
  const [message, setMessage] = useState("Checking your signed-in MealVest account and one-time approval…");
  const token = params.get("token") || "";

  useEffect(() => {
    let alive = true;
    if (!token) {
      setStatus("error");
      setMessage("This membership link is missing its approval token. Ask the MealVest administrator to issue a new link.");
      return;
    }
    void acceptExistingAccountMembership(authFetch, token).then(result => {
      if (!alive) return;
      setStatus("success");
      setMessage(`Welcome, ${result.fullName}. Your ambassador membership for ${result.universityName} is now active. Your student account and ledger remain unchanged.`);
    }).catch(err => {
      if (!alive) return;
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "We could not accept this membership link.");
    });
    return () => { alive = false; };
  }, [authFetch, token]);

  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:22,background:"linear-gradient(145deg,#160d09,#2d160e)",color:"#432718"}}>
    <section style={{width:"min(100%,460px)",background:"#fffaf3",borderRadius:24,padding:26,boxShadow:"0 24px 80px #0006"}}>
      <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:18,color:"#16834a"}}>{status==="success" ? <CheckCircle2 size={28}/> : <ShieldCheck size={28}/>}<strong>MealVest Ambassador Membership</strong></div>
      <h1 style={{fontSize:23,margin:"0 0 12px"}}>{status==="success" ? "Membership activated" : status==="error" ? "Membership not activated" : "Verifying membership"}</h1>
      <p style={{fontSize:15,lineHeight:1.6,color:"#70513b"}}>{message}</p>
      {status==="success" && <button onClick={()=>window.location.assign("/ambassador/overview")} style={{width:"100%",border:0,borderRadius:12,padding:14,marginTop:16,background:"#16834a",color:"white",fontWeight:800}}>Open ambassador dashboard</button>}
      {status==="error" && <p style={{fontSize:12,color:"#8b7564",marginTop:16}}>Make sure you are signed in to the same student account that the administrator approved. The link is single-use and expires after 72 hours.</p>}
      {user && <p style={{fontSize:11,color:"#9a8879",marginTop:18}}>Signed in as {user.email || "your MealVest account"}</p>}
    </section>
  </main>;
}
