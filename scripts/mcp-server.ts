import { createServer } from "node:http";
import { handleMcpHttpRequest } from "../src/mcp/http-handler";

const port = Number(process.env.MCP_PORT || 4000);

function sendJson(res: import("node:http").ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

const server = createServer((req, res) => {
  let pathname: string;
  try {
    pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  } catch {
    sendJson(res, 404, { error: "Not Found" });
    return;
  }

  if (req.method === "GET" && pathname === "/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === "/mcp") {
    void handleMcpHttpRequest(req, res).catch(() => {
      sendJson(res, 500, {
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    });
    return;
  }

  sendJson(res, 404, { error: "Not Found" });
});

server.listen(port, () => {
  console.log("Twiggy Genie MCP server listening on http://localhost:" + port + "/mcp");
});
