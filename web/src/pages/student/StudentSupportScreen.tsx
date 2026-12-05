import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, Headset, LifeBuoy, MessageSquarePlus, RefreshCw } from "lucide-react";
import { PrimaryButton } from "../../components/PrimaryButton";
import { EmptyState } from "../../components/student/ui";
import { SupportStatusBadge, isActiveStatus } from "../../components/student/supportUi";
import { timeAgo } from "../../components/notifications/notificationMeta";
import { useAuth } from "../../context/AuthContext";
import { fetchCustomerCarePhone } from "../../services/settingsApi";
import { categoryLabel, listMyTickets, SupportTicketSummary } from "../../services/supportApi";

type Filter = "open" | "done";

/**
 * Help & support: the student's own requests, plus the way in to raise a new
 * one. Replies arrive as notifications and are read on the ticket page.
 */
export default function StudentSupportScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();

  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [carePhone, setCarePhone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTickets(await listMyTickets(authFetch));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your requests.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetchCustomerCarePhone()
      .then(setCarePhone)
      .catch(() => {});
  }, []);

  const open = useMemo(() => tickets.filter((t) => isActiveStatus(t.status)), [tickets]);
  const done = useMemo(() => tickets.filter((t) => !isActiveStatus(t.status)), [tickets]);
  const shown = filter === "open" ? open : done;

  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate("/student/profile");
  };

  return (
    <div className="mv-container sv-page" style={{ maxWidth: 720 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="sv-notif-head">
          <button type="button" className="sv-iconbtn" onClick={goBack} aria-label="Go back">
            <ArrowLeft size={20} aria-hidden />
          </button>
          <h1>Help &amp; support</h1>
        </div>
        <p className="sv-lede" style={{ marginTop: 0 }}>
          Something wrong with a payment, a meal or the app? Tell us and we'll reply here.
        </p>
      </header>

      <PrimaryButton
        type="button"
        showArrow={false}
        icon={<MessageSquarePlus size={18} aria-hidden />}
        style={{ maxWidth: 320 }}
        onPress={() => navigate("/student/support/new")}
      >
        Report a problem
      </PrimaryButton>

      <section aria-labelledby="my-requests" className="sv-stack" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h2 className="sv-h2" id="my-requests">
            <LifeBuoy size={18} aria-hidden />
            My requests
          </h2>
          {!loading && !error && tickets.length > 0 && (
            <div className="sv-seg" role="group" aria-label="Filter requests">
              <button type="button" aria-pressed={filter === "open"} onClick={() => setFilter("open")}>
                Open
                {open.length > 0 && <span className="sv-count">{open.length}</span>}
              </button>
              <button type="button" aria-pressed={filter === "done"} onClick={() => setFilter("done")}>
                Resolved
              </button>
            </div>
          )}
        </div>

        {loading && (
          <div aria-busy="true" aria-label="Loading your requests" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="mv-skel" style={{ height: 72 }} />
            ))}
          </div>
        )}

        {!loading && error && (
          <EmptyState role="alert" icon={<RefreshCw size={28} />} title="We couldn't load your requests" body={error}>
            <PrimaryButton type="button" variant="secondary" showArrow={false} icon={<RefreshCw size={16} aria-hidden />} onPress={load}>
              Try again
            </PrimaryButton>
          </EmptyState>
        )}

        {!loading && !error && shown.length === 0 && (
          <EmptyState
            icon={<LifeBuoy size={30} />}
            title={filter === "open" ? "No open requests" : "Nothing resolved yet"}
            body={filter === "open" ? "If something goes wrong, report it and you'll see it here." : "Requests we've sorted out will be listed here."}
          />
        )}

        {!loading && !error && shown.length > 0 && (
          <div className="sv-group">
            {shown.map((t) => (
              <button key={t.id} type="button" className="sv-row" onClick={() => navigate(`/student/support/${t.id}`)}>
                <span className="sv-row-main">
                  <span className="sv-row-label">{t.subject}</span>
                  <span className="sv-row-sub">
                    {t.ticketNumber} · {categoryLabel(t.category)} · {timeAgo(t.lastReplyAt || t.updatedAt)}
                  </span>
                </span>
                <span className="sv-row-end">
                  <SupportStatusBadge status={t.status} />
                </span>
                <ChevronRight size={18} aria-hidden style={{ color: "var(--sv-muted)", flexShrink: 0 }} />
              </button>
            ))}
          </div>
        )}
      </section>

      {carePhone && (
        <section aria-labelledby="urgent-heading">
          <h2 className="sv-group-title" id="urgent-heading">
            Urgent?
          </h2>
          <div className="sv-group">
            <a className="sv-row" href={`tel:${carePhone.replace(/\s+/g, "")}`}>
              <span className="sv-row-icon" aria-hidden="true">
                <Headset size={18} />
              </span>
              <span className="sv-row-main">
                <span className="sv-row-label">Call Customer Care</span>
                <span className="sv-row-sub">For problems at the counter right now</span>
              </span>
              <ChevronRight size={18} aria-hidden style={{ color: "var(--sv-muted)" }} />
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
