# Journal

A short entry for each merged pull request: the requirement and the key decisions.
The merge workflow adds each entry before it merges the pull request.

## 2026-11-27 — Initial MCP server: read tools over roadmap state

**Requirement:** A remote MCP server, on Cloudflare Workers, that gives a planning agent
typed tools over the GitHub issues the roadmap manages: list the managed repos, check
whether a project repo exists, list a repo's issues, and read one issue in full.

**Decisions:**
- No spec file. The owner asked for this project directly, since the `/spec` → build-agent
  rule is being replaced by this same system.
- Stateless: `createMcpHandler` from `agents/mcp/server`, no Durable Objects. Each request
  builds its own `McpServer` instance, closing over that request's `env` — the factory type
  this version of `@modelcontextprotocol/server` exposes carries no Worker bindings, so the
  handler itself is built fresh per request instead of once at module scope.
- Auth is a single bearer token (`MCP_TOKEN`, a Worker secret), checked before any MCP
  request reaches the handler. No OAuth: this is a single-user tool.
- The managed repo list is read live from `leanucci/portfolio`'s `PROJECTS.md`, parsed for
  each `## <name>` section's `**Repo:**` and `**Cycle:**` lines. No separate manifest file.
- Write tools (`create_roadmap_issue`, `mark_ready`, `hold`, `set_priority`) and policy tools
  (`get_planning_policy`, `record_policy_decision`) are out of scope for this round.
