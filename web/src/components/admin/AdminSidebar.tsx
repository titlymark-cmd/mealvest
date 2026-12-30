import React, { useState } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import { TrendingUp, Building2, GraduationCap, Users, ShoppingBag, CreditCard, LogOut, BarChart3, Megaphone, Wallet, UtensilsCrossed, Ellipsis, ShieldCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../layout/sidebarConfig";
import logo from "../../assets/mealvest-logo.png";
import "../../styles/hotel.css";
import "../../styles/admin.css";
import { Modal } from "../ui/Modal";

const NAV_ITEMS = [
  { to: "/admin/home", label: "Overview", icon: TrendingUp, end: true },
  { to: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/admin/hotels", label: "Hotels", icon: Building2 },
  { to: "/admin/default-menu", label: "Default Menu", icon: UtensilsCrossed },
  { to: "/admin/students", label: "Students", icon: Users },
  { to: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { to: "/admin/payments", label: "Payments", icon: CreditCard },
  { to: "/admin/payouts", label: "Payouts", icon: Wallet },
  { to: "/admin/notifications", label: "Notifications", icon: Megaphone },
  { to: "/admin/security", label: "Security", icon: ShieldCheck },
  { to: "/admin/universities", label: "University Ambassadors", icon: GraduationCap },
];

const NAV_GROUPS = [
  { label: "Workspace", items: NAV_ITEMS.slice(0, 2) },
  { label: "Partners & users", items: NAV_ITEMS.slice(2, 6) },
  { label: "Finance", items: NAV_ITEMS.slice(6, 8) },
  { label: "Platform", items: NAV_ITEMS.slice(8) },
];

// Re-exported under admin-specific names for existing call sites —
// values come from the shared sidebarConfig so every dashboard shell
// (admin, hotel owner, …) stays in sync.
export const ADMIN_MOBILE_BREAKPOINT = SIDEBAR_MOBILE_BREAKPOINT;
export const ADMIN_SIDEBAR_WIDTH = SIDEBAR_WIDTH;

export function AdminSidebar() {
  const { logout } = useAuth();
  const { width } = useWindowSize();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const isMobile = width < ADMIN_MOBILE_BREAKPOINT;

  if (isMobile) {
    const primary = NAV_ITEMS.filter((item) => ["/admin/home", "/admin/hotels", "/admin/students", "/admin/orders"].includes(item.to));
    const more = NAV_ITEMS.filter((item) => !primary.includes(item) && item.to !== "/admin/universities");
    const moreActive = more.some((item) => pathname.startsWith(item.to));
    return (
      <>
      <nav className="hd-tabbar" aria-label="Admin navigation" data-tour="admin-nav">
        {primary.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="hd-tab"
          >
            <Icon size={18} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
        <button type="button" className="hd-tab" data-active={moreActive} aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Ellipsis size={18} aria-hidden="true" /> More
        </button>
      </nav>
      <Modal open={moreOpen} title="More" onClose={() => setMoreOpen(false)}>
        <ul className="hd-more-list">
          {more.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link to={to} onClick={() => setMoreOpen(false)}>
                <Icon size={20} aria-hidden="true" /> {label}
              </Link>
            </li>
          ))}
          <li><Link to="/admin/universities" onClick={() => setMoreOpen(false)}><GraduationCap size={20} aria-hidden="true" /> University Ambassadors</Link></li>
          <li><button type="button" className="hd-more-out" onClick={() => logout()}><LogOut size={20} aria-hidden="true" /> Log out</button></li>
        </ul>
      </Modal>
      </>
    );
  }

  return (
    <aside className="hd-side admin-side" style={{ width: ADMIN_SIDEBAR_WIDTH }} data-tour="admin-nav">
      <div className="hd-side-brand">
        <img src={logo} alt="" />
        <b>MEALVEST</b>
      </div>
      <span className="hd-side-tag">Administration</span>

      <nav className="hd-nav admin-nav" aria-label="Admin navigation">
        {NAV_GROUPS.map((group) => (
          <div className="admin-nav-group" key={group.label}>
            <span className="admin-nav-label">{group.label}</span>
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end}>
                <Icon size={17} aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <nav className="hd-nav" style={{ flex: "none" }} aria-label="Account">
      <button type="button" className="hd-side-out" onClick={() => logout()}>
        <LogOut size={16} aria-hidden="true" /> Log out
      </button>
      </nav>
    </aside>
  );
}
