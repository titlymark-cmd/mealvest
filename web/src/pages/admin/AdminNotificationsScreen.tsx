import React, { useEffect, useState } from "react";
import { Send, Megaphone, FlaskConical } from "lucide-react";
import { Switch } from "../../components/Switch";
import { useAuth } from "../../context/AuthContext";
import { fetchAdminHotels, fetchAdminStudents, AdminHotel, AdminStudent } from "../../services/adminApi";
import { adminBroadcast, adminTestSend, BroadcastAudience } from "../../services/notificationsApi";
import "../../styles/admin.css";

type AudienceType = BroadcastAudience["type"];

const AUDIENCE_OPTIONS: { value: AudienceType; label: string }[] = [
  { value: "all_students", label: "All students" },
  { value: "hotel_owners", label: "All hotel owners" },
  { value: "university", label: "Students at a specific institution" },
  { value: "hotel", label: "Students of a specific hotel" },
  { value: "selected_users", label: "Selected students" },
];

/**
 * Admin-only broadcast + test-send console. Hits the same
 * adminBroadcast/adminTestSend endpoints (admin.routes.ts) that
 * already enforce requireRole("mealvest_admin") + a tight rate limit
 * server-side — this screen is just the UI for them, no separate
 * authorization logic needed here.
 */
export default function AdminNotificationsScreen() {
  const { authFetch } = useAuth();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audienceType, setAudienceType] = useState<AudienceType>("all_students");
  const [institution, setInstitution] = useState("");
  const [hotelId, setHotelId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [channels, setChannels] = useState({ push: true, sms: false, inApp: true });
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [testUserId, setTestUserId] = useState("");
  const [testSearch, setTestSearch] = useState("");
  const [testChannel, setTestChannel] = useState<"push" | "sms" | "both">("push");
  const [testMessage, setTestMessage] = useState("This is a test notification from MEALVEST admin.");
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminHotels(authFetch).then(setHotels).catch(() => {});
  }, [authFetch]);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (audienceType === "selected_users" && studentSearch.trim().length >= 2) {
        fetchAdminStudents(authFetch, studentSearch.trim()).then(setStudents).catch(() => {});
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [authFetch, audienceType, studentSearch]);

  useEffect(() => {
    const handle = setTimeout(() => {
      if (testSearch.trim().length >= 2) {
        fetchAdminStudents(authFetch, testSearch.trim()).then(setStudents).catch(() => {});
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [authFetch, testSearch]);

  const toggleSelectedUser = (id: string) => {
    setSelectedUserIds((prev) => (prev.includes(id) ? prev.filter((u) => u !== id) : [...prev, id]));
  };

  const buildAudience = (): BroadcastAudience | null => {
    switch (audienceType) {
      case "all_students":
        return { type: "all_students" };
      case "hotel_owners":
        return { type: "hotel_owners" };
      case "university":
        return institution.trim() ? { type: "university", institution: institution.trim() } : null;
      case "hotel":
        return hotelId ? { type: "hotel", hotelId } : null;
      case "selected_users":
        return selectedUserIds.length > 0 ? { type: "selected_users", userIds: selectedUserIds } : null;
      default:
        return null;
    }
  };

  const handleSend = async () => {
    setError(null);
    setResult(null);
    if (!title.trim() || !body.trim()) {
      setError("Title and message are required.");
      return;
    }
    const audience = buildAudience();
    if (!audience) {
      setError("Choose a valid audience for this audience type.");
      return;
    }
    setSending(true);
    try {
      const queued = await adminBroadcast(authFetch, { title: title.trim(), body: body.trim(), audience, channels });
      setResult(`Queued for ${queued} recipient${queued === 1 ? "" : "s"}.`);
      setTitle("");
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send this broadcast.");
    } finally {
      setSending(false);
    }
  };

  const handleTestSend = async () => {
    setTestError(null);
    setTestResult(null);
    if (!testUserId) {
      setTestError("Pick a recipient first.");
      return;
    }
    if (!testMessage.trim()) {
      setTestError("Message is required.");
      return;
    }
    setTestSending(true);
    try {
      await adminTestSend(authFetch, { userId: testUserId, channel: testChannel, message: testMessage.trim() });
      setTestResult("Test notification sent.");
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "Could not send this test notification.");
    } finally {
      setTestSending(false);
    }
  };

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Notifications</h1>
          <p>Broadcast a message to students or hotel owners, or send a one-off test to a single account.</p>
        </div>
      </header>

      <section className="an-card">
        <span className="an-title"><Megaphone size={20} aria-hidden="true" /> Send a broadcast</span>

        <div className="an-field">
          <span className="an-label">Title</span>
          <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Planned maintenance tonight" />
        </div>

        <div className="an-field">
          <span className="an-label">Message</span>
          <textarea aria-label="Message" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} placeholder="What do you want to tell them?" />
        </div>

        <div className="an-field">
          <span className="an-label">Audience</span>
          <select aria-label="Audience" value={audienceType} onChange={(e) => setAudienceType(e.target.value as AudienceType)}>
            {AUDIENCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {audienceType === "university" && (
          <div className="an-field">
            <span className="an-label">Institution name</span>
            <input aria-label="Institution name" value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="e.g. University of Nairobi" />
          </div>
        )}

        {audienceType === "hotel" && (
          <div className="an-field">
            <span className="an-label">Hotel</span>
            <select aria-label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)}>
              <option value="">Select a hotel…</option>
              {hotels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          </div>
        )}

        {audienceType === "selected_users" && (
          <div className="an-field">
            <span className="an-label">Search students by name</span>
            <input aria-label="Search students by name" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Type at least 2 letters…" />
            {students.length > 0 && (
              <div className="an-picker">
                {students.map((s) => (
                  <button key={s.id} onClick={() => toggleSelectedUser(s.id)} type="button" className="an-pick">
                    <span className="an-dot" data-on={selectedUserIds.includes(s.id)} />
                    <b>{s.full_name}</b>
                    <small>{s.email}</small>
                  </button>
                ))}
              </div>
            )}
            {selectedUserIds.length > 0 && <small>{selectedUserIds.length} selected</small>}
          </div>
        )}

        <div className="an-wide an-row">
          <ChannelToggle label="Push" checked={channels.push} onChange={() => setChannels((c) => ({ ...c, push: !c.push }))} />
          <ChannelToggle label="SMS" checked={channels.sms} onChange={() => setChannels((c) => ({ ...c, sms: !c.sms }))} />
          <ChannelToggle label="In-app" checked={channels.inApp} onChange={() => setChannels((c) => ({ ...c, inApp: !c.inApp }))} />
        </div>

        {error && <p className="an-bad" role="alert">{error}</p>}
        {result && <p className="an-good" role="status">{result}</p>}

        <button onClick={handleSend} disabled={sending} className="an-send">
          <Send size={15} aria-hidden="true" />
          <span>{sending ? "Sending…" : "Send broadcast"}</span>
        </button>
      </section>

      <section className="an-card">
        <span className="an-title">
          <FlaskConical size={20} aria-hidden="true" />
          Send a test notification
        </span>

        <div className="an-field">
          <span className="an-label">Recipient</span>
          <input aria-label="Recipient" value={testSearch} onChange={(e) => setTestSearch(e.target.value)} placeholder="Search students by name…" />
          {students.length > 0 && testSearch.trim().length >= 2 && (
            <div className="an-picker">
              {students.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setTestUserId(s.id);
                    setTestSearch(s.full_name);
                  }}
                  type="button" className="an-pick"
                >
                  <span className="an-dot" data-on={testUserId === s.id} />
                  <b>{s.full_name}</b>
                  <small>{s.email}</small>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="an-field">
          <span className="an-label">Channel</span>
          <select aria-label="Channel" value={testChannel} onChange={(e) => setTestChannel(e.target.value as "push" | "sms" | "both")}>
            <option value="push">Push only</option>
            <option value="sms">SMS only</option>
            <option value="both">Push and SMS</option>
          </select>
        </div>

        <div className="an-field">
          <span className="an-label">Message</span>
          <textarea aria-label="Test message" value={testMessage} onChange={(e) => setTestMessage(e.target.value)} maxLength={500} rows={2} />
        </div>

        {testError && <p className="an-bad" role="alert">{testError}</p>}
        {testResult && <p className="an-good" role="status">{testResult}</p>}

        <button onClick={handleTestSend} disabled={testSending} className="an-send">
          <span>{testSending ? "Sending…" : "Send test"}</span>
        </button>
      </section>
    </div>
  );
}

function ChannelToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <div className="an-channel">
      <span>{label}</span>
      <Switch value={checked} onValueChange={onChange} />
    </div>
  );
}
