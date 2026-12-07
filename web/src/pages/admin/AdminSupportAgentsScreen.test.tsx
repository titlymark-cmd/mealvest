import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminSupportAgentsScreen from "./AdminSupportAgentsScreen";

const mockAuthFetch = jest.fn();
jest.mock("../../context/AuthContext", () => ({ useAuth: () => ({ authFetch: mockAuthFetch }) }));

const agent = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  userId: "u1",
  fullName: "Amina Yusuf",
  email: "amina@mealvest.app",
  phoneNumber: "254712345678",
  isActive: true,
  createdAt: new Date().toISOString(),
  ...over,
});

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) });

beforeEach(() => mockAuthFetch.mockReset());

describe("Admin support team", () => {
  it("lists the agents and shows who is disabled", async () => {
    mockAuthFetch.mockImplementation((path: string) =>
      path === "/api/admin/support-agents"
        ? json({ agents: [agent(), agent({ id: "a2", fullName: "Brian Otieno", isActive: false })] })
        : Promise.reject(new Error(`unexpected ${path}`))
    );
    render(<AdminSupportAgentsScreen />);

    expect(await screen.findByText("Amina Yusuf")).toBeInTheDocument();
    expect(screen.getByText("Brian Otieno")).toBeInTheDocument();
    expect(screen.getByText(/2 accounts · 1 active/)).toBeInTheDocument();
    expect(screen.getByText("Disabled")).toBeInTheDocument();
  });

  it("shows the empty state when no agent exists yet", async () => {
    mockAuthFetch.mockImplementation(() => json({ agents: [] }));
    render(<AdminSupportAgentsScreen />);

    expect(await screen.findByText(/No support agents yet/)).toBeInTheDocument();
    expect(screen.getByText(/0 accounts · 0 active/)).toBeInTheDocument();
  });

  it("creates an agent and tells the admin how the new login is shared", async () => {
    let created = false;
    mockAuthFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/api/admin/support-agents" && !init) {
        return json({ agents: created ? [agent()] : [] });
      }
      if (path === "/api/admin/support-agents" && init?.method === "POST") {
        created = true;
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({ fullName: "Amina Yusuf", email: "amina@mealvest.app" });
        return json({ agent: agent() }, true);
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });

    render(<AdminSupportAgentsScreen />);
    await screen.findByText(/No support agents yet/);

    await userEvent.click(screen.getByRole("button", { name: /Add agent/i }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Amina Yusuf" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "amina@mealvest.app" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0712345678" } });
    fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: "a-long-enough-password" } });
    await userEvent.click(screen.getByRole("button", { name: /Create agent account/i }));

    expect(await screen.findByText(/can now sign in at \/login/)).toBeInTheDocument();
    expect(screen.getByText("Amina Yusuf")).toBeInTheDocument();
    expect(screen.queryByLabelText("Full name")).toBeNull();
  });

  it("shows the server's reason instead of a fake success when creation is refused", async () => {
    mockAuthFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/api/admin/support-agents" && !init) return json({ agents: [] });
      if (init?.method === "POST") {
        return json({ error: { code: "ACCOUNT_EXISTS", message: "An account with this email or phone number already exists." } }, false);
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });

    render(<AdminSupportAgentsScreen />);
    await screen.findByText(/No support agents yet/);

    await userEvent.click(screen.getByRole("button", { name: /Add agent/i }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Amina Yusuf" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "amina@mealvest.app" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0712345678" } });
    fireEvent.change(screen.getByLabelText("Temporary password"), { target: { value: "a-long-enough-password" } });
    await userEvent.click(screen.getByRole("button", { name: /Create agent account/i }));

    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    expect(screen.queryByText(/can now sign in at \/login/)).toBeNull();
    // The form stays open with what was typed so the admin can fix it.
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("disabling an agent sends isActive:false and says they are signed out on their next request", async () => {
    let active = true;
    mockAuthFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/api/admin/support-agents" && !init) return json({ agents: [agent({ isActive: active })] });
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ isActive: false });
        active = false;
        return json({ agent: agent({ isActive: false }) });
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });

    render(<AdminSupportAgentsScreen />);
    await screen.findByText("Amina Yusuf");

    await userEvent.click(screen.getByRole("switch", { name: /Disable Amina Yusuf/i }));

    await waitFor(() => expect(screen.getByText("Disabled")).toBeInTheDocument());
    expect(screen.getByText(/signed out on their next request/)).toBeInTheDocument();
    expect(screen.getByText(/1 account · 0 active/)).toBeInTheDocument();
  });

  it("says plainly when the team cannot be loaded", async () => {
    mockAuthFetch.mockImplementation(() => json({ error: { message: "Admins only." } }, false));
    render(<AdminSupportAgentsScreen />);

    expect(await screen.findByText("Admins only.")).toBeInTheDocument();
  });
});
