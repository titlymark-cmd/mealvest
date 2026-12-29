import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock3, CreditCard, RefreshCw, ShieldCheck, UtensilsCrossed, Wallet } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getActiveBudget, type Budget } from "../../services/budgetApi";
import { initializePayment, verifyPayment } from "../../services/paymentsApi";
import { listMyOrders, type Order } from "../../services/ordersApi";
import "./familyDashboard.css";

const kes = (value: string | number) => `KSh ${Number(value || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
const phonePattern = /^(?:\+?254|0)?[17]\d{8}$/;

export default function FamilyDashboardScreen() {
  const { authFetch, user } = useAuth();
  const [parentPhone, setParentPhone] = useState("");
  const [amount, setAmount] = useState("1000");
  const [days, setDays] = useState("7");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [paymentReference, setPaymentReference] = useState<string | null>(null);
  const [paymentState, setPaymentState] = useState<"idle" | "waiting" | "success" | "failed">("idle");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [activeBudget, recentOrders] = await Promise.all([getActiveBudget(authFetch), listMyOrders(authFetch)]);
      setBudget(activeBudget);
      setOrders(recentOrders.filter((order) => order.status === "paid" || order.status === "ready" || order.status === "redeemed").slice(0, 8));
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "Could not load your spending summary." });
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (!paymentReference || paymentState !== "waiting") return;
    let cancelled = false;
    let attempts = 0;
    const check = async () => {
      try {
        const result = await verifyPayment(authFetch, paymentReference);
        if (cancelled) return;
        if (result.status === "success") {
          setPaymentState("success");
          setNotice({ type: "success", text: "Payment confirmed. The student's MealVest budget has been updated." });
          await refresh();
          return;
        }
        if (result.status === "failed") {
          setPaymentState("failed");
          setNotice({ type: "error", text: "The M-PESA payment was not completed. No funds were added." });
          return;
        }
      } catch {
        // A temporary verification/network error must not be treated as a failed payment.
      }
      attempts += 1;
      if (!cancelled && attempts < 30) window.setTimeout(check, 4000);
      else if (!cancelled) setNotice({ type: "info", text: "Still waiting for confirmation. Refresh the page later to check the payment; do not pay again unless the first request has failed." });
    };
    const timer = window.setTimeout(check, 2500);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [authFetch, paymentReference, paymentState, refresh]);

  const spendTotal = useMemo(() => orders.reduce((sum, order) => sum + Number(order.amount || 0), 0), [orders]);

  const requestFunds = async (event: React.FormEvent) => {
    event.preventDefault();
    const numericAmount = Number(amount);
    const numericDays = Number(days);
    if (!phonePattern.test(parentPhone.replace(/[\s-]/g, ""))) {
      setNotice({ type: "error", text: "Enter a valid Kenyan M-PESA number for the parent or sponsor." });
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 100 || numericAmount > 50000) {
      setNotice({ type: "error", text: "Enter an amount between KSh 100 and KSh 50,000." });
      return;
    }
    if (!termsAccepted) {
      setNotice({ type: "error", text: "Please review and accept the payment terms before sending the M-PESA prompt." });
      return;
    }
    if (!Number.isInteger(numericDays) || numericDays < 1 || numericDays > 90) {
      setNotice({ type: "error", text: "Choose between 1 and 90 days for the budget." });
      return;
    }
    setSending(true);
    setNotice(null);
    try {
      const result = await initializePayment(authFetch, {
        amount: numericAmount,
        numberOfDays: numericDays,
        phone: parentPhone.replace(/[\s-]/g, ""),
        email: user?.email || "",
        hotelId: null,
        termsAccepted: true,
      });
      setPaymentReference(result.reference);
      setPaymentState("waiting");
      setNotice({ type: "info", text: result.displayText || "An M-PESA payment prompt has been sent. The parent should confirm it using their M-PESA PIN." });
    } catch (error) {
      setNotice({ type: "error", text: error instanceof Error ? error.message : "Could not send the M-PESA prompt. Please try again." });
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="family-page">
      <header className="family-heading">
        <div>
          <span className="family-eyebrow">MEALVEST · FAMILY SUPPORT</span>
          <h1>Food money, made simple.</h1>
          <p>Ask a parent or sponsor to pay directly by M-PESA. Your confirmed payment goes into your MealVest budget.</p>
        </div>
        <div className="family-heading-icon"><Wallet size={25} /></div>
      </header>

      <section className="family-summary-grid" aria-label="Meal budget summary">
        <article className="family-summary-card family-summary-primary">
          <span>Available in your plan</span>
          <strong>{loading ? "…" : kes(budget?.remaining_amount || 0)}</strong>
          <small>{budget ? `${budget.number_of_days} plan days · ${budget.status}` : "No active meal plan yet"}</small>
        </article>
        <article className="family-summary-card">
          <span>Spent on meals</span>
          <strong>{loading ? "…" : kes(budget?.amount_spent || 0)}</strong>
          <small>Recorded from your active plan</small>
        </article>
      </section>

      <section className="family-content-grid">
        <article className="family-panel family-request-panel">
          <div className="family-panel-heading">
            <div className="family-panel-icon"><ArrowDownLeft size={19} /></div>
            <div><h2>Request money from home</h2><p>We'll send an M-PESA prompt to the payer's phone.</p></div>
          </div>
          <form onSubmit={requestFunds} className="family-payment-form">
            <label htmlFor="family-parent-phone">Parent's M-PESA number</label>
            <input id="family-parent-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} required />
            <label htmlFor="family-amount">Amount needed (KSh)</label>
            <div className="family-amount-input"><span>KSh</span><input id="family-amount" type="number" min="100" max="50000" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
            <div className="family-quick-amounts">
              {[500, 1000, 1500, 2000].map((value) => <button type="button" key={value} className={Number(amount) === value ? "selected" : ""} onClick={() => setAmount(String(value))}>{value.toLocaleString("en-KE")}</button>)}
            </div>
            <label htmlFor="family-days">How many days should this budget cover?</label>
            <select id="family-days" value={days} onChange={(e) => setDays(e.target.value)}>
              {[3, 5, 7, 10, 14, 21, 30].map((value) => <option value={value} key={value}>{value} days</option>)}
            </select>
            <label className="family-terms-check"><input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} /><span>I understand that the parent will be charged the exact amount shown, and funds will be added to my MealVest budget only after the payment provider confirms the transaction.</span></label>
            <div className="family-payment-note"><ShieldCheck size={17} /><span>Payment is only credited after Cyzora confirms the M-PESA transaction. MealVest never treats a screenshot or a button tap as proof of payment.</span></div>
            <button className="family-submit-button" type="submit" disabled={sending || paymentState === "waiting"}>{sending ? "Sending prompt…" : paymentState === "waiting" ? "Waiting for M-PESA confirmation" : "Send M-PESA prompt"}<ArrowUpRight size={17} /></button>
          </form>
          {notice && <div className={`family-notice family-notice-${notice.type}`} role="status">{notice.type === "success" ? <CheckCircle2 size={18} /> : <Clock3 size={18} />}<span>{notice.text}</span></div>}
          {paymentState === "waiting" && <p className="family-reference">Payment reference: {paymentReference}</p>}
          {paymentState === "success" && <button className="family-refresh-button" type="button" onClick={() => { setPaymentState("idle"); setPaymentReference(null); void refresh(); }}>Done · refresh balance</button>}
        </article>

        <article className="family-panel family-spending-panel">
          <div className="family-panel-heading">
            <div className="family-panel-icon"><UtensilsCrossed size={19} /></div>
            <div><h2>Where the money goes</h2><p>Your real MealVest meal purchases.</p></div>
            <button className="family-icon-button" type="button" aria-label="Refresh spending" onClick={() => void refresh()} disabled={loading}><RefreshCw size={16} /></button>
          </div>
          <div className="family-spend-total"><span>Purchases shown</span><strong>{loading ? "…" : kes(spendTotal)}</strong></div>
          <div className="family-meal-list">
            {loading ? <p className="family-empty">Loading your meal activity…</p> : orders.length ? orders.map((order) => (
              <div className="family-meal-row" key={order.id}>
                <div className="family-meal-icon"><CreditCard size={17} /></div>
                <div className="family-meal-copy"><strong>{order.hotel_name || "MealVest hotel"}</strong><span>{new Date(order.created_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" })} · {order.status}</span></div>
                <b>{kes(order.amount)}</b>
              </div>
            )) : <div className="family-empty"><UtensilsCrossed size={23} /><strong>No meal purchases yet</strong><span>Your paid orders will appear here once you start using your plan.</span></div>}
          </div>
          <p className="family-privacy-note">This is the student's authenticated spending view. Share it with your parent when reviewing how the meal budget is being used.</p>
        </article>
      </section>
    </main>
  );
}
