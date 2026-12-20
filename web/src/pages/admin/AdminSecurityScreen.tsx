import React, { useEffect, useState } from "react";
import { AccountSecurity } from "../../components/account/AccountSecurity";
import { Banner, Panel } from "../../components/hotel/hd";
import { useAuth } from "../../context/AuthContext";
import { fetchCommissionSettings, updateCommissionSettings } from "../../services/settingsApi";
import "../../styles/admin.css";

/** Admin "Account & security": the same verified-contact / alerts / PIN / password stack as the hotel roles. */
export default function AdminSecurityScreen() {
  const { authFetch } = useAuth();
  const [hotelPercent, setHotelPercent] = useState("10");
  const [withdrawalPercent, setWithdrawalPercent] = useState("5");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchCommissionSettings(authFetch)
      .then((settings) => {
        setHotelPercent(String(settings.hotelOrderPercent));
        setWithdrawalPercent(String(settings.studentWithdrawalPercent));
      })
      .catch(() => setMessage("Could not load commission settings."));
  }, [authFetch]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const settings = await updateCommissionSettings(authFetch, {
        hotelOrderPercent: Number(hotelPercent),
        studentWithdrawalPercent: Number(withdrawalPercent),
      });
      setHotelPercent(String(settings.hotelOrderPercent));
      setWithdrawalPercent(String(settings.studentWithdrawalPercent));
      setMessage("Commission settings saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not save commission settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ah ax-sec">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Account</span>
          <h1>Account &amp; security</h1>
          <p>Verify your contact details, manage alerts, and keep your account safe.</p>
        </div>
      </header>
      <Panel as="section" aria-label="Commission settings">
        <h2>Commission settings</h2>
        <p>New transactions use these rates. Existing orders and withdrawals keep their original rates.</p>
        {message && <Banner title={message.includes("saved") ? "Settings updated" : "Couldn't update settings"} tone={message.includes("saved") ? "good" : "bad"}>{message}</Banner>}
        <form onSubmit={save} className="hd-form">
          <div className="hd-field">
            <label htmlFor="hotel-order-commission">Hotel payout fee (%)</label>
            <input id="hotel-order-commission" className="hd-input" type="number" min="0" max="100" step="0.01" required value={hotelPercent} onChange={(e) => setHotelPercent(e.target.value)} />
          </div>
          <div className="hd-field">
            <label htmlFor="student-withdrawal-commission">Student withdrawal fee (%)</label>
            <input id="student-withdrawal-commission" className="hd-input" type="number" min="0" max="100" step="0.01" required value={withdrawalPercent} onChange={(e) => setWithdrawalPercent(e.target.value)} />
          </div>
          <button type="submit" className="hd-btn hd-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save commission settings"}</button>
        </form>
      </Panel>
      <AccountSecurity />
    </div>
  );
}
