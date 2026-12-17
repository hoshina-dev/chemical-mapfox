export const CATALOGUE_LEVELS = ["catalogue:read", "templates:create", "templates:manage"] as const;
const [CATALOGUE_READ, CREATE_TEMPLATES, MANAGE_TEMPLATES] = CATALOGUE_LEVELS;
export const OPTIONAL_SCOPES = [
  "experiments:read",
  "experiments:record",
  "experiments:cancel",
  "catalogue:visibility",
] as const;
export const SCOPES = [...CATALOGUE_LEVELS, ...OPTIONAL_SCOPES] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_COPY = {
  "catalogue:read": "catalogueRead",
  "templates:create": "templatesCreate",
  "templates:manage": "templatesManage",
  "experiments:read": "experimentsRead",
  "experiments:record": "experimentsRecord",
  "experiments:cancel": "experimentsCancel",
  "catalogue:visibility": "catalogueVisibility",
} as const satisfies Record<Scope, string>;

const LEGACY_SCOPES = new Map<string, readonly Scope[]>([
  ["staff", SCOPES],
  ["experiments:write", ["experiments:read", "experiments:record", "experiments:cancel"]],
  ["templates:write", ["experiments:read", CREATE_TEMPLATES, MANAGE_TEMPLATES, "catalogue:visibility"]],
]);

function parseScope(raw: string): Scope[] | null {
  const scopes = new Set<Scope>([CATALOGUE_READ]);
  for (const part of raw.split(/\s+/).filter(Boolean)) {
    const scope = SCOPES.find((candidate) => candidate === part);
    if (scope) {
      scopes.add(scope);
      continue;
    }
    const legacy = LEGACY_SCOPES.get(part);
    if (!legacy) return null;
    for (const translated of legacy) scopes.add(translated);
  }
  if (scopes.has(MANAGE_TEMPLATES)) scopes.add(CREATE_TEMPLATES);
  return SCOPES.filter((scope) => scopes.has(scope));
}

// An omitted request offers every choice. An empty stored grant only reads the catalogue.
export function parseRequestedScope(raw: string | undefined): Scope[] | null {
  return raw?.trim() ? parseScope(raw) : [...SCOPES];
}

export function grantedScopes(scope: string): Set<Scope> {
  const granted = new Set(parseScope(scope) ?? [CATALOGUE_READ]);
  if (granted.has(MANAGE_TEMPLATES)) granted.delete(CREATE_TEMPLATES);
  return granted;
}

export function catalogueLevel(scopes: ReadonlySet<Scope>): (typeof CATALOGUE_LEVELS)[number] {
  return scopes.has(MANAGE_TEMPLATES)
    ? MANAGE_TEMPLATES
    : scopes.has(CREATE_TEMPLATES) ? CREATE_TEMPLATES : CATALOGUE_READ;
}

export function formatScope(scopes: readonly Scope[]): string {
  return SCOPES.filter((scope) => scopes.includes(scope)).join(" ");
}

export function consentedScope(
  requested: string,
  catalogue: readonly unknown[],
  optional: readonly unknown[],
): string {
  const available = requested.split(" ");
  const level = CATALOGUE_LEVELS.find(
    (scope) => catalogue.length === 1 && catalogue[0] === scope && available.includes(scope),
  ) ?? CATALOGUE_READ;
  return formatScope([
    CATALOGUE_READ,
    level,
    ...OPTIONAL_SCOPES.filter((scope) => available.includes(scope) && optional.includes(scope)),
  ]);
}
