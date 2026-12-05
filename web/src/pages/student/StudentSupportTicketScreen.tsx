import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Receipt, RefreshCw, Send, Star } from "lucide-react";
import { PrimaryButton } from "../../components/PrimaryButton";
import { EmptyState, formatDateTime, formatDay } from "../../components/student/ui";
import { SupportStatusBadge } from "../../components/student/supportUi";
import { useAuth } from "../../context/AuthContext";
import { categoryLabel, getMyTicket, markSolved, rateTicket, replyToTicket, SupportMessage, SupportTicketDetail } from "../../services/supportApi";

const REPLY_MAX = 3000;

export default function StudentSupportTicketScreen() {
  const { ticketId = "" } = useParams();
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const createdNumber = (location.state as { createdNumber?: string } | null)?.createdNumber;

  const [ticket, setTicket] = useState<SupportTicketDetail | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(createdNumber ? `Sent. Your reference is ${createdNumber}. We'll notify you when support replies.` : null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(
    async (quiet = false) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (!quiet) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await getMyTicket(authFetch, ticketId);
        setTicket(data.ticket);
        setMessages(data.messages);
      } catch (err) {
        if (!quiet) setError(err instanceof Error ? err.message : "Could not load this request.");
      } finally {
        inFlight.current = false;
        if (!quiet) setLoading(false);
      }
    },
    [authFetch, ticketId]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Pick up replies when the student comes back to the tab.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && load(true);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate("/student/support");
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = reply.trim();
    if (!text || text.length > REPLY_MAX || sending) return;
    setSending(true);
    setActionError(null);
    setNotice(null);
    try {
      const r = await replyToTicket(authFetch, ticketId, text);
      setReply("");
      if (r.reopened) setNotice("We've reopened this request.");
      await load(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not send your message.");
    } finally {
      setSending(false);
    }
  };

  const solved = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await markSolved(authFetch, ticketId);
      setNotice("Glad it's sorted. You can rate the help below.");
      await load(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update this request.");
    } finally {
      setBusy(false);
    }
  };

  const rate = async (n: number) => {
    setBusy(true);
    setActionError(null);
    try {
      await rateTicket(authFetch, ticketId, n);
      setTicket((t) => (t ? { ...t, csatRating: n } : t));
      setNotice("Thanks for the feedback.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save your rating.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mv-container sv-page" style={{ maxWidth: 720 }} aria-busy="true" aria-label="Loading request">
        <div className="mv-skel" style={{ height: 48 }} />
        <div className="mv-skel" style={{ height: 120 }} />
        <div className="mv-skel" style={{ height: 80 }} />
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="mv-container sv-page" style={{ maxWidth: 720 }}>
        <div className="sv-notif-head">
          <button type="button" className="sv-iconbtn" onClick={goBack} aria-label="Go back">
            <ArrowLeft size={20} aria-hidden />
          </button>
          <h1>Request</h1>
        </div>
        <EmptyState role="alert" icon={<RefreshCw size={28} />} title="We couldn't load this request" body={error ?? "Something went wrong."}>
          <PrimaryButton type="button" variant="secondary" showArrow={false} icon={<RefreshCw size={16} aria-hidden />} onPress={() => load()}>
            Try again
          </PrimaryButton>
        </EmptyState>
      </div>
    );
  }

  const isClosed = ticket.status === "closed";
  const isResolved = ticket.status === "resolved" || isClosed;

  return (
    <div className="mv-container sv-page" style={{ maxWidth: 720 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="sv-notif-head">
          <button type="button" className="sv-iconbtn" onClick={goBack} aria-label="Go back">
            <ArrowLeft size={20} aria-hidden />
          </button>
          <h1 style={{ overflowWrap: "anywhere" }}>{ticket.subject}</h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <SupportStatusBadge status={ticket.status} />
          <span className="sv-meta" style={{ fontSize: 13 }}>
            {ticket.ticketNumber} · {categoryLabel(ticket.category)} · Opened {formatDay(ticket.createdAt)}
          </span>
        </div>
      </header>

      {notice && (
        <div className="sv-toast" data-tone="ok" role="status">
          <CheckCircle2 size={16} aria-hidden />
          {notice}
        </div>
      )}

      {ticket.relatedOrder && (
        <div className="sv-group">
          <div className="sv-row">
            <span className="sv-row-icon" aria-hidden="true">
              <Receipt size={18} />
            </span>
            <span className="sv-row-main">
              <span className="sv-row-sub">About this order</span>
              <span className="sv-row-label">
                {ticket.relatedOrder.hotelName || "Order"} · KSh {Number(ticket.relatedOrder.amount).toLocaleString()} · {formatDay(ticket.relatedOrder.createdAt)}
              </span>
            </span>
          </div>
        </div>
      )}

      <section aria-label="Conversation" className="sv-thread" aria-live="polite">
        <div className="sv-bubble" data-from="me">
          <span className="sv-bubble-meta">You · {formatDateTime(ticket.createdAt)}</span>
          {ticket.description}
        </div>
        {messages.map((m) => {
          const mine = m.senderType === "student";
          return (
            <div key={m.id} className="sv-bubble" data-from={mine ? "me" : "support"}>
              <span className="sv-bubble-meta">
                {mine ? "You" : "MEALVEST Support"} · {formatDateTime(m.createdAt)}
              </span>
              {m.message}
            </div>
          );
        })}
        {messages.every((m) => m.senderType === "student") && !isResolved && (
          <p className="sv-meta" style={{ fontSize: 13, textAlign: "center", margin: "4px 0 0" }}>
            Support hasn't replied yet. You'll get a notification when they do.
          </p>
        )}
      </section>

      {actionError && (
        <div className="sv-toast" data-tone="bad" role="alert">
          {actionError}
        </div>
      )}

      {isResolved && (
        <section aria-labelledby="rate-heading" className="sv-group" style={{ padding: "16px" }}>
          <h2 className="sv-h2" id="rate-heading" style={{ marginBottom: 10 }}>
            {ticket.csatRating ? "Your rating" : "How was the help?"}
          </h2>
          <div className="sv-stars" role="group" aria-label="Rate the help from 1 to 5 stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                data-on={(ticket.csatRating ?? 0) >= n}
                aria-pressed={ticket.csatRating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                disabled={busy}
                onClick={() => rate(n)}
              >
                <Star size={24} aria-hidden />
              </button>
            ))}
          </div>
        </section>
      )}

      {isClosed ? (
        <p className="sv-meta" style={{ fontSize: 13 }}>
          This request is closed. If you still need help,{" "}
          <button type="button" className="sv-inline-link" onClick={() => navigate("/student/support/new")}>
            open a new one
          </button>
          .
        </p>
      ) : (
        <form className="sv-group" onSubmit={send}>
          <div className="sv-composer">
            <label htmlFor="sup-reply" className="sv-visually-hidden">
              {isResolved ? "Still not fixed? Reply to reopen" : "Add a message"}
            </label>
            <textarea
              id="sup-reply"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={isResolved ? "Still not fixed? Reply and we'll reopen it." : "Add more details or answer support's question"}
            />
            <div className="sv-composer-actions">
              {!isResolved ? (
                <button type="button" className="sv-btn" onClick={solved} disabled={busy || sending}>
                  <CheckCircle2 size={16} aria-hidden />
                  It's fixed
                </button>
              ) : (
                <span />
              )}
              <button type="submit" className="sv-btn" data-variant="primary" disabled={sending || !reply.trim() || reply.length > REPLY_MAX}>
                <Send size={16} aria-hidden />
                {sending ? "Sending..." : "Send"}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
