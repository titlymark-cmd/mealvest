import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import { AmbassadorSidebar } from "./AmbassadorSidebar";
import { AmbassadorLoadError } from "./AmbassadorLoadError";
import { NotificationBell } from "../notifications/NotificationBell";
import { useAuth } from "../../context/AuthContext";
import { useWindowSize } from "../../hooks/useWindowSize";
import {
  fetchAmbassadorMe,
  AmbassadorScope,
  UniversityItem,
} from "../../services/ambassadorApi";
import { Spinner } from "../Spinner";
import { ShieldCheck, GraduationCap, Building2 } from "lucide-react";
import { COLORS, NEU, RADIUS, LAYOUT } from "../../styles/theme";
import { SIDEBAR_WIDTH, SIDEBAR_MOBILE_BREAKPOINT } from "../layout/sidebarConfig";
import "../../styles/ambassador.css";

interface AmbassadorContextValue {
  scope: AmbassadorScope | null;
  currentUniversity: UniversityItem | null;
  universities: UniversityItem[];
  setCurrentUniversity: (uni: UniversityItem) => void;
  refreshScope: () => Promise<void>;
  loading: boolean;
}

const AmbassadorContext = createContext<AmbassadorContextValue | null>(null);

export function useAmbassador() {
  const ctx = useContext(AmbassadorContext);
  if (!ctx) {
    throw new Error("useAmbassador must be used within an AmbassadorShell");
  }
  return ctx;
}

export function AmbassadorShell({ children }: { children: React.ReactNode }) {
  const { authFetch, user } = useAuth();
  const location = useLocation();
  const { width } = useWindowSize();
  const isMobile = width < SIDEBAR_MOBILE_BREAKPOINT;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scope, setScope] = useState<AmbassadorScope | null>(null);
  const [universities, setUniversities] = useState<UniversityItem[]>([]);
  const [currentUniversity, setCurrentUniversity] = useState<UniversityItem | null>(null);

  const loadData = useCallback(async (selectedId?: string) => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await fetchAmbassadorMe(authFetch, selectedId);
      setScope(res.scope);
      setUniversities(res.universities);
      if (res.universities.length > 0) {
        const matching = res.universities.find((u) => u.id === res.scope.universityId) || res.universities[0];
        setCurrentUniversity(matching);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load your university access.";
      console.error("[ambassador] failed to load scope:", message);
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const requestedUniversityId = params.get("universityId") || undefined;
    const adminView = params.get("adminView") === "1" && user?.role === "mealvest_admin";
    void loadData(adminView ? requestedUniversityId : undefined);
  }, [loadData, location.search, user?.role]);

  const handleSelectUniversity = (uni: UniversityItem) => {
    void loadData(uni.id);
  };

  const contextValue: AmbassadorContextValue = {
    scope,
    currentUniversity,
    universities,
    setCurrentUniversity: handleSelectUniversity,
    refreshScope: () => loadData(currentUniversity?.id),
    loading,
  };

  if (loading && !scope) {
    return (
      <div style={styles.loadingContainer}>
        <Spinner size="large" color={COLORS.primary} />
        <span style={styles.loadingText}>Loading your ambassador workspace...</span>
      </div>
    );
  }

  if (!scope && loadError) {
    return <AmbassadorLoadError message={loadError} onRetry={() => loadData()} loading={loading} />;
  }

  const isCentralAdmin = user?.role === "mealvest_admin";

  return (
    <AmbassadorContext.Provider value={contextValue}>
      <div className="ambassador-shell" style={styles.layout}>
        <AmbassadorSidebar
          currentUniversity={currentUniversity}
          universities={universities}
          onSelectUniversity={handleSelectUniversity}
          isCentralAdmin={isCentralAdmin}
        />

        {/* Top Header Bar */}
        <header
          style={{
            ...styles.topBar,
            left: isMobile ? 0 : SIDEBAR_WIDTH,
          }}
        >
          <div style={styles.topBarLeft}>
            <div style={styles.branchPill}>
              <GraduationCap size={16} color="#059669" />
              <span style={styles.branchName}>
                {currentUniversity?.name || "Maseno University Branch"}
              </span>
            </div>
            {scope?.department && (
              <span style={styles.deptBadge}>
                {scope.department.toUpperCase()} TEAM
              </span>
            )}
          </div>

          <div style={styles.topBarRight}>
            {isCentralAdmin && (
              <Link
                to="/admin/universities"
                style={styles.adminComparisonLink}
                title="View National Comparison of All Universities"
              >
                <Building2 size={16} />
                <span>All Universities</span>
              </Link>
            )}

            <Link
              to="/ambassador/settings"
              style={styles.iconButton}
              title="Branch Security & Settings"
              aria-label="Settings"
            >
              <ShieldCheck size={18} color="#4B5563" />
            </Link>

            <NotificationBell />
          </div>
        </header>

        {/* Content Pane */}
        <main
          style={{
            ...styles.mainContent,
            marginLeft: isMobile ? 0 : SIDEBAR_WIDTH,
            paddingBottom: isMobile ? 80 : 32,
          }}
        >
          {children}
        </main>
      </div>
    </AmbassadorContext.Provider>
  );
}

const styles: Record<string, React.CSSProperties> = {
  layout: {
    width: "100%",
    height: "100%",
    minHeight: 0,
    overflow: "hidden",
    backgroundColor: COLORS.bg,
    color: COLORS.textOnDark,
    display: "flex",
    position: "relative",
  },
  loadingContainer: {
    width: "100%",
    height: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
    gap: 16,
  },
  loadingText: {
    fontSize: 14,
    color: "#4B5563",
    fontWeight: 500,
  },
  topBar: {
    position: "fixed",
    top: 0,
    right: 0,
    height: LAYOUT.topbarHeight,
    backgroundColor: COLORS.bgDeep,
    borderBottom: "1px solid var(--mv-hairline)",
    zIndex: 55,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 20px",
    boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
  },
  topBarLeft: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  branchPill: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.card,
    boxShadow: NEU.creamInset,
    padding: "6px 12px",
    borderRadius: RADIUS.pill,
    minWidth: 0,
    maxWidth: "60vw",
  },
  branchName: {
    fontSize: 13,
    fontWeight: 600,
    color: COLORS.text,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  deptBadge: {
    fontSize: 11,
    fontWeight: 700,
    backgroundColor: COLORS.accentSoft,
    color: COLORS.text,
    padding: "4px 8px",
    borderRadius: 6,
    letterSpacing: "0.04em",
  },
  topBarRight: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  adminComparisonLink: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.primary,
    color: COLORS.textOnDark,
    padding: "6px 12px",
    borderRadius: RADIUS.sm,
    fontSize: 12,
    fontWeight: 600,
    textDecoration: "none",
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: NEU.surfaceDark,
    boxShadow: NEU.darkRaisedSm,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: "1px solid var(--mv-hairline)",
    cursor: "pointer",
    textDecoration: "none",
  },
  mainContent: {
    flex: 1,
    marginTop: LAYOUT.topbarHeight,
    padding: "20px",
    overflowY: "auto",
    maxWidth: "100%",
    minWidth: 0,
    overflowX: "hidden",
  },
};
