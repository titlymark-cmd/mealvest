import React from "react";
import { NavLink } from "react-router-dom";
import { LifeBuoy, ShieldCheck, LogOut } from "lucide-react";
import { COLORS, FONTS, RADIUS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../layout/sidebarConfig";
import logo from "../../assets/mealvest-logo.png";

/**
 * Support desk sidebar. Deliberately only two destinations: the queue and
 * the agent's own account. A support_agent cannot reach hotels, students,
 * orders or payouts on the API either — this nav mirrors that limit rather
 * than hiding buttons that would still work.
 */
const NAV_ITEMS = [
  { to: "/support/queue", label: "Queue", icon: LifeBuoy, end: true },
  { to: "/support/security", label: "Account", icon: ShieldCheck },
];

export function SupportSidebar() {
  const { logout, user } = useAuth();
  const { width } = useWindowSize();
  const isMobile = width < SIDEBAR_MOBILE_BREAKPOINT;

  if (isMobile) {
    return (
      <nav style={mobileStyles.bar} aria-label="Support desk">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            style={({ isActive }) => ({ ...mobileStyles.item, ...(isActive ? mobileStyles.itemActive : null) })}
          >
            <Icon size={18} color={COLORS.textOnDark} aria-hidden />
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
      <span style={styles.tagline}>Support desk</span>

      <nav style={styles.nav} aria-label="Support desk">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            style={({ isActive }) => ({ ...styles.navItem, ...(isActive ? styles.navItemActive : null) })}
          >
            <Icon size={17} color={COLORS.textOnDark} aria-hidden />
            <span style={styles.navLabel}>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div style={styles.agentBox}>
        <span style={styles.agentRole}>Signed in as</span>
        <span style={styles.agentName}>{user?.fullName || user?.email || "Support agent"}</span>
      </div>

      <button onClick={() => logout()} style={styles.logoutRow}>
        <LogOut size={16} color={COLORS.danger} aria-hidden />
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
    width: SIDEBAR_WIDTH,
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
  navItemActive: { backgroundColor: "var(--mv-espresso)", boxShadow: "var(--neu-dark-pressed)" },
  navLabel: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.textOnDark },
  agentBox: { display: "flex", flexDirection: "column", gap: 2, padding: "10px 12px", borderTop: "1px solid var(--mv-hairline)" },
  agentRole: { fontFamily: FONTS.body, fontSize: 11, color: COLORS.textOnDarkMuted },
  agentName: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 12, color: COLORS.textOnDark, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  logoutRow: { display: "flex", flexDirection: "row", alignItems: "center", gap: 10, padding: "10px 12px" },
  logoutText: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 13, color: COLORS.danger },
};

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
  },
  item: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 3,
    padding: "6px 14px",
    borderRadius: 12,
    textDecoration: "none",
  },
  itemActive: { backgroundColor: "var(--mv-espresso)", boxShadow: "var(--neu-dark-pressed)" },
  label: { fontFamily: FONTS.bodySemibold, fontWeight: 600, fontSize: 10, color: COLORS.textOnDark },
};
