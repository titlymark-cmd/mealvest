import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { GuidedOnboarding } from "./GuidedOnboarding";

jest.mock("../context/AuthContext", () => {
  const authFetch = jest.fn().mockResolvedValue({});
  return {
    useAuth: () => ({
      authFetch,
      newRegistrationPending: false,
      consumeNewRegistration: jest.fn(),
    }),
  };
});

const rect = (top: number, left: number, width: number, height: number) =>
  ({
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

describe("GuidedOnboarding dashboard tours", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: jest.fn() });
    jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.classList.contains("mv-tour-tooltip")) return rect(0, 0, 340, 230);
      if (this.matches('[data-tour="student-nav"]')) return rect(700, 20, 350, 68);
      if (this.matches('[data-tour="student-order"]')) return rect(250, 20, 350, 52);
      if (this.matches('[data-tour="student-savings"]')) return rect(350, 20, 350, 80);
      if (this.matches('[data-tour="student-meal-boost"]')) return rect(450, 20, 350, 80);
      if (this.matches(".hd-tab-scan")) return rect(700, 150, 54, 54);
      if (this.matches('.hd-tabbar[data-tour="hotel-nav"]')) return rect(690, 20, 350, 68);
      if (this.matches(".hd-nav")) return rect(100, 8, 200, 400);
      return rect(0, 0, 1, 1);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function startTour() {
    fireEvent.click(screen.getByRole("button", { name: "Take a tour of Mealvest" }));
    act(() => {
      jest.advanceTimersByTime(260);
    });
  }

  function expectSpotlight(top: number, left: number, width: number, height: number) {
    const spotlight = document.querySelector(".mv-tour-spotlight") as HTMLElement;
    expect(spotlight.style.top).toBe(`${top}px`);
    expect(spotlight.style.left).toBe(`${left}px`);
    expect(spotlight.style.width).toBe(`${width}px`);
    expect(spotlight.style.height).toBe(`${height}px`);
  }

  test("student tour has four dashboard steps in the requested order and finishes on Meal Boost", () => {
    render(
      <>
        <GuidedOnboarding role="student" />
        <nav data-tour="student-nav" />
        <button data-tour="student-order" />
        <button data-tour="student-savings" />
        <button data-tour="student-meal-boost" />
      </>
    );

    startTour();
    const tooltip = screen.getByRole("dialog");
    expect(within(tooltip).getAllByLabelText(/^Step \d of 4$/)).toHaveLength(1);
    expect(within(tooltip).getByText("Navigation bar")).toBeInTheDocument();
    expectSpotlight(693, 13, 364, 82);

    const expected = [
      {
        title: "Order today's meal",
        body: "Start your daily meal order here using your available meal plan.",
        spotlight: [243, 13, 364, 66],
      },
      {
        title: "Savings card",
        body: "See your unspent balance, including rollover, and when it's available to withdraw.",
        spotlight: [343, 13, 364, 94],
      },
      {
        title: "Meal Boost",
        body: "Add money to your current plan; once M-Pesa confirms it, it increases your daily amount for the rest of the plan.",
        spotlight: [443, 13, 364, 94],
      },
    ];
    for (const step of expected) {
      fireEvent.click(within(tooltip).getByRole("button", { name: /next/i }));
      act(() => {
        jest.advanceTimersByTime(260);
      });
      expect(within(tooltip).getByText(step.title)).toBeInTheDocument();
      expect(within(tooltip).getByText(step.body)).toBeInTheDocument();
      expectSpotlight(...step.spotlight as [number, number, number, number]);
    }

    expect(within(tooltip).getByRole("button", { name: "Finish" })).toBeInTheDocument();
    expect(within(tooltip).getByText(/once M-Pesa confirms it/)).toBeInTheDocument();
  });

  test.each(["hotel_owner", "hotel_staff"] as const)(
    "%s tour starts with QR scanning and has one final navigation overview",
    (role) => {
      render(
        <>
          <GuidedOnboarding role={role} />
          <nav className="hd-tabbar" data-tour="hotel-nav">
            <a className="hd-tab-scan" />
          </nav>
          <nav className="hd-nav" aria-label={role === "hotel_owner" ? "Hotel navigation" : "Staff navigation"} />
        </>
      );

      startTour();
      const tooltip = screen.getByRole("dialog");
      expect(within(tooltip).getByText("Scan QR")).toBeInTheDocument();
      expect(within(tooltip).getByText(/verify the meal pass, then confirm redemption/)).toBeInTheDocument();
      expectSpotlight(693, 143, 68, 68);
      fireEvent.click(within(tooltip).getByRole("button", { name: /next/i }));
      act(() => {
        jest.advanceTimersByTime(260);
      });
      expect(within(tooltip).getByRole("button", { name: "Finish" })).toBeInTheDocument();
      expect(within(tooltip).getByText(role === "hotel_owner" ? "Hotel management" : "Staff navigation")).toBeInTheDocument();
      expect(within(tooltip).getByLabelText("Step 2 of 2")).toBeInTheDocument();
      expect(within(tooltip).getByText(role === "hotel_owner" ? /overview, orders, menu, earnings/ : /Home, Orders and Settings/)).toBeInTheDocument();
      expectSpotlight(683, 13, 364, 82);
    }
  );
});
