import React from "react";
import { AlertTriangle } from "lucide-react";

export function AmbassadorLoadError({
  message,
  onRetry,
  loading = false,
}: {
  message: string;
  onRetry: () => void;
  loading?: boolean;
}) {
  return (
    <section
      role="alert"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        maxWidth: 720,
        margin: "32px auto",
        padding: 20,
        border: "1px solid #FECACA",
        borderRadius: 12,
        backgroundColor: "#FEF2F2",
        color: "#991B1B",
      }}
    >
      <AlertTriangle size={20} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <h2 style={{ margin: "0 0 6px", fontSize: 15 }}>Could not load this section</h2>
        <p style={{ margin: "0 0 12px", fontSize: 13, lineHeight: 1.5 }}>{message}</p>
        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          style={{
            border: "1px solid #B91C1C",
            borderRadius: 6,
            padding: "7px 12px",
            background: "#FFFFFF",
            color: "#991B1B",
            fontWeight: 600,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Retrying..." : "Try again"}
        </button>
      </div>
    </section>
  );
}
