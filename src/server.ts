import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "./types.js";
import { GitHubError, getIssue, listIssues, listRepos, projectExists } from "./github.js";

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

  return server;
}
