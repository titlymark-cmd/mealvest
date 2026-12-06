import React from "react";
import { NavLink } from "react-router-dom";
import { TrendingUp, Building2, Users, ShoppingBag, CreditCard, LogOut, BarChart3, Megaphone, Wallet, UtensilsCrossed, LifeBuoy, Headset } from "lucide-react";
import { COLORS, FONTS, RADIUS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../layout/sidebarConfig";
import logo from "../../assets/mealvest-logo.png";

const NAV_ITEMS = [
  { to: "/admin/home", label: "Overview", icon: TrendingUp, end: true },
  { to: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/admin/hotels", label: "Hotels", icon: Building2 },
  { to: "/admin/default-menu", label: "Default Menu", icon: UtensilsCrossed },
  { to: "/admin/students", label: "Students", icon: Users },
  { to: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { to: "/admin/payments", label: "Payments", icon: CreditCard },
  { to: "/admin/payouts", label: "Payouts", icon: Wallet },
  { to: "/admin/support", label: "Support", icon: LifeBuoy },
  { to: "/admin/support-agents", label: "Support team", icon: Headset },
  { to: "/admin/notifications", label: "Notifications", icon: Megaphone },
];

// Re-exported under admin-specific names for existing call sites —
// values come from the shared sidebarConfig so every dashboard shell
// (admin, hotel owner, …) stays in sync.
export const ADMIN_MOBILE_BREAKPOINT = SIDEBAR_MOBILE_BREAKPOINT;
export const ADMIN_SIDEBAR_WIDTH = SIDEBAR_WIDTH;

export function AdminSidebar() {
  const { logout } = useAuth();
  const { width } = useWindowSize();
  const isMobile = width < ADMIN_MOBILE_BREAKPOINT;

  if (isMobile) {
    // No "Log out" item here — with 5 nav items already, a 6th tab
    // would crowd the bar. Logout instead lives on the Overview
    // banner (see AdminOverviewScreen), reachable from every screen
    // via the Overview tab.
    return (
      <nav style={mobileStyles.bar}>
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            style={({ isActive }) => ({
              ...mobileStyles.item,
              ...(isActive ? mobileStyles.itemActive : null),
            })}
          >
            <Icon size={18} color={COLORS.textOnDark} />
            <span style={mobileStyles.label}>{label}</span>
          </NavLink>
        ))}
      </nav>
    );
  }

  return (
    <div style={styles.sidebar}>
      <div style={styles.brandRow}>
        <img src={logo} alt="" style={styles.logo} />
        <span style={styles.brandText}>MEALVEST</span>
      </div>
      <span style={styles.tagline}>Platform overview</span>

      <nav style={styles.nav}>
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            style={({ isActive }) => ({
              ...styles.navItem,
              ...(isActive ? styles.navItemActive : null),
            })}
          >
            <Icon size={17} color={COLORS.textOnDark} />
            <span style={styles.navLabel}>{label}</span>
          </NavLink>
        ))}
      </nav>

      <button onClick={() => logout()} style={styles.logoutRow}>
        <LogOut size={16} color={COLORS.danger} />
        <span style={styles.logoutText}>Log out</span>
      </button>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  sidebar: {
    position: "fixed",
    top: 0,
    left: 0,
    width: ADMIN_SIDEBAR_WIDTH,
    height: "100vh",
    zIndex: 40,
    backgroundColor: COLORS.bgDeep,
    borderRight: "1px solid var(--mv-hairline)",
    boxShadow: "8px 0 24px rgba(0,0,0,0.35)",
    display: "flex",
    flexDirection: "column",
    padding: 20,
  },
  brandRow: { display: "flex", flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 36, height: 36, borderRadius: RADIUS.sm, objectFit: "cover" },
  brandText: { fontFamily: FONTS.displayBold, fontWeight: 800, fontSize: 16, color: COLORS.textOnDark, letterSpacing: 0.5 },
  tagline: { display: "block", fontFamily: FONTS.body, fontSize: 12, color: COLORS.textOnDarkMuted, marginTop: 8, marginBottom: 20 },
  nav: { display: "flex", flexDirection: "column", gap: 4, flex: 1 },
  navItem: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: "10px 12px",
    borderRadius: RADIUS.sm,
    textDecoration: "none",
  },
  navItemActive: {
    backgroundColor: "var(--mv-espresso)",
    boxShadow: "var(--neu-dark-pressed)",
  },
  navLabel: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.textOnDark },
  logoutRow: { display: "flex", flexDirection: "row", alignItems: "center", gap: 10, padding: "10px 12px", marginTop: "auto" },
  logoutText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.danger },
};

// Floating pill bar pinned to the bottom of the viewport — sized to
// its content (icon + label per item), not stretched edge to edge.
const mobileStyles: Record<string, React.CSSProperties> = {
  bar: {
    position: "fixed",
    left: 14,
    right: 14,
    bottom: "calc(14px + var(--safe-bottom))",
    zIndex: 50,
    backgroundColor: "var(--mv-surface-dark)",
    border: "1px solid var(--mv-hairline)",
    borderRadius: 999,
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
    padding: "8px 6px",
    boxShadow: "var(--neu-dark-raised)",
    overflowX: "auto",
  },
  item: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 3,
    padding: "6px 10px",
    borderRadius: 12,
    textDecoration: "none",
    flexShrink: 0,
  },
  itemActive: {
    backgroundColor: "var(--mv-espresso)",
    boxShadow: "var(--neu-dark-pressed)",
  },
  label: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 10, color: COLORS.textOnDark },
};
