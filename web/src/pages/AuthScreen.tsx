import React, { useState } from "react";
import { Store, QrCode, Wallet, UsersRound, ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { PrimaryButton } from "../components/PrimaryButton";
import { COLORS, FONTS, NEU, RADIUS } from "../styles/theme";
import { LoginFormContent } from "./LoginFormContent";
import { StudentSignupWizard } from "./StudentSignupWizard";
import { HotelSignupWizard } from "./HotelSignupWizard";

type Mode = "login" | "register-student" | "register-hotel" | "register-parent";

/**
 * Login / registration modes share one screen. Parent sign-up is presented
 * separately until the parent account API and verification flow are ready.
 */
export default function AuthScreen({ mode: initialMode }: { mode: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const toLogin = () => setMode("login");
  const toRegister = (role: "student" | "hotel" | "parent") => {
    setMode(role === "hotel" ? "register-hotel" : role === "parent" ? "register-parent" : "register-student");
  };

  return (
    <div className="mv-auth-root">
      <aside className="mv-auth-brand" aria-hidden={false}>
        <Link to="/" aria-label="MEALVEST home" style={{ display: "inline-flex" }}>
          <Logo size="md" />
        </Link>
        <div style={{ marginTop: "auto" }}>
          <h2 style={styles.hero}>Good food, brighter days</h2>
          <p style={styles.heroSub}>Fund a meal plan with hotels you trust and eat well every single day.</p>
          <ol style={styles.steps}>
            {[
              { icon: Store, t: "Pick a hotel you trust" },
              { icon: Wallet, t: "Fund a plan, get a daily amount" },
              { icon: QrCode, t: "Show your meal pass to eat" },
            ].map(({ icon: Icon, t }) => (
              <li key={t} style={styles.step}>
                <span style={styles.stepIcon}>
                  <Icon size={18} color={COLORS.accent} aria-hidden />
                </span>
                {t}
              </li>
            ))}
          </ol>
        </div>
      </aside>

      <main className="mv-auth-pane">
        <div className="mv-auth-mobilelogo">
          <Link to="/" aria-label="MEALVEST home" style={{ display: "inline-flex" }}>
            <Logo size="sm" />
          </Link>
        </div>
        <div key={mode} className="mv-page" style={styles.content}>
          {mode === "login" && <LoginFormContent onSwitchToRegister={toRegister} />}
          {mode === "register-student" && <StudentSignupWizard onSwitchToLogin={toLogin} />}
          {mode === "register-hotel" && <HotelSignupWizard onSwitchToLogin={toLogin} />}
          {mode === "register-parent" && (
            <section style={styles.parentPanel} aria-labelledby="parent-signup-title">
              <span style={styles.parentIcon}><UsersRound size={23} /></span>
              <p style={styles.parentEyebrow}>MEALVEST FOR FAMILIES</p>
              <h1 id="parent-signup-title" style={styles.parentTitle}>Parent sign up</h1>
              <p style={styles.parentDescription}>
                Stay connected to your student's food budget. A parent account will let you add money to their MealVest wallet, follow meal spending and see recent meals — all in one simple dashboard.
              </p>
              <div style={styles.parentFeatures}>
                <span>Top up their food wallet</span>
                <span>Track meal spending</span>
                <span>Stay informed, wherever you are</span>
              </div>
              <p style={styles.parentNotice}>
                Parent account registration is being prepared. You'll be able to create your account and securely link to your student once this feature is enabled.
              </p>
              <PrimaryButton variant="secondary" type="button" showArrow={false} onPress={toLogin}>
                <ArrowLeft size={16} /> Back to sign in
              </PrimaryButton>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  content: { width: "100%", display: "flex", flexDirection: "column", alignItems: "center", margin: "auto 0", minHeight: 0 },
  hero: { margin: 0, fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 38, lineHeight: "46px", color: COLORS.textOnDark, maxWidth: 420 },
  heroSub: { margin: "14px 0 28px", fontFamily: FONTS.body, fontSize: 15, lineHeight: "23px", color: COLORS.textOnDarkMuted, maxWidth: 400 },
  steps: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12, maxWidth: 400 },
  step: { display: "flex", alignItems: "center", gap: 14, padding: "10px 14px", borderRadius: RADIUS.md, backgroundColor: NEU.surfaceDark, boxShadow: NEU.darkRaisedSm, fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 14, color: COLORS.textOnDark },
  stepIcon: { width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#1D1511", boxShadow: NEU.darkInset },
  parentPanel: { width: "100%", maxWidth: 440, display: "flex", flexDirection: "column", alignItems: "flex-start" },
  parentIcon: { width: 48, height: 48, display: "grid", placeItems: "center", borderRadius: 15, color: COLORS.accent, background: "rgba(255,106,0,.12)", marginBottom: 16 },
  parentEyebrow: { margin: "0 0 8px", color: COLORS.accent, fontFamily: FONTS.bodySemibold, fontSize: 11, letterSpacing: ".14em", fontWeight: 700 },
  parentTitle: { margin: 0, color: COLORS.textOnDark, fontFamily: FONTS.displayBold, fontSize: 28, lineHeight: "34px", fontWeight: 800 },
  parentDescription: { margin: "10px 0 18px", color: COLORS.textOnDarkMuted, fontFamily: FONTS.body, fontSize: 14, lineHeight: "1.7" },
  parentFeatures: { width: "100%", display: "grid", gap: 10, marginBottom: 18 },
  parentNotice: { width: "100%", boxSizing: "border-box", padding: "12px 14px", margin: "0 0 20px", borderRadius: RADIUS.md, background: NEU.surfaceDark, color: COLORS.textOnDarkMuted, fontFamily: FONTS.body, fontSize: 12, lineHeight: "1.6" },
};
