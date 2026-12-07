import "server-only";

import { NextResponse } from "next/server";

import { logHandledError } from "@/lib/log/handled";
import { withCors } from "@/lib/oauth/http";
import {
  mcpResourceUrl,
  protectedResourceMetadataUrl,
} from "@/lib/oauth/metadata";
import { type McpActor, resolveAccessToken } from "@/lib/oauth/store";

function unauthorized(origin: string, error?: string): Response {
  const challenge = [
    `Bearer resource_metadata="${protectedResourceMetadataUrl(origin)}"`,
    ...(error ? [`error="${error}"`] : []),
  ].join(", ");
  return withCors(
    NextResponse.json(
      { error: error ?? "unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": challenge } },
    ),
  );
}

export async function authenticateMcp(
  request: Request,
  origin: string,
): Promise<McpActor | Response> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return unauthorized(origin);

  let actor: McpActor | null;
  try {
    actor = await resolveAccessToken(token);
  } catch (error) {
    logHandledError(error, { op: "mcp.auth", service: "redis" });
    return withCors(
      NextResponse.json({ error: "unavailable" }, { status: 503 }),
    );
  }
  if (
    !actor ||
    (actor.resource !== null && actor.resource !== mcpResourceUrl(origin))
  ) {
    return unauthorized(origin, "invalid_token");
  }
  if (actor.role !== "admin") {
    return withCors(
      NextResponse.json(
        {
          error: "forbidden",
          error_description: "Only lab staff can use this server.",
        },
        { status: 403 },
      ),
    );
  }
  return actor;
}
