#!/usr/bin/env node
// Manual smoke test for the deployed MCP server's read tools.
// Usage: MCP_TOKEN=<token> node scripts/smoke-test.mjs [url]

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const url = process.argv[2] ?? "https://roadmap-mcp.leanucci.workers.dev/mcp";
const token = process.env.MCP_TOKEN;
if (!token) {
  console.error("Set MCP_TOKEN in the environment.");
  process.exit(1);
}

const transport = new StreamableHTTPClientTransport(new URL(url), {
  authProvider: { token: async () => token },
});
const client = new Client({ name: "smoke-test", version: "0.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(
  "Tools:",
  tools.map((t) => t.name),
);

async function call(name, args) {
  console.log(`\n--- ${name}(${JSON.stringify(args)}) ---`);
  const result = await client.callTool({ name, arguments: args });
  for (const item of result.content) {
    console.log(item.type === "text" ? item.text : item);
  }
  if (result.isError) console.log("(isError: true)");
}

await call("list_repos", {});
await call("project_exists", { name: "wsaa-go" });
await call("project_exists", { name: "this-does-not-exist" });
await call("list_issues", { repo: "wsaa-go" });
await call("get_issue", { repo: "wsaa-go", number: 1 });

// Write tools, exercised for real against the allow-listed wsaa-go.
const created = await client.callTool({
  name: "create_roadmap_issue",
  arguments: {
    repo: "wsaa-go",
    title: "MCP smoke test: write tools",
    summary: "A throwaway issue created by the roadmap-mcp smoke test script.",
    requirements: ["None. This is a smoke test, not real work."],
    acceptanceCriteria: ["Given this issue exists, when read, then it is closed by hand."],
    release: "none",
    humanApproval: "not required",
    priority: "normal",
  },
});
console.log("\n--- create_roadmap_issue ---");
console.log(created.content[0].text);
const { number } = JSON.parse(created.content[0].text);

await call("set_priority", { repo: "wsaa-go", number, priority: "now" });
await call("hold", { repo: "wsaa-go", number, reason: "Smoke test: checking the hold path." });
await call("mark_ready", { repo: "wsaa-go", number }); // expected: refused, held
await call("mark_ready", { repo: "wsaa-go", number, override: true }); // expected: succeeds
await call("create_roadmap_issue", {
  repo: "wsaa-node",
  title: "Should be refused",
  summary: "x",
  requirements: ["x"],
  acceptanceCriteria: ["x"],
  release: "none",
  humanApproval: "not required",
}); // expected: refused, write-scope

await client.close();
