import { createServer } from "node:http";
import next from "next";
import { parse } from "node:url";
import { handleMcpHttpRequest } from "./src/mcp/http-handler";

const port = Number(process.env.PORT || 3000);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer(async (req, res) => {
    try {
      const parsed = parse(req.url || "/", true);
      if (parsed.pathname === "/mcp") {
        await handleMcpHttpRequest(req, res);
        return;
      }
      await handle(req, res, parsed);
    } catch (err) {
      console.error("server error", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "INTERNAL_ERROR", message: "Internal server error" }));
      }
    }
  });
  server.listen(port, () => {
    console.log("Twiggy Genie listening on http://127.0.0.1:" + port + " (MCP at /mcp)");
  });
});