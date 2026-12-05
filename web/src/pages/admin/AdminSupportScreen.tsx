import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LifeBuoy, Mail, Phone, Receipt, Search, Send, StickyNote, X } from "lucide-react";
import { Card } from "../../components/Card";
import { Spinner } from "../../components/Spinner";
import { COLORS, FONTS, RADIUS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import { ADMIN_MOBILE_BREAKPOINT } from "../../components/admin/AdminSidebar";
import { timeAgo, formatKsh } from "../../components/admin/adminFormat";
import {
  adminGetTicket,
  adminListTickets,
  adminReply,
  adminUpdateTicket,
  AdminSupportTicket,
  AdminSupportTicketDetail,
  categoryLabel,
  SupportMessage,
  SupportStatus,
} from "../../services/supportApi";

const FILTERS = [
  { value: "active", label: "Active" },
  { value: "open", label: "Waiting" },
  { value: "escalated", label: "Escalated" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
  { value: "", label: "All" },
];

const STATUS_OPTIONS: Array<{ value: SupportStatus; label: string }> = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "escalated", label: "Escalated" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
];

const STATUS_COLOR: Record<string, string> = {
  open: COLORS.warning,
  assigned: COLORS.accent,
  in_progress: COLORS.accent,
  escalated: COLORS.danger,
  resolved: COLORS.success,
  closed: COLORS.textFaint,
};

const PRIORITY_COLOR: Record<string, string> = {
  urgent: COLORS.danger,
  high: COLORS.primaryLight,
  medium: COLORS.textFaint,
  low: COLORS.textFaint,
};

/**
 * Central support queue. Shows every ticket: self-service ones from students
 * (most have no university, so no ambassador desk sees them) and ones an
 * ambassador escalated. Replies notify the student; internal notes never
 * reach them.
 */
export default function AdminSupportScreen() {
  const { authFetch } = useAuth();
  const { width } = useWindowSize();
  const isMobile = width < ADMIN_MOBILE_BREAKPOINT;
  const [params, setParams] = useSearchParams();

  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [counts, setCounts] = useState({ active: 0, escalated: 0, unanswered: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const selectedId = params.get("ticket");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await adminListTickets(authFetch, { status: filter || undefined, search: query || undefined });
      setTickets(r.tickets);
      setCounts(r.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load support tickets.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, filter, query]);

  useEffect(() => {
    load();
  }, [load]);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("ticket", id);
    else next.delete("ticket");
    setParams(next, { replace: true });
  };

  return (
    <div style={styles.container}>
      <div style={styles.headerRow}>
        <div>
          <h1 style={styles.title}>Support</h1>
          <p style={styles.subtitle}>
            {counts.active} active · {counts.unanswered} waiting for a first reply · {counts.escalated} escalated
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
          style={styles.searchWrap}
        >
          <Search size={14} color={COLORS.textMuted} aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ticket no., name, email"
            aria-label="Search tickets"
            className="mv-input-plain"
            style={styles.searchInput}
          />
        </form>
      </div>

      <div style={styles.filterRow} role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            style={{ ...styles.chip, ...(filter === f.value ? styles.chipOn : null) }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <p style={styles.errorText}>{error}</p>}

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: !isMobile && selectedId ? "minmax(280px, 1fr) minmax(360px, 1.4fr)" : "1fr" }}>
        {(!isMobile || !selectedId) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            {loading ? (
              <div style={styles.center}>
                <Spinner size="large" color={COLORS.primary} />
              </div>
            ) : tickets.length === 0 ? (
              <Card style={styles.emptyCard}>
                <LifeBuoy size={22} color={COLORS.textFaint} />
                <p style={styles.emptyText}>No tickets match this filter.</p>
              </Card>
            ) : (
              tickets.map((t) => (
                <button key={t.id} type="button" onClick={() => select(t.id)} style={styles.rowButton} aria-current={selectedId === t.id}>
                  <Card style={{ ...styles.ticketCard, ...(selectedId === t.id ? { outline: `2px solid ${COLORS.primary}` } : null) }}>
                    <div style={styles.ticketTop}>
                      <span style={styles.ticketNo}>{t.ticketNumber}</span>
                      <span style={{ ...styles.badge, backgroundColor: PRIORITY_COLOR[t.priority] }}>{t.priority}</span>
                      <span style={{ ...styles.badge, backgroundColor: STATUS_COLOR[t.status] || COLORS.textFaint }}>{t.status.replace("_", " ")}</span>
                    </div>
                    <p style={styles.subject}>{t.subject}</p>
                    <p style={styles.meta}>
                      {t.reporterName} · {categoryLabel(t.category)}
                      {t.universityName ? ` · ${t.universityName}` : ""}
                      {t.escalatedToAdmin ? " · escalated by ambassador" : ""}
                    </p>
                    <p style={styles.date}>{timeAgo(t.lastReplyAt || t.createdAt)}</p>
                  </Card>
                </button>
              ))
            )}
          </div>
        )}

        {selectedId && <TicketPanel key={selectedId} id={selectedId} onClose={() => select(null)} onChanged={load} />}
      </div>
    </div>
  );
}

function TicketPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { authFetch } = useAuth();
  const [ticket, setTicket] = useState<AdminSupportTicketDetail | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await adminGetTicket(authFetch, id);
      setTicket(r.ticket);
      setMessages(r.messages);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this ticket.");
    }
  }, [authFetch, id]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim() || busy) return;
    setBusy(true);
    try {
      await adminReply(authFetch, id, reply.trim(), internal);
      setReply("");
      setInternal(false);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the reply.");
    } finally {
      setBusy(false);
    }
  };

  const update = async (input: { status?: SupportStatus; priority?: string }) => {
    setBusy(true);
    try {
      await adminUpdateTicket(authFetch, id, input);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the ticket.");
    } finally {
      setBusy(false);
    }
  };

  if (!ticket) {
    return (
      <Card style={styles.panel}>
        {error ? <p style={styles.errorText}>{error}</p> : <Spinner color={COLORS.primary} />}
      </Card>
    );
  }

  return (
    <Card style={styles.panel}>
      <div style={styles.panelHead}>
        <div style={{ minWidth: 0 }}>
          <span style={styles.ticketNo}>
            {ticket.ticketNumber} · {categoryLabel(ticket.category)} · {ticket.source === "self_service" ? "raised by user" : "raised by agent"}
          </span>
          <h2 style={styles.panelTitle}>{ticket.subject}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close ticket" style={styles.closeBtn}>
          <X size={18} aria-hidden />
        </button>
      </div>

      <div style={styles.facts}>
        <span style={styles.fact}>{ticket.reporterName}</span>
        {ticket.reporterEmail && (
          <span style={styles.fact}>
            <Mail size={12} aria-hidden /> {ticket.reporterEmail}
          </span>
        )}
        {ticket.reporterPhone && (
          <span style={styles.fact}>
            <Phone size={12} aria-hidden /> {ticket.reporterPhone}
          </span>
        )}
        {ticket.relatedOrder && (
          <span style={styles.fact}>
            <Receipt size={12} aria-hidden /> {ticket.relatedOrder.hotelName || "Order"} · {formatKsh(ticket.relatedOrder.amount)} · {ticket.relatedOrder.status} ·{" "}
            {timeAgo(ticket.relatedOrder.createdAt)}
          </span>
        )}
        {ticket.pagePath && <span style={styles.fact}>From {ticket.pagePath}</span>}
        {ticket.escalationReason && <span style={styles.fact}>Escalation: {ticket.escalationReason}</span>}
      </div>

      <div style={styles.controls}>
        <label style={styles.controlLabel}>
          Status
          <select value={ticket.status} disabled={busy} onChange={(e) => update({ status: e.target.value as SupportStatus })} style={styles.select}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            {ticket.status === "assigned" && <option value="assigned">Assigned</option>}
          </select>
        </label>
        <label style={styles.controlLabel}>
          Priority
          <select value={ticket.priority} disabled={busy} onChange={(e) => update({ priority: e.target.value })} style={styles.select}>
            {["low", "medium", "high", "urgent"].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div style={styles.thread}>
        <Message who={ticket.reporterName} at={ticket.createdAt} text={ticket.description} tone="user" />
        {messages.map((m) => (
          <Message
            key={m.id}
            who={m.senderType === "student" ? ticket.reporterName : `${m.senderName}${m.isInternalNote ? " (internal note)" : ""}`}
            at={m.createdAt}
            text={m.message}
            tone={m.isInternalNote ? "note" : m.senderType === "student" ? "user" : "staff"}
          />
        ))}
      </div>

      {error && <p style={styles.errorText}>{error}</p>}

      {ticket.status !== "closed" && (
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder={internal ? "Internal note (the user won't see this)" : "Reply to the user"}
            aria-label="Reply"
            maxLength={3000}
            style={styles.textarea}
          />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...styles.controlLabel, flexDirection: "row", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
              <StickyNote size={13} aria-hidden /> Internal note
            </label>
            <button type="submit" disabled={busy || !reply.trim()} style={{ ...styles.sendBtn, opacity: busy || !reply.trim() ? 0.5 : 1 }}>
              <Send size={14} aria-hidden /> {internal ? "Save note" : "Send reply"}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

function Message({ who, at, text, tone }: { who: string; at: string; text: string; tone: "user" | "staff" | "note" }) {
  const bg = tone === "staff" ? COLORS.accentSoft : tone === "note" ? "#FFF6D6" : COLORS.cardWhite;
  return (
    <div style={{ ...styles.msg, backgroundColor: bg, alignSelf: tone === "user" ? "flex-start" : "flex-end" }}>
      <span style={styles.msgMeta}>
        {who} · {timeAgo(at)}
      </span>
      <span style={styles.msgText}>{text}</span>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { flex: 1, minHeight: "100vh", backgroundColor: COLORS.bg, padding: 24, display: "flex", flexDirection: "column" },
  center: { display: "flex", alignItems: "center", justifyContent: "center", padding: 60 },
  headerRow: { display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, flexWrap: "wrap", gap: 10, paddingRight: 96 },
  title: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 22, color: COLORS.textOnDark, margin: 0 },
  subtitle: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.textOnDarkMuted, marginTop: 4 },
  searchWrap: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.cardWhite,
    border: `1px solid ${COLORS.borderSoft}`,
    borderRadius: RADIUS.pill,
    padding: "6px 12px",
  },
  searchInput: { border: "none", outline: "none", background: "transparent", fontFamily: FONTS.body, fontSize: 12, color: COLORS.text, width: 180 },
  filterRow: { display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 },
  chip: {
    borderRadius: RADIUS.pill,
    padding: "6px 12px",
    border: `1px solid ${COLORS.border}`,
    background: "transparent",
    color: COLORS.textOnDarkMuted,
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    fontSize: 12,
    cursor: "pointer",
  },
  chipOn: { background: COLORS.primary, borderColor: COLORS.primary, color: "#fff" },
  errorText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.danger, margin: "0 0 12px" },
  emptyCard: { display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: 40 },
  emptyText: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.textFaint, margin: 0 },
  rowButton: { all: "unset", display: "block", cursor: "pointer", borderRadius: RADIUS.md },
  ticketCard: { display: "flex", flexDirection: "column", gap: 6, padding: 14 },
  ticketTop: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
  ticketNo: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: COLORS.textMuted, marginRight: "auto" },
  badge: {
    borderRadius: RADIUS.pill,
    padding: "3px 8px",
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    fontSize: 9,
    color: "#fff",
    textTransform: "capitalize",
    whiteSpace: "nowrap",
  },
  subject: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 14, color: COLORS.text, margin: 0, overflowWrap: "anywhere" },
  meta: { fontFamily: FONTS.body, fontSize: 12, color: COLORS.textMuted, margin: 0 },
  date: { fontFamily: FONTS.body, fontSize: 11, color: COLORS.textFaint, margin: 0 },
  panel: { display: "flex", flexDirection: "column", gap: 14, padding: 18, minWidth: 0, alignSelf: "start" },
  panelHead: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 },
  panelTitle: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 18, color: COLORS.text, margin: "4px 0 0", overflowWrap: "anywhere" },
  closeBtn: { border: "none", background: "transparent", cursor: "pointer", color: COLORS.textMuted, padding: 6 },
  facts: { display: "flex", flexWrap: "wrap", gap: 8 },
  fact: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.textMuted,
    backgroundColor: COLORS.cardWhite,
    border: `1px solid ${COLORS.borderSoft}`,
    borderRadius: RADIUS.pill,
    padding: "4px 10px",
    overflowWrap: "anywhere",
  },
  controls: { display: "flex", gap: 12, flexWrap: "wrap" },
  controlLabel: { display: "flex", flexDirection: "column", gap: 4, fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: COLORS.textMuted },
  select: {
    backgroundColor: COLORS.cardWhite,
    border: `1px solid ${COLORS.borderSoft}`,
    borderRadius: RADIUS.sm,
    padding: "8px 12px",
    fontFamily: FONTS.bodyMedium,
    fontWeight: 500,
    fontSize: 12,
    color: COLORS.text,
    textTransform: "capitalize",
  },
  thread: { display: "flex", flexDirection: "column", gap: 10, maxHeight: 420, overflowY: "auto", paddingRight: 4 },
  msg: {
    maxWidth: "88%",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: "10px 12px",
    borderRadius: RADIUS.md,
    border: `1px solid ${COLORS.borderSoft}`,
  },
  msgMeta: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 11, color: COLORS.textMuted },
  msgText: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.text, whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 },
  textarea: {
    minHeight: 90,
    padding: 10,
    borderRadius: RADIUS.sm,
    border: `1px solid ${COLORS.borderSoft}`,
    backgroundColor: COLORS.cardWhite,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.text,
    resize: "vertical",
  },
  sendBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    border: "none",
    borderRadius: RADIUS.pill,
    padding: "9px 16px",
    backgroundColor: COLORS.primary,
    color: "#fff",
    fontFamily: FONTS.bodySemibold,
    fontWeight: 600,
    fontSize: 13,
    cursor: "pointer",
  },
};
