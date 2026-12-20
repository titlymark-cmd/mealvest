import React, { useMemo, useState } from "react";
import { Bell, Plus, GraduationCap, Wallet, UtensilsCrossed, ChevronRight, Send, X, CheckCircle2, Clock3, TrendingUp, UsersRound, ArrowUpRight, CalendarDays } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import logo from "../../assets/mealvest-logo.png";
import "./familyDashboard.css";

type LinkMode = "child" | "parent";

const weeklySpend = [
  { day: "Mon", amount: 150 },
  { day: "Tue", amount: 180 },
  { day: "Wed", amount: 220 },
  { day: "Thu", amount: 120 },
  { day: "Fri", amount: 250 },
  { day: "Sat", amount: 210 },
  { day: "Sun", amount: 150 },
];

const meals = [
  { name: "Pilau Beef", hotel: "Mama Njoroge Hotel", amount: 180, time: "Today · 1:20 PM", emoji: "🍛" },
  { name: "Chapati & Beans", hotel: "Comrade Kitchen", amount: 120, time: "Today · 8:10 AM", emoji: "🫓" },
  { name: "Chicken Rice", hotel: "Campus Bite", amount: 250, time: "Yesterday · 7:05 PM", emoji: "🍗" },
];

const money = (amount: number) => amount.toLocaleString("en-KE");

export default function FamilyDashboardScreen() {
  const { user } = useAuth();
  const [modal, setModal] = useState<"link" | "topup" | null>(null);
  const [linkMode, setLinkMode] = useState<LinkMode>("child");
  const [contact, setContact] = useState("");
  const [relationship, setRelationship] = useState("Mother");
  const [selectedAmount, setSelectedAmount] = useState("500");
  const [customAmount, setCustomAmount] = useState("");
  const [lowBalanceAlert, setLowBalanceAlert] = useState(true);
  const [pauseWallet, setPauseWallet] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(300);
  const [notice, setNotice] = useState("");

  const name = user?.fullName?.trim().split(/\\s+/)[0] || "Mama Brian";
  const average = useMemo(() => Math.round(1280 / 7), []);

  const closeModal = () => {
    setModal(null);
    setNotice("");
  };

  const openLink = (mode: LinkMode) => {
    setLinkMode(mode);
    setContact("");
    setModal("link");
  };

  const submitLink = (event: React.FormEvent) => {
    event.preventDefault();
    if (!contact.trim()) return;
    setNotice(linkMode === "child"
      ? "Link request preview created. The child must accept before accounts can be linked."
      : "Invitation preview created. Your parent must accept before accounts can be linked.");
  };

  const startTopUp = () => {
    setModal("topup");
    setNotice("M-PESA checkout is a preview in this design. No payment has been initiated.");
  };

  return (
    <div className="family-page">
      <header className="family-header">
        <a className="family-brand" href="/student/home" aria-label="MealVest home">
          <img src={logo} alt="" />
          <span>MEALVEST</span>
        </a>
        <button className="family-bell" type="button" aria-label="Notifications">
          <Bell size={19} />
          <i />
        </button>
      </header>

      <main className="family-content">
        <section className="family-intro">
          <div>
            <p className="family-eyebrow">FAMILY FOOD WALLET</p>
            <h1>Parent Dashboard</h1>
            <p className="family-greeting">Hello, {name === "there" ? "Mama Brian" : name}</p>
          </div>
          <div className="family-intro-icon"><UsersRound size={23} /></div>
        </section>

        <section className="family-section">
          <div className="family-section-heading">
            <div>
              <h2>My Children</h2>
              <p>Keep up with their food wallet</p>
            </div>
            <span className="family-count">1 linked</span>
          </div>

          <div className="family-children-row">
            <article className="family-child-card">
              <div className="family-child-top">
                <div className="family-avatar">B</div>
                <span className="family-active"><i /> Active</span>
              </div>
              <h3>Brian Mwangi</h3>
              <p className="family-child-course"><GraduationCap size={14} /> Maseno University</p>
              <p className="family-child-detail">Computer Science</p>
              <div className="family-child-balance">
                <span>Wallet balance</span>
                <strong>KSh 1,450</strong>
              </div>
            </article>

            <button className="family-add-child" type="button" onClick={() => openLink("child")}>
              <span className="family-add-art" aria-hidden="true">
                <svg viewBox="0 0 64 64" width="54" height="54" fill="none">
                  <circle cx="30" cy="30" r="26" stroke="#FF6A00" strokeWidth="3" />
                  <path d="M18 24 L30 18 L42 24 L30 30 Z" stroke="#FFF3E2" strokeWidth="3" strokeLinejoin="round" />
                  <circle cx="30" cy="36" r="6" stroke="#FFF3E2" strokeWidth="3" />
                  <path d="M19 50c2-5 6-7 11-7s9 2 11 7" stroke="#FFF3E2" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="50" cy="50" r="11" fill="#FF6A00" />
                  <path d="M50 44v12M44 50h12" stroke="#FFF3E2" strokeWidth="3.5" strokeLinecap="round" />
                </svg>
              </span>
              <strong>Add Child</strong>
              <span>Link a student wallet</span>
            </button>
          </div>
          <button className="family-invite-parent" type="button" onClick={() => openLink("parent")}>
            Are you a student? <strong>Invite your parent instead</strong> <ChevronRight size={15} />
          </button>
        </section>

        <section className="family-section">
          <div className="family-section-heading">
            <div>
              <h2>Wallet</h2>
              <p>Brian's available food money</p>
            </div>
            <span className="family-wallet-icon"><Wallet size={18} /></span>
          </div>
          <div className="family-wallet-card">
            <div className="family-wallet-card-top">
              <span>STUDENT WALLET BALANCE</span>
              <span className="family-wallet-chip">MEALVEST</span>
            </div>
            <strong className="family-wallet-value">KSh 1,450</strong>
            <div className="family-wallet-foot">
              <span>Food money ready to use</span>
              <span><i /> Wallet active</span>
            </div>
          </div>
          <button className="family-topup-button" type="button" onClick={startTopUp}>
            <span><ArrowUpRight size={18} /> Top Up via M-PESA</span>
            <ChevronRight size={18} />
          </button>
        </section>

        <section className="family-section">
          <div className="family-section-heading">
            <div>
              <h2>This Week</h2>
              <p>Food spending at a glance</p>
            </div>
            <span className="family-week-icon"><CalendarDays size={18} /></span>
          </div>
          <div className="family-spend-card">
            <div className="family-spend-summary">
              <div><span>Total spent</span><strong>KSh 1,280</strong></div>
              <div><span>Average per day</span><strong>KSh {money(average)}</strong></div>
            </div>
            <div className="family-chart" role="img" aria-label="Weekly spending: Monday 150 shillings, Tuesday 180, Wednesday 220, Thursday 120, Friday 250, Saturday 210, Sunday 150">
              {weeklySpend.map((item) => (
                <div className="family-chart-col" key={item.day}>
                  <span className="family-chart-value"> {item.amount}</span>
                  <div className="family-chart-track"><i style={{ height: (item.amount / 250 * 100) + "%" }} /></div>
                  <span className="family-chart-day">{item.day}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="family-section">
          <div className="family-section-heading">
            <div>
              <h2>Recent Meals</h2>
              <p>See what your student has enjoyed</p>
            </div>
            <button className="family-text-link" type="button">View all <ChevronRight size={15} /></button>
          </div>
          <div className="family-meals-list">
            {meals.map((meal) => (
              <article className="family-meal-row" key={meal.name}>
                <div className="family-meal-photo" aria-hidden="true">{meal.emoji}</div>
                <div className="family-meal-info">
                  <strong>{meal.name}</strong>
                  <span><UtensilsCrossed size={12} /> {meal.hotel}</span>
                  <small><Clock3 size={11} /> {meal.time}</small>
                </div>
                <strong className="family-meal-amount">- KSh {money(meal.amount)}</strong>
              </article>
            ))}
          </div>
        </section>

        <section className="family-section family-controls-section">
          <div className="family-section-heading">
            <div><h2>Controls</h2><p>Simple wallet preferences</p></div>
          </div>
          <div className="family-controls-card">
            <div className="family-control-row">
              <div><strong>Low balance alert</strong><span>Get notified below KSh 300</span></div>
              <button type="button" role="switch" aria-checked={lowBalanceAlert} className={"family-switch" + (lowBalanceAlert ? " is-on" : "")} onClick={() => setLowBalanceAlert((value) => !value)}><i /></button>
            </div>
            <div className="family-control-row family-limit-control">
              <div className="family-limit-label"><strong>Daily spending limit</strong><b>KSh {money(dailyLimit)}/day</b></div>
              <input aria-label="Daily spending limit" type="range" min="100" max="1000" step="50" value={dailyLimit} onChange={(event) => setDailyLimit(Number(event.target.value))} />
            </div>
            <div className="family-control-row">
              <div><strong>Pause wallet</strong><span>Temporarily stop wallet spending</span></div>
              <button type="button" role="switch" aria-checked={pauseWallet} className={"family-switch" + (pauseWallet ? " is-on" : "")} onClick={() => setPauseWallet((value) => !value)}><i /></button>
            </div>
          </div>
          <p className="family-controls-note"><ShieldIcon /> Controls shown here are a design preview; enforcement requires the Family wallet service.</p>
        </section>
      </main>

      <nav className="family-bottom-shortcut" aria-label="Family dashboard shortcut">
        <span className="family-shortcut-active"><UsersRound size={18} /> Family</span>
        <span>Family wallet preview</span>
      </nav>

      {modal && (
        <div className="family-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}>
          <section className="family-modal" role="dialog" aria-modal="true" aria-labelledby="family-modal-title">
            <button className="family-modal-close" type="button" onClick={closeModal} aria-label="Close"><X size={19} /></button>
            {modal === "link" ? (
              <>
                <div className="family-modal-icon"><UsersRound size={22} /></div>
                <p className="family-eyebrow">{linkMode === "child" ? "GROW YOUR FAMILY" : "CONNECT YOUR FAMILY"}</p>
                <h2 id="family-modal-title">{linkMode === "child" ? "Add a child" : "Invite a parent"}</h2>
                <p className="family-modal-copy">{linkMode === "child" ? "Enter their phone number or MealVest ID. They must accept before you can view their wallet." : "Enter your parent's email or phone number. They'll receive an invitation to join MealVest."}</p>
                <form onSubmit={submitLink}>
                  <label>{linkMode === "child" ? "Student phone number or MealVest ID" : "Parent email or phone number"}</label>
                  <input value={contact} onChange={(event) => setContact(event.target.value)} placeholder={linkMode === "child" ? "e.g. 0712 345 678" : "e.g. parent@email.com"} required />
                  <label>Relationship</label>
                  <select value={relationship} onChange={(event) => setRelationship(event.target.value)}>
                    <option>Mother</option><option>Father</option><option>Guardian</option><option>Other</option>
                  </select>
                  {notice && <p className="family-inline-notice"><CheckCircle2 size={16} /> {notice}</p>}
                  <button className="family-submit-button" type="submit"><Send size={16} /> Send Link Request</button>
                </form>
              </>
            ) : (
              <>
                <div className="family-modal-icon"><Wallet size={22} /></div>
                <p className="family-eyebrow">ADD FOOD MONEY</p>
                <h2 id="family-modal-title">Top up Brian's wallet</h2>
                <p className="family-modal-copy">Choose an amount to send through M-PESA.</p>
                <div className="family-amount-options">
                  {["200", "500", "1000"].map((amount) => <button key={amount} type="button" className={selectedAmount === amount ? "selected" : ""} onClick={() => setSelectedAmount(amount)}>KSh {money(Number(amount))}</button>)}
                </div>
                <label className="family-custom-label">Custom amount</label>
                <input className="family-custom-amount" type="number" min="1" value={customAmount} onChange={(event) => { setCustomAmount(event.target.value); setSelectedAmount("custom"); }} placeholder="Enter amount" />
                <p className="family-inline-notice"><CheckCircle2 size={16} /> M-PESA checkout is not connected in this preview. No money will be moved.</p>
                <button className="family-submit-button" type="button" onClick={() => setNotice("Payment preview only. Connect the verified M-PESA flow before accepting real funds.")}>Continue to M-PESA <ChevronRight size={17} /></button>
                {notice && <p className="family-modal-footnote">{notice}</p>}
              </>
            )}
            <button className="family-modal-cancel" type="button" onClick={closeModal}>Cancel</button>
          </section>
        </div>
      )}
    </div>
  );
}

function ShieldIcon() {
  return <span className="family-shield" aria-hidden="true">✓</span>;
}
