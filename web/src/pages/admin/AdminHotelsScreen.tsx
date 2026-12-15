import React, { useEffect, useState, useCallback } from "react";
import { PAYOUT_FEE_PERCENT, formatPayoutTime12, isValidPayoutTime, payoutConfigPayload } from "../../utils/payoutMode";
import { Store, Plus, Pencil, MapPin, Search, Eye, EyeOff, Calendar, Wallet, Clock, Ban, Check, RotateCcw } from "lucide-react";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { timeAgo, badgeColorFor } from "../../components/admin/adminFormat";
import { AddHotelModal } from "../../components/admin/AddHotelModal";
import { HotelDetailModal } from "../../components/admin/HotelDetailModal";
import {
  fetchAdminHotels,
  approveHotel,
  suspendHotel,
  updateHotelPayoutSettings,
  AdminHotel,
} from "../../services/adminApi";
import "../../styles/admin.css";

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  pending_verification: "Pending review",
  suspended: "Suspended",
  expired: "Expired",
};

/** Hotel photo with a placeholder for hotels that have none, or whose link no longer loads. */
function HotelPhoto({ url }: { url: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return url && url !== failedUrl ? (
    <img src={url} alt="" onError={() => setFailedUrl(url)} />
  ) : (
    <Store size={30} aria-hidden="true" />
  );
}

export default function AdminHotelsScreen() {
  const { authFetch } = useAuth();
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [editingPayoutId, setEditingPayoutId] = useState<string | null>(null);
  const [timeDraft, setTimeDraft] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showVotingForm, setShowVotingForm] = useState(false);
  const [votesPublic, setVotesPublic] = useState(true);
  const [vName, setVName] = useState("");
  const [vLocation, setVLocation] = useState("");
  const [vDesc, setVDesc] = useState("");
  const [vLogo, setVLogo] = useState("");
  const [vMsg, setVMsg] = useState("");
  const [detailHotelId, setDetailHotelId] = useState<string | null>(null);
  // Search and status filter work on the list already loaded (same pattern as Orders).
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const load = useCallback(async () => {
    try {
      const hs = await fetchAdminHotels(authFetch);
      setHotels(hs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load hotels.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async (hotelId: string) => {
    setActingOn(hotelId);
    try {
      await approveHotel(authFetch, hotelId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve this hotel.");
    } finally {
      setActingOn(null);
    }
  };

  const handleSuspend = async (hotelId: string) => {
    setActingOn(hotelId);
    try {
      await suspendHotel(authFetch, hotelId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not suspend this hotel.");
    } finally {
      setActingOn(null);
    }
  };

  const startEditPayout = (hotel: AdminHotel) => {
    setEditingPayoutId(hotel.id);
    setTimeDraft(hotel.payout_time ?? "");
  };

  const savePayout = async (hotelId: string) => {
    if (!isValidPayoutTime(timeDraft)) {
      setError("Choose a valid daily payout time.");
      return;
    }
    setActingOn(hotelId);
    try {
      await updateHotelPayoutSettings(authFetch, hotelId, payoutConfigPayload(timeDraft));
      setEditingPayoutId(null);
      setError(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update payout settings.");
    } finally {
      setActingOn(null);
    }
  };

  useEffect(() => {
    authFetch("/api/voting/admin/visibility")
      .then((r) => r.json())
      .then((d) => setVotesPublic(d.votesPublic !== false))
      .catch(() => {});
  }, [authFetch]);

  const toggleVotes = async () => {
    const next = !votesPublic;
    setVotesPublic(next);
    try {
      await authFetch("/api/voting/admin/visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ votesPublic: next }),
      });
    } catch {
      setVotesPublic(!next);
    }
  };

  const createVotingHotel = async () => {
    setVMsg("");
    try {
      const res = await authFetch("/api/voting/admin/hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: vName, location: vLocation, description: vDesc, imageUrl: vLogo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "Failed");
      setVMsg("Hotel added for voting!");
      setVName(""); setVLocation(""); setVDesc(""); setVLogo("");
      setShowVotingForm(false);
      await load();
    } catch (e: any) {
      setVMsg(e.message || "Error");
    }
  };

  if (loading) {
    return (
      <div className="ah ah-center">
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = hotels.filter(
    (h) => (!statusFilter || h.status === statusFilter) && (!q || `${h.name} ${h.location ?? ""}`.toLowerCase().includes(q))
  );

  return (
    <div className="ah">
      <header className="ah-head">
        <div className="ah-title">
          <span className="an2-kicker">Central administration</span>
          <h1>Hotels</h1>
          <p>{hotels.length} partner hotel{hotels.length === 1 ? "" : "s"} registered with MEALVEST.</p>
        </div>
        <div className="ah-actions">
          <button type="button" className="ah-btn ah-btn-primary" onClick={() => setShowAddModal(true)}>
            <Plus size={16} aria-hidden="true" /> Add hotel
          </button>
          <button type="button" className="ah-btn" aria-expanded={showVotingForm} onClick={() => setShowVotingForm((v) => !v)}>
            <Plus size={16} aria-hidden="true" /> Add for voting
          </button>
          <button type="button" className="ah-btn" onClick={toggleVotes}>
            {votesPublic ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
            {votesPublic ? "Votes visible" : "Votes hidden"}
          </button>
        </div>
      </header>

      <div className="ao-bar ah-bar">
        <label className="ao-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Search hotels" placeholder="Search hotels..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Hotel status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      {showVotingForm && (
        <div className="an-card">
          <p className="an-title">Add hotel for voting</p>
          <label className="an-field">
            Name
            <input placeholder="Hotel name" value={vName} onChange={(e) => setVName(e.target.value)} />
          </label>
          <label className="an-field">
            Location
            <input placeholder="e.g. Nyawita, Maseno" value={vLocation} onChange={(e) => setVLocation(e.target.value)} />
          </label>
          <label className="an-field">
            Target students for partnership
            <input placeholder="e.g. 500 students" value={vDesc} onChange={(e) => setVDesc(e.target.value)} />
          </label>
          <label className="an-field">
            Banner / logo
            <input type="file" accept="image/*" onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const img = new Image();
              const url = URL.createObjectURL(f);
              img.onload = () => {
                const canvas = document.createElement("canvas");
                const max = 800;
                let w = img.width, h = img.height;
                if (w > max || h > max) {
                  if (w > h) { h = Math.round(h * max / w); w = max; }
                  else { w = Math.round(w * max / h); h = max; }
                }
                canvas.width = w; canvas.height = h;
                canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
                setVLogo(canvas.toDataURL("image/jpeg", 0.7));
                URL.revokeObjectURL(url);
              };
              img.src = url;
            }} />
          </label>
          <label className="an-field">
            Or paste an image URL
            <input placeholder="https://" value={vLogo.startsWith("data:") ? "" : vLogo} onChange={(e) => setVLogo(e.target.value)} />
          </label>
          {vLogo && <img className="ah-preview" src={vLogo} alt="Banner preview" />}
          <button type="button" className="an-send" onClick={createVotingHotel}>Save hotel for voting</button>
        </div>
      )}
      {vMsg && <p className="ah-msg" role="status">{vMsg}</p>}

      {showAddModal && (
        <AddHotelModal
          onClose={() => setShowAddModal(false)}
          onCreated={() => {
            setShowAddModal(false);
            load();
          }}
        />
      )}

      {error && <p className="ao-error" role="alert">{error}</p>}

      {detailHotelId && (
        <HotelDetailModal
          hotelId={detailHotelId}
          onClose={() => setDetailHotelId(null)}
          onRemoved={load}
        />
      )}

      {shown.length === 0 && hotels.length > 0 && (
        <div className="ao-empty">
          No hotels match your search.
          <button type="button" className="ah-btn" onClick={() => { setQuery(""); setStatusFilter(""); }}>
            <RotateCcw size={15} aria-hidden="true" /> Clear filters
          </button>
        </div>
      )}

      <div className="ah-grid">
        {shown.map((item) => (
          <article key={item.id} className="ah-card" onClick={() => setDetailHotelId(item.id)}>
            <span className="ah-badge" data-status={item.status}>{STATUS_LABEL[item.status] || item.status}</span>

            <div className="ah-media">
              <div className="ah-photo">
                <HotelPhoto url={item.image_url} />
              </div>
              <span className="ah-initial" style={{ backgroundColor: badgeColorFor(item.id) }} aria-hidden="true">
                {item.name.trim().charAt(0).toUpperCase()}
              </span>
            </div>

            <div className="ah-info">
              <button type="button" className="ah-name">{item.name}</button>
              <span><MapPin size={14} aria-hidden="true" />{item.location || "No location set"}</span>
              <hr />
              <span>
                <Calendar size={14} aria-hidden="true" />
                {item.status === "pending_verification" ? "Requested: " : "Partner since: "}
                {timeAgo(item.created_at)}
              </span>
              <span><Wallet size={14} aria-hidden="true" />Payout fee: {PAYOUT_FEE_PERCENT}% (fixed)</span>

              {editingPayoutId === item.id ? (
                <div className="ah-edit" onClick={(e) => e.stopPropagation()}>
                  <input aria-label="Daily payout time (EAT)" type="time" value={timeDraft} onChange={(e) => setTimeDraft(e.target.value)} />
                  <button type="button" className="ah-save" onClick={() => savePayout(item.id)} disabled={actingOn === item.id}>Save</button>
                </div>
              ) : (
                <button
                  type="button"
                  className="ah-payout"
                  onClick={(e) => {
                    e.stopPropagation();
                    startEditPayout(item);
                  }}
                >
                  <Clock size={14} aria-hidden="true" />
                  <em>Payout: Daily at <b>{formatPayoutTime12(item.payout_time)} EAT</b></em>
                  <Pencil size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="ah-foot" onClick={(e) => e.stopPropagation()}>
              {item.status === "pending_verification" && (
                <button type="button" className="ah-action ah-approve" onClick={() => handleApprove(item.id)} disabled={actingOn === item.id}>
                  <Check size={18} aria-hidden="true" /> Approve
                </button>
              )}
              {item.status === "active" && (
                <button type="button" className="ah-action ah-suspend" onClick={() => handleSuspend(item.id)} disabled={actingOn === item.id}>
                  <Ban size={18} aria-hidden="true" /> Suspend
                </button>
              )}
              {item.status === "suspended" && (
                <button type="button" className="ah-action ah-approve" onClick={() => handleApprove(item.id)} disabled={actingOn === item.id}>
                  <RotateCcw size={18} aria-hidden="true" /> Reactivate
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
