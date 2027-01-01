import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Field } from "../components/ui/Field";
import { PasswordField } from "../components/ui/PasswordField";
import { PrimaryButton } from "../components/PrimaryButton";
import { ApiError } from "../services/authApi";
import { COLORS, FONTS, RADIUS } from "../styles/theme";

export function ParentSignupWizard({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const { registerParent } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const invitedStudentPhone = searchParams.get("studentPhone") || "";
  const [fullName,setFullName]=useState("");
  const [email,setEmail]=useState("");
  const [phoneNumber,setPhoneNumber]=useState("");
  const [password,setPassword]=useState("");
  const [pin,setPin]=useState("");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await registerParent({fullName,email:email.trim(),phoneNumber,password,pin});
      // The auth provider applies the new parent session. Navigate explicitly
      // as well so registration never leaves the browser on the public route.
      navigate(invitedStudentPhone ? "/parent?studentPhone=" + encodeURIComponent(invitedStudentPhone) : "/parent", { replace: true });
    } catch(err) {
      setError(err instanceof ApiError?err.message:"Unable to create your parent account. Please try again.");
    } finally {
      setLoading(false);
    }
  };
  return <form onSubmit={submit} style={styles.wrap}>
    <p style={styles.eyebrow}>FAMILY FOOD WALLET</p>
    <h1 style={styles.title}>Create a parent account</h1>
    <p style={styles.subtitle}>Send meal money directly to a student's MealVest wallet. The M-PESA prompt will be sent to your registered phone.</p>
    <Field label="Full name" value={fullName} onChange={setFullName} autoComplete="name" />
    <Field label="Email address" value={email} onChange={setEmail} type="email" autoComplete="email" />
    <Field label="Your M-PESA phone number" value={phoneNumber} onChange={setPhoneNumber} type="tel" inputMode="tel" placeholder="07xx xxx xxx" hint="Use the phone that should receive the M-PESA payment prompt." />
    <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="new-password" />
    <PasswordField label="4-digit PIN" noun="PIN" value={pin} onChange={v=>setPin(v.replace(/[^0-9]/g,"").slice(0,4))} inputMode="numeric" maxLength={4} autoComplete="off" />
    {error&&<p role="alert" style={styles.error}>{error}</p>}
    <PrimaryButton loading={loading} showArrow={false}>Create parent account</PrimaryButton>
    <button type="button" onClick={onSwitchToLogin} style={styles.login}>Already registered? Sign in</button>
  </form>;
}
const styles:Record<string,React.CSSProperties>={wrap:{width:"100%",maxWidth:440,display:"flex",flexDirection:"column",gap:12},eyebrow:{margin:0,color:COLORS.primaryLight,fontFamily:FONTS.bodySemibold,fontSize:11,letterSpacing:1.4},title:{margin:"0 0 2px",fontFamily:FONTS.displayBold,fontSize:28,color:COLORS.textOnDark},subtitle:{margin:"0 0 12px",fontFamily:FONTS.body,fontSize:14,lineHeight:"21px",color:COLORS.textOnDarkMuted},error:{margin:0,padding:12,borderRadius:RADIUS.sm,background:"rgba(229,72,46,.12)",color:"#FF9A82"},login:{border:0,background:"transparent",color:COLORS.primaryLight,minHeight:44,fontFamily:FONTS.bodySemibold,cursor:"pointer"}};
