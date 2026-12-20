import React, { useEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Building2, House, Store } from "lucide-react";
import logo from "../../assets/mealvest-logo.png";
import { FONTS } from "../../styles/theme";
import { PublicFooter } from "./PublicFooter";
import { LandingBottomNav } from "./LandingBottomNav";
import "../../styles/public.css";

/**
 * Chrome for the logged-out site: skip link, desktop top bar, phone brand
 * row, footer and the phone floating pill. It is only mounted by
 * UnauthenticatedRoutes, i.e. never for a signed-in or locked session, and it
 * links only to routes that already exist.
 *
 * Navigation reuses the app's existing neumorphic nav CSS (.mv-topbar,
 * .mv-topnav, .mv-bottomnav + its sliding thumb) so there is one nav system.
 */
export function PublicShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);

  // Each public page starts at the top (the document itself never scrolls).
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div className={"mvp-root" + (pathname === "/" ? " mvp-root-landing" : "")} ref={scroller}>
      <a
        className="mvp-skip"
        href="#mvp-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("mvp-main")?.focus();
        }}
      >
        Skip to content
      </a>
      {pathname !== "/" && <PublicTopBar />}
      {pathname !== "/" && <div className="mvp-mobilebrand">
        <Link to="/" className="mv-brand" aria-label="MEALVEST home">
          <img src={logo} alt="" style={{ width: 36, height: 36, borderRadius: 10, objectFit: "cover" }} />
          <span style={{ fontFamily: FONTS.displayBold, fontSize: 16 }}>MEALVEST</span>
        </Link>
      </div>}
      <main id="mvp-main" tabIndex={-1} style={{ outline: "none" }}>
        {children}
      </main>
      <PublicFooter />
      <div className="mvp-bottom-clear" aria-hidden />
      {pathname !== "/" && <LandingBottomNav />}
    </div>
  );
}

function PublicTopBar() {
  return (
    <header className="mv-topbar mvp-topbar">
      <div className="mv-topbar-inner">
        <Link to="/" className="mv-brand" aria-label="MEALVEST home">
          <img src={logo} alt="" style={{ width: 36, height: 36, borderRadius: 10, objectFit: "cover" }} />
          <span className="mv-brand-text" style={{ fontFamily: FONTS.displayBold, fontSize: 16 }}>
            MEALVEST
          </span>
        </Link>

        <nav className="mv-topnav" aria-label="Main">
          <NavLink to="/" end title="Home">
            <House size={17} aria-hidden />
            <span className="mv-nav-label">Home</span>
          </NavLink>
          <NavLink to="/hotels" title="Hotels">
            <Store size={17} aria-hidden />
            <span className="mv-nav-label">Hotels</span>
          </NavLink>
        </nav>

        <div className="mvp-actions">
          <Link to="/register/hotel" className="mvp-cta mvp-cta--ghost mvp-cta--sm">
            <Building2 size={16} aria-hidden /> Register a Hotel
          </Link>
          <Link to="/login" className="mvp-cta mvp-cta--secondary mvp-cta--sm">
            Login
          </Link>
          <Link to="/register/student" className="mvp-cta mvp-cta--primary mvp-cta--sm">
            Sign Up
          </Link>
        </div>
      </div>
    </header>
  );
}

