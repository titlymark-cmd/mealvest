import React from "react";
import { AdminStudent } from "../../services/adminApi";
import { formatKsh } from "./adminFormat";

export function AdminStudentCard({ s, onOpen }: { s: AdminStudent; onOpen: () => void }) {
  const total = Number(s.total_amount ?? 0);
  const left = Number(s.remaining_amount ?? 0);
  const pct = total > 0 ? Math.min(100, (left / total) * 100) : 0;
  const active = s.budget_status === "active";
  return (
    <button type="button" className="hd-panel hd-student ad-student" onClick={onOpen}>
      <span className="ad-who">
        <span className="hd-avatar" style={{ backgroundColor: "#8f3a24" }}>{s.full_name.charAt(0).toUpperCase()}</span>
        <span><b className="hd-row-title">{s.full_name}</b><span className="hd-row-meta">{s.email}</span>{s.institution && <span className="hd-row-meta">{s.institution}</span>}</span>
      </span>
      {total > 0 ? (
        <span className="hd-well">
          <span className="ad-line"><span className="hd-pill" data-tone={active ? "good" : "muted"}>{active ? "Active plan" : "Ended"}</span><span>{s.number_of_days}-day plan</span></span>
          <span className="ad-line"><b>{formatKsh(left)} left</b><span>of {formatKsh(total)}</span></span>
          <span className="hd-meter"><span style={{ width: `${pct}%` }} /></span>
          {s.daily_allowance && <span className="ad-line"><span>Daily allowance</span><b>{formatKsh(s.daily_allowance)}</b></span>}
          {s.end_date && <span className="ad-line"><span>{active ? "Ends" : "Ended"}</span><b>{new Date(s.end_date).toLocaleDateString()}</b></span>}
        </span>
      ) : <span className="hd-well">No meal plan yet</span>}
    </button>
  );
}
