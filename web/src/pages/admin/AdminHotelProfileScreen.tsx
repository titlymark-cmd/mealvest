import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { formatKsh, timeAgo } from "../../components/admin/adminFormat";
import { AdminStudentCard } from "../../components/admin/AdminStudentCard";
import { StudentDetailModal } from "../../components/admin/StudentDetailModal";
import { HotelDetailModal } from "../../components/admin/HotelDetailModal";
import { Chips } from "../../components/hotel/hd";
import { fetchHotelDetail, fetchAdminStudents, fetchAllOrders, HotelDetail, AdminStudent, AdminOrder } from "../../services/adminApi";
import "../../styles/hotel.css";
import "../../styles/admin.css";

export default function AdminHotelProfileScreen() {
  const { hotelId = "" } = useParams();
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<HotelDetail | null>(null);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [tab, setTab] = useState("overview");
  const [student, setStudent] = useState<AdminStudent | null>(null);
  const [managing, setManaging] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const fail = (e: Error) => setError(e.message);
    fetchHotelDetail(authFetch, hotelId).then(setData).catch(fail);
    fetchAdminStudents(authFetch, { hotelId, planStatus: "active" }).then(setStudents).catch(fail);
    fetchAllOrders(authFetch).then((all) => setOrders(all.filter((o) => o.hotel_id === hotelId))).catch(fail);
  }, [authFetch, hotelId]);
  useEffect(load, [load]);

  if (!data) return <div className="hd-page">{error || "Loading hotel…"}</div>;
  const { hotel: h, owner, stats, counts } = data;
  const facts: [string, [string, React.ReactNode][]][] = [
    ["Business", [["Type", h.business_type], ["Location", h.location], ["Address", h.address], ["Phone", h.contact_phone], ["Email", h.contact_email], ["Joined", new Date(h.created_at).toLocaleDateString()]]],
    ["Owner", [["Name", owner?.full_name || h.owner_contact_name], ["Email", owner?.email], ["Phone", owner?.phone_number], ["Admin username", h.admin_username]]],
    ["Contract and payouts", [["Payment method", h.payment_method], ["Payout fee", `${h.payout_fee_percent}%`], ["Loyalty incentive", `${h.loyalty_incentive_percent}%`], ["Registration fee", formatKsh(h.registration_fee)], ["Payout time", h.payout_time], ["Contract ends", h.contract_end_date && new Date(h.contract_end_date).toLocaleDateString()]]],
  ];
  return (
    <div className="hd-page">
      <Link className="ad-back" to="/admin/hotels">← All hotels</Link>
      <section className="hd-panel ad-hero">
        {h.image_url && <img src={h.image_url} alt="" />}
        <div><h2>{h.name}</h2><span className="hd-pill" data-tone={h.status === "active" ? "good" : "warn"}>{h.status.replace("_", " ")}</span></div>
        <button className="hd-btn hd-btn-primary" onClick={() => setManaging(true)}>Manage hotel</button>
      </section>
      <div className="ad-tiles">
        {[["Redeemed value", formatKsh(stats.gross_redeemed)], ["Orders", stats.total_orders], ["Staff", counts.staff_count], ["Menu items", counts.menu_count]].map(([l, v]) => (
          <div className="hd-panel" key={l}><span>{l}</span><b>{v}</b></div>
        ))}
      </div>
      <Chips label="Hotel sections" value={tab} onChange={setTab} options={[{ value: "overview", label: "Profile", count: facts.length }, { value: "students", label: "Students with a plan", count: students.length }, { value: "orders", label: "Orders", count: orders.length }]} />
      {error && <p role="alert">{error}</p>}
      {tab === "overview" && <div className="ad-facts">{facts.map(([title, rows]) => (
        <section className="hd-panel" key={title}><h3>{title}</h3><dl className="hd-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl></section>
      ))}</div>}
      {tab === "students" && (students.length ? <div className="hd-student-grid">{students.map((s) => <AdminStudentCard key={s.id} s={s} onOpen={() => setStudent(s)} />)}</div> : <section className="hd-panel">No students have an active plan here.</section>)}
      {tab === "orders" && <section className="hd-panel">{orders.length === 0 && "No recent orders."}{orders.map((o) => (
        <div className="hd-row" key={o.id}><div className="hd-row-main"><div className="hd-row-title">{o.student_email}</div><div className="hd-row-meta">{o.status.replace("_", " ")} · {timeAgo(o.created_at)}</div></div><b>{formatKsh(o.amount)}</b></div>
      ))}</section>}
      {student && <StudentDetailModal userId={student.id} fallbackName={student.full_name} onClose={() => setStudent(null)} />}
      {managing && <HotelDetailModal hotelId={hotelId} onClose={() => { setManaging(false); load(); }} onRemoved={() => navigate("/admin/hotels")} />}
    </div>
  );
}
