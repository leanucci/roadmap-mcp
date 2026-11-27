import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./types.js";
import { createServer } from "./server.js";

/** Checks the bearer token before any MCP request reaches the handler. */
function authorized(request: Request, env: Env): boolean {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  return token.length > 0 && token === env.MCP_TOKEN;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (!authorized(request, env)) {
      return new Response("Unauthorized", { status: 401 });
    }
    // `McpServerFactory` carries no Worker `env`, so the handler is built fresh per request,
    // closing over this request's `env` instead.
    const handler = createMcpHandler(() => createServer(env));
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
