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

## 2026-11-27 — Write tools: create, mark ready, hold, set priority

**Requirement:** The write tools designed alongside the read tools: `create_roadmap_issue`,
`mark_ready`, `hold`, and `set_priority`, so the (not yet built) planning agent can act on the
roadmap, not just read it.

**Decisions:**
- No spec file, same as the first round.
- Every write goes through `assertWritable` in `github.ts`, checked against the hardcoded
  `WRITABLE_REPOS` allow-list (`wsaa-go` only). Enforced once, at the lowest level, not
  duplicated per tool.
- Roadmap-specific policy (the spec-shaped issue body, the dependency and hold checks) lives
  in a new `roadmap.ts`, built on `github.ts`'s plain GitHub primitives. Keeps `github.ts` a
  thin API wrapper and `roadmap.ts` the place that encodes what "ready" and "held" mean.
- `depends_on` is modeled as GitHub's native sub-issues: the new issue becomes the parent,
  its dependencies become its sub-issues. `mark_ready` always refuses when any sub-issue is
  still open — not overridable. It separately refuses when the issue is held, unless
  `override` is set, which clears the `held` label and proceeds.
- Priority is a plain `priority:<value>` label, created on the fly by GitHub's label API if
  it does not exist yet. No separate label-management step.
