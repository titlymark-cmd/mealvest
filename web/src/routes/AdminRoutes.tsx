import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { AdminSidebar, ADMIN_MOBILE_BREAKPOINT, ADMIN_SIDEBAR_WIDTH } from "../components/admin/AdminSidebar";
import { NotificationBell } from "../components/notifications/NotificationBell";
import { useWindowSize } from "../hooks/useWindowSize";
import AdminOverviewScreen from "../pages/admin/AdminOverviewScreen";
import AdminAnalyticsScreen from "../pages/admin/AdminAnalyticsScreen";
import AdminHotelsScreen from "../pages/admin/AdminHotelsScreen";
import AdminDefaultMenuScreen from "../pages/admin/AdminDefaultMenuScreen";
import AdminStudentsScreen from "../pages/admin/AdminStudentsScreen";
import AdminOrdersScreen from "../pages/admin/AdminOrdersScreen";
import AdminPaymentsScreen from "../pages/admin/AdminPaymentsScreen";
import AdminNotificationsScreen from "../pages/admin/AdminNotificationsScreen";
import AdminPayoutsScreen from "../pages/admin/AdminPayoutsScreen";
import AdminSecurityScreen from "../pages/admin/AdminSecurityScreen";
import AdminUniversityAmbassadorsScreen from "../pages/admin/AdminUniversityAmbassadorsScreen";
import { VerificationBanner } from "../components/account/VerificationBanner";
import { VerifyEmailScreen } from "../pages/VerifyEmailScreen";
import { useLocation } from "react-router-dom";

/**
 * The sidebar (desktop) / tab bar (mobile) is always position:fixed —
 * out of normal document flow — so it never scrolls with the page.
 * This shell is the ONE scroll container for admin content: it's
 * capped at exactly the viewport height with overflow:hidden, and the
 * content pane inside it is the only element with its own
 * overflowY:auto, offset past the fixed sidebar with marginLeft so
 * nothing overlaps. That keeps #root (the app-wide scroll container
 * every other screen relies on — see styles/reset.css) from ever
 * needing to scroll here, which is what let the whole shell — sidebar
 * included — drift together before.
 */
function AdminShell({ children }: { children: React.ReactNode }) {
  const { width } = useWindowSize();
  const isMobile = width < ADMIN_MOBILE_BREAKPOINT;
  const { pathname } = useLocation();
  const pageLabel = (() => {
    const labels: Record<string, string> = {
      "/admin/home": "Overview",
      "/admin/analytics": "Analytics",
      "/admin/hotels": "Hotels",
      "/admin/default-menu": "Default menu",
      "/admin/students": "Students",
      "/admin/orders": "Orders",
      "/admin/payments": "Payments",
      "/admin/notifications": "Notifications",
      "/admin/payouts": "Payouts",
      "/admin/security": "Account & security",
      "/admin/universities": "University Ambassadors",
    };
    return labels[pathname] ?? "Administration";
  })();
  return (
    <div className="admin-shell" style={{ width: "100%", height: "100%", overflow: "hidden" }}>
      <AdminSidebar />
      <div style={{ position: "fixed", top: 16, right: 16, zIndex: 60, display: "flex", alignItems: "center", gap: 8 }}>
        <NotificationBell />
      </div>
      <div
        className="admin-content"
        style={{
          height: "100%",
          overflowY: "auto",
          marginLeft: isMobile ? 0 : ADMIN_SIDEBAR_WIDTH,
          // Bottom padding on mobile keeps content clear of the fixed floating tab bar.
          paddingBottom: isMobile ? 96 : 0,
        }}
      >
        <VerificationBanner skin="hotel" to="/admin/security" />
        <header className="admin-page-header" data-mobile={isMobile ? "true" : "false"}>
          <div>
            <span className="admin-page-kicker">Central administration</span>
            <h1>{pageLabel}</h1>
          </div>
        </header>
        <main className="admin-page-shell">{children}</main>
      </div>
    </div>
  );
}

/** Web port of navigation/AdminStack.tsx, now split across a persistent sidebar shell. */
export function AdminRoutes() {
  return (
    <Routes>
      <Route path="/admin/home" element={<AdminShell><AdminOverviewScreen /></AdminShell>} />
      <Route path="/admin/analytics" element={<AdminShell><AdminAnalyticsScreen /></AdminShell>} />
      <Route path="/admin/hotels" element={<AdminShell><AdminHotelsScreen /></AdminShell>} />
      <Route path="/admin/default-menu" element={<AdminShell><AdminDefaultMenuScreen /></AdminShell>} />
      <Route path="/admin/students" element={<AdminShell><AdminStudentsScreen /></AdminShell>} />
      <Route path="/admin/orders" element={<AdminShell><AdminOrdersScreen /></AdminShell>} />
      <Route path="/admin/payments" element={<AdminShell><AdminPaymentsScreen /></AdminShell>} />
      <Route path="/admin/notifications" element={<AdminShell><AdminNotificationsScreen /></AdminShell>} />
      <Route path="/admin/payouts" element={<AdminShell><AdminPayoutsScreen /></AdminShell>} />
      <Route path="/admin/security" element={<AdminShell><AdminSecurityScreen /></AdminShell>} />
      <Route path="/admin/universities" element={<AdminShell><AdminUniversityAmbassadorsScreen /></AdminShell>} />
      <Route path="/verify-email" element={<VerifyEmailScreen />} />
      <Route path="*" element={<Navigate to="/admin/home" replace />} />
    </Routes>
  );
}
