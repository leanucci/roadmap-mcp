import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./types.js";
import { GitHubError, getIssue, listIssues, listRepos, projectExists } from "./github.js";
import { createRoadmapIssue, hold, markReady, setPriority } from "./roadmap.js";

/** A tool handler's successful text result. */
function textResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

/** A tool handler's error result. The agent reads `content[0].text` for the reason. */
function errorResult(error: unknown) {
  const message = error instanceof GitHubError ? error.message : String(error);
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Builds the MCP server for one request, with the four read tools over roadmap state. */
export function createServer(env: Env): McpServer {
  const server = new McpServer({ name: "roadmap-mcp", version: "0.0.0" });

  server.registerTool(
    "list_repos",
    {
      description: "List the repos the roadmap manages, from leanucci/portfolio's PROJECTS.md.",
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await listRepos(env));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "project_exists",
    {
      description: "Check whether a repo named leanucci/<name> already exists on GitHub.",
      inputSchema: { name: z.string() },
    },
    async ({ name }) => {
      try {
        return textResult({ exists: await projectExists(env, name) });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_issues",
    {
      description: "List issues in one managed repo, optionally filtered by state and label.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        state: z.enum(["open", "closed", "all"]).optional(),
        label: z.string().optional(),
      },
    },
    async ({ repo, state, label }) => {
      try {
        return textResult(await listIssues(env, repo, { state, label }));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_issue",
    {
      description: "Get one issue's full body, labels, and sub-issues.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        number: z.number().int().positive(),
      },
    },
    async ({ repo, number }) => {
      try {
        return textResult(await getIssue(env, repo, number));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "create_roadmap_issue",
    {
      description:
        "Create a roadmap issue in a writable repo, shaped like specs/TEMPLATE.md, with an " +
        "optional priority label and sub-issue links to its dependencies.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        title: z.string(),
        summary: z.string(),
        requirements: z.array(z.string()),
        acceptanceCriteria: z.array(z.string()),
        release: z.enum(["major", "minor", "patch", "none"]),
        humanApproval: z.enum(["required", "not required"]),
        priority: z.string().optional(),
        dependsOn: z.array(z.number().int().positive()).optional(),
      },
    },
    async (input) => {
      try {
        return textResult(await createRoadmapIssue(env, input.repo, input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "mark_ready",
    {
      description:
        "Mark an issue ready to build. Refuses when a dependency (a sub-issue) is still " +
        "open. Refuses when the issue is held, unless override is set.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        number: z.number().int().positive(),
        override: z.boolean().optional(),
      },
    },
    async ({ repo, number, override }) => {
      try {
        await markReady(env, repo, number, override);
        return textResult({ number, ready: true });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "hold",
    {
      description: "Hold an issue: comment with the reason, label it held, and clear ready.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        number: z.number().int().positive(),
        reason: z.string(),
      },
    },
    async ({ repo, number, reason }) => {
      try {
        await hold(env, repo, number, reason);
        return textResult({ number, held: true });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "set_priority",
    {
      description: "Set an issue's priority label, replacing any priority label it already has.",
      inputSchema: {
        repo: z.string().describe("The repo name, without the leanucci/ prefix."),
        number: z.number().int().positive(),
        priority: z.string(),
      },
    },
    async ({ repo, number, priority }) => {
      try {
        await setPriority(env, repo, number, priority);
        return textResult({ number, priority });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}
