import { beforeEach, describe, expect, it, vi } from "vitest";

import { readExperimentData } from "@/lib/mcp/experiment-data";
import { resolveAccessToken, type McpActor } from "@/lib/oauth/store";

import { GET } from "./route";

vi.mock("@/lib/http/origin", () => ({
  getRequestOrigin: async () => "https://lab.test",
}));
vi.mock("@/lib/oauth/store", () => ({ resolveAccessToken: vi.fn() }));
vi.mock("@/lib/mcp/experiment-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mcp/experiment-data")>()),
  readExperimentData: vi.fn(),
}));

const actor: McpActor = {
  grantId: "grant",
  clientId: "client",
  clientName: "Test",
  userId: "staff",
  name: "Staff",
  email: "staff@example.test",
  scope: "experiments:read",
  role: "admin",
  resource: "https://lab.test/api/mcp",
};

function download(token?: string, query = "") {
  return GET(
    new Request(`https://lab.test/api/mcp/experiments/ctx/data${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
    { params: Promise.resolve({ contextId: "ctx" }) },
  );
}

describe("MCP experiment data download", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("requires a bearer token scoped to this MCP server and read access as staff", async () => {
    expect((await download()).status).toBe(401);
    vi.mocked(resolveAccessToken).mockResolvedValue({
      ...actor,
      resource: "https://other.test/api/mcp",
    });
    expect((await download("wrong-resource")).status).toBe(401);
    vi.mocked(resolveAccessToken).mockResolvedValue({ ...actor, role: "user" });
    expect((await download("client")).status).toBe(403);
    vi.mocked(resolveAccessToken).mockResolvedValue({
      ...actor,
      scope: "catalogue:read templates:manage",
    });
    const restricted = await download("catalogue-only");
    expect(restricted.status).toBe(403);
    expect(await restricted.json()).toEqual({ error: "insufficient_scope" });
    expect(readExperimentData).not.toHaveBeenCalled();
  });

  it("downloads a selected method as a private JSON attachment with read-only access", async () => {
    const snapshot = {
      contextId: "ctx",
      title: "Coal",
      sampleType: "Coal",
      status: "COMPLETED",
      statusLabel: "Completed",
      nextStep: "Report",
      requester: null,
      timeline: {
        createdAt: "2026-01-01",
        sampleReceivedAt: null,
        experimentStartedAt: null,
        resultsSubmittedAt: null,
        closedAt: null,
      },
      reportPublishedAt: null,
      warnings: undefined,
      experiments: [],
    } as const;
    vi.mocked(resolveAccessToken).mockResolvedValue(actor);
    vi.mocked(readExperimentData).mockResolvedValue({
      ok: true,
      data: { ...snapshot, experiments: [] },
    });

    const result = await download("staff-token", "?experimentId=method");
    expect(result.status).toBe(200);
    expect(result.headers.get("Content-Disposition")).toBe(
      'attachment; filename="experiment-ctx-method.json"',
    );
    expect(result.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await result.json()).toEqual({ ...snapshot, warnings: undefined });
    expect(readExperimentData).toHaveBeenCalledWith("ctx", "method", true);
  });
});
