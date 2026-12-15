import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, DollarSign, MapPin, QrCode, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { fetchHotelDashboard, fetchOwnMenu, HotelDashboard, HotelMenuItem } from "../../services/hotelStaffApi";
import {
  Banner,
  PageHeader,
  Panel,
  PanelHead,
  StatTile,
  StatusPill,
  HOTEL_STATUS,
  whole,
} from "../../components/hotel/hd";
import { SkeletonRegion, SkeletonStats, SkeletonList } from "../../components/ui/Skeleton";

export default function HotelStaffHomeScreen() {
  const { authFetch } = useAuth();
  const [dashboard, setDashboard] = useState<HotelDashboard | null>(null);
  const [menu, setMenu] = useState<HotelMenuItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [data, items] = await Promise.all([
        fetchHotelDashboard(authFetch),
        fetchOwnMenu(authFetch).catch(() => null),
      ]);
      setDashboard(data);
      setMenu(items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="hd-page mv-page">
        <SkeletonRegion label="staff dashboard">
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <SkeletonStats count={4} />
            <SkeletonList rows={3} thumb="none" />
          </div>
        </SkeletonRegion>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="hd-page mv-page">
        <PageHeader eyebrow="Staff dashboard" title="Overview" />
        <Banner tone="bad" title="We couldn't load the dashboard" action={
          <button className="hd-btn hd-btn-dark hd-btn-sm" onClick={() => { setLoading(true); load(); }}>Try again</button>
        }>
          {error ?? "Please check your connection and try again."}
        </Banner>
      </div>
    );
  }

  const status = HOTEL_STATUS[dashboard.hotel.status] ?? { label: dashboard.hotel.status, tone: "muted" as const };
  const place = dashboard.hotel.location || dashboard.hotel.address;
  const available = menu?.filter((item) => item.available).length ?? null;

  return (
    <div className="hd-page mv-page">
      <PageHeader
        eyebrow="Staff dashboard"
        title={dashboard.hotel.name || "Your hotel"}
        subtitle={
          <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
            <StatusPill tone={status.tone} onDark>{status.label}</StatusPill>
            {place && <span style={{ display: "inline-flex", gap: 5, alignItems: "center" }}><MapPin size={13} /> {place}</span>}
            {available !== null && <span style={{ display: "inline-flex", gap: 5, alignItems: "center" }}><UtensilsCrossed size={13} /> {available} of {menu!.length} meals available</span>}
          </span>
        }
        actions={<Link to="/hotel-staff/scanner" className="hd-btn hd-btn-primary"><QrCode size={18} /> Scan QR</Link>}
      />

      {error && <Banner tone="bad" title="Some information may be out of date">{error}</Banner>}

      <section className="hd-stats" aria-label="Today at a glance">
        <StatTile icon={<ClipboardList size={18} />} label="Redeemed today" value={String(dashboard.stats.redeemed_orders)} />
        <StatTile icon={<ShoppingBag size={18} />} label="Pending orders" value={String(dashboard.stats.pending_orders)} />
        <StatTile icon={<DollarSign size={18} />} label="Revenue today" value={whole(dashboard.stats.revenue_today)} />
        <StatTile icon={<UtensilsCrossed size={18} />} label="Menu items" value={String(dashboard.stats.menu_item_count)} sub={available === null ? undefined : `${available} available`} />
      </section>

      <div className="hd-grid-2">
        <Panel>
          <PanelHead icon={<QrCode size={18} />} title="Counter operations" subtitle="Scan and redeem student meals" />
          <div style={{ display: "grid", gap: 10 }}>
            <Link to="/hotel-staff/scanner" className="hd-btn hd-btn-primary">
              <QrCode size={18} /> Scan meal QR
            </Link>
            <Link to="/hotel-staff/orders" className="hd-btn hd-btn-quiet">
              <ClipboardList size={18} /> View today's orders
            </Link>
          </div>
        </Panel>

        <Panel>
          <PanelHead icon={<UtensilsCrossed size={18} />} title="Menu availability" subtitle="Control which meals students can order" />
          <div style={{ display: "grid", gap: 10 }}>
            <Link to="/hotel-staff/menu" className="hd-btn hd-btn-dark">
              <UtensilsCrossed size={18} /> Manage availability
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
