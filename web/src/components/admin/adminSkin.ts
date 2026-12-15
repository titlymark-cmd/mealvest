import React from "react";

type S = Record<string, React.CSSProperties>;
export const skin = (base: S, over: S) => Object.keys(over).forEach((k) => { base[k] = { ...base[k], ...over[k] }; });

export const cream: React.CSSProperties = { background: "linear-gradient(140deg,#FCF4EA 55%,#FFE1C7)", color: "#2C1610", borderRadius: 22, boxShadow: "0 14px 28px -14px rgba(0,0,0,.6)" };
// "--dk" and "--cr" mark dark and cream surfaces so admin.css can set readable text.
export const panel = { background: "linear-gradient(140deg,#452418,#2a1912)", color: "#FCF4EA", borderRadius: 22, padding: 22, border: "1px solid rgba(255,138,61,.22)", boxShadow: "0 14px 28px -14px rgba(0,0,0,.7)", "--dk": 1 } as React.CSSProperties;
export const well: React.CSSProperties = { background: "rgba(255,225,199,.06)", borderRadius: 16, padding: 16, border: "1px solid rgba(255,225,199,.1)" };
export const tile = { background: "#FFE1C7", color: "#2C1610", borderRadius: 18, padding: 18, "--cr": 1 } as React.CSSProperties;
export const dot: React.CSSProperties = { width: 52, height: 52, borderRadius: "50%", background: "#E5482E", color: "#fff", display: "grid", placeItems: "center", flexShrink: 0 };
export const pill: React.CSSProperties = { borderRadius: 999, minHeight: 42, padding: "9px 18px" };
export const cols = (min: number): React.CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(auto-fit,minmax(min(100%,${min}px),1fr))`, gap: 18 });
