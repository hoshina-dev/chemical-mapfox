import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/lib/log/handled", () => ({ logHandledError: vi.fn() }));
vi.mock("@/lib/collab/room", () => ({
  hydrate: vi.fn(),
  persistNow: vi.fn(),
  resetRoom: vi.fn(),
}));
vi.mock("@/lib/experiment-manager/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/experiment-manager/client")>()),
  finishExperiment: vi.fn(),
  getTicket: vi.fn(),
  getTicketText: vi.fn(),
}));

import { resetRoom } from "@/lib/collab/room";
import {
  finishExperiment,
  getTicket,
  getTicketText,
  type Ticket,
} from "@/lib/experiment-manager/client";

import { finish, finishInputs } from "./lifecycle";

const ROOM = "ticket-1_exp-1";

/** `calculationsJson` as the browser engine produces it. */
function calculations(extra: Record<string, { result?: unknown }> = {}): string {
  return JSON.stringify({
    G: { formula: "…", result: [8.42, 8.55] },
    ...extra,
  });
}

function storedDishRun(dishRun?: { rules?: unknown[]; finals?: string[] }) {
  vi.mocked(getTicket).mockResolvedValue({
    experiments: [{ id: "exp-1", context: { labForm: { dishRun } } }],
  } as Ticket);
}

beforeEach(() => {
  vi.clearAllMocks();
  storedDishRun();
});

describe("finishInputs", () => {
  it("jointly normalizes dish readings while retaining the saved numeric literals", async () => {
    vi.mocked(getTicketText).mockResolvedValue(`{"experiments":[
      {"id":"exp-1","contextVersion":3,"context":{
        "labForm":{
          "dishRun":{"group":"dishes"},
          "questions":[{
            "id":"dishes","type":"repeatable-group","config":{
              "count":3,"questions":[{"id":"B"},{"id":"C"}]
            }
          }]
        },
        "values":{"B":[1.0,2.0,null],"C":[3.0],"intake":4.0}
      }}
    ]}`);
    const result = await finishInputs(ROOM);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.version).toBe(3);
    expect(result.data.experimentJson).toContain('"values":{"B":[1.0,2.0],"C":[3.0,null],"intake":4.0}');
  });
});

describe("finish", () => {
  // An ordinary method generates no `accepted_pair`, so the dish gate has to be
  // completely inert for it — every experiment in the lab goes through here.
  it("finishes a method that has no dish run", async () => {
    const result = await finish("actor-1", ROOM, 3, calculations());
    expect(result).toEqual({ success: true, data: null });

    const [actor, ticketId, experimentId, body] =
      vi.mocked(finishExperiment).mock.calls[0] ?? [];
    expect([actor, ticketId, experimentId]).toEqual(["actor-1", "ticket-1", "exp-1"]);
    expect(body?.version).toBe(3);
    // Numbers travel as the text Python wrote (so 5.0 stays 5.0), which is why
    // the results are compared after a round trip rather than structurally.
    expect(JSON.parse(JSON.stringify(body?.results))).toEqual({ G: [8.42, 8.55] });
    expect(resetRoom).toHaveBeenCalledWith(ROOM);
  });

  it("finishes a dish run once a pair has been accepted", async () => {
    storedDishRun({ finals: ["G"] });
    const result = await finish(
      "actor-1",
      ROOM,
      3,
      calculations({
        accepted_pair: { result: [0, 1] },
        final_G: { result: 8.48 },
      }),
    );
    expect(result).toEqual({ success: true, data: null });
    expect(resetRoom).toHaveBeenCalledWith(ROOM);
  });

  // The authoritative gate: `accepted_pair` is `None` when no two dishes agreed,
  // so there is no figure to certify. The disabled button in the UI is only a
  // courtesy — this is what makes it impossible.
  it("refuses a dish run where no pair agrees, without finishing anything", async () => {
    const result = await finish(
      "actor-1",
      ROOM,
      3,
      calculations({ accepted_pair: { result: null }, final_G: { result: null } }),
    );
    expect(result).toEqual({ success: false, error: "dishesDisagree" });
    expect(finishExperiment).not.toHaveBeenCalled();
    expect(resetRoom).not.toHaveBeenCalled();
  });

  // A target that failed or was skipped leaves `accepted_pair` without a result
  // at all, which must read as "no pair agreed", never as "fine to finish".
  it("refuses a dish run whose accepted pair never evaluated", async () => {
    const result = await finish(
      "actor-1",
      ROOM,
      3,
      calculations({ accepted_pair: {} }),
    );
    expect(result).toEqual({ success: false, error: "dishesDisagree" });
    expect(finishExperiment).not.toHaveBeenCalled();
  });

  // Saved before the builder blocked broken dish runs: rules exist, the generated
  // accepted_pair does not, so the agreement check cannot be skipped.
  it("refuses a method with dish rules but no accepted_pair calculation", async () => {
    storedDishRun({ rules: [{ target: "G" }] });
    const result = await finish("actor-1", ROOM, 3, calculations());
    expect(result).toEqual({ success: false, error: "dishRunBroken" });
    expect(finishExperiment).not.toHaveBeenCalled();
  });

  it("still finishes a method whose dish run has no rules", async () => {
    storedDishRun({ rules: [] });
    const result = await finish("actor-1", ROOM, 3, calculations());
    expect(result).toEqual({ success: true, data: null });
  });

  it.each([null, undefined])("refuses an accepted dish run with a %s required result", async (result) => {
    storedDishRun({ finals: ["G"] });
    const payload = calculations({
      accepted_pair: { result: [0, 1] },
      ...(result === undefined ? {} : { final_G: { result } }),
    });
    await expect(finish("actor-1", ROOM, 3, payload)).resolves.toEqual({
      success: false,
      error: "dishResultMissing",
    });
    expect(finishExperiment).not.toHaveBeenCalled();
  });

  it("refuses a room id that is not {ticketId}_{experimentId}", async () => {
    const result = await finish("actor-1", "no-experiment", 3, calculations());
    expect(result).toEqual({ success: false, error: "finishFailed" });
    expect(finishExperiment).not.toHaveBeenCalled();
  });

  it("refuses results that are not JSON", async () => {
    const result = await finish("actor-1", ROOM, 3, "not json");
    expect(result).toEqual({ success: false, error: "finishFailed" });
    expect(finishExperiment).not.toHaveBeenCalled();
  });
});
