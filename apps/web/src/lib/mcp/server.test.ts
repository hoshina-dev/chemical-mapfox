import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/internal/experiments", () => ({
  listExperimentsForStaff: vi.fn(),
  getExperimentWorkspace: vi.fn(),
}));
vi.mock("@/lib/collab/room", () => ({
  readTemplate: vi.fn(),
  readValues: vi.fn(),
}));
vi.mock("@/lib/experiment-manager/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/experiment-manager/client")>()),
  getTicket: vi.fn(),
  getTemplate: vi.fn(),
  getSampleType: vi.fn(),
  listSampleTypes: vi.fn(),
  listTemplates: vi.fn(),
  createSampleType: vi.fn(),
}));
vi.mock("@/lib/staff/labValues", () => ({ recordLabValues: vi.fn() }));
vi.mock("@/lib/staff/lifecycle", () => ({
  checkIn: vi.fn(),
  start: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@/lib/staff/onboarding", () => ({
  onboardTemplate: vi.fn(),
  renameTemplateQuestion: vi.fn(),
  setCatalogueVisibility: vi.fn(),
  refreshOnboarding: vi.fn(),
}));
vi.mock("@/lib/staff/worksheetVerification", () => ({
  prepareWorksheetVerification: vi.fn(),
  readWorksheetVerification: vi.fn(),
}));
vi.mock("@/lib/log/logger", () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

import { readTemplate, readValues } from "@/lib/collab/room";
import type { ExperimentState } from "@/lib/experiment/templates";
import type { ExperimentTicket } from "@/lib/experiment/tickets";
import {
  type EnrichedTicket,
  type ExperimentWorkspace,
  getExperimentWorkspace,
  listExperimentsForStaff,
} from "@/lib/internal/experiments";
import { logger } from "@/lib/log/logger";
import type { McpActor } from "@/lib/oauth/store";
import {
  getSampleType,
  getTemplate,
  getTicket,
  listSampleTypes,
  listTemplates,
  ExperimentManagerError,
  type ExperimentTemplate as StoredTemplate,
  type SampleType,
  type Ticket,
} from "@/lib/experiment-manager/client";
import { recordLabValues } from "@/lib/staff/labValues";
import { checkIn, close, start } from "@/lib/staff/lifecycle";
import {
  onboardTemplate,
  renameTemplateQuestion,
  setCatalogueVisibility,
} from "@/lib/staff/onboarding";
import { prepareWorksheetVerification, readWorksheetVerification } from "@/lib/staff/worksheetVerification";

import { createStaffMcpServer } from "./server";

const actor: McpActor = {
  grantId: "grant-1",
  clientId: "client-chatgpt",
  clientName: "ChatGPT",
  userId: "staff-ada",
  name: "Ada",
  email: "ada@lab.test",
  scope: "staff",
  resource: null,
};

const CATALOGUE_TOOLS = ["list_samples", "list_templates", "get_template", "list_docs", "read_doc"];
const EXPERIMENT_READ_TOOLS = ["list_experiments", "get_experiment", "export_experiment_data", "get_report_download_url"];
const EXPERIMENT_RECORD_TOOLS = ["record_lab_values", "check_in_sample", "start_experiment"];
const CREATE_TOOLS = [
  "create_sample", "onboard_template", "prepare_worksheet_verification", "get_worksheet_verification",
];
const MANAGE_TOOLS = [...CREATE_TOOLS, "rename_template_question"];
const PERMISSION_TOOLS = [
  { scope: "experiments:read", tools: EXPERIMENT_READ_TOOLS },
  { scope: "experiments:record", tools: EXPERIMENT_RECORD_TOOLS },
  { scope: "experiments:cancel", tools: ["cancel_ticket"] },
  { scope: "catalogue:visibility", tools: ["set_catalogue_visibility"] },
];

function ticket(
  status: string,
  overrides: Partial<ExperimentTicket> = {},
): ExperimentTicket {
  return {
    contextId: "ctx-1",
    name: "Water pH",
    status,
    templateId: "t1",
    organizationId: "org",
    userId: "u2",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    sampleReceivedAt: "2026-01-01T12:00:00Z",
    experimentStartedAt: "2026-01-01T13:00:00Z",
    resultsSubmittedAt: null,
    closedAt: null,
    closedReason: null,
    ...overrides,
  };
}

function enriched(
  status: string,
  overrides: Partial<EnrichedTicket> = {},
): EnrichedTicket {
  const base = ticket(status, overrides);
  return {
    ...base,
    sampleType: "Water",
    experimentTitle: overrides.experimentTitle ?? base.name,
    requester:
      overrides.requester === undefined
        ? { id: "u2", name: "Bob", email: "bob@lab.test", avatarUrl: null }
        : overrides.requester,
  };
}

const labQuestions = [
  {
    id: "ph",
    type: "number" as const,
    label: "pH",
    config: { min: 0, max: 14 },
  },
];
const clientQuestions = [
  { id: "sample_id", type: "string" as const, label: "Sample ID" },
];
const sampleForm = {
  name: "Order details",
  questions: [{ id: "client_name", type: "string" as const, label: "Client name" }],
};
const sampleIntake = { ...sampleForm, answers: { client_name: "Waterworks" } };
const ticketNumbers = { reportNumber: "17/26", orderNumber: "Z/4/26" };
const sampleRecord = {
  sampleForm,
  sampleAnswers: { ...sampleIntake.answers, sample_id: "method-only" },
  marcinOrder: ticketNumbers.reportNumber,
  marcinClientSample: ticketNumbers.orderNumber,
  reportPublishedAt: null,
};

function state(overrides: Partial<ExperimentState> = {}): ExperimentState {
  const template = {
    clientForm: { name: "Client", questions: clientQuestions },
    labForm: { name: "Lab", questions: labQuestions },
    calculations: { mean_ph: { formula: "mean(values['ph'])" } },
  };
  return {
    id: "ctx-1",
    sampleId: "s1",
    templateId: "t1",
    reportStatus: null,
    reportGeneratedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    template,
    wireSnapshot: {
      clientForm: template.clientForm,
      labForm: template.labForm,
      calculations: { mean_ph: { formula: "mean(values['ph'])" } },
    },
    valid: true,
    values: { ph: 7, sample_id: "W-1" },
    ...overrides,
  };
}

function experiment(
  id: string,
  status: string,
  overrides: Partial<ExperimentState> = {},
) {
  return {
    id,
    name: `Method ${id}`,
    status,
    contextVersion: 1,
    startedAt: null,
    finishedAt: null,
    state: state(overrides),
  } as ExperimentWorkspace["experiments"][number];
}

function workspace(
  overrides: Partial<ExperimentWorkspace> = {},
): ExperimentWorkspace {
  const selected =
    overrides.selected === undefined
      ? experiment("exp-1", "IN_PROGRESS")
      : overrides.selected;
  return {
    contextId: "ctx-1",
    ticket: ticket("IN_PROGRESS"),
    requester: {
      id: "u2",
      name: "Bob",
      email: "bob@lab.test",
      avatarUrl: null,
    },
    sampleType: "Water",
    experimentTitle: "Water pH",
    raw: { reportPublishedAt: null } as Ticket,
    experiments: selected ? [selected, experiment("exp-2", "PENDING")] : [],
    selected,
    state: selected?.state ?? null,
    errors: {},
    ...overrides,
  };
}

type Connected = { client: Client; close: () => Promise<void> };

async function connect(who: McpActor = actor): Promise<Connected> {
  const server = createStaffMcpServer(who, "https://lab.test");
  const client = new Client({ name: "vitest", version: "0.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

type ToolResult = {
  content: { type: string; text?: string; resource?: { uri: string; mimeType: string; text: string } }[];
  isError?: boolean;
};

function textOf(result: ToolResult) {
  const block = result.content[0];
  expect(block?.type).toBe("text");
  return block?.text ?? "";
}

function parseOk(result: ToolResult) {
  expect(result.isError ?? false).toBe(false);
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

const call = (name: string, args: Record<string, unknown>) =>
  session.client.callTool({ name, arguments: args }) as Promise<ToolResult>;

let session: Connected;

beforeEach(async () => {
  vi.clearAllMocks();
  session = await connect();
});

afterEach(async () => {
  await session.close();
});

describe("createStaffMcpServer", () => {
  async function expectTools(scope: string, tools: string[]) {
    const connection = await connect({ ...actor, scope });
    try {
      const listed = await connection.client.listTools();
      expect(listed.tools.map((tool) => tool.name).sort(), scope).toEqual(tools.sort());
    } finally {
      await connection.close();
    }
  }

  it.each([
    { level: "catalogue:read", catalogue: [] },
    { level: "catalogue:read templates:create", catalogue: CREATE_TOOLS },
    { level: "catalogue:read templates:manage", catalogue: MANAGE_TOOLS },
  ])("registers independent permissions with $level", async ({ level, catalogue }) => {
    for (let mask = 0; mask < 2 ** PERMISSION_TOOLS.length; mask++) {
      const selected = PERMISSION_TOOLS.filter((_, index) => mask & (1 << index));
      const scope = [level, ...selected.map(({ scope }) => scope)].join(" ");
      await expectTools(scope, [...CATALOGUE_TOOLS, ...catalogue, ...selected.flatMap(({ tools }) => tools)]);
    }
  });

  it("keeps tool access for older grants", async () => {
    const full = [...CATALOGUE_TOOLS, ...MANAGE_TOOLS, ...PERMISSION_TOOLS.flatMap(({ tools }) => tools)];
    await expectTools("staff", full);
    await expectTools("experiments:read experiments:write templates:write", full);
    await expectTools("experiments:read templates:create", [...CATALOGUE_TOOLS, ...CREATE_TOOLS, ...EXPERIMENT_READ_TOOLS]);
  });

  it("describes a catalogue-only grant in initialize and the assistant guide", async () => {
    const connection = await connect({ ...actor, scope: "catalogue:read templates:create" });
    try {
      const instructions = connection.client.getInstructions();
      expect(instructions).toContain("Connection ID grant-1");
      expect(instructions).toContain("Current permissions\n- Create hidden entries");
      expect(instructions).toContain("Unavailable permissions\n- Manage existing entries\n- View experiment records");
      const response = await connection.client.callTool({ name: "read_doc", arguments: { id: "staff/ai-assistants" } }) as ToolResult;
      expect(textOf(response)).toContain("Current permissions\n- Create hidden entries");
    } finally {
      await connection.close();
    }
  });

  it("offers no tool that runs calculations or publishes the report", async () => {
    const listed = await session.client.listTools();
    const names = listed.tools.map((t) => t.name);
    for (const banned of [
      "finish_experiment",
      "test_template_calculations",
      "publish_report",
    ]) {
      expect(names).not.toContain(banned);
    }
  });

  it("rejects a bad status enum as an input-validation error", async () => {
    const result = await call("list_experiments", { status: "NOPE" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(
      /Invalid arguments for tool list_experiments/,
    );
    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe("list_experiments", () => {
  const tickets: EnrichedTicket[] = [
    enriched("IN_PROGRESS", {
      contextId: "ctx-water",
      experimentTitle: "Water pH",
    }),
    enriched("RECEIVED", {
      contextId: "ctx-soil",
      name: "Soil metals",
      experimentTitle: "Soil metals",
      requester: null,
    }),
    enriched("COMPLETED", {
      contextId: "ctx-air",
      name: "Air quality",
      experimentTitle: "Air quality",
      requester: {
        id: "u3",
        name: "Alice",
        email: "alice@lab.test",
        avatarUrl: null,
      },
    }),
  ];

  it("filters by status and query, keeps a null requester, and flags degraded enrichment", async () => {
    vi.mocked(listExperimentsForStaff).mockImplementation(async (page) => ({
      tickets: tickets.filter((row) => !page?.status || page.status.some((status) => status === row.status)),
      enrichmentDegraded: true,
    }));

    const byStatus = parseOk(
      await call("list_experiments", { status: "RECEIVED" }),
    );
    expect(byStatus.total).toBe(1);
    expect(byStatus.requesterInfoMissing).toBe(true);
    expect(byStatus.experiments).toEqual([
      expect.objectContaining({
        contextId: "ctx-soil",
        title: "Soil metals",
        status: "RECEIVED",
        statusLabel: "Sample received",
        requester: null,
      }),
    ]);

    const byName = parseOk(
      await call("list_experiments", { query: "  alice  " }),
    );
    expect(
      (byName.experiments as { contextId: string }[]).map((e) => e.contextId),
    ).toEqual(["ctx-air"]);

    const byEmail = parseOk(
      await call("list_experiments", { query: "BOB@LAB.TEST" }),
    );
    expect(
      (byEmail.experiments as { contextId: string }[]).map((e) => e.contextId),
    ).toEqual(["ctx-water"]);

    const byId = parseOk(await call("list_experiments", { query: "ctx-soil" }));
    expect(byId.total).toBe(1);

    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "mcp.tool",
        tool: "list_experiments",
        userId: actor.userId,
        clientId: actor.clientId,
        clientName: actor.clientName,
        contextId: undefined,
        ok: true,
      }),
      "mcp tool call",
    );
  });

  it("caps the page at the given limit (default 25) and omits the degraded flag when healthy", async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      enriched("REQUESTED", {
        contextId: `ctx-${i}`,
        experimentTitle: `Run ${i}`,
        requester: null,
      }),
    );
    vi.mocked(listExperimentsForStaff).mockResolvedValue({
      tickets: many,
      enrichmentDegraded: false,
    });

    const defaults = parseOk(await call("list_experiments", {}));
    expect(defaults.total).toBe(30);
    expect(defaults.requesterInfoMissing).toBeUndefined();
    expect(defaults.experiments).toHaveLength(25);

    const limited = parseOk(await call("list_experiments", { limit: 2 }));
    expect(limited.total).toBe(30);
    expect(limited.nextOffset).toBe(2);
    expect(limited.experiments).toHaveLength(2);
  });

  it("continues at the next matching ticket beyond the first 500, including across an empty search page", async () => {
    const history = Array.from({ length: 503 }, (_, i) =>
      enriched("COMPLETED", {
        contextId: `ctx-${i}`,
        experimentTitle: i >= 500 ? "Coal archive" : "Water",
        requester: null,
      }),
    );
    vi.mocked(listExperimentsForStaff).mockImplementation(async (page) => {
      const offset = page?.offset ?? 0;
      return { tickets: history.slice(offset, offset + (page?.limit ?? 500)), enrichmentDegraded: false };
    });

    const filters = { status: "COMPLETED", query: "coal", limit: 2 };
    const first = parseOk(await call("list_experiments", filters));
    expect(first).toMatchObject({ total: null, nextOffset: 500, experiments: [] });
    const second = parseOk(await call("list_experiments", { ...filters, offset: first.nextOffset }));
    expect(second.experiments).toMatchObject([{ contextId: "ctx-500" }, { contextId: "ctx-501" }]);
    expect(second.nextOffset).toBe(502);
    const last = parseOk(await call("list_experiments", { ...filters, offset: second.nextOffset }));
    expect(last.experiments).toMatchObject([{ contextId: "ctx-502" }]);
    expect(last.nextOffset).toBeNull();
    expect(listExperimentsForStaff).toHaveBeenLastCalledWith({ status: ["COMPLETED"], limit: 500, offset: 502 });
  });
});

describe("get_experiment", () => {
  it("fails for an unknown ticket and audits the miss", async () => {
    vi.mocked(getExperimentWorkspace).mockResolvedValue(
      workspace({ ticket: null, selected: null }),
    );

    const result = await call("get_experiment", { contextId: "missing" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("No ticket found with id missing.");
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: "get_experiment",
        contextId: "missing",
        ok: false,
      }),
      "mcp tool call",
    );
  });

  it("reports a backend failure when the ticket could not be loaded", async () => {
    vi.mocked(getExperimentWorkspace).mockResolvedValue(
      workspace({
        ticket: null,
        selected: null,
        errors: { ticket: "Could not reach experiment-manager." },
      }),
    );

    const result = await call("get_experiment", { contextId: "ctx-1" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("Could not reach experiment-manager.");
  });

  it("fails when the asked experiment is not on the ticket", async () => {
    // The workspace falls back to another experiment for an unknown id.
    vi.mocked(getExperimentWorkspace).mockResolvedValue(workspace());

    const result = await call("get_experiment", {
      contextId: "ctx-1",
      experimentId: "exp-9",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("Experiment exp-9 is not on ticket ctx-1.");
    expect(getExperimentWorkspace).toHaveBeenCalledWith("ctx-1", "exp-9");
  });

  it("lists every experiment and the next step, and overlays the live room of an IN_PROGRESS one", async () => {
    vi.mocked(getExperimentWorkspace).mockResolvedValue(workspace());
    vi.mocked(readTemplate).mockResolvedValue({
      labForm: { questions: [] },
    } as never);
    vi.mocked(readValues).mockResolvedValue({ ph: 8.1 });

    const body = parseOk(await call("get_experiment", { contextId: "ctx-1" }));
    expect(body).toMatchObject({
      contextId: "ctx-1",
      status: "IN_PROGRESS",
      statusLabel: "In progress",
      nextStep: expect.stringContaining("finish each method"),
      requester: { name: "Bob", email: "bob@lab.test" },
      reportPublishedAt: null,
      sampleIntake: null,
      ticketNumbers: { reportNumber: null, orderNumber: null },
      experiments: [
        { id: "exp-1", method: "Method exp-1", status: "IN_PROGRESS" },
        { id: "exp-2", method: "Method exp-2", status: "PENDING" },
      ],
    });
    expect(body.experiment).toMatchObject({
      id: "exp-1",
      templateId: "t1",
      labForm: { values: { ph: 8.1 } },
      clientIntake: { answers: { sample_id: "W-1" } },
    });
    expect(readValues).toHaveBeenCalledWith("ctx-1_exp-1");
  });

  it("keeps the stored values when the room is not hydrated or the method is not in progress", async () => {
    vi.mocked(getExperimentWorkspace).mockResolvedValue(workspace());
    vi.mocked(readTemplate).mockResolvedValue(null);
    const cold = parseOk(await call("get_experiment", { contextId: "ctx-1" }));
    expect(cold.experiment).toMatchObject({ labForm: { values: { ph: 7 } } });
    expect(readValues).not.toHaveBeenCalled();

    vi.mocked(getExperimentWorkspace).mockResolvedValue(
      workspace({
        ticket: ticket("COMPLETED"),
        selected: experiment("exp-1", "FINISHED"),
      }),
    );
    vi.mocked(readTemplate).mockClear();
    const done = parseOk(await call("get_experiment", { contextId: "ctx-1" }));
    expect(done.nextStep).toContain("Review report");
    expect(done.nextStep).toContain("Authorized by and Role");
    expect(readTemplate).not.toHaveBeenCalled();
  });

  it("keeps client answers out of labForm.values and lab answers (including repeatable children) out of clientIntake", async () => {
    const labFormQuestions = [
      {
        id: "ph",
        type: "number" as const,
        label: "pH",
        config: { min: 0, max: 14 },
      },
      {
        id: "replicates",
        type: "repeatable-group" as const,
        label: "Replicates",
        config: {
          count: 2,
          questions: [
            { id: "reading", type: "number" as const, label: "Reading" },
          ],
        },
      },
    ];
    vi.mocked(getExperimentWorkspace).mockResolvedValue(
      workspace({
        ticket: ticket("COMPLETED"),
        raw: sampleRecord as Ticket,
        selected: experiment("exp-1", "FINISHED", {
          template: {
            clientForm: { name: "Client", questions: clientQuestions },
            labForm: { name: "Lab", questions: labFormQuestions },
            calculations: {},
          },
          values: {
            sample_id: "W-1",
            ph: 7,
            reading: [1.1, 1.2],
            replicates: "group-id-is-not-an-answer",
          },
        }),
      }),
    );

    const body = parseOk(await call("get_experiment", { contextId: "ctx-1" }));
    expect(body.sampleIntake).toEqual(sampleIntake);
    expect(body.ticketNumbers).toEqual(ticketNumbers);
    expect(body.experiment).toMatchObject({
      clientIntake: {
        questions: clientQuestions,
        answers: { sample_id: "W-1" },
      },
      labForm: {
        questions: labFormQuestions,
        values: { ph: 7, reading: [1.1, 1.2] },
      },
    });
  });
});

describe("export_experiment_data", () => {
  it("embeds a JSON file with live values and stored results from every method", async () => {
    const base = workspace({ raw: sampleRecord as Ticket });
    const done = experiment("exp-done", "FINISHED", {
      wireSnapshot: {
        ...state().wireSnapshot,
        calculations: { mean_ph: { formula: "mean(values['ph'])", result: 7.4 } },
      },
    });
    vi.mocked(getExperimentWorkspace).mockResolvedValue({ ...base, experiments: [...base.experiments, done] });
    vi.mocked(readTemplate).mockResolvedValue(base.state!.template);
    vi.mocked(readValues).mockResolvedValue({ ph: 8.1 });

    const result = await call("export_experiment_data", { contextId: "ctx-1" });
    expect(parseOk(result)).toEqual({
      filename: "experiment-ctx-1.json",
      mimeType: "application/json",
      url: "https://lab.test/api/mcp/experiments/ctx-1/data",
    });
    const attachment = result.content[1]?.resource;
    expect(JSON.parse(attachment!.text)).toMatchObject({
      contextId: "ctx-1",
      sampleIntake,
      ticketNumbers,
      experiments: [
        { id: "exp-1", labForm: { values: { ph: 8.1 } } },
        { id: "exp-2", status: "PENDING" },
        { id: "exp-done", calculations: { mean_ph: { result: 7.4 } } },
      ],
    });
  });

  it("exports only the requested method and rejects a method from another ticket", async () => {
    vi.mocked(getExperimentWorkspace).mockResolvedValue(workspace({ raw: sampleRecord as Ticket }));
    vi.mocked(readTemplate).mockResolvedValue(null);

    const result = await call("export_experiment_data", { contextId: "ctx-1", experimentId: "exp-1" });
    expect(parseOk(result)).toMatchObject({
      filename: "experiment-ctx-1-exp-1.json",
      url: "https://lab.test/api/mcp/experiments/ctx-1/data?experimentId=exp-1",
    });
    const data = JSON.parse(result.content[1]!.resource!.text);
    expect(data.sampleIntake).toEqual(sampleIntake);
    expect(data.ticketNumbers).toEqual(ticketNumbers);
    expect(data.experiments).toHaveLength(1);
    expect((await call("export_experiment_data", {
      contextId: "ctx-1", experimentId: "other-ticket-method",
    })).isError).toBe(true);
  });
});

describe("experiment write tools", () => {
  it("records values as the staff member, through this grant's connection", async () => {
    vi.mocked(recordLabValues).mockResolvedValue({
      success: true,
      data: { saved: ["ph"] },
    });

    const body = parseOk(
      await call("record_lab_values", {
        contextId: "ctx-1",
        experimentId: "exp-1",
        values: { ph: 8 },
      }),
    );
    expect(body.saved).toEqual(["ph"]);
    expect(recordLabValues).toHaveBeenCalledWith(
      { userId: "staff-ada", connectionId: "mcp:grant-1" },
      "ctx-1",
      "exp-1",
      { ph: 8 },
    );
  });

  it("refuses an empty value set and passes a refusal through as an error", async () => {
    const empty = await call("record_lab_values", {
      contextId: "ctx-1",
      experimentId: "exp-1",
      values: {},
    });
    expect(empty.isError).toBe(true);
    expect(recordLabValues).not.toHaveBeenCalled();

    vi.mocked(recordLabValues).mockResolvedValue({
      success: false,
      error: "Nothing was saved.\nph: busy",
    });
    const refused = await call("record_lab_values", {
      contextId: "ctx-1",
      experimentId: "exp-1",
      values: { ph: 8 },
    });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toBe("Nothing was saved.\nph: busy");
  });

  it("runs each lifecycle step as the staff member and reports the ticket's new status", async () => {
    vi.mocked(checkIn).mockResolvedValue({ success: true, data: null });
    vi.mocked(start).mockResolvedValue({ success: true, data: null });
    vi.mocked(close).mockResolvedValue({ success: true, data: null });
    vi.mocked(getTicket).mockResolvedValue({ status: "RECEIVED" } as Ticket);

    expect(
      parseOk(await call("check_in_sample", { contextId: "ctx-1" })),
    ).toEqual({
      contextId: "ctx-1",
      status: "RECEIVED",
    });
    expect(checkIn).toHaveBeenCalledWith("staff-ada", "ctx-1");

    await call("start_experiment", {
      contextId: "ctx-1",
      experimentId: "exp-2",
    });
    expect(start).toHaveBeenCalledWith("staff-ada", "ctx-1", "exp-2");

    vi.mocked(getTicket).mockResolvedValueOnce({ status: "CANCELLED" } as Ticket);
    expect(parseOk(await call("cancel_ticket", { contextId: "ctx-1", reason: "  Sample damaged.  " }))).toEqual({
      contextId: "ctx-1",
      status: "CANCELLED",
    });
    expect(close).toHaveBeenCalledWith("staff-ada", "ctx-1", "Sample damaged.");
  });

  it("requires a cancellation reason and returns the backend's refusal as an error", async () => {
    const missingReason = await call("cancel_ticket", { contextId: "ctx-1", reason: "   " });
    expect(missingReason.isError).toBe(true);
    expect(close).not.toHaveBeenCalled();

    vi.mocked(close).mockResolvedValue({
      success: false,
      error: "Could not cancel.\nticket is already closed",
    });

    const result = await call("cancel_ticket", { contextId: "ctx-1", reason: "Sample damaged." });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("ticket is already closed");
    expect(getTicket).not.toHaveBeenCalled();
  });
});

describe("get_report_download_url", () => {
  it("links the report only once it is published", async () => {
    vi.mocked(getTicket).mockResolvedValue({
      reportPublishedAt: null,
    } as Ticket);
    const unpublished = await call("get_report_download_url", {
      contextId: "ctx-1",
    });
    expect(unpublished.isError).toBe(true);

    vi.mocked(getTicket).mockResolvedValue({
      reportPublishedAt: "2026-01-03T00:00:00Z",
    } as Ticket);
    expect(
      parseOk(await call("get_report_download_url", { contextId: "ctx-1" })),
    ).toEqual({
      contextId: "ctx-1",
      url: "https://lab.test/internal/experiment/ctx-1/report?download=1",
    });
  });
});

describe("template tools", () => {
  it("lists a sample's methods with whether its report prints a row for each", async () => {
    const stored = (id: string): StoredTemplate => ({
      id,
      sampleTypeId: "s1",
      name: `Method ${id}`,
      description: null,
      isVisibleOnWeb: false,
      displayOrder: 1,
      createdAt: "",
      updatedAt: "",
      template: {},
    });
    vi.mocked(listTemplates).mockResolvedValue([stored("t1"), stored("t2"), stored("t3")]);
    vi.mocked(getSampleType).mockResolvedValue({
      id: "s1",
      reportForm: {
        sections: [
          { template: "t1", rows: [{ result: "mean_ph" }] },
          { template: "t2", rows: [] },
        ],
      },
    } as unknown as SampleType);

    const rows = parseOk(await call("list_templates", { sampleId: "s1" })) as unknown as {
      templateId: string;
      inReport: boolean;
    }[];
    expect(rows.map((r) => [r.templateId, r.inReport])).toEqual([
      ["t1", true],
      ["t2", false],
      ["t3", false],
    ]);
  });

  it("lists each sample's blank report PDF, default.pdf unless one is chosen", async () => {
    vi.mocked(listSampleTypes).mockResolvedValue([
      { id: "s1", name: "Coal", reportForm: null },
      { id: "s2", name: "Coke", reportForm: { sections: [] } },
      { id: "s3", name: "Tea", reportForm: { pdf: "tea.pdf", sections: [] } },
    ] as unknown as SampleType[]);

    const rows = parseOk(await call("list_samples", {})) as unknown as {
      id: string;
      reportPdf: string;
    }[];
    expect(rows.map((r) => [r.id, r.reportPdf])).toEqual([
      ["s1", "default.pdf"],
      ["s2", "default.pdf"],
      ["s3", "tea.pdf"],
    ]);
    expect(rows[0]).not.toHaveProperty("clientForm");
  });

  it("reads just the selected sample's current client form", async () => {
    vi.mocked(getSampleType).mockResolvedValue({
      id: "s1", name: "Water", clientForm: sampleForm, reportForm: null,
    } as SampleType);

    expect(parseOk(await call("list_samples", { sampleId: "s1" }))).toEqual([
      { id: "s1", name: "Water", reportPdf: "default.pdf", clientForm: sampleForm },
    ]);
    expect(getSampleType).toHaveBeenCalledWith(actor.userId, "s1");
    expect(listSampleTypes).not.toHaveBeenCalled();
  });

  it("keeps catalogue questionnaires available without exposing report configuration", async () => {
    vi.mocked(listTemplates).mockResolvedValue([
      { id: "t1", name: "pH", isVisibleOnWeb: false } as StoredTemplate,
    ]);
    vi.mocked(getSampleType).mockResolvedValue({
      id: "s1", name: "Water", reportForm: { pdf: "reference.pdf" },
      clientForm: { name: "Sample", questions: [] },
    } as SampleType);

    const connection = await connect({ ...actor, scope: "catalogue:read templates:create" });
    try {
      const tools = (name: string) => connection.client.callTool({
        name, arguments: { sampleId: "s1" },
      }) as Promise<ToolResult>;
      const [sample] = parseOk(await tools("list_samples")) as unknown as Record<string, unknown>[];
      expect(sample.clientForm).toEqual({ name: "Sample", questions: [] });
      expect(sample).not.toHaveProperty("reportPdf");

      vi.mocked(getSampleType).mockClear();
      const [method] = parseOk(await tools("list_templates")) as unknown as Record<string, unknown>[];
      expect(method).not.toHaveProperty("inReport");
      expect(getSampleType).not.toHaveBeenCalled();
    } finally {
      await connection.close();
    }
  });

  it("marks no method inReport while the sample has no report form", async () => {
    vi.mocked(listTemplates).mockResolvedValue([
      { id: "t1", name: "pH", description: null, isVisibleOnWeb: false } as StoredTemplate,
    ]);
    vi.mocked(getSampleType).mockResolvedValue({ id: "s1", reportForm: null } as SampleType);

    const rows = parseOk(await call("list_templates", { sampleId: "s1" })) as unknown as {
      inReport: boolean;
    }[];
    expect(rows[0]?.inReport).toBe(false);
  });

  it("returns a template's forms and formulas without stored results", async () => {
    vi.mocked(getTemplate).mockResolvedValue({
      id: "t1",
      sampleTypeId: "s1",
      name: "pH",
      description: null,
      isVisibleOnWeb: false,
      displayOrder: 1,
      createdAt: "",
      updatedAt: "",
      template: {
        clientForm: { name: "Client", questions: clientQuestions },
        labForm: { name: "Lab", questions: labQuestions },
        calculations: { mean_ph: { formula: "values['ph']", result: 7 } },
      },
    });

    const body = parseOk(await call("get_template", { templateId: "t1" }));
    expect(body).toMatchObject({
      templateId: "t1",
      sampleId: "s1",
      title: "pH",
      visible: false,
    });
    expect((body.template as { calculations: unknown }).calculations).toEqual({
      mean_ph: { formula: "values['ph']" },
    });
  });

  it("revises a method and toggles visibility as the staff member", async () => {
    vi.mocked(onboardTemplate).mockResolvedValue({
      success: true,
      data: {
        sampleId: "s1",
        sampleName: "Water",
        createdSample: true,
        revision: "revision-1",
        saved: true,
        validation: "static",
        worksheetVerification: "not-run",
        templateId: "t9",
        published: false,
      },
    });
    vi.mocked(setCatalogueVisibility).mockResolvedValue({
      success: true,
      data: null,
    });
    const template = {
      clientForm: { name: "Client", questions: [] },
      labForm: { name: "Lab", questions: labQuestions },
      calculations: {},
    };

    const onboarded = parseOk(
      await call("onboard_template", {
        sampleName: "Water",
        templateId: "t9",
        title: "pH",
        template,
      }),
    );
    expect(onboarded.templateId).toBe("t9");
    expect(onboardTemplate).toHaveBeenCalledWith(
      "staff-ada",
      expect.objectContaining({ sampleName: "Water", title: "pH", templateId: "t9" }),
    );

    await call("set_catalogue_visibility", {
      sampleId: "s1",
      templateId: "t9",
      visible: true,
    });
    expect(setCatalogueVisibility).toHaveBeenCalledWith(
      "staff-ada",
      "s1",
      "t9",
      true,
    );
  });

  it("passes a minimal field rename and revision to the staff write path", async () => {
    const rename = { templateId: "t1", questionId: "equipment", revision: "r1", label: "Instrument ID (QA)" };
    const renamed = { ...rename, visible: false, revision: "r2" };
    vi.mocked(renameTemplateQuestion).mockResolvedValue({ success: true, data: renamed });

    expect(parseOk(await call("rename_template_question", rename))).toEqual(renamed);
    expect(renameTemplateQuestion).toHaveBeenCalledWith(actor.userId, rename);
  });

  it("returns an absolute browser link and can read the worksheet status", async () => {
    const verificationId = "c522f74f-1d7a-4a98-bdd7-1d816d4e6998";
    const pending = { verificationId, templateId: "t1", revision: "r1", status: "pending" } as const;
    const path = `/internal/experiment/onboarding/s1/t1/verify/${verificationId}`;
    vi.mocked(prepareWorksheetVerification).mockResolvedValue({ success: true, data: { ...pending, path } });
    vi.mocked(readWorksheetVerification).mockResolvedValue({ success: true, data: pending });
    const cases = [{
      name: "QA-01",
      values: { weights: [8.5, 8.3] },
      expected: { readings: { moisture: [8.5, 8.3] }, decision: "accept", finals: { final_moisture: 8.4 } },
    }];

    const prepared = parseOk(await call("prepare_worksheet_verification", { templateId: "t1", cases }));
    expect(prepared).toEqual({ ...pending, url: `https://lab.test${path}` });
    expect(prepareWorksheetVerification).toHaveBeenCalledWith(actor.userId, "t1", cases);
    expect(parseOk(await call("get_worksheet_verification", { verificationId }))).toEqual(pending);
    expect(readWorksheetVerification).toHaveBeenCalledWith(actor.userId, verificationId);
  });

  it("allows creation but rejects revision and publishing with a create-only grant", async () => {
    vi.mocked(onboardTemplate).mockResolvedValue({
      success: true,
      data: {
        sampleId: "s1",
        sampleName: "Water",
        createdSample: false,
        templateId: "new",
        published: false,
        revision: "revision-1",
        saved: true,
        validation: "static",
        worksheetVerification: "not-run",
      },
    });
    const connection = await connect({ ...actor, scope: "catalogue:read templates:create" });
    const args = {
      sampleId: "s1",
      title: "pH",
      template: {
        clientForm: { name: "Client", questions: [] },
        labForm: { name: "Lab", questions: labQuestions },
        calculations: {},
      },
    };
    const create = (extra: Record<string, unknown>) =>
      connection.client.callTool({ name: "onboard_template", arguments: { ...args, ...extra } }) as Promise<ToolResult>;
    try {
      expect((await create({ templateId: "existing" })).isError).toBe(true);
      expect((await create({ publish: true })).isError).toBe(true);
      expect(onboardTemplate).not.toHaveBeenCalled();

      expect(parseOk(await create({ publish: false }))).toMatchObject({ templateId: "new", published: false });
      expect(onboardTemplate).toHaveBeenCalledOnce();
    } finally {
      await connection.close();
    }
  });
});

describe("docs tools", () => {
  it("lists the site guides with absolute links", async () => {
    const docs = JSON.parse(textOf(await call("list_docs", {}))) as {
      id: string;
      url: string;
      audience: string;
    }[];
    expect(docs).toContainEqual(
      expect.objectContaining({
        id: "staff/onboarding",
        audience: "staff",
        url: "https://lab.test/internal/docs/onboarding",
      }),
    );
    expect(docs.map((d) => d.id)).toEqual(
      expect.arrayContaining([
        "staff/overview",
        "client/request",
        "staff/question-types",
        "staff/dish-runs",
      ]),
    );
  });

  it("reads a guide as markdown and refuses an unknown id", async () => {
    const guide = textOf(await call("read_doc", { id: "staff/check-in" }));
    expect(guide).toMatch(/^# /);
    expect(guide).toContain("Page: https://lab.test/internal/docs/check-in");

    const types = textOf(
      await call("read_doc", { id: "staff/question-types" }),
    );
    expect(types).toContain("`repeatable-group`");
    expect(types).toContain("```json");

    const dishRuns = textOf(await call("read_doc", { id: "staff/dish-runs" }));
    expect(dishRuns).toContain('"expression": "before_mass - after_mass"');
    expect(dishRuns).toContain("final_loss");
    expect(dishRuns).toContain("If the workbook averages already-rounded readings");

    const special = textOf(await call("read_doc", { id: "staff/special-ids" }));
    expect(special).toContain("```python\nfinal_Wtr is None or 1.0 <= final_Wtr <= 30.0\n```");
    expect(special).toContain("values['standard'] == 'PN-G-04611:2020-06 pkt. 4.4.3'");

    const missing = await call("read_doc", { id: "nope" });
    expect(missing.isError).toBe(true);
  });

  it("guides staff through current report review and sample intake", async () => {
    const finalize = textOf(await call("read_doc", { id: "staff/finalize" }));
    expect(finalize).toContain("Review report");
    expect(finalize).toContain("Authorized by and Role");
    expect(finalize).toContain("Update report");
    expect(finalize).not.toContain("Preview report");

    const onboarding = textOf(await call("read_doc", { id: "staff/onboarding" }));
    expect(onboarding).toContain("Edit client form");
    expect(onboarding).toContain("before configuring its report form");
  });
});

describe("audited error handling", () => {
  it("returns a generic message and logs when a handler throws", async () => {
    const err = new Error("custapi exploded");
    vi.mocked(listExperimentsForStaff).mockRejectedValue(err);

    const result = await call("list_experiments", {});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      "Something went wrong on the lab server. Try again.",
    );
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "mcp.tool",
        tool: "list_experiments",
        userId: actor.userId,
        clientId: actor.clientId,
        err,
      }),
      "mcp tool failed",
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("adds experiment-manager's own message when it sent one", async () => {
    vi.mocked(getTicket).mockRejectedValue(
      new ExperimentManagerError("x", 404, "ticket not found"),
    );

    const result = await call("get_report_download_url", { contextId: "nope" });
    expect(textOf(result)).toBe(
      "Something went wrong on the lab server. Try again.\nticket not found",
    );
  });
});
