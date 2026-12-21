import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { parseBearerToken } from "@/lib/auth";
import { authenticateToken } from "@/lib/core/users";
import { createTwiggyMcpServer } from "@/mcp/server";

function sendJsonRpcError(res: ServerResponse, status: number, code: number, message: string): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }));
}

export async function handleMcpHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const token = parseBearerToken(req.headers.authorization);
  if (!token) {
    sendJsonRpcError(res, 401, -32001, "Unauthorized");
    return;
  }

  let user;
  try {
    user = await authenticateToken(token);
  } catch {
    sendJsonRpcError(res, 401, -32001, "Unauthorized");
    return;
  }

  let server: ReturnType<typeof createTwiggyMcpServer> | undefined;
  let transport: StreamableHTTPServerTransport | undefined;
  try {
    server = createTwiggyMcpServer(user);
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch {
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, "Internal server error");
    }
  } finally {
    if (transport) {
      await transport.close().catch(() => undefined);
    }
    if (server) {
      await server.close().catch(() => undefined);
    }
  }
}
