import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  AnswerValue,
  ExperimentTemplate,
} from "@repo/forms";
import { z } from "zod";

import type { ActionResult } from "@/app/actions/onboarding";
import { statusMeta } from "@/lib/experiment/tickets";
import { worksheetCasesSchema } from "@/lib/forms/worksheetVerification";
import { listExperimentsForStaff } from "@/lib/internal/experiments";
import { experimentReportDownloadPath } from "@/lib/internal/routes";
import { logger } from "@/lib/log/logger";
import { grantedScopes } from "@/lib/oauth/scopes";
import type { McpActor } from "@/lib/oauth/store";
import {
  createSampleType,
  getSampleType,
  getTemplate,
  getTemplateRevision,
  getTicket,
  listSampleTypes,
  listTemplates,
  experimentManagerMessage,
} from "@/lib/experiment-manager/client";
import { templateToLoaded } from "@/lib/experiment-manager/mappers";
import { DEFAULT_REPORT_PDF } from "@/lib/report/reportTable";
import { FORMULA_GUIDE } from "@/lib/staff/formulas";
import { recordLabValues } from "@/lib/staff/labValues";
import { checkIn, close, start } from "@/lib/staff/lifecycle";
import { onboardTemplate, refreshOnboarding, renameTemplateQuestion, setCatalogueVisibility } from "@/lib/staff/onboarding";
import { prepareWorksheetVerification, readWorksheetVerification } from "@/lib/staff/worksheetVerification";

import { describeConnection, listDocs, readDoc } from "./docs";
import { experimentDataFilename, readExperimentData } from "./experiment-data";

const STATUSES = ["REQUESTED", "RECEIVED", "IN_PROGRESS", "COMPLETED", "CLOSED", "CANCELLED"] as const;

// Tool text is read by the model, which answers the user in their language.
const INSTRUCTIONS = `Lab workspace for ChemFox staff. A ticket is one sample with one
experiment per requested method. Tickets move through REQUESTED (waiting for the
sample) → RECEIVED (sample checked in) → IN_PROGRESS (methods started) →
COMPLETED (every method finished) → CLOSED, or CANCELLED. Each experiment is
PENDING → IN_PROGRESS → FINISHED.
With View experiment records, use list_experiments and follow nextOffset until
null, including after an empty search page. Use get_experiment for a ticket and
one method's frozen form, values and results, or export_experiment_data for JSON.
Every write acts as the signed-in staff member. When cancel_ticket is available,
confirm with the user before calling it and provide their reason.

Staff run experiment calculations when finishing a method in the browser.
Once all methods are finished, staff open Review report, confirm the header and
PDF preview, enter Authorized by and Role, and publish to close the ticket.
Use Update report in the browser to revise a published report. The numbers in
get_experiment and export_experiment_data are the ticket defaults, not overrides
staff may enter in the report header.

record_lab_values takes labForm question ids as keys. Match each value's JSON type
to its question: numbers as numbers (not strings), select/radio as the option
value (not its label), multi-select/checkbox-group/tags as string arrays, date
YYYY-MM-DD, time HH:mm, datetime YYYY-MM-DDTHH:mm, boolean true/false. A
repeatable group's child id takes an array with one entry per repetition.
Required fields are only enforced when the experiment is finished.

Onboarding a method from a spreadsheet: inspect the file with your own tools.
Read staff/onboarding and list_samples, then list_templates for the intended
specimen. Prefer the exact local catalogue name and its sampleId over an English
translation or a generic near match. Clarify if multiple specimens still fit.
Question ids are unique snake_case across both forms. Some ids are special: the
report reads them. Read staff/special-ids before adding a standard to a method (its
clientForm question \`standard\`, a select-string) or its accredited range (the
calculation \`accredited\`, true/false; false prints NA after the method's name). For paired readings with
a repeatability limit and a reported average, read staff/dish-runs. Author
labForm.dishRun, and let onboard_template generate the accepted pair and report
formulas. Read the saved method back using get_template. A successful save has
passed static formula checks. Use prepare_worksheet_verification with the
examples' inputs and expected readings, decision and finals. Give the staff
member the returned link to run the check in their browser, then use
get_worksheet_verification to read back the result. Only a verified status for
the current revision means the worksheet cases matched in ChemFox.
To rename a field, use rename_template_question with the question id and revision
from get_template. For a full revision, resend the method with its templateId.
Experiments already requested keep their own copy. publish stays false unless
the user asks to show it on the catalogue; set_catalogue_visibility shows or
hides it later. Experiment-manager refuses to show a method until the sample's
report has a row for it in its results table, set up on the site's report page.
list_templates shows inReport with visibility or experiment access. With View
experiment records, list_samples also shows the blank report PDF configured for
each sample (default.pdf unless changed on the report page).

Onboarding saves a reusable method template. Clients submit experiment requests
through the catalogue in the browser.
The sample's client form is separate from each method's clientForm. Use
list_samples with sampleId to read the current sample form. In the browser,
Onboarding → sample → Edit client form edits questions asked once per request.
The fixed client details are added automatically and belong in that form,
not in the method template. get_experiment and export_experiment_data return
the sample form and answers as recorded at request time.

How-to guides for this site are available through list_docs and read_doc.
Read the relevant one before explaining a page or workflow to the user, and
link them to it. The question-type reference (staff/question-types) has an
example JSON for every form question type.

${FORMULA_GUIDE}`;

const contextIdShape = {
  contextId: z.string().min(1).describe("Ticket id (from list_experiments)."),
};
const experimentIdShape = {
  experimentId: z.string().min(1).describe("Experiment id (from get_experiment's experiments)."),
};
const sampleIdShape = {
  sampleId: z.string().min(1).describe("Sample id from list_samples."),
};
const templateIdShape = {
  templateId: z.string().min(1).describe("Template id from list_templates."),
};

function ok(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function fromAction<T>(result: ActionResult<T>, describe: (data: T) => unknown): CallToolResult {
  return result.success ? ok(describe(result.data)) : fail(result.error);
}

export function createStaffMcpServer(actor: McpActor, origin = ""): McpServer {
  // Tools outside the grant are not registered, so the assistant never sees them.
  const scopes = grantedScopes(actor.scope);
  const canManageTemplates = scopes.has("templates:manage");
  const canReadExperiments = scopes.has("experiments:read");
  const canChangeVisibility = scopes.has("catalogue:visibility");
  const connection = describeConnection(actor.grantId, scopes);
  const server = new McpServer(
    { name: "chemfox-lab", version: "1.0.0" },
    { instructions: `${connection}\n\n${INSTRUCTIONS}` },
  );

  // Every call is audited with the human it acts for and the app that made it.
  const audited =
    <A extends Record<string, unknown>>(tool: string, run: (args: A) => Promise<CallToolResult>) =>
    async (args: A): Promise<CallToolResult> => {
      let result: CallToolResult;
      try {
        result = await run(args);
      } catch (err) {
        logger.error({ op: "mcp.tool", tool, userId: actor.userId, clientId: actor.clientId, err }, "mcp tool failed");
        return fail(experimentManagerMessage(err, "Something went wrong on the lab server. Try again."));
      }
      logger.info(
        {
          op: "mcp.tool",
          tool,
          userId: actor.userId,
          clientId: actor.clientId,
          clientName: actor.clientName,
          contextId: typeof args.contextId === "string" ? args.contextId : undefined,
          ok: !result.isError,
        },
        "mcp tool call",
      );
      return result;
    };

  if (canReadExperiments) {
    server.registerTool(
      "list_experiments",
      {
        title: "List experiments",
        description:
          "List lab tickets, most recently updated first. Filter by status and/or a text query matched against the title, requester and ticket id. Use nextOffset for the next page, even when a search returns an empty page.",
        inputSchema: {
          status: z.enum(STATUSES).optional(),
          query: z
            .string()
            .optional()
            .describe(
              "Case-insensitive substring of the ticket title, requester name/email or ticket id. Intake answers aren't searched.",
            ),
          limit: z.number().int().min(1).max(100).optional().describe("Default 25."),
          offset: z.number().int().nonnegative().optional().describe("Pass nextOffset from the previous page with the same filters."),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      audited("list_experiments", async ({ status, query, limit = 25, offset = 0 }) => {
        const scanSize = 500;
        const { tickets, enrichmentDegraded } = await listExperimentsForStaff({
          status: status ? [status] : undefined, limit: scanSize, offset,
        });
        const needle = query?.trim().toLowerCase();
        const rows = tickets
          .map((ticket, index) => ({ ticket, index }))
          .filter(({ ticket }) =>
            !needle || [ticket.contextId, ticket.experimentTitle, ticket.requester?.name, ticket.requester?.email]
              .some((value) => value?.toLowerCase().includes(needle)),
          );
        const extra = rows[limit];
        const mayHaveMore = tickets.length === scanSize;
        const total = !mayHaveMore && (offset === 0 || (!needle && tickets.length > 0))
          ? offset + rows.length
          : null;
        return ok({
          total,
          nextOffset: extra ? offset + extra.index : mayHaveMore ? offset + tickets.length : null,
          requesterInfoMissing: enrichmentDegraded || undefined,
          experiments: rows.slice(0, limit).map(({ticket: t}) => ({
            contextId: t.contextId,
            title: t.experimentTitle,
            status: t.status,
            statusLabel: statusMeta(t.status).label,
            requester: t.requester ? { name: t.requester.name, email: t.requester.email } : null,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
          })),
        });
      }),
    );

    server.registerTool(
      "get_experiment",
      {
        title: "Get experiment",
        description:
          "One ticket: stage, requester, sample intake as submitted, default report and order numbers, and its methods. Includes the selected method's intake, lab form, current values, and calculations; defaults to the first unfinished method.",
        inputSchema: { ...contextIdShape, experimentId: experimentIdShape.experimentId.optional() },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      audited("get_experiment", async ({ contextId, experimentId }) => {
        const result = await readExperimentData(contextId, experimentId);
        return result.ok ? ok(result.data) : fail(result.error);
      }),
    );

    server.registerTool(
      "export_experiment_data",
      {
        title: "Export experiment data",
        description:
          "Download a JSON file with the ticket, sample intake as submitted, default report and order numbers, method forms, live or saved lab values, and stored calculations. Omit experimentId to include every method. Embeds the file and returns its bearer-authenticated download URL.",
        inputSchema: { ...contextIdShape, experimentId: experimentIdShape.experimentId.optional() },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      audited("export_experiment_data", async ({ contextId, experimentId }) => {
        const result = await readExperimentData(contextId, experimentId, true);
        if (!result.ok) return fail(result.error);

        const url = new URL(`/api/mcp/experiments/${encodeURIComponent(contextId)}/data`, origin);
        if (experimentId) url.searchParams.set("experimentId", experimentId);
        const uri = url.toString();
        const filename = experimentDataFilename(contextId, experimentId);
        return {
          content: [
            { type: "text", text: JSON.stringify({ filename, mimeType: "application/json", url: uri }) },
            { type: "resource", resource: { uri, mimeType: "application/json", text: JSON.stringify(result.data, null, 2) } },
          ],
        };
      }),
    );
  }

  const statusAfter = async (contextId: string) => ({
    contextId,
    status: (await getTicket(actor.userId, contextId)).status,
  });

  if (scopes.has("experiments:record")) {
    server.registerTool(
      "record_lab_values",
      {
        title: "Record lab values",
        description:
          "Save lab-form answers of one IN_PROGRESS experiment (keys are lab form question ids from get_experiment; for a repeatable group, the child id with an array value per repetition). null clears a field. Shown live to colleagues with the form open. All-or-nothing: if any value is invalid or a colleague is editing that field, nothing is saved.",
        inputSchema: {
          ...contextIdShape,
          ...experimentIdShape,
          values: z
            .record(z.string(), AnswerValue)
            .describe("Lab form question id → value; see the server instructions for formats."),
        },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      },
      audited("record_lab_values", async ({ contextId, experimentId, values }) => {
        if (Object.keys(values).length === 0) return fail("No values given.");
        const editor = { userId: actor.userId, connectionId: `mcp:${actor.grantId}` };
        return fromAction(await recordLabValues(editor, contextId, experimentId, values), (data) => ({
          ...data,
          note: "Saved. A staff member finishes the experiment in the browser.",
        }));
      }),
    );

    server.registerTool(
      "check_in_sample",
      {
        title: "Check in sample",
        description: "Mark the physical sample as received (REQUESTED → RECEIVED).",
        inputSchema: contextIdShape,
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      audited("check_in_sample", async ({ contextId }) => {
        const res = await checkIn(actor.userId, contextId);
        return res.success ? ok(await statusAfter(contextId)) : fail(res.error);
      }),
    );

    server.registerTool(
      "start_experiment",
      {
        title: "Start experiment",
        description: "Open one method's lab form for measurements (PENDING → IN_PROGRESS). The sample must be checked in.",
        inputSchema: { ...contextIdShape, ...experimentIdShape },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      audited("start_experiment", async ({ contextId, experimentId }) => {
        const res = await start(actor.userId, contextId, experimentId);
        return res.success ? ok(await statusAfter(contextId)) : fail(res.error);
      }),
    );
  }

  if (scopes.has("experiments:cancel")) {
    server.registerTool(
      "cancel_ticket",
      {
        title: "Cancel ticket",
        description: "Permanently cancel an open ticket with a reason. Confirm with the user first.",
        inputSchema: { ...contextIdShape, reason: z.string().trim().min(1) },
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      },
      audited("cancel_ticket", async ({ contextId, reason }) => {
        const res = await close(actor.userId, contextId, reason);
        return res.success ? ok(await statusAfter(contextId)) : fail(res.error);
      }),
    );
  }

  if (canReadExperiments) {
    server.registerTool(
      "get_report_download_url",
      {
        title: "Get report download link",
        description:
          "Link to the ticket's PDF report, once a staff member published it. It opens on the site, signed in as staff.",
        inputSchema: contextIdShape,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      audited("get_report_download_url", async ({ contextId }) => {
        const ticket = await getTicket(actor.userId, contextId);
        if (!ticket.reportPublishedAt) {
          return fail("The report is not published yet. Once the methods are finished, a staff member opens Review report in the browser and publishes it there.");
        }
        return ok({ contextId, url: `${origin}${experimentReportDownloadPath(contextId)}` });
      }),
    );
  }

  server.registerTool(
    "list_samples",
    {
      title: "List samples",
      description: "Sample types in catalogue order. Pass sampleId to get one sample with its blank sample-wide questionnaire.",
      inputSchema: { sampleId: sampleIdShape.sampleId.optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    audited("list_samples", async ({ sampleId }) =>
      ok(
        (sampleId ? [await getSampleType(actor.userId, sampleId)] : await listSampleTypes(actor.userId)).map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          visible: s.isVisibleOnWeb,
          ...(canReadExperiments ? { reportPdf: s.reportForm?.pdf ?? DEFAULT_REPORT_PDF } : {}),
          ...(sampleId ? { clientForm: s.clientForm ?? null } : {}),
        })),
      ),
    ),
  );

  const canReadReportSetup = canReadExperiments || canChangeVisibility;
  server.registerTool(
    "list_templates",
    {
      title: "List templates",
      description: "Methods already onboarded for one sample." +
        (canReadReportSetup ? " inReport indicates a method has a report row and can be shown on the catalogue." : "") +
        (canManageTemplates ? " Pass templateId to onboard_template to revise one." : ""),
      inputSchema: sampleIdShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    audited("list_templates", async ({ sampleId }) => {
      const [templates, sample] = await Promise.all([
        listTemplates(actor.userId, sampleId),
        canReadReportSetup ? getSampleType(actor.userId, sampleId) : null,
      ]);
      const reported = new Set(
        sample?.reportForm?.sections.filter((s) => s.rows.length > 0).map((s) => s.template),
      );
      return ok(
        templates.map((t) => ({
          templateId: t.id,
          title: t.name,
          description: t.description,
          visible: t.isVisibleOnWeb,
          ...(canReadReportSetup ? { inReport: reported.has(t.id) } : {}),
        })),
      );
    }),
  );

  server.registerTool(
    "get_template",
    {
      title: "Get template",
      description: "One method: its method-specific client form, lab form, and formulas. Use list_samples with sampleId for the separate sample-wide client form.",
      inputSchema: templateIdShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    audited("get_template", async ({ templateId }) => {
      const raw = await getTemplate(actor.userId, templateId);
      const { template, meta } = templateToLoaded(raw);
      return ok({
        templateId: raw.id,
        sampleId: raw.sampleTypeId,
        revision: getTemplateRevision(raw),
        title: meta.title,
        description: meta.description ?? null,
        visible: raw.isVisibleOnWeb,
        template: {
          clientForm: template.clientForm,
          labForm: template.labForm,
          calculations: Object.fromEntries(
            Object.entries(template.calculations).map(([name, { formula }]) => [name, { formula }]),
          ),
        },
      });
    }),
  );

  if (canManageTemplates || scopes.has("templates:create")) {
    server.registerTool(
      "create_sample",
      {
        title: "Create sample",
        description:
          "Register a sample type (hidden from the catalogue until shown). Prefer onboard_template, which creates the sample when the name is new.",
        inputSchema: {
          name: z.string().min(1),
          description: z.string().optional(),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      audited("create_sample", async ({ name, description }) => {
        const trimmed = name.trim();
        if (!trimmed) return fail("Sample name is required.");
        const sample = await createSampleType(actor.userId, {
          name: trimmed,
          description: description?.trim() || null,
        });
        refreshOnboarding(sample.id);
        return ok({ id: sample.id, name: sample.name });
      }),
    );

    server.registerTool(
      "onboard_template",
      {
        title: "Onboard a method",
        description: (canManageTemplates ? "Create or revise a method." : "Create a new hidden method.") +
          " For repeated dish readings and a reportable average, read staff/dish-runs first. The server compiles labForm.dishRun into per-dish Python, accepted_pair and final_<target> results, then checks formulas without running them. Read the saved template back with get_template.",
        inputSchema: z.strictObject({
          sampleId: z.string().optional(),
          sampleName: z
            .string()
            .optional()
            .describe("Matched case-insensitively. Created when no sample has this name."),
          sampleDescription: z.string().optional(),
          title: z.string().min(1),
          description: z.string().optional(),
          template: ExperimentTemplate,
          ...(canManageTemplates && {
            templateId: z.string().optional().describe("Set to revise this method. Omit to create one."),
          }),
          publish: canManageTemplates && canChangeVisibility
            ? z.boolean().optional().describe("Default false. Shows the sample and method on the public catalogue. A method needs a report row before it can be shown.")
            : z.literal(false).optional(),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      audited("onboard_template", async ({ templateId, ...args }) =>
        fromAction(await onboardTemplate(actor.userId, {
          ...args,
          ...(typeof templateId === "string" && { templateId }),
        }), (data) => data),
      ),
    );

    server.registerTool(
      "prepare_worksheet_verification",
      {
        title: "Prepare worksheet verification",
        description: "Prepare example inputs and expected readings, acceptance decisions and final results for a saved dish method. Share the returned link with the signed-in staff member to run the examples in ChemFox's isolated browser engine. Then use get_worksheet_verification with the returned ID.",
        inputSchema: { ...templateIdShape, cases: worksheetCasesSchema },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      audited("prepare_worksheet_verification", async ({ templateId, cases }) =>
        fromAction(await prepareWorksheetVerification(actor.userId, templateId, cases), ({ path, ...data }) => ({
          ...data,
          url: `${origin}${path}`,
        })),
      ),
    );

    server.registerTool(
      "get_worksheet_verification",
      {
        title: "Get worksheet verification",
        description: "Read the browser verification status and expected versus actual readings, decisions and final results for the examples. Results refer to the exact saved template revision tested.",
        inputSchema: { verificationId: z.uuid() },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      audited("get_worksheet_verification", async ({ verificationId }) =>
        fromAction(await readWorksheetVerification(actor.userId, verificationId), (data) => data),
      ),
    );
  }

  if (canManageTemplates) {
    server.registerTool(
      "rename_template_question",
      {
        title: "Rename a template question",
        description: "Change only the label of one client or lab question, including a repeatable group's question. Use the template ID and revision returned by get_template. If the method changed, read it again before retrying.",
        inputSchema: {
          ...templateIdShape,
          questionId: z.string().min(1),
          revision: z.string().min(1),
          label: z.string().trim().min(1),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      audited("rename_template_question", async (args) =>
        fromAction(await renameTemplateQuestion(actor.userId, args), (data) => data),
      ),
    );
  }

  if (canChangeVisibility) {
    server.registerTool(
      "set_catalogue_visibility",
      {
        title: "Show or hide on the catalogue",
        description:
          "Show or hide a sample, or one method under it (pass templateId), on the public catalogue. A method only shows when its sample is visible too, and can only be shown once list_templates reports it inReport.",
        inputSchema: {
          ...sampleIdShape,
          templateId: z.string().optional().describe("Method id from list_templates. Omit to toggle the whole sample."),
          visible: z.boolean(),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      audited("set_catalogue_visibility", async ({ sampleId, templateId, visible }) =>
        fromAction(await setCatalogueVisibility(actor.userId, sampleId, templateId, visible), () => ({
          sampleId,
          templateId,
          visible,
        })),
      ),
    );
  }

  server.registerTool(
    "list_docs",
    {
      title: "List help docs",
      description:
        "The site's own how-to guides for staff and clients, plus the question-type reference. Read the relevant one with read_doc before explaining how the site works or authoring a form.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    audited("list_docs", async () =>
      ok(listDocs().map(({ path, ...doc }) => ({ ...doc, url: `${origin}${path}` }))),
    ),
  );

  server.registerTool(
    "read_doc",
    {
      title: "Read a help doc",
      description: "One guide from list_docs as Markdown, ending with a link to the page on the site.",
      inputSchema: { id: z.string().min(1).describe("Doc id from list_docs, e.g. staff/onboarding.") },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    audited("read_doc", async ({ id }) => {
      const doc = readDoc(id, origin, connection);
      return doc ? { content: [{ type: "text", text: doc }] } : fail(`No doc ${id}. Use list_docs.`);
    }),
  );

  return server;
}
