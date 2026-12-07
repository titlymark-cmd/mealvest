import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Send, ShieldAlert } from "lucide-react";
import { PrimaryButton } from "../../components/PrimaryButton";
import { formatDay } from "../../components/student/ui";
import { useAuth } from "../../context/AuthContext";
import { listMyOrders, Order } from "../../services/ordersApi";
import { createTicket, SUPPORT_CATEGORIES, SupportCategory } from "../../services/supportApi";

const SUBJECT_MAX = 120;
const DETAILS_MAX = 3000;
const DETAILS_MIN = 10;
const DRAFT_KEY = "mv:support-draft";

/** Topics where pointing at a specific order saves a round of questions. */
const ORDER_TOPICS: ReadonlySet<string> = new Set([
  "payment_issues",
  "refund_or_transaction",
  "qr_meal_pass_issues",
  "hotel_complaints",
  "meal_plan_issues",
]);

interface Draft {
  category: SupportCategory | "";
  subject: string;
  details: string;
  orderId: string;
}

function readDraft(): Draft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

/** Only in-app paths are sent; never a full URL or a query string. */
function safePath(p: string | null): string | undefined {
  if (!p || !/^\/[A-Za-z0-9/_-]{0,199}$/.test(p)) return undefined;
  return p;
}

function orderLabel(o: Order): string {
  const ref = o.id.replace(/-/g, "").slice(-6).toUpperCase();
  return `${o.hotel_name || "Order"} · KSh ${Number(o.amount).toLocaleString()} · ${formatDay(o.created_at)} · Ref ${ref}`;
}

export default function StudentNewTicketScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const presetOrder = params.get("order") || "";
  const fromPath = safePath(params.get("from"));

  const initial = useMemo<Draft>(() => {
    const d = readDraft();
    // An explicit order in the link wins over an older draft.
    if (presetOrder) return { category: d?.category || "", subject: d?.subject || "", details: d?.details || "", orderId: presetOrder };
    return d ?? { category: "", subject: "", details: "", orderId: "" };
  }, [presetOrder]);

  const [category, setCategory] = useState<SupportCategory | "">(initial.category);
  const [subject, setSubject] = useState(initial.subject);
  const [details, setDetails] = useState(initial.details);
  const [orderId, setOrderId] = useState(initial.orderId);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersFailed, setOrdersFailed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listMyOrders(authFetch)
      .then((all) => setOrders(all.slice(0, 25)))
      .catch(() => setOrdersFailed(true));
  }, [authFetch]);

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ category, subject, details, orderId }));
    } catch {
      // Private mode / quota: a lost draft is acceptable.
    }
  }, [category, subject, details, orderId]);

  const showOrders = Boolean(orderId) || (category !== "" && ORDER_TOPICS.has(category));

  const errors = {
    category: category === "" ? "Choose what this is about." : null,
    subject: subject.trim().length < 3 ? "Add a short title." : subject.length > SUBJECT_MAX ? `Keep the title under ${SUBJECT_MAX} characters.` : null,
    details:
      details.trim().length < DETAILS_MIN
        ? "Tell us a bit more so we can help."
        : details.length > DETAILS_MAX
        ? `Please keep this under ${DETAILS_MAX} characters.`
        : null,
  };
  const valid = !errors.category && !errors.subject && !errors.details;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!valid || sending) return;
    setSending(true);
    try {
      const t = await createTicket(authFetch, {
        category: category as SupportCategory,
        subject: subject.trim(),
        description: details.trim(),
        relatedOrderId: showOrders && orderId ? orderId : undefined,
        pagePath: fromPath,
      });
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      navigate(`/student/support/${t.id}`, { replace: true, state: { createdNumber: t.ticketNumber } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your request.");
      setSending(false);
    }
  };

  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate("/student/support");
  };

  const fieldError = (msg: string | null) => (touched && msg ? msg : null);

  return (
    <div className="mv-container sv-page" style={{ maxWidth: 720 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="sv-notif-head">
          <button type="button" className="sv-iconbtn" onClick={goBack} aria-label="Go back">
            <ArrowLeft size={20} aria-hidden />
          </button>
          <h1>Report a problem</h1>
        </div>
        <p className="sv-lede" style={{ marginTop: 0 }}>
          The more detail you give, the faster we can fix it.
        </p>
      </header>

      <form onSubmit={submit} noValidate>
        <div className="sv-group">
          <div className="sv-field">
            <label htmlFor="sup-category">What is this about?</label>
            <select
              id="sup-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as SupportCategory | "")}
              aria-invalid={fieldError(errors.category) ? true : undefined}
              aria-describedby={fieldError(errors.category) ? "sup-category-msg" : undefined}
              style={fieldError(errors.category) ? { borderColor: "var(--sv-bad)" } : undefined}
            >
              <option value="">Choose a topic</option>
              {SUPPORT_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            {fieldError(errors.category) && (
              <span id="sup-category-msg" className="sv-field-help" style={{ color: "var(--sv-bad)", fontWeight: 600 }}>
                {errors.category}
              </span>
            )}
          </div>

          {showOrders && (
            <div className="sv-field">
              <label htmlFor="sup-order">Which order? (optional)</label>
              <select id="sup-order" value={orderId} onChange={(e) => setOrderId(e.target.value)} aria-describedby="sup-order-msg">
                <option value="">Not about a specific order</option>
                {/* Keep a preset order selectable even if it's older than the list we loaded. */}
                {orderId && !orders.some((o) => o.id === orderId) && <option value={orderId}>The order you came from</option>}
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {orderLabel(o)}
                  </option>
                ))}
              </select>
              <span id="sup-order-msg" className="sv-field-help">
                {ordersFailed ? "We couldn't load your orders. You can still send this." : "Linking the order lets us check it straight away."}
              </span>
            </div>
          )}

          <div className="sv-field">
            <label htmlFor="sup-subject">Title</label>
            <input
              id="sup-subject"
              value={subject}
              maxLength={SUBJECT_MAX + 20}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Paid but my balance didn't update"
              aria-invalid={fieldError(errors.subject) ? true : undefined}
              aria-describedby={fieldError(errors.subject) ? "sup-subject-msg" : undefined}
              style={fieldError(errors.subject) ? { borderColor: "var(--sv-bad)" } : undefined}
            />
            {fieldError(errors.subject) && (
              <span id="sup-subject-msg" className="sv-field-help" style={{ color: "var(--sv-bad)", fontWeight: 600 }}>
                {errors.subject}
              </span>
            )}
          </div>

          <div className="sv-field">
            <label htmlFor="sup-details">What happened?</label>
            <textarea
              id="sup-details"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="What were you doing, what did you expect, and what happened instead? Add the M-Pesa code if it's about a payment."
              aria-invalid={fieldError(errors.details) ? true : undefined}
              aria-describedby="sup-details-msg"
              style={fieldError(errors.details) ? { borderColor: "var(--sv-bad)" } : undefined}
            />
            <div className="sv-field-foot">
              <span id="sup-details-msg" className="sv-field-help" style={fieldError(errors.details) ? { color: "var(--sv-bad)", fontWeight: 600 } : undefined}>
                {fieldError(errors.details) || "Plain text only."}
              </span>
              <span className="sv-counter" data-over={details.length > DETAILS_MAX} aria-hidden="true">
                {details.length}/{DETAILS_MAX}
              </span>
            </div>
          </div>

          <div className="sv-callout" role="note">
            <ShieldAlert size={16} aria-hidden />
            <span>Never share your PIN, password or M-Pesa PIN. MEALVEST support will never ask for them.</span>
          </div>
        </div>

        {error && (
          <div className="sv-toast" data-tone="bad" role="alert" style={{ marginTop: 16 }}>
            {error}
          </div>
        )}

        <div style={{ marginTop: 18 }}>
          <PrimaryButton type="submit" showArrow={false} loading={sending} icon={<Send size={18} aria-hidden />} style={{ maxWidth: 320 }}>
            Send to support
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}
