import React from "react";
import { CheckCircle2, CircleDot, Clock, Lock, TrendingUp } from "lucide-react";
import { BadgeTone, StatusBadge } from "./ui";
import type { SupportStatus } from "../../services/supportApi";

/** One wording per status, always icon + words (never colour alone). */
const STATUS: Record<SupportStatus, { label: string; tone: BadgeTone; Icon: React.ComponentType<{ size?: number; "aria-hidden"?: boolean }> }> = {
  open: { label: "Waiting for support", tone: "warn", Icon: Clock },
  assigned: { label: "In progress", tone: "neutral", Icon: CircleDot },
  in_progress: { label: "In progress", tone: "neutral", Icon: CircleDot },
  escalated: { label: "Escalated", tone: "warn", Icon: TrendingUp },
  resolved: { label: "Resolved", tone: "ok", Icon: CheckCircle2 },
  closed: { label: "Closed", tone: "neutral", Icon: Lock },
};

export function SupportStatusBadge({ status }: { status: SupportStatus }) {
  const s = STATUS[status] ?? STATUS.open;
  return <StatusBadge tone={s.tone} label={s.label} icon={<s.Icon size={13} aria-hidden />} />;
}

export function isActiveStatus(status: SupportStatus): boolean {
  return status !== "resolved" && status !== "closed";
}
