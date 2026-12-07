import React from "react";
import { Routes, Route, Navigate, Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { SupportSidebar } from "../components/support/SupportSidebar";
import { NotificationBell } from "../components/notifications/NotificationBell";
import { useWindowSize } from "../hooks/useWindowSize";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../components/layout/sidebarConfig";
import AdminSupportScreen from "../pages/admin/AdminSupportScreen";
import AdminSecurityScreen from "../pages/admin/AdminSecurityScreen";

/**
 * Route table for the support_agent role. Same shell geometry as the admin
 * console (fixed sidebar, one scrolling content pane) so the queue behaves
 * identically, but with only the support destinations. RootGate sends this
 * role here after login; any other /support path lands on the queue.
 */
function SupportShell({ children }: { children: React.ReactNode }) {
  const { width } = useWindowSize();
  const isMobile = width < SIDEBAR_MOBILE_BREAKPOINT;
  return (
    <div style={{ width: "100%", height: "100%", overflow: "hidden" }}>
      <SupportSidebar />
      <div style={{ position: "fixed", top: 16, right: 16, zIndex: 60, display: "flex", alignItems: "center", gap: 8 }}>
        <Link to="/support/security" aria-label="Account and security" className="hd-iconbtn" title="Account & security">
          <ShieldCheck size={18} aria-hidden="true" />
        </Link>
        <NotificationBell />
      </div>
      <div
        style={{
          height: "100%",
          overflowY: "auto",
          marginLeft: isMobile ? 0 : SIDEBAR_WIDTH,
          paddingBottom: isMobile ? 96 : 0,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function SupportRoutes() {
  return (
    <Routes>
      <Route path="/support/queue" element={<SupportShell><AdminSupportScreen /></SupportShell>} />
      <Route path="/support/security" element={<SupportShell><AdminSecurityScreen /></SupportShell>} />
      <Route path="/support/*" element={<Navigate to="/support/queue" replace />} />
      {/* Sign-in happens at /login, and RootGate swaps in this table without
          changing the URL. Without this catch-all the agent lands on a route
          this table does not own and sees a blank screen, so every other path
          (including /login) must land on the queue, as the other role tables do. */}
      <Route path="*" element={<Navigate to="/support/queue" replace />} />
    </Routes>
  );
}
