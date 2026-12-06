import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Regression: a support agent who signs in at /login was left on a blank
 * screen. RootGate swaps in the support route table without changing the URL,
 * and that table had no catch-all, so /login matched nothing at all. Every
 * other role table redirects unknown paths to its home screen; this test holds
 * the support table to the same rule.
 */

jest.mock("../pages/AuthScreen", () => ({ __esModule: true, default: () => <div>login-form</div> }));
jest.mock("../pages/public/LandingPage", () => ({ __esModule: true, default: () => <div>landing</div> }));
jest.mock("../pages/public/PublicHotelsPage", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/public/PublicHotelDetailPage", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/public/VotingPage", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/ForgotPasswordScreen", () => ({ ForgotPasswordScreen: () => null }));
jest.mock("../pages/PinGateScreen", () => ({ PinGateScreen: () => <div>pin-gate</div> }));
jest.mock("../pages/PinUnlockScreen", () => ({ PinUnlockScreen: () => <div>pin-unlock</div> }));
jest.mock("../pages/InstallScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/demo/DemoScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/TermsScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/public/HelpSupportScreen", () => ({ __esModule: true, default: () => null }));
jest.mock("../pages/ResetPasswordScreen", () => ({ ResetPasswordScreen: () => null }));
jest.mock("../pages/VerifyEmailScreen", () => ({ VerifyEmailScreen: () => null }));
jest.mock("../components/AnnouncementPopup", () => ({ AnnouncementPopup: () => null }));
jest.mock("../components/support/SupportSidebar", () => ({ SupportSidebar: () => <nav data-testid="support-sidebar" /> }));
jest.mock("../pages/admin/AdminSupportScreen", () => ({ __esModule: true, default: () => <div>support-queue</div> }));
jest.mock("../pages/admin/AdminSecurityScreen", () => ({ __esModule: true, default: () => <div>support-security</div> }));
jest.mock("../context/AuthContext", () => ({ useAuth: jest.fn() }));

import { RootGate } from "./RootGate";
import { useAuth } from "../context/AuthContext";

const asAgent = (over: Record<string, unknown> = {}) =>
  (useAuth as jest.Mock).mockReturnValue({
    user: { id: "u1", role: "support_agent", email: "agent@mealvest.local" },
    isLoading: false,
    pendingLogin: null,
    isLocked: false,
    ...over,
  });

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <RootGate />
    </MemoryRouter>
  );

beforeEach(() => {
  jest.clearAllMocks();
  (window as unknown as { scrollTo?: unknown }).scrollTo = jest.fn();
  Element.prototype.scrollTo = jest.fn();
  asAgent();
});

describe("support agent routing", () => {
  it("lands on the queue straight after signing in at /login", () => {
    at("/login");
    expect(screen.getByText("support-queue")).toBeInTheDocument();
    expect(screen.getByTestId("support-sidebar")).toBeInTheDocument();
  });

  it("lands on the queue from any path it does not own", () => {
    for (const path of ["/", "/support", "/support/anything", "/admin/home"]) {
      const { unmount } = at(path);
      expect(screen.getByText("support-queue")).toBeInTheDocument();
      unmount();
    }
  });

  it("keeps the account and security screen reachable", () => {
    at("/support/security");
    expect(screen.getByText("support-security")).toBeInTheDocument();
  });

  it("does not render the admin, student or hotel tables", () => {
    at("/login");
    expect(screen.queryByText("admin-app")).toBeNull();
    expect(screen.queryByText("student-app")).toBeNull();
  });

  it("shows the PIN gate, not the queue, while a password login is pending", () => {
    asAgent({ user: null, pendingLogin: { accessToken: "t", role: "support_agent" } });
    at("/login");
    expect(screen.getByText("pin-gate")).toBeInTheDocument();
    expect(screen.queryByText("support-queue")).toBeNull();
  });
});
