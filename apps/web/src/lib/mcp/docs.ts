import "server-only";

import { GALLERY } from "@repo/forms";
import { type AbstractIntlMessages, createTranslator } from "next-intl";

import en from "@/../messages/en.json";
import { CLIENT_DOC_GUIDES, type DocsNavItem, STAFF_DOC_GUIDES } from "@/lib/docs/nav";
import { staffComponentsPath, staffDocsPath } from "@/lib/docs/routes";
import { ACCREDITED_EXAMPLES } from "@/lib/experiment/specialQuestions";
import {
  CATALOGUE_LEVELS,
  catalogueLevel,
  OPTIONAL_SCOPES,
  type Scope,
  SCOPE_COPY,
} from "@/lib/oauth/scopes";

/**
 * The site's own how-to guides (the copy /internal/docs and /experiment/docs
 * render), served to MCP clients so the assistant answers from them.
 * English only: the assistant replies in the user's language anyway.
 */

type Section = { heading: string; body: string; steps?: string[] };
type Guide = { title: string; subtitle: string; sections: Record<string, Section> };

export interface DocSummary {
  id: string;
  audience: "staff" | "client";
  title: string;
  summary: string;
  path: string;
}

// Untyped messages: keys are built from the nav table at runtime.
const t = createTranslator({ locale: "en", messages: en as unknown as AbstractIntlMessages, namespace: "docs" });
const raw = en.docs as unknown as Record<"staff" | "client", Record<string, Guide>>;

const QUESTION_TYPES_ID = "staff/question-types";
const DISH_RUNS_ID = "staff/dish-runs";

const dishRunExample = {
  clientForm: { name: "Client intake", questions: [] },
  labForm: {
    name: "Mass loss",
    questions: [{
      id: "dishes",
      type: "repeatable-group",
      label: "Dishes",
      config: {
        count: 4,
        itemLabel: "Dish",
        questions: [
          { id: "dish_id", type: "string", label: "Dish identifier", required: true },
          { id: "before_mass", type: "number", label: "Mass before (g)", required: true },
          { id: "after_mass", type: "number", label: "Mass after (g)", required: true },
        ],
      },
    }],
    dishRun: {
      group: "dishes",
      maxDishes: 4,
      calculations: [{ name: "loss", expression: "before_mass - after_mass" }],
      rules: [{ target: "loss", label: "Mass loss tolerance", limit: { kind: "absolute", value: 0.05 }, decimals: 2 }],
      finals: ["loss"],
    },
  },
  calculations: {},
};

function guideDocs(audience: "staff" | "client", nav: readonly DocsNavItem[]) {
  return nav.flatMap((item) => {
    const guide = raw[audience][item.key];
    if (!guide?.sections) return [];
    const slug = item.href.split("/docs")[1]?.replace(/^\//, "") || "overview";
    return [{ id: `${audience}/${slug}`, audience, key: item.key, path: item.href }];
  });
}

const GUIDES = [...guideDocs("staff", STAFF_DOC_GUIDES), ...guideDocs("client", CLIENT_DOC_GUIDES)];

export function listDocs(): DocSummary[] {
  return [
    ...GUIDES.map(({ id, audience, key, path }) => ({
      id,
      audience,
      title: t(`${audience}.${key}.title`),
      summary: t(`${audience}.${key}.subtitle`),
      path,
    })),
    {
      id: QUESTION_TYPES_ID,
      audience: "staff" as const,
      title: t("components.title"),
      summary: "Every question type a form can use, with an example question JSON for each.",
      path: staffComponentsPath(),
    },
    {
      id: DISH_RUNS_ID,
      audience: "staff",
      title: t("mcpDishRuns.title"),
      summary: t("mcpDishRuns.summary"),
      path: staffDocsPath("templates"),
    },
  ];
}

/** Formulas the site shows after a section's paragraphs, in order; the messages hold only prose. */
const SECTION_EXAMPLES: Record<string, readonly string[]> = {
  "staff.specialIds.sections.accredited": ACCREDITED_EXAMPLES,
};

function withExamples(body: string, examples: readonly string[] = []): string {
  return body
    .split(/\n\n+/)
    .map((paragraph, i) => (examples[i] ? `${paragraph}\n\n\`\`\`python\n${examples[i]}\n\`\`\`` : paragraph))
    .join("\n\n");
}

function renderGuide(audience: "staff" | "client", key: string): string {
  const ns = `${audience}.${key}`;
  const lines = [`# ${t(`${ns}.title`)}`, "", t(`${ns}.subtitle`)];
  for (const [section, { steps }] of Object.entries(raw[audience][key]!.sections)) {
    const body = withExamples(t(`${ns}.sections.${section}.body`), SECTION_EXAMPLES[`${ns}.sections.${section}`]);
    lines.push("", `## ${t(`${ns}.sections.${section}.heading`)}`, "", body);
    if (steps) lines.push("", ...steps.map((step, i) => `${i + 1}. ${step}`));
  }
  return lines.join("\n");
}

function renderQuestionTypes(): string {
  const lines = [
    `# ${t("components.title")}`,
    "",
    `## ${t("components.templateHeading")}`,
    "",
    t("components.templateBody"),
    "",
    `## ${t("components.repeatableHeading")}`,
    "",
    t("components.repeatableBody"),
  ];
  for (const entry of GALLERY) {
    lines.push(
      "",
      `## \`${entry.type}\` — ${entry.label}`,
      "",
      entry.description,
      "",
      "```json",
      JSON.stringify(entry.example, null, 2),
      "```",
    );
  }
  return lines.join("\n");
}

/** Markdown for one doc, or null for an unknown id. */
export function readDoc(id: string, origin: string, connection?: string): string | null {
  const summary = listDocs().find((doc) => doc.id === id);
  if (!summary) return null;
  if (id === DISH_RUNS_ID) {
    const guide = en.docs.mcpDishRuns;
    return [
      `# ${guide.title}`,
      guide.summary,
      ...guide.steps.map((step, index) => `${index + 1}. ${step}`),
      guide.example,
      "```json\n" + JSON.stringify(dishRunExample, null, 2) + "\n```",
      guide.readBack,
      `Page: ${origin}${summary.path}`,
    ].join("\n\n");
  }
  const body =
    id === QUESTION_TYPES_ID
      ? renderQuestionTypes()
      : renderGuide(summary.audience, GUIDES.find((g) => g.id === id)!.key);
  const access = id === "staff/ai-assistants" && connection ? `\n\n${connection}` : "";
  return `${body}${access}\n\nPage: ${origin}${summary.path}`;
}


export function describeConnection(grantId: string, scopes: ReadonlySet<Scope>): string {
  const label = (scope: Scope) => en.auth.oauth.permissions[SCOPE_COPY[scope]].label;
  const level = catalogueLevel(scopes);
  const available = [level, ...OPTIONAL_SCOPES.filter((scope) => scopes.has(scope))];
  const unavailable = [
    ...CATALOGUE_LEVELS.slice(CATALOGUE_LEVELS.indexOf(level) + 1),
    ...OPTIONAL_SCOPES.filter((scope) => !scopes.has(scope)),
  ];
  return [
    `Connection ID ${grantId}`,
    "",
    "Current permissions",
    ...available.map((scope) => `- ${label(scope)}`),
    ...(unavailable.length ? ["", "Unavailable permissions", ...unavailable.map((scope) => `- ${label(scope)}`)] : []),
    "",
    "To change permissions, find this connection in Settings → Connected apps, disconnect it and connect again.",
  ].join("\n");
}
