import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import "../styles/guided-tour.css";

type TourRole =
  | "student"
  | "hotel_owner"
  | "hotel_staff"
  | "mealvest_admin"
  | "university_ambassador"
  | "team_member";

interface TourStep {
  selector: string;
  title: string;
  body: string;
  position?: "top" | "bottom" | "left" | "right";
}

function findVisibleTarget(selector: string): Element | null {
  const candidates = Array.from(document.querySelectorAll(selector));
  return candidates.find((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }) || null;
}

const TOURS: Record<TourRole, TourStep[]> = {
  student: [
    { selector: "[data-tour=\"student-nav\"]", title: "Navigation bar", body: "Use the navigation bar to move between Mealvest's main sections and features.", position: "bottom" },
    { selector: "[data-tour=\"student-order\"]", title: "Order today's meal", body: "Start your daily meal order here using your available meal plan.", position: "top" },
    { selector: "[data-tour=\"student-savings\"]", title: "Savings card", body: "See your unspent balance, including rollover, and when it's available to withdraw.", position: "top" },
    { selector: "[data-tour=\"student-meal-boost\"]", title: "Meal Boost", body: "Add money to your current plan; once M-Pesa confirms it, it increases your daily amount for the rest of the plan.", position: "top" },
  ],
  hotel_owner: [
    { selector: ".hd-side-scan, .hd-tab-scan", title: "Scan QR", body: "Scan a student's Mealvest QR code to verify the meal pass, then confirm redemption when serving it.", position: "right" },
    { selector: ".hd-nav[aria-label=\"Hotel navigation\"], .hd-tabbar[data-tour=\"hotel-nav\"]", title: "Hotel management", body: "These options open your overview, orders, menu, earnings, student and staff management, and account settings. On mobile, use More for additional sections.", position: "right" },
  ],
  hotel_staff: [
    { selector: ".hd-side-scan, .hd-tab-scan", title: "Scan QR", body: "Scan a student's Mealvest QR code to verify the meal pass, then confirm redemption when serving it.", position: "right" },
    { selector: ".hd-nav[aria-label=\"Staff navigation\"], .hd-tabbar[data-tour=\"hotel-nav\"]", title: "Staff navigation", body: "Use Home, Orders and Settings to manage your hotel's daily work.", position: "right" },
  ],
  mealvest_admin: [
    { selector: "[data-tour=\"admin-nav\"]", title: "Platform navigation", body: "Review hotels, students, orders, payments and platform settings from here.", position: "right" },
  ],
  university_ambassador: [
    { selector: "[data-tour=\"ambassador-nav\"]", title: "University workspace", body: "Navigate analytics, recruitment, hotels, campaigns and team operations here.", position: "right" },
  ],
  team_member: [
    { selector: "[data-tour=\"ambassador-nav\"]", title: "Assigned university workspace", body: "Use the navigation available to your assigned university and team permissions.", position: "right" },
  ],
};

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

function toRect(rect: DOMRect): RectBox {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
}

export function GuidedOnboarding({ role }: { role: TourRole }) {
  const { authFetch, newRegistrationPending, consumeNewRegistration } = useAuth();
  const steps = TOURS[role];
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ top: 16, left: 16 });
  const tooltipRef = useRef<HTMLDivElement>(null);

  const finish = useCallback(async (status: "completed" | "skipped") => {
    setOpen(false);
    setStepIndex(0);
    if (role === "student") {
      await authFetch("/api/student/onboarding", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }).catch(() => {});
    } else if (role === "hotel_owner") {
      await authFetch("/api/hotel/onboarding", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }).catch(() => {});
    }
  }, [authFetch, role]);

  useEffect(() => {
    if (newRegistrationPending) {
      consumeNewRegistration();
      const timer = window.setTimeout(() => setOpen(true), 700);
      return () => window.clearTimeout(timer);
    }
  }, [newRegistrationPending, consumeNewRegistration]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") void finish("skipped");
      if (event.key === "ArrowRight") setStepIndex((i) => Math.min(i + 1, steps.length - 1));
      if (event.key === "ArrowLeft") setStepIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish, steps.length]);

  const measure = useCallback(() => {
    if (!open) return;
    const selector = steps[stepIndex]?.selector;
    const target = selector ? findVisibleTarget(selector) : null;
    if (!target) {
      setTargetRect(null);
      return;
    }
    const rect = toRect(target.getBoundingClientRect());
    setTargetRect(rect);
  }, [open, stepIndex, steps]);

  useEffect(() => {
    if (!open) return;
    let attempts = 0;
    let timer = 0;
    const findTarget = () => {
      const step = steps[stepIndex];
      const target = step ? findVisibleTarget(step.selector) : null;
      if (target) {
        const rect = target.getBoundingClientRect();
        const bottomNavigation = document.querySelector(".mv-bottomnav, .hd-tabbar");
        const bottomNavigationRect = bottomNavigation?.getBoundingClientRect();
        const obscuredByBottomNavigation =
          bottomNavigationRect &&
          !bottomNavigation?.contains(target) &&
          rect.bottom > bottomNavigationRect.top - 14 &&
          rect.top < bottomNavigationRect.bottom;
        const insideViewport =
          rect.top >= 0 &&
          rect.bottom <= (window.visualViewport?.height ?? window.innerHeight) &&
          rect.left >= 0 &&
          rect.right <= (window.visualViewport?.width ?? window.innerWidth);
        const mobile = (window.visualViewport?.width ?? window.innerWidth) < 768;
        if (mobile && !bottomNavigation?.contains(target)) {
          const tooltip = tooltipRef.current;
          const tooltipHeight = tooltip?.getBoundingClientRect().height || 0;
          const safeTop = tooltip
            ? Number.parseFloat(getComputedStyle(tooltip).getPropertyValue("--mv-tour-safe-top")) || 0
            : 0;
          const navigationTop = bottomNavigationRect?.top ?? window.innerHeight;
          const minTop = (window.visualViewport?.offsetTop ?? 0) + safeTop + 12;
          const spaceBelowTarget = navigationTop - rect.bottom - 14;
          const spaceAboveTarget = rect.top - minTop - 14;
          const desiredTop = minTop + tooltipHeight + 14;
          const latestTop = navigationTop - 14 - rect.height;
          const needsReposition =
            !insideViewport ||
            obscuredByBottomNavigation ||
            (spaceAboveTarget < tooltipHeight && spaceBelowTarget < tooltipHeight);
          const scrollDistance = rect.top - desiredTop;
          if (tooltipHeight > 0 && needsReposition && scrollDistance !== 0 && desiredTop <= latestTop) {
            let scrollContainer = target.parentElement;
            while (scrollContainer) {
              const style = getComputedStyle(scrollContainer);
              const nextScrollTop = scrollContainer.scrollTop + scrollDistance;
              const maxScrollTop = scrollContainer.scrollHeight - scrollContainer.clientHeight;
              if (
                /(auto|scroll)/.test(style.overflowY) &&
                scrollContainer.scrollHeight > scrollContainer.clientHeight &&
                nextScrollTop >= 0 &&
                nextScrollTop <= maxScrollTop
              ) {
                scrollContainer.scrollBy({ top: scrollDistance, behavior: "smooth" });
                timer = window.setTimeout(() => measure(), 260);
                return;
              }
              scrollContainer = scrollContainer.parentElement;
            }
          }
        }
        if (
          getComputedStyle(target).position !== "fixed" &&
          (!insideViewport || obscuredByBottomNavigation)
        ) {
          target.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
          timer = window.setTimeout(() => measure(), 260);
        } else {
          measure();
        }
        return;
      }
      attempts += 1;
      if (attempts >= 12) {
        if (stepIndex < steps.length - 1) setStepIndex((i) => i + 1);
        else void finish("skipped");
      } else {
        timer = window.setTimeout(findTarget, 200);
      }
    };
    findTarget();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener("resize", measure);
    visualViewport?.addEventListener("scroll", measure);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    const target = findVisibleTarget(steps[stepIndex]?.selector || "");
    if (target) observer?.observe(target);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      visualViewport?.removeEventListener("resize", measure);
      visualViewport?.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [open, stepIndex, steps, measure, finish]);

  useLayoutEffect(() => {
    if (!open || !targetRect || !tooltipRef.current) return;
    const tooltip = tooltipRef.current.getBoundingClientRect();
    const gap = 14;
    const visualViewport = window.visualViewport;
    const viewportLeft = visualViewport?.offsetLeft ?? 0;
    const viewportTop = visualViewport?.offsetTop ?? 0;
    const viewportWidth = visualViewport?.width ?? window.innerWidth;
    const viewportHeight = visualViewport?.height ?? window.innerHeight;
    const safeArea = getComputedStyle(tooltipRef.current);
    const safeTop = Number.parseFloat(safeArea.getPropertyValue("--mv-tour-safe-top")) || 0;
    const safeRight = Number.parseFloat(safeArea.getPropertyValue("--mv-tour-safe-right")) || 0;
    const safeBottom = Number.parseFloat(safeArea.getPropertyValue("--mv-tour-safe-bottom")) || 0;
    const safeLeft = Number.parseFloat(safeArea.getPropertyValue("--mv-tour-safe-left")) || 0;
    const edge = 12;
    const minLeft = viewportLeft + safeLeft + edge;
    const maxRight = viewportLeft + viewportWidth - safeRight - edge;
    const minTop = viewportTop + safeTop + edge;
    const maxBottom = viewportTop + viewportHeight - safeBottom - edge;
    const mobile = viewportWidth < 768;
    const stepTarget = findVisibleTarget(steps[stepIndex]?.selector || "");
    const bottomNavigation = mobile ? stepTarget?.closest(".mv-bottomnav, .hd-tabbar") : null;
    const navigationRect = bottomNavigation?.getBoundingClientRect();
    const placementTop = navigationRect?.top ?? targetRect.top;
    const placementBottom = navigationRect?.bottom ?? targetRect.bottom;
    const unobstructedBottom = mobile && navigationRect ? Math.min(maxBottom, navigationRect.top - gap) : maxBottom;
    const prefer = mobile ? steps[stepIndex]?.position === "top" ? "top" : "bottom" : steps[stepIndex]?.position || "bottom";
    const spaceAbove = placementTop - gap - minTop;
    const spaceBelow = unobstructedBottom - placementBottom - gap;
    let verticalSide = prefer;

    if (mobile || prefer === "top" || prefer === "bottom") {
      if (prefer === "top" || prefer === "bottom") {
        const preferredSpace = prefer === "top" ? spaceAbove : spaceBelow;
        const alternateSpace = prefer === "top" ? spaceBelow : spaceAbove;
        if (preferredSpace < tooltip.height && alternateSpace >= tooltip.height) {
          verticalSide = prefer === "top" ? "bottom" : "top";
        } else if (preferredSpace < tooltip.height && alternateSpace < tooltip.height) {
          verticalSide = spaceAbove >= spaceBelow ? "top" : "bottom";
          const top = verticalSide === "top" ? minTop : unobstructedBottom - tooltip.height;
          const left = Math.max(
            minLeft,
            Math.min(targetRect.left + targetRect.width / 2 - tooltip.width / 2, maxRight - tooltip.width)
          );
          setTooltipPos({ left, top });
          return;
        }
      }
    }

    const fittedHeight = tooltip.height;
    let left = targetRect.left;
    let top = placementBottom + gap;

    if (verticalSide === "top") top = placementTop - fittedHeight - gap;
    if (!mobile && prefer === "right") {
      left = targetRect.right + gap;
      top = targetRect.top;
    }
    if (!mobile && prefer === "left") {
      left = targetRect.left - tooltip.width - gap;
      top = targetRect.top;
    }
    if (mobile || verticalSide === "bottom" || verticalSide === "top") {
      left = targetRect.left + targetRect.width / 2 - tooltip.width / 2;
    }

    left = Math.max(minLeft, Math.min(left, maxRight - tooltip.width));
    top = Math.max(minTop, Math.min(top, unobstructedBottom - fittedHeight));
    setTooltipPos({ left, top });
  }, [targetRect, open, stepIndex, steps]);

  if (!open) {
    return createPortal(
      <button type="button" className="mv-tour-launcher" onClick={() => { setStepIndex(0); setOpen(true); }} aria-label="Take a tour of Mealvest">
        <CircleHelp size={16} aria-hidden />
        <span>Take a tour</span>
      </button>,
      document.body
    );
  }

  const step = steps[stepIndex];
  if (!step) return null;
  const rect = targetRect;

  return createPortal(
    <div className="mv-tour-root" role="dialog" aria-modal="true" aria-labelledby="mv-tour-title" aria-describedby="mv-tour-description">
      {rect ? (
        <>
          <div className="mv-tour-shade mv-tour-shade-top" style={{ height: Math.max(0, rect.top - 7) }} />
          <div className="mv-tour-shade mv-tour-shade-bottom" style={{ top: rect.bottom + 7, height: Math.max(0, window.innerHeight - rect.bottom - 7) }} />
          <div className="mv-tour-shade mv-tour-shade-left" style={{ top: rect.top - 7, height: rect.height + 14, width: Math.max(0, rect.left - 7) }} />
          <div className="mv-tour-shade mv-tour-shade-right" style={{ top: rect.top - 7, left: rect.right + 7, height: rect.height + 14, width: Math.max(0, window.innerWidth - rect.right - 7) }} />
          <div className="mv-tour-spotlight" style={{ top: rect.top - 7, left: rect.left - 7, width: rect.width + 14, height: rect.height + 14 }} />
        </>
      ) : (
        <div className="mv-tour-shade mv-tour-shade-full" />
      )}

      <div ref={tooltipRef} className="mv-tour-tooltip" style={{ left: tooltipPos.left, top: tooltipPos.top }}>
        <div className="mv-tour-tooltip-head">
          <span className="mv-tour-count">{stepIndex + 1} of {steps.length}</span>
          <button type="button" className="mv-tour-close" onClick={() => void finish("skipped")} aria-label="Exit tour">
            <X size={16} aria-hidden />
          </button>
        </div>
        <h2 id="mv-tour-title">{step.title}</h2>
        <p id="mv-tour-description">{step.body}</p>
        <div className="mv-tour-progress" aria-label={`Step ${stepIndex + 1} of ${steps.length}`}>
          {steps.map((_, i) => <span key={i} className={i <= stepIndex ? "active" : ""} />)}
        </div>
        <div className="mv-tour-actions">
          <button type="button" className="mv-tour-text" onClick={() => void finish("skipped")}>Skip tour</button>
          <div className="mv-tour-nav">
            <button type="button" className="mv-tour-icon" disabled={stepIndex === 0} onClick={() => setStepIndex((i) => Math.max(0, i - 1))} aria-label="Previous step">
              <ChevronLeft size={18} aria-hidden />
            </button>
            {stepIndex === steps.length - 1 ? (
              <button type="button" className="mv-tour-primary" onClick={() => void finish("completed")}>Finish</button>
            ) : (
              <button type="button" className="mv-tour-primary" onClick={() => setStepIndex((i) => Math.min(i + 1, steps.length - 1))}>
                Next <ChevronRight size={17} aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
