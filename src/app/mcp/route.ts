import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { authenticateToken } from "@/server/domain/auth";
import { extractBearerToken } from "@/server/http/auth-guard";
import { createTwiggyMcpServer } from "@/server/mcp/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
  };
}

function unauthorizedResponse() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message:
          "Unauthorized. Provide a valid Bearer token from POST /api/eval/token or your Twiggy account.",
      },
      id: null,
    },
    {
      status: 401,
      headers: {
        ...corsHeaders(),
        "WWW-Authenticate": 'Bearer realm="twiggy-genie-mcp"',
      },
    }
  );
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    return unauthorizedResponse();
  }

  const db = getDb();
  const user = await authenticateToken(db, bearer);
  if (!user) {
    return unauthorizedResponse();
  }

  // Stateless Streamable HTTP transport: safe across serverless cold starts & multiple instances
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  const server = createTwiggyMcpServer(db, user);

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(req);
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(corsHeaders())) {
      headers.set(k, v);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err) {
    console.error("[MCP Route Error]", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error." },
        id: null,
      },
      { status: 500, headers: corsHeaders() }
    );
  }
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Stateless MCP server operates over POST /mcp with Streamable HTTP.",
      },
      id: null,
    },
    { status: 405, headers: { ...corsHeaders(), Allow: "POST, OPTIONS" } }
  );
}

export async function DELETE() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}
