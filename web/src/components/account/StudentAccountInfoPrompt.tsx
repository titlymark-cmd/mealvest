import React, { useEffect, useState } from "react";
import { AlertTriangle, X, CheckCircle2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

type Profile = { phone_number?: string | null; institution?: string | null };

export function StudentAccountInfoPrompt() {
  const { authFetch } = useAuth();
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [institution, setInstitution] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void authFetch("/api/student/profile").then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || "Could not check account information.");
      const profile: Profile = data.profile || {};
      if (!active) return;
      setPhone(profile.phone_number || "");
      setInstitution(profile.institution || "");
      setMissing(!profile.phone_number || !profile.institution?.trim());
    }).catch(() => { if (active) setMissing(false); });
    return () => { active = false; };
  }, [authFetch]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(""); setSaved(false);
    try {
      const response = await authFetch("/api/student/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber: phone.trim(), institution: institution.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || "Could not save account information.");
      setMissing(false); setOpen(false); setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save account information.");
    } finally { setBusy(false); }
  };

  if (!missing && !saved) return null;
  return (
    <>
      {missing ? (
        <button type="button" onClick={() => setOpen(true)} style={{ width: "calc(100% - 28px)", margin: "10px 14px 0", padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, textAlign: "left", borderRadius: 13, border: "1px solid rgba(255,75,75,.5)", background: "rgba(120,20,25,.22)", color: "#ffd6d6", cursor: "pointer" }}>
          <AlertTriangle size={21} color="#ff5555" />
          <span style={{ flex: 1, minWidth: 0 }}><strong style={{ display: "block", color: "#ff7777", fontSize: 13 }}>Account info needed</strong><span style={{ display: "block", fontSize: 12, marginTop: 2 }}>Add your phone number and university name to complete your student profile.</span></span>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#ff9999" }}>Update</span>
        </button>
      ) : (
        <div style={{ margin: "10px 14px 0", padding: "10px 13px", borderRadius: 12, background: "rgba(37,160,95,.12)", color: "#a8efc5", fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle2 size={17} /> Account information saved.</div>
      )}
      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="mv-account-info-title" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.72)", display: "grid", placeItems: "center", padding: 18 }}>
          <form onSubmit={save} style={{ width: "100%", maxWidth: 440, padding: 22, borderRadius: 20, border: "1px solid rgba(255,90,90,.35)", background: "#101a15", color: "#fff", boxShadow: "0 20px 70px rgba(0,0,0,.5)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}><AlertTriangle color="#ff5b5b" /><h2 id="mv-account-info-title" style={{ margin: 0, fontSize: 19 }}>Complete account information</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ border: 0, background: "transparent", color: "#aab8af", padding: 6 }}><X size={20} /></button>
            </div>
            <p style={{ color: "#aab8af", fontSize: 13, lineHeight: 1.5 }}>Please provide the missing details below. You can continue using MealVest after saving them.</p>
            <label style={{ display: "block", marginTop: 16, fontSize: 13, color: "#dbe8df" }}>Phone number<input required value={phone} onChange={e => setPhone(e.target.value)} type="tel" placeholder="07xx xxx xxx" style={fieldStyle} /></label>
            <label style={{ display: "block", marginTop: 13, fontSize: 13, color: "#dbe8df" }}>University name<input required minLength={2} value={institution} onChange={e => setInstitution(e.target.value)} placeholder="Enter your official university name" style={fieldStyle} /></label>
            {error && <p role="alert" style={{ color: "#ff8d8d", fontSize: 12 }}>{error}</p>}
            <button disabled={busy || !phone.trim() || !institution.trim()} type="submit" style={{ width: "100%", marginTop: 18, minHeight: 46, border: 0, borderRadius: 12, background: "#c6f135", color: "#10200d", fontWeight: 800, opacity: busy ? .65 : 1 }}>{busy ? "Saving…" : "Save account information"}</button>
          </form>
        </div>
      )}
    </>
  );
}

const fieldStyle: React.CSSProperties = { display: "block", boxSizing: "border-box", width: "100%", marginTop: 7, minHeight: 44, padding: "10px 12px", borderRadius: 10, border: "1px solid rgba(198,241,53,.22)", background: "#07120c", color: "#fff", fontSize: 15 };
