import React from "react";
import { Routes, Route, useNavigate, useLocation, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { COLORS } from "../styles/theme";
import { Spinner } from "../components/Spinner";
import { UnauthenticatedRoutes } from "./UnauthenticatedRoutes";
import { StudentRoutes } from "./StudentRoutes";
import { ParentRoutes } from "./ParentRoutes";
import { HotelStaffRoutes } from "./HotelStaffRoutes";
import { HotelOwnerRoutes } from "./HotelOwnerRoutes";
import { AdminRoutes } from "./AdminRoutes";
import { AnnouncementPopup } from "../components/AnnouncementPopup";
import InstallScreen from "../pages/InstallScreen";
import DemoScreen from "../pages/demo/DemoScreen";
import { PinGateScreen } from "../pages/PinGateScreen";
import { PinUnlockScreen } from "../pages/PinUnlockScreen";
import TermsScreen from "../pages/TermsScreen";
import { ResetPasswordScreen } from "../pages/ResetPasswordScreen";
import { VerifyEmailScreen } from "../pages/VerifyEmailScreen";
import { onNotificationNavigate } from "../services/pushNotifications";
import { AmbassadorRoutes } from "./AmbassadorRoutes";
import AcceptAmbassadorMembershipScreen from "../pages/ambassador/AcceptAmbassadorMembershipScreen";
import { GuidedOnboarding } from "../components/GuidedOnboarding";

/**
 * /install is matched here, before anything else in the app — no
 * auth check, no role-based routing, and (since it's
 * matched ahead of the "*" branch below) never touched by
 * UnauthenticatedRoutes' own catch-all redirect to /login. It's a
 * standalone, public, direct-URL-only utility page: not linked from
 * any nav, not a default route, doesn't affect anything else here.
 */
export function RootGate() {
  return (
    <>
      <NotificationNavigationBridge />
      <RootRoutes />
    </>
  );
}

/**
 * When a push notification is clicked while the app is already open, the service worker asks this
 * window to navigate (instead of hard-reloading it and losing state). Only same-origin paths are
 * accepted — see isSafeInAppPath. Closed-app clicks open the deep link directly instead.
 */
function NotificationNavigationBridge() {
  const navigate = useNavigate();
  React.useEffect(() => onNotificationNavigate((path) => navigate(path)), [navigate]);
  return null;
}

function RootRoutes() {
  return (
    <Routes>
      <Route path="/install" element={<InstallScreen />} />
      <Route path="/demo" element={<DemoScreen />} />
      {/* Emailed links. Public for the same reason as /terms, and because the TOKEN is the proof:
          they must open correctly whether or not someone is signed in on this device, whatever
          their role, and even behind the PIN lock or a half-finished login. */}
      <Route path="/reset-password" element={<ResetPasswordScreen />} />
      <Route path="/verify-email" element={<VerifyEmailScreen />} />
      {/* Public, same as /install: readable before registering, from the
          plan disclaimer, and from the withdrawal screen while signed in. */}
      <Route path="/terms" element={<TermsScreen />} />
      <Route path="*" element={<AuthGatedApp />} />
    </Routes>
  );
}

/**
 * Web port of navigation/RootNavigator.tsx's RootNavigator function —
 * same launch sequence, same logic, just returning route tables
 * instead of React Navigation stacks:
 *
 * Once AuthContext's silent-refresh check has resolved, either the
 * correct role's routes (already logged in) or the unauthenticated
 * routes. The former splash screen (logo + tagline with a minimum
 * display time) was removed; nothing waits on it any more.
 */
function AuthGatedApp() {
  const { user, isLoading, pendingLogin, isLocked } = useAuth();
  const location = useLocation();

  // No splash screen: the app goes straight to the silent-refresh
  // check and then to the right route table. A password login just
  // succeeded but the mandatory PIN second factor hasn't been answered
  // yet — `user` is still null at this point, so this must be checked
  // ahead of every other branch below.
  if (pendingLogin) {
    return <PinGateScreen />;
  }

  if (isLoading) {
    // Silent-refresh check still in flight (e.g. slow network) — a
    // brief spinner on the canvas.
    return (
      <div
        style={{
          flex: 1,
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: COLORS.bg,
        }}
      >
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  // A valid session exists but the app is locked (reopened PWA / long
  // background). This is NOT logged-out: it must be checked before the
  // `!user` branch below, otherwise a locked user would be shown the public
  // site and look signed out. The PIN screen is the only thing rendered, so
  // no protected route can mount until the server has verified the PIN.
  if (isLocked) {
    return <PinUnlockScreen />;
  }

  if (!user) {
    return <UnauthenticatedRoutes />;
  }

  if (location.pathname === "/ambassador/accept-membership") return <AcceptAmbassadorMembershipScreen />;

  const hasAmbassadorRole = Boolean(user.roles?.includes("university_ambassador"));
  const isAdminAmbassadorView = user.role === "mealvest_admin" && location.pathname.startsWith("/ambassador");
  const baseRolePath = user.role === "parent" ? "/parent" : "/student/home";
  const roleSwitch = (to: string, label: string) => (
    <div style={{position:"sticky",top:0,zIndex:50,display:"flex",justifyContent:"flex-end",padding:"6px 12px",background:"rgba(8,18,13,.94)"}}>
      <Link to={to} style={{color:"#C6F135",fontWeight:700,fontSize:13,textDecoration:"none",border:"1px solid rgba(198,241,53,.3)",borderRadius:999,padding:"7px 12px"}}>{label}</Link>
    </div>
  );
  if (isAdminAmbassadorView) {
    return <>{roleSwitch("/admin/universities", "Back to University Directory")}<AmbassadorRoutes /></>;
  }
  if (hasAmbassadorRole && location.pathname.startsWith("/ambassador")) {
    return <>{roleSwitch(baseRolePath, "Switch to " + (user.role === "parent" ? "Parent" : "Student") + " view")}<AmbassadorRoutes /></>;
  }

  switch (user.role) {
    case "parent":
      return <>{hasAmbassadorRole && roleSwitch("/ambassador/overview", "Open Ambassador dashboard")}<ParentRoutes /></>;
    case "student":
      return (
        <>
          {hasAmbassadorRole && roleSwitch("/ambassador/overview", "Open Ambassador dashboard")}
          <AnnouncementPopup />
          <GuidedOnboarding role="student" />
          <StudentRoutes />
        </>
      );
    case "hotel_staff":
      return (
        <>
          <AnnouncementPopup />
          <GuidedOnboarding role="hotel_staff" />
          <HotelStaffRoutes />
        </>
      );
    case "hotel_owner":
      return (
        <>
          <AnnouncementPopup />
          <GuidedOnboarding role="hotel_owner" />
          <HotelOwnerRoutes />
        </>
      );
    case "mealvest_admin":
      return (
        <>
          <GuidedOnboarding role="mealvest_admin" />
          <AdminRoutes />
        </>
      );
    case "university_ambassador":
    case "team_member":
      return (
        <>
          <GuidedOnboarding role={user.role === "university_ambassador" ? "university_ambassador" : "team_member"} />
          <AmbassadorRoutes />
        </>
      );
    default:
      return <UnauthenticatedRoutes />;
  }
}
