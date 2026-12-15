import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  BarChart3,
  UserPlus,
  Megaphone,
  Building2,
  UtensilsCrossed,
  Headphones,
  Users2,
  Rocket,
  CheckSquare,
  FileText,
  Bell,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  GraduationCap,
  MoreHorizontal,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import { UniversityItem } from "../../services/ambassadorApi";
import logo from "../../assets/mealvest-logo.png";
import { COLORS, FONTS, RADIUS, NEU } from "../../styles/theme";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../layout/sidebarConfig";

export interface AmbassadorSidebarProps {
  currentUniversity?: UniversityItem | null;
  universities?: UniversityItem[];
  onSelectUniversity?: (uni: UniversityItem) => void;
  isCentralAdmin?: boolean;
}

const NAV_ITEMS = [
  { to: "/ambassador/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/ambassador/analytics", label: "University Analytics", icon: BarChart3 },
  { to: "/ambassador/acquisition", label: "Student Acquisition", icon: UserPlus },
  { to: "/ambassador/marketing", label: "Digital Marketing", icon: Megaphone },
  { to: "/ambassador/hotels", label: "Hotel Partnerships", icon: Building2 },
  { to: "/ambassador/hotel-performance", label: "Hotel Performance", icon: UtensilsCrossed },
  { to: "/ambassador/customer-care", label: "Customer Care", icon: Headphones },
  { to: "/ambassador/team", label: "Team Management", icon: Users2 },
  { to: "/ambassador/campaigns", label: "Campaign Management", icon: Rocket },
  { to: "/ambassador/tasks", label: "Tasks & Activities", icon: CheckSquare },
  { to: "/ambassador/reports", label: "Reports", icon: FileText },
  { to: "/ambassador/announcements", label: "Announcements", icon: Bell },
  { to: "/ambassador/settings", label: "Settings", icon: Settings },
];

const NAV_GROUPS = [
  { label: "Workspace", items: NAV_ITEMS.slice(0, 3) },
  { label: "Partnerships", items: NAV_ITEMS.slice(3, 7) },
  { label: "Operations", items: NAV_ITEMS.slice(7, 11) },
  { label: "Account", items: NAV_ITEMS.slice(11) },
];

const MOBILE_PRIMARY = [NAV_ITEMS[0], NAV_ITEMS[1], NAV_ITEMS[2], NAV_ITEMS[4]];

export function AmbassadorSidebar({
  currentUniversity,
  universities = [],
  onSelectUniversity,
  isCentralAdmin = false,
}: AmbassadorSidebarProps) {
  const { user, logout } = useAuth();
  const { width } = useWindowSize();
  const isMobile = width < SIDEBAR_MOBILE_BREAKPOINT;
  const [collapsed, setCollapsed] = useState(false);
  const [showSelector, setShowSelector] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  const sidebarWidth = collapsed ? 76 : SIDEBAR_WIDTH;

  if (isMobile) {
    return (
      <>
        <nav aria-label="Ambassador navigation" style={styles.mobileNav} data-tour="ambassador-nav">
          {MOBILE_PRIMARY.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              style={({ isActive }) => ({
                ...styles.mobileNavItem,
                ...(isActive ? styles.mobileNavItemActive : null),
              })}
            >
              <Icon size={19} color={COLORS.textOnDark} />
              <span style={styles.mobileNavLabel}>
                {label === "University Analytics" ? "Analytics" : label === "Student Acquisition" ? "Students" : label === "Hotel Partnerships" ? "Hotels" : label}
              </span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setShowMobileMenu(true)}
            style={styles.mobileMoreButton}
            aria-label="Open more navigation"
          >
            <MoreHorizontal size={20} color={COLORS.textOnDark} />
            <span style={styles.mobileNavLabel}>More</span>
          </button>
        </nav>
        {showMobileMenu && (
          <div role="dialog" aria-modal="true" aria-label="All ambassador sections" style={styles.mobileMenuBackdrop}>
            <div style={styles.mobileMenu}>
              <div style={styles.mobileMenuHeader}>
                <span style={styles.mobileMenuTitle}>Ambassador menu</span>
                <button type="button" onClick={() => setShowMobileMenu(false)} style={styles.mobileClose} aria-label="Close menu">
                  <X size={20} />
                </button>
              </div>
              {NAV_GROUPS.map((group) => (
                <div key={group.label} style={styles.mobileMenuGroup}>
                  <span style={styles.mobileMenuGroupLabel}>{group.label}</span>
                  {group.items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      onClick={() => setShowMobileMenu(false)}
                      style={({ isActive }) => ({
                        ...styles.mobileMenuLink,
                        ...(isActive ? styles.mobileMenuLinkActive : null),
                      })}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </div>
              ))}
            </div>
          </div>
      )}
      </>
    );
  }

  return (
    <aside
      data-tour="ambassador-nav"
      style={{
        ...styles.sidebar,
        width: sidebarWidth,
        transition: "width 0.2s ease-in-out",
      }}
    >
      {/* Brand Header */}
      <div style={styles.header}>
        <div style={styles.brandRow}>
          <img src={logo} alt="MealVest" style={styles.logo} />
          {!collapsed && (
            <div style={styles.brandInfo}>
              <span style={styles.brandTitle}>MEALVEST</span>
              <span style={styles.brandTag}>Ambassador HQ</span>
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed(!collapsed)}
          style={styles.collapseBtn}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label="Toggle sidebar width"
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>

      {/* University Selector Box */}
      {!collapsed && (
        <div style={styles.uniSelectorContainer}>
          <div style={styles.uniSelectorLabel}>Assigned Institution</div>
          <div
            style={styles.uniSelectorBox}
            onClick={() => isCentralAdmin && setShowSelector(!showSelector)}
            title={isCentralAdmin ? "Switch university (Central Admin)" : "Assigned Branch"}
          >
            <GraduationCap size={18} color="#059669" style={{ flexShrink: 0 }} />
            <span style={styles.uniNameText}>{currentUniversity?.name || "Maseno University"}</span>
            {isCentralAdmin && (
              <span style={styles.adminBadge} title="Central Admin Multi-Access">
                Admin
              </span>
            )}
          </div>

          {isCentralAdmin && showSelector && universities.length > 0 && (
            <div style={styles.uniDropdown}>
              <div style={styles.dropdownHeader}>Select University:</div>
              {universities.map((uni) => (
                <button
                  key={uni.id}
                  onClick={() => {
                    onSelectUniversity?.(uni);
                    setShowSelector(false);
                  }}
                  style={{
                    ...styles.uniDropdownItem,
                    backgroundColor: currentUniversity?.id === uni.id ? "#ECFDF5" : "transparent",
                    color: currentUniversity?.id === uni.id ? "#065F46" : "#374151",
                  }}
                >
                  <GraduationCap size={15} />
                  <span>{uni.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Navigation List */}
      <nav style={styles.navScroll}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label} style={styles.navGroup}>
            {!collapsed && <span style={styles.navGroupLabel}>{group.label}</span>}
            {group.items.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                style={({ isActive }) => ({
                  ...styles.navItem,
                  ...(isActive ? styles.navItemActive : null),
                  justifyContent: collapsed ? "center" : "flex-start",
                  paddingLeft: collapsed ? 0 : 12,
                })}
                title={collapsed ? label : undefined}
              >
                <Icon size={18} style={{ flexShrink: 0 }} />
                {!collapsed && <span style={styles.navLabel}>{label}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {/* User Footer */}
      <div style={styles.footer}>
        {!collapsed && (
          <div style={styles.userRow}>
            <div style={styles.avatarCircle}>
              {(user?.fullName || "A")[0].toUpperCase()}
            </div>
            <div style={styles.userInfo}>
              <span style={styles.userName}>{user?.fullName || "Ambassador"}</span>
              <span style={styles.userRole}>
                {user?.role === "mealvest_admin" ? "Central Admin" : "University Ambassador"}
              </span>
            </div>
          </div>
        )}
        <button
          onClick={() => logout()}
          style={{
            ...styles.logoutBtn,
            justifyContent: collapsed ? "center" : "flex-start",
          }}
          title="Sign out"
        >
          <LogOut size={16} color="#DC2626" />
          {!collapsed && <span style={styles.logoutText}>Log out</span>}
        </button>
      </div>
    </aside>
  );
}

const styles: Record<string, React.CSSProperties> = {
  sidebar: {
    position: "fixed",
    top: 0,
    left: 0,
    height: "100vh",
    backgroundColor: COLORS.bgDeep,
    borderRight: "1px solid var(--mv-hairline)",
    zIndex: 50,
    display: "flex",
    flexDirection: "column",
    boxShadow: "8px 0 24px rgba(0,0,0,0.35)",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "16px",
    borderBottom: "1px solid var(--mv-hairline)",
  },
  brandRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
  },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 8,
    objectFit: "contain",
  },
  brandInfo: {
    display: "flex",
    flexDirection: "column",
  },
  brandTitle: {
    fontSize: 15,
    fontWeight: 800,
    color: COLORS.textOnDark,
    letterSpacing: "0.05em",
  },
  brandTag: {
    fontSize: 11,
    color: COLORS.accent,
    fontWeight: 600,
  },
  collapseBtn: {
    background: NEU.surfaceDark,
    border: "1px solid var(--mv-hairline)",
    borderRadius: 6,
    width: 26,
    height: 26,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    color: COLORS.textOnDark,
  },
  uniSelectorContainer: {
    position: "relative",
    padding: "12px 14px",
    borderBottom: "1px solid var(--mv-hairline)",
    backgroundColor: "rgba(29,21,17,0.35)",
  },
  uniSelectorLabel: {
    fontSize: 10,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: COLORS.textOnDarkMuted,
    marginBottom: 4,
  },
  uniSelectorBox: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    backgroundColor: NEU.surfaceDark,
    boxShadow: NEU.darkInset,
    border: "1px solid var(--mv-hairline)",
    padding: "8px 10px",
    borderRadius: 8,
    cursor: "pointer",
  },
  uniNameText: {
    fontSize: 13,
    fontWeight: 600,
    color: COLORS.textOnDark,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  adminBadge: {
    fontSize: 10,
    fontWeight: 700,
    backgroundColor: "#FEF3C7",
    color: "#92400E",
    padding: "2px 6px",
    borderRadius: 4,
  },
  uniDropdown: {
    position: "absolute",
    top: "100%",
    left: 14,
    right: 14,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -2px rgba(0,0,0,0.05)",
    border: "1px solid #E5E7EB",
    zIndex: 100,
    maxHeight: 220,
    overflowY: "auto",
    padding: "6px 0",
  },
  dropdownHeader: {
    fontSize: 11,
    fontWeight: 600,
    color: "#9CA3AF",
    padding: "6px 12px",
  },
  uniDropdownItem: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "8px 12px",
    fontSize: 13,
    border: "none",
    textAlign: "left",
    cursor: "pointer",
  },
  navScroll: {
    flex: 1,
    overflowY: "auto",
    padding: "10px 0",
  },
  navGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    marginBottom: 10,
  },
  navGroupLabel: {
    padding: "4px 16px 6px",
    color: COLORS.textOnDarkMuted,
    fontSize: 9,
    fontWeight: 800,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
  },
  navItem: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    height: 40,
    textDecoration: "none",
    fontSize: 13,
    color: COLORS.textOnDark,
    borderRadius: RADIUS.sm,
    transition: "background-color 0.15s ease",
  },
  navItemActive: {
    backgroundColor: COLORS.bg,
    boxShadow: "var(--neu-dark-pressed)",
    color: COLORS.textOnDark,
  },
  navLabel: {
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  footer: {
    padding: 12,
    borderTop: "1px solid var(--mv-hairline)",
    backgroundColor: COLORS.bgDeep,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  userRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    color: "#FFFFFF",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 700,
    fontSize: 14,
  },
  userInfo: {
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  userName: {
    fontSize: 13,
    fontWeight: 600,
    color: COLORS.textOnDark,
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    overflow: "hidden",
  },
  userRole: {
    fontSize: 11,
    color: COLORS.textOnDarkMuted,
    whiteSpace: "nowrap",
  },
  logoutBtn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "transparent",
    border: "none",
    padding: "6px 8px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 13,
    color: "#DC2626",
    fontWeight: 500,
  },
  logoutText: {
    fontSize: 13,
    color: "#DC2626",
  },
  mobileNav: {
    position: "fixed",
    bottom: 0,
    left: 0,
    right: 0,
    height: "calc(68px + var(--safe-bottom))",
    paddingBottom: "var(--safe-bottom)",
    backgroundColor: NEU.surfaceDark,
    borderTop: "1px solid var(--mv-hairline)",
    boxShadow: "0 -12px 28px rgba(0,0,0,0.38)",
    display: "flex",
    justifyContent: "space-evenly",
    alignItems: "center",
    zIndex: 90,
    overflow: "hidden",
    padding: "6px",
  },
  mobileNavItem: {
    display: "flex",
    flex: "1 1 0",
    minWidth: 0,
    maxWidth: 82,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    textDecoration: "none",
    fontSize: 10,
    borderRadius: 12,
  },
  mobileNavItemActive: {
    backgroundColor: COLORS.bg,
    boxShadow: "var(--neu-dark-pressed)",
  },
  mobileMoreButton: {
    flex: "1 1 0",
    minWidth: 0,
    maxWidth: 82,
    height: 56,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    color: COLORS.textOnDark,
  },
  mobileNavLabel: {
    fontSize: 10,
  },
  mobileMenuBackdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 140,
    backgroundColor: "rgba(29,21,17,0.72)",
    display: "flex",
    alignItems: "flex-end",
  },
  mobileMenu: {
    width: "100%",
    maxHeight: "82vh",
    overflowY: "auto",
    padding: "18px 16px calc(20px + var(--safe-bottom))",
    backgroundColor: COLORS.bgDeep,
    borderTop: "1px solid var(--mv-hairline)",
    borderRadius: "24px 24px 0 0",
    boxShadow: "0 -18px 40px rgba(0,0,0,0.5)",
  },
  mobileMenuHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  mobileMenuTitle: {
    color: COLORS.textOnDark,
    fontFamily: FONTS.displaySemibold,
    fontSize: 16,
  },
  mobileClose: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.bg,
    color: COLORS.textOnDark,
    boxShadow: NEU.darkRaisedSm,
  },
  mobileMenuGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    marginTop: 10,
  },
  mobileMenuGroupLabel: {
    color: COLORS.textOnDarkMuted,
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    padding: "4px 8px",
  },
  mobileMenuLink: {
    minHeight: 48,
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 12px",
    borderRadius: RADIUS.sm,
    color: COLORS.textOnDark,
    fontSize: 13,
    fontWeight: 600,
  },
  mobileMenuLinkActive: {
    backgroundColor: COLORS.bg,
    boxShadow: "var(--neu-dark-pressed)",
  },
};
