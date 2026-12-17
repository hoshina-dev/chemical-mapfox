import { getRequestOrigin } from "@/lib/http/origin";
import { logHandledError } from "@/lib/log/handled";
import { authenticateMcp } from "@/lib/mcp/authenticate";
import {
  experimentDataFilename,
  readExperimentData,
} from "@/lib/mcp/experiment-data";
import { oauthJson, preflight, withCors } from "@/lib/oauth/http";
import { grantedScopes } from "@/lib/oauth/scopes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ contextId: string }> },
) {
  const actor = await authenticateMcp(request, await getRequestOrigin());
  if (actor instanceof Response) return actor;
  if (!grantedScopes(actor.scope).has("experiments:read")) {
    return oauthJson({ error: "insufficient_scope" }, 403);
  }

  const { contextId } = await params;
  const experimentId =
    new URL(request.url).searchParams.get("experimentId") ?? undefined;
  try {
    const result = await readExperimentData(contextId, experimentId, true);
    if (!result.ok) return oauthJson({ error: result.error }, result.status);

    const response = withCors(
      new Response(JSON.stringify(result.data, null, 2), {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${experimentDataFilename(contextId, experimentId)}"`,
        },
      }),
    );
    response.headers.append(
      "Access-Control-Expose-Headers",
      "Content-Disposition",
    );
    return response;
  } catch (error) {
    logHandledError(error, {
      op: "mcp.experiment_data",
      contextId,
      userId: actor.userId,
    });
    return oauthJson({ error: "Could not export experiment data." }, 502);
  }
}

export function OPTIONS() {
  return preflight();
}
