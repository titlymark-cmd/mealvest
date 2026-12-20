import React, { useCallback, useEffect, useRef, useState } from "react";
import { NearMeLogo } from "./NearMeLogo";

type Props = { open: boolean; onClose: () => void; origin?: DOMRect | null };

export function NearMeBubble({ open, onClose, origin }: Props) {
  const [popping, setPopping] = useState(false);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const dismiss = useCallback(() => {
    if (popping) return;
    setPopping(true);
    window.setTimeout(onClose, reduced ? 0 : 420);
  }, [onClose, popping, reduced]);

  useEffect(() => {
    if (!open) { setPopping(false); return; }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    bubbleRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
      if (event.key === "Tab") { event.preventDefault(); bubbleRef.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => { if (!popping) dismiss(); }, 4000);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [open, dismiss, onClose, popping]);

  if (!open) return null;
  const startX = origin ? origin.left + origin.width / 2 : window.innerWidth - 68;
  const startY = origin ? origin.bottom : 82;
  return (
    <div className={`mv-nearme-portal${popping ? " is-popping" : ""}`} role="dialog" aria-modal="true" aria-label="NearMe coming soon" onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <div className="mv-nearme-drop-layer" aria-hidden="true" style={{ "--drop-x": startX + "px", "--drop-y": startY + "px" } as React.CSSProperties}>
        <svg className="mv-nearme-goo" viewBox="0 0 300 360">
          <defs><filter id="mv-juice-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur"/><feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 19 -9" result="goo"/><feComposite in="SourceGraphic" in2="goo" operator="atop"/></filter></defs>
          <g filter="url(#mv-juice-goo)" fill="#FF7A1A">
            <path className="mv-juice-neck" d="M150 0 C144 62 158 80 150 125 C142 170 150 192 150 214 L150 236 L150 0Z"/>
            <path className="mv-juice-drop" d="M150 112 C112 157 104 178 104 204 A46 46 0 1 0 196 204 C196 178 188 157 150 112Z"/>
            <circle className="mv-juice-satellite sat-a" cx="102" cy="112" r="7"/><circle className="mv-juice-satellite sat-b" cx="198" cy="145" r="5"/><circle className="mv-juice-satellite sat-c" cx="118" cy="174" r="4"/><circle className="mv-juice-satellite sat-d" cx="190" cy="90" r="6"/><circle className="mv-juice-satellite sat-e" cx="82" cy="160" r="3"/>
          </g>
        </svg>
      </div>
      <button ref={bubbleRef} type="button" className="mv-nearme-bubble" aria-label="Close NearMe coming soon announcement" onClick={dismiss}>
        <span className="mv-nearme-orbit orbit-one" aria-hidden="true"/><span className="mv-nearme-orbit orbit-two" aria-hidden="true"/><span className="mv-nearme-orbit orbit-three" aria-hidden="true"/>
        <span className="mv-nearme-highlight" aria-hidden="true"/>
        {Array.from({ length: 12 }, (_, index) => <i key={index} className="mv-nearme-particle" style={{ "--particle": index, "--dx": Math.cos(index * Math.PI / 6) * 120 + "px", "--dy": Math.sin(index * Math.PI / 6) * 120 + "px" } as React.CSSProperties} aria-hidden="true"/>)}
        <span className="mv-nearme-content">
          <NearMeLogo size={58}/>
          <strong>NearMe</strong>
          <em>coming soon</em>
          <i aria-hidden="true"/>
          <small>Hotels even closer to you</small>
        </span>
      </button>
    </div>
  );
}
