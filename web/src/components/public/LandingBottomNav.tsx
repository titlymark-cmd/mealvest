import React, { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { House, Store, UserRound } from "lucide-react";

let previousActiveIndex: number | null = null;

const ITEMS = [
  { to: "/", label: "Home", Icon: House },
  { to: "/hotels", label: "Hotels", Icon: Store },
  { to: "/login", label: "Account", Icon: UserRound },
];

export function LandingBottomNav() {
  const { pathname } = useLocation();
  const active = pathname === "/" ? 0 : pathname.startsWith("/hotels") ? 1 : 2;
  const navRef = useRef<HTMLElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const circleRef = useRef<HTMLSpanElement>(null);
  const position = useRef(0);
  const initialized = useRef(false);
  const velocity = useRef(0);
  const frame = useRef(0);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      const width = navEl.clientWidth;
      svgRef.current?.setAttribute("viewBox", `0 0 ${width} 72`);
      const target = width * (active + 0.5) / 3;
      if (!initialized.current) {
        position.current = previousActiveIndex == null ? target : width * (previousActiveIndex + 0.5) / 3;
        initialized.current = true;
      }
      if (reduced) { position.current = target; velocity.current = 0; }
      else {
        const step = () => {
          const delta = target - position.current;
          velocity.current += (delta * 170 - velocity.current * 22) / 60;
          position.current += velocity.current / 60;
          if (Math.abs(delta) < 0.12 && Math.abs(velocity.current) < 0.12) { position.current = target; velocity.current = 0; }
          const x = position.current;
          const r = 38, d = 34, h = 72;
          const path = `M24 0 H${Math.max(24, x-r)} C${x-r+19} 0 ${x-19} ${d} ${x} ${d} C${x+19} ${d} ${x+r-19} 0 ${Math.min(width-24,x+r)} 0 H${width-24} Q${width} 0 ${width} 24 V48 Q${width} ${h} ${width-24} ${h} H24 Q0 ${h} 0 48 V24 Q0 0 24 0Z`;
          if (pathRef.current) pathRef.current.setAttribute("d", path);
          if (circleRef.current) {
            const stretch = reduced ? 1 : Math.min(1.18, 1 + Math.abs(velocity.current) * 0.0006);
            circleRef.current.style.transform = `translate3d(${x-28}px,-22px,0) scale(${stretch},${1/stretch})`;
          }
          if (position.current !== target || velocity.current !== 0) frame.current = requestAnimationFrame(step);
        };
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(step);
        return;
      }
      const x = position.current, r = 38, d = 34, h = 72;
      const path = `M24 0 H${Math.max(24,x-r)} C${x-r+19} 0 ${x-19} ${d} ${x} ${d} C${x+19} ${d} ${x+r-19} 0 ${Math.min(width-24,x+r)} 0 H${width-24} Q${width} 0 ${width} 24 V48 Q${width} ${h} ${width-24} ${h} H24 Q0 ${h} 0 48 V24 Q0 0 24 0Z`;
      pathRef.current?.setAttribute("d", path);
      if (circleRef.current) circleRef.current.style.transform = `translate3d(${x-28}px,-22px,0)`;
    };
    draw();
    const onResize = () => { cancelAnimationFrame(frame.current); draw(); };
    window.addEventListener("resize", onResize);
    return () => { previousActiveIndex = active; cancelAnimationFrame(frame.current); window.removeEventListener("resize", onResize); };
  }, [active]);

  return (
    <nav ref={navRef} className="mv-liquid-nav" aria-label="Main navigation">
      <svg ref={svgRef} className="mv-liquid-nav-bg" viewBox="0 0 360 72" preserveAspectRatio="none" aria-hidden="true"><path ref={pathRef} d="M24 0H336Q360 0 360 24V48Q360 72 336 72H24Q0 72 0 48V24Q0 0 24 0Z"/></svg>
      <span ref={circleRef} className="mv-liquid-nav-active" aria-hidden="true">{React.createElement(ITEMS[active].Icon, { size: 23, strokeWidth: 2.4 })}</span>
      {ITEMS.map(({to,label,Icon},index) => (
        <NavLink key={to} to={to} end={to === "/"} aria-label={label} aria-current={active === index ? "page" : undefined} className={active === index ? "is-active" : ""}>
          <Icon size={21} strokeWidth={2}/>
          <span>{label}</span>
          <i aria-hidden="true"/>
        </NavLink>
      ))}
    </nav>
  );
}
