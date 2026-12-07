import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";

import { getRequestOrigin } from "@/lib/http/origin";
import { authenticateMcp } from "@/lib/mcp/authenticate";
import { createStaffMcpServer } from "@/lib/mcp/server";
import { preflight, withCors } from "@/lib/oauth/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stateless Streamable HTTP: a fresh server per request, JSON responses, no
 * MCP session. All state lives in the backends and Redis, as for the pages.
 */
export async function POST(request: Request) {
  const origin = await getRequestOrigin();
  const actor = await authenticateMcp(request, origin);
  if (actor instanceof Response) return actor;

  const server = createStaffMcpServer(actor, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, {
      authInfo: {
        token: "",
        clientId: actor.clientId,
        scopes: actor.scope.split(" "),
        extra: { userId: actor.userId },
      },
    });
    return withCors(response);
  } finally {
    await server.close();
  }
}

/**
 * Standalone SSE channel. Cursor opens this after initialize because the SDK
 * advertises tools.listChanged, and it treats the spec-allowed 405 as a failed
 * handshake. Tool calls stay on POST; this stream carries no notifications
 * across those requests, since each POST builds its own server.
 *
 * Do not close the server here. close() ends the stream at once and the
 * client reconnects in a loop. Close when the client aborts, or immediately
 * when the transport refused the request (no SSE body to hold open).
 */
export async function GET(request: Request) {
  const origin = await getRequestOrigin();
  const actor = await authenticateMcp(request, origin);
  if (actor instanceof Response) return actor;

  const server = createStaffMcpServer(actor, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(request, {
    authInfo: {
      token: "",
      clientId: actor.clientId,
      scopes: actor.scope.split(" "),
      extra: { userId: actor.userId },
    },
  });
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    await server.close();
    return withCors(response);
  }
  request.signal.addEventListener(
    "abort",
    () => {
      void server.close();
    },
    { once: true },
  );
  return withCors(response);
}

// Stateless mode never issues an Mcp-Session-Id, so there is no session to end.
export async function DELETE(request: Request) {
  const origin = await getRequestOrigin();
  const actor = await authenticateMcp(request, origin);
  if (actor instanceof Response) return actor;
  return withCors(
    new NextResponse(null, { status: 405, headers: { Allow: "GET, POST, OPTIONS" } }),
  );
}

export function OPTIONS() {
  return preflight();
}
