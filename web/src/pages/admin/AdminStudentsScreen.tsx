import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Search, Mail, Store, Users, Layers, Calendar, Eye, RotateCcw, Send } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { badgeColorFor, formatKsh } from "../../components/admin/adminFormat";
import { StudentDetailModal } from "../../components/admin/StudentDetailModal";
import { fetchAdminStudents, fetchAdminHotels, AdminStudent, AdminHotel } from "../../services/adminApi";
import "../../styles/admin.css";

export default function AdminStudentsScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();

  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [registrationSort, setRegistrationSort] = useState<"latest" | "earliest">("latest");
  const [planStatus, setPlanStatus] = useState<"all" | "active" | "inactive">("all");
  const [hotelId, setHotelId] = useState("");
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [detail, setDetail] = useState<{ userId: string; name: string } | null>(null);

  const DISPLAY_LIMIT = 30;

  const load = useCallback(async () => {
    try {
      const data = await fetchAdminStudents(authFetch, {
        search: query,
        registrationSort,
        planStatus: planStatus === "all" ? undefined : planStatus,
        hotelId: hotelId || undefined,
      });
      setStudents(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load students.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, query, registrationSort, planStatus, hotelId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetchAdminHotels(authFetch).then(setHotels).catch(() => setHotels([]));
  }, [authFetch]);

  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.full_name.toLowerCase().includes(q));
  }, [students, query]);

  const filtered = matched.slice(0, DISPLAY_LIMIT);
  const hiddenCount = matched.length - filtered.length;

  if (loading) {
    return (
      <div className="ah ah-center">
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  const joined = (student: AdminStudent) => {
    // The list endpoint returns created_at alongside the typed fields.
    const value = (student as AdminStudent & { created_at?: string }).created_at;
    return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : null;
  };

  return (
    <div className="ah">
      <header className="ah-head ah-head-plain">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Students</h1>
        </div>
      </header>

      {error && <p className="ah-toast" data-tone="bad" role="alert">{error}</p>}

      <div className="ao-bar ah-bar">
        <label className="ao-search">
          <Search size={18} aria-hidden="true" />
          <input aria-label="Search students" placeholder="Search students by name" value={query} onChange={(e) => setQuery(e.target.value)} autoCapitalize="none" />
        </label>
        <select aria-label="Registration date sort" value={registrationSort} onChange={(e) => setRegistrationSort(e.target.value as "latest" | "earliest")}>
          <option value="latest">Latest to earliest</option>
          <option value="earliest">Earliest to latest</option>
        </select>
        <select aria-label="Plan status" value={planStatus} onChange={(e) => setPlanStatus(e.target.value as "all" | "active" | "inactive")}>
          <option value="all">All plan statuses</option>
          <option value="active">Active plan</option>
          <option value="inactive">No active plan</option>
        </select>
        <select aria-label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)}>
          <option value="">All hotels</option>
          {hotels.map((hotel) => <option key={hotel.id} value={hotel.id}>{hotel.name}</option>)}
        </select>
        <button type="button" className="ah-reset" onClick={() => { setQuery(""); setRegistrationSort("latest"); setPlanStatus("all"); setHotelId(""); }}>
          <RotateCcw size={15} aria-hidden="true" /> Reset filters
        </button>
      </div>

      <p className="ah-count">
        <Users size={22} aria-hidden="true" />
        {students.length} student{students.length === 1 ? "" : "s"} registered with MEALVEST.
      </p>

      {hiddenCount > 0 && (
        <p className="ah-muted">
          Showing {filtered.length} of {matched.length}{query ? " matching" : ""} students — search to find someone specific.
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="ah-empty">
          {students.length === 0 ? "No students registered yet." : `No students match "${query}".`}
        </div>
      ) : (
        <div className="ah-cards">
          {filtered.map((s) => {
            const hasPlan = s.budget_status === "active" && !!s.total_amount;
            const since = joined(s);
            return (
              <article key={s.id} className="ah-cream ah-student">
                <header>
                  <span className="ah-avatar" aria-hidden="true" style={{ background: badgeColorFor(s.id) }}>{s.full_name.trim().charAt(0).toUpperCase()}</span>
                  <span className="ah-grow">
                    <strong>{s.full_name}</strong>
                    <span><Mail size={13} aria-hidden="true" />{s.email}</span>
                    <span><Store size={13} aria-hidden="true" />{s.hotel_name || "No hotel contract"}</span>
                  </span>
                  <span className="ah-pill" data-tone={hasPlan ? "good" : undefined}>{hasPlan ? "Active" : "No plan"}</span>
                </header>
                <footer>
                  <span><Layers size={14} aria-hidden="true" />{hasPlan ? `Plan: ${formatKsh(s.total_amount as string)} · ${s.number_of_days} days` : "Plan: none"}</span>
                  {since && <span><Calendar size={14} aria-hidden="true" />Since: {since}</span>}
                  <button type="button" className="ah-eye" aria-label={`View profile of ${s.full_name}`} title="View profile" onClick={() => setDetail({ userId: s.id, name: s.full_name })}>
                    <Eye size={18} />
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      <section className="ah-panel ah-cta">
        <span className="ah-tile" aria-hidden="true"><Users size={24} /></span>
        <div className="ah-grow">
          <strong>Keep students in the loop</strong>
          <small>Send an announcement to every student on MEALVEST.</small>
        </div>
        <button type="button" className="ah-btn ah-btn-primary" onClick={() => navigate("/admin/notifications")}>
          <Send size={15} aria-hidden="true" /> Send notification
        </button>
      </section>

      {detail && (
        <StudentDetailModal
          userId={detail.userId}
          fallbackName={detail.name}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
