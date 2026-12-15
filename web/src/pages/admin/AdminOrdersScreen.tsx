import React, { useEffect, useState, useCallback } from "react";
import { ShoppingBag, Search, RotateCcw, UtensilsCrossed, Calendar, ArrowRight, X } from "lucide-react";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { timeAgo, formatKsh } from "../../components/admin/adminFormat";
import { fetchAllOrders, AdminOrder } from "../../services/adminApi";
import "../../styles/admin.css";

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "paid", label: "Paid" },
  { value: "ready", label: "Ready" },
  { value: "redeemed", label: "Redeemed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

function itemsSummary(items: AdminOrder["items"]): string {
  if (!Array.isArray(items) || items.length === 0) return "No items";
  const totalQty = items.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const first = items[0]?.name || "item";
  return items.length === 1 ? `${totalQty}× ${first}` : `${first} + ${items.length - 1} more`;
}

const RANGES = [["", "All time"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]];
const TONE: Record<string, string> = { redeemed: "good", paid: "warn", ready: "warn", pending_payment: "warn", cancelled: "bad" };

const statusLabel = (status: string) => {
  const text = status.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const when = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
};

/** Read-only view of what the list already loaded for one order. */
function OrderDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hm" onClick={onClose}>
      <div className="hm-panel hm-narrow" role="dialog" aria-modal="true" aria-labelledby="order-title" onClick={(e) => e.stopPropagation()}>
        <header className="hm-bar">
          <ShoppingBag size={26} aria-hidden="true" />
          <div>
            <h2 id="order-title">{order.hotel_name}</h2>
            <p>{order.student_email}</p>
          </div>
          <button type="button" className="hm-close" onClick={onClose} aria-label="Close" autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="hm-body">
          <section className="hm-group">
            <h3>Items</h3>
            <dl>
              {(order.items || []).map((item, i) => (
                <div key={i}>
                  <dt>{item.quantity || 1}× {item.name}</dt>
                  <dd>{item.unitPrice != null ? formatKsh(item.unitPrice * (item.quantity || 1)) : "—"}</dd>
                </div>
              ))}
              <div><dt>Total</dt><dd>{formatKsh(order.amount)}</dd></div>
            </dl>
          </section>
          <section className="hm-group">
            <h3>Order</h3>
            <dl>
              <div><dt>Status</dt><dd>{statusLabel(order.status)}</dd></div>
              <div><dt>Placed</dt><dd>{when(order.created_at)}</dd></div>
              <div><dt>Redeemed</dt><dd>{order.redeemed_at ? when(order.redeemed_at) : "Not yet"}</dd></div>
              <div><dt>Order ID</dt><dd>{order.id}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function AdminOrdersScreen() {
  const { authFetch } = useAuth();
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [days, setDays] = useState("");
  const [openOrder, setOpenOrder] = useState<AdminOrder | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // `from` is a filter the orders endpoint already supports.
      const from = days ? new Date(Date.now() - Number(days) * 86400000).toISOString().slice(0, 10) : undefined;
      const result = await fetchAllOrders(authFetch, status || from ? { ...(status && { status }), ...(from && { from }) } : undefined);
      setOrders(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, status, days]);

  useEffect(() => {
    load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const shown = orders.filter((o) => !q || [o.id, o.student_email, o.hotel_name].some((v) => String(v ?? "").toLowerCase().includes(q)));

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Orders</h1>
          <p>Most recent 200 orders across every partner hotel.</p>
        </div>
      </header>

      <div className="ao-bar ah-bar">
        <label className="ao-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Search orders" placeholder="Search by email, hotel or order ID" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Order date range" value={days} onChange={(e) => setDays(e.target.value)}>
          {RANGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Order status" value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" className="ah-reset" onClick={() => { setQuery(""); setStatus(""); setDays(""); }}>
          <RotateCcw size={15} aria-hidden="true" /> Reset filters
        </button>
      </div>

      {error && <p role="alert" className="ah-toast" data-tone="bad">{error}</p>}

      {loading ? (
        <div className="ah-empty"><Spinner size="large" color={COLORS.primary} /></div>
      ) : shown.length === 0 ? (
        <div className="ah-empty"><ShoppingBag size={22} aria-hidden="true" />No orders match these filters.</div>
      ) : (
        <div className="ah-cards">
          {shown.map((o) => (
            <article key={o.id} className="ah-order">
              <header>
                <span className="ah-avatar" aria-hidden="true">{(o.student_email || "?")[0].toUpperCase()}</span>
                <span className="ah-grow"><strong>{o.student_email}</strong><small>{o.hotel_name}</small></span>
                <span className="ah-pill" data-tone={TONE[o.status]}>{statusLabel(o.status)}</span>
              </header>
              <div className="ah-meal">
                <span className="ah-thumb" aria-hidden="true"><UtensilsCrossed size={22} /></span>
                <span className="ah-grow">
                  <strong>{itemsSummary(o.items)}</strong>
                  <small>{formatKsh(o.amount)}</small>
                </span>
              </div>
              <footer>
                <span><Calendar size={14} aria-hidden="true" /> <time dateTime={o.created_at} title={timeAgo(o.redeemed_at || o.created_at)}>{when(o.created_at)}</time></span>
                <button type="button" className="ah-ghost" onClick={() => setOpenOrder(o)}>
                  View order <ArrowRight size={14} aria-hidden="true" />
                </button>
              </footer>
            </article>
          ))}
        </div>
      )}

      {openOrder && <OrderDialog order={openOrder} onClose={() => setOpenOrder(null)} />}
    </div>
  );
}
