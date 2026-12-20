import { DocsGuide } from "@/components/docs/DocsGuide";
import { getRequestOrigin } from "@/lib/http/origin";
import { mcpResourceUrl } from "@/lib/oauth/metadata";

import { ConnectorUrlField } from "./ConnectorUrlField";

const SECTIONS = [
  "connect",
  "consent",
  "unknownApp",
  "ask",
  "disconnect",
] as const;

export default async function StaffDocsAiAssistantsPage() {
  const url = mcpResourceUrl(await getRequestOrigin());

  return (
    <DocsGuide
      namespace="docs.staff.aiAssistants"
      sections={SECTIONS}
      beforeSteps={{ connect: <ConnectorUrlField url={url} /> }}
    />
  );
}
