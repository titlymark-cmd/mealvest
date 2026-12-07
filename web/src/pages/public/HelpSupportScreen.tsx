import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Lock, MessageSquare, Receipt, QrCode, Wallet, LifeBuoy, Clock } from "lucide-react";
import { PublicShell } from "../../components/public/PublicShell";

/**
 * Public Help & support page, linked from the site footer.
 *
 * Its job is to be the one honest answer to "how do I get help?" before
 * someone is signed in: it explains the in-app route (Profile > Help &
 * support) instead of pretending there is a phone line or email, because the
 * product has no public contact details. Signed-in students land on the real
 * ticket screens; everyone else is sent to sign in first.
 */
export default function HelpSupportScreen() {
  useEffect(() => {
    document.title = "Help & support — MEALVEST";
  }, []);

  return (
    <PublicShell>
      <div className="mv-container">
        <header className="mvp-pagehead">
          <span className="mvp-eyebrow">Help &amp; support</span>
          <h1 className="mvp-h2" style={{ fontSize: "clamp(30px, 6vw, 46px)" }}>
            Something not working? Tell us.
          </h1>
          <p className="mvp-lead">
            Support runs inside the app so your conversation, the order you are asking about and your replies stay in one place. Open a
            request and follow it from your profile.
          </p>
        </header>

        <div className="mvp-help-grid">
          <section className="mvp-help-card" aria-labelledby="help-start">
            <span className="mvp-help-icon" aria-hidden><MessageSquare size={20} /></span>
            <h2 id="help-start">Open a request</h2>
            <ol className="mvp-help-steps">
              <li>Sign in to your MEALVEST account.</li>
              <li>Go to <strong>Profile</strong> &rarr; <strong>Help &amp; support</strong>.</li>
              <li>Choose a topic, describe what happened, and attach the order if there is one.</li>
            </ol>
            <div className="mvp-help-actions">
              <Link className="mvp-cta mvp-cta--primary" to="/student/support">
                Open support <ArrowRight size={16} aria-hidden />
              </Link>
              <Link className="mvp-cta mvp-cta--secondary" to="/login">
                Sign in first
              </Link>
            </div>
            <p className="mvp-help-note">
              Not signed in? Use <strong>Sign in first</strong>; whether support is open depends on your account type, and a student account
              always has it under Profile.
            </p>
          </section>

          <section className="mvp-help-card" aria-labelledby="help-topics">
            <span className="mvp-help-icon" aria-hidden><LifeBuoy size={20} /></span>
            <h2 id="help-topics">What we can help with</h2>
            <ul className="mvp-help-list">
              <li><Wallet size={16} aria-hidden /> Payments, top-ups and refunds</li>
              <li><QrCode size={16} aria-hidden /> Meal passes and QR codes that will not scan</li>
              <li><Receipt size={16} aria-hidden /> A wrong charge or a missing order</li>
              <li><MessageSquare size={16} aria-hidden /> A hotel, a meal, or your meal plan</li>
              <li><Lock size={16} aria-hidden /> Signing in, your PIN, or your account</li>
            </ul>
          </section>

          <section className="mvp-help-card" aria-labelledby="help-time">
            <span className="mvp-help-icon" aria-hidden><Clock size={20} /></span>
            <h2 id="help-time">What to expect</h2>
            <p className="mvp-help-body">
              Requests are answered in the order they arrive. You will get an in-app and push notification when support replies, so you do
              not need to keep the page open. You can reply on the same request or mark it fixed when it is solved.
            </p>
            <p className="mvp-help-safety">
              <Lock size={15} aria-hidden /> MEALVEST support will never ask for your PIN, your password or a one-time code. Anyone who
              does is not us.
            </p>
          </section>
        </div>

        <p className="mvp-help-foot">
          Hotel partner or member of staff? Use the support desk your account was issued for. A student on a university campus can also
          ask their MEALVEST ambassador, who can escalate the request.
        </p>
      </div>
    </PublicShell>
  );
}
