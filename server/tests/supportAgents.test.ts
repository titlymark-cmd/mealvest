import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import { createApp } from "../src/app";
import {
  createSupportAgentSchema,
  updateSupportAgentSchema,
} from "../src/schemas/supportAgentSchemas";
import { homePathForRole } from "../src/lib/rolePaths";

/**
 * Admin management of support_agent accounts: input validation, the landing
 * path the role gets from notifications, and the fact that every management
 * route is closed without a token. No database: the HTTP checks are rejected
 * by auth before a query runs.
 */

describe("support agent input validation", () => {
  const base = {
    fullName: "Amina Yusuf",
    email: "amina@mealvest.app",
    phoneNumber: "0712345678",
    password: "a-long-enough-password",
  };

  test("accepts a normal agent", () => {
    assert.equal(createSupportAgentSchema.safeParse(base).success, true);
  });

  test("rejects a missing or one-character name", () => {
    assert.equal(createSupportAgentSchema.safeParse({ ...base, fullName: "" }).success, false);
    assert.equal(createSupportAgentSchema.safeParse({ ...base, fullName: "A" }).success, false);
  });

  test("rejects a malformed email", () => {
    assert.equal(createSupportAgentSchema.safeParse({ ...base, email: "amina@" }).success, false);
    assert.equal(createSupportAgentSchema.safeParse({ ...base, email: "not an email" }).success, false);
  });

  test("rejects a short or missing phone number", () => {
    assert.equal(createSupportAgentSchema.safeParse({ ...base, phoneNumber: "0712" }).success, false);
    assert.equal(createSupportAgentSchema.safeParse({ ...base, phoneNumber: "" }).success, false);
  });

  test("rejects a short password and accepts exactly eight characters", () => {
    assert.equal(createSupportAgentSchema.safeParse({ ...base, password: "short" }).success, false);
    assert.equal(createSupportAgentSchema.safeParse({ ...base, password: "12345678" }).success, true);
  });

  test("ignores client-supplied fields it does not manage", () => {
    const parsed = createSupportAgentSchema.parse({ ...base, role: "mealvest_admin", isActive: false });
    assert.equal((parsed as Record<string, unknown>).role, undefined);
    assert.equal((parsed as Record<string, unknown>).isActive, undefined);
  });

  test("an update needs at least one field", () => {
    assert.equal(updateSupportAgentSchema.safeParse({}).success, false);
    assert.equal(updateSupportAgentSchema.safeParse({ fullName: "New Name" }).success, true);
    assert.equal(updateSupportAgentSchema.safeParse({ isActive: false }).success, true);
  });

  test("an update rejects a non-boolean enabled flag and a one-character name", () => {
    assert.equal(updateSupportAgentSchema.safeParse({ isActive: "false" }).success, false);
    assert.equal(updateSupportAgentSchema.safeParse({ fullName: "A" }).success, false);
  });
});

describe("support agent landing path", () => {
  test("notification deep links send the agent to the queue, never to the admin area", () => {
    assert.equal(homePathForRole("support_agent"), "/support/queue");
    assert.notEqual(homePathForRole("support_agent"), homePathForRole("mealvest_admin"));
  });
});

describe("support agent routes are protected", () => {
  let server: http.Server;
  let base: string;
  const agentId = "00000000-0000-0000-0000-000000000000";

  before(async () => {
    server = http.createServer(createApp());
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((r) => server.close(() => r())));

  for (const [method, path] of [
    ["GET", "/api/admin/support-agents"],
    ["POST", "/api/admin/support-agents"],
    ["PATCH", `/api/admin/support-agents/${agentId}`],
  ] as const) {
    test(`${method} ${path} without a token is 401`, async () => {
      const res = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      });
      assert.equal(res.status, 401);
    });
  }
});
