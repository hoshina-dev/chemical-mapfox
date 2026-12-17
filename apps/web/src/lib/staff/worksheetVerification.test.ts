import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis/client", async () => {
  const { default: Redis } = await import("ioredis-mock");
  const client = new Redis();
  return { getRedis: () => client };
});
vi.mock("@/lib/log/handled", () => ({ logHandledError: vi.fn() }));
vi.mock("@/lib/experiment-manager/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/experiment-manager/client")>()),
  getTemplate: vi.fn(),
}));

import { getTemplate, type ExperimentTemplate } from "@/lib/experiment-manager/client";
import type { WorksheetActual, WorksheetCase } from "@/lib/forms/worksheetVerification";
import { getRedis } from "@/lib/redis/client";

import {
  loadWorksheetVerification,
  prepareWorksheetVerification,
  readWorksheetVerification,
  recordWorksheetVerification,
} from "./worksheetVerification";

const actor = "staff-ada";
const method: ExperimentTemplate = {
  id: "moisture",
  sampleTypeId: "coal",
  name: "Total moisture",
  description: null,
  isVisibleOnWeb: false,
  displayOrder: 0,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  template: {
    clientForm: { name: "Client", questions: [] },
    labForm: {
      name: "Lab",
      questions: [{
        id: "dishes", label: "Dishes", type: "repeatable-group",
        config: {
          count: 2,
          questions: [{ id: "measurement", label: "Moisture", type: "number" }],
        },
      }],
      dishRun: {
        group: "dishes", maxDishes: 2, finals: ["measurement"],
        rules: [{ target: "measurement", label: "Moisture", limit: { kind: "absolute", value: 0.3 }, decimals: 1 }],
      },
    },
    calculations: {},
  },
};
const example: WorksheetCase = {
  name: "QA boundary",
  values: { measurement: [8.25, 8.60] },
  expected: { readings: { measurement: [8.3, 8.6] }, decision: "accept", finals: { final_measurement: 8.5 } },
};
const matching: WorksheetActual = {
  ...example.expected, labPair: [1, 2], enginePair: [1, 2], errors: [],
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(getTemplate).mockResolvedValue(method);
  await getRedis().flushall();
});

async function prepare() {
  const prepared = await prepareWorksheetVerification(actor, method.id, [example]);
  if (!prepared.success) throw new Error(prepared.error);
  return prepared.data;
}

describe("worksheet verification handoff", () => {
  it("keeps the check private and pending until the owner runs it", async () => {
    const { verificationId, path, revision } = await prepare();
    expect(path).toBe(`/internal/experiment/onboarding/coal/moisture/verify/${verificationId}`);
    expect(await loadWorksheetVerification("staff-grace", verificationId)).toBeNull();
    expect(await recordWorksheetVerification("staff-grace", verificationId, [matching])).toBe("expired");
    expect(await readWorksheetVerification(actor, verificationId)).toMatchObject({
      success: true, data: { status: "pending", revision },
    });
    expect(await recordWorksheetVerification(actor, verificationId, [matching])).toBeNull();
    expect(await readWorksheetVerification(actor, verificationId)).toMatchObject({
      success: true,
      data: {
        status: "verified", source: "signed-in browser", revision,
        comparisons: [{ actual: matching, expected: example.expected, matches: true }],
      },
    });
    expect(await getRedis().ttl(`worksheet-check:${verificationId}`)).toBeGreaterThan(0);
  });

  it.each([
    { finals: { final_measurement: null } },
    { readings: { measurement: [8.2, 8.6] } },
    { decision: "repeat" },
    { enginePair: null },
  ])("reports a mismatch when actual data differs (%j)", async (change) => {
    const { verificationId } = await prepare();
    expect(await recordWorksheetVerification(actor, verificationId, [{ ...matching, ...change }])).toBeNull();
    expect(await readWorksheetVerification(actor, verificationId)).toMatchObject({
      success: true, data: { status: "mismatch", comparisons: [{ matches: false }] },
    });
  });

  it("invalidates results after a revision and cannot restore expired checks", async () => {
    const { verificationId } = await prepare();
    expect(await recordWorksheetVerification(actor, verificationId, [matching])).toBeNull();
    vi.mocked(getTemplate).mockResolvedValue({ ...method, updatedAt: "2026-12-01T00:00:01Z" });
    expect(await readWorksheetVerification(actor, verificationId)).toMatchObject({
      success: true, data: { status: "stale" },
    });
    expect(await recordWorksheetVerification(actor, verificationId, [matching])).toBe("stale");
    await getRedis().del(`worksheet-check:${verificationId}`);
    expect(await recordWorksheetVerification(actor, verificationId, [matching])).toBe("expired");
    expect(await readWorksheetVerification(actor, verificationId)).toMatchObject({ success: false });
  });

  it("rejects omitted examples, answers for unknown fields and missing final expectations", async () => {
    const { verificationId } = await prepare();
    expect(await recordWorksheetVerification(actor, verificationId, [])).toBe("saveFailed");
    expect(await prepareWorksheetVerification(actor, method.id, [{ ...example, values: { typo: 5 } }])).toMatchObject({ success: false });
    expect(await prepareWorksheetVerification(actor, method.id, [{
      ...example, expected: { ...example.expected, finals: {} },
    }])).toMatchObject({ success: false });
  });
});
