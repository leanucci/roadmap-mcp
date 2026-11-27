import { afterEach, describe, expect, it, vi } from "vitest";
import { GitHubError, getIssue, listIssues, listRepos, projectExists } from "./github.js";
import type { Env } from "./types.js";

const env: Env = { GITHUB_TOKEN: "test-token", MCP_TOKEN: "unused" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listIssues", () => {
  it("drops pull requests and maps labels to plain strings", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse([
        { number: 1, title: "A spec", state: "open", labels: [{ name: "ready" }], html_url: "u1" },
        { number: 2, title: "A PR", state: "open", labels: [], html_url: "u2", pull_request: {} },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const issues = await listIssues(env, "wsaa-node");

    expect(issues).toEqual([{ number: 1, title: "A spec", state: "open", labels: ["ready"], url: "u1" }]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/repos/leanucci/wsaa-node/issues?state=open"),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer test-token" }) }),
    );
  });

  it("throws GitHubError on a non-404 failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 500 })));
    await expect(listIssues(env, "wsaa-node")).rejects.toBeInstanceOf(GitHubError);
  });
});

describe("getIssue", () => {
  it("returns empty sub-issues when the endpoint 404s", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/sub_issues")) return Promise.resolve(new Response("", { status: 404 }));
      return Promise.resolve(
        jsonResponse({ number: 1, title: "A spec", state: "open", labels: [], html_url: "u1", body: "Body" }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const issue = await getIssue(env, "wsaa-node", 1);

    expect(issue.body).toBe("Body");
    expect(issue.subIssues).toEqual([]);
  });
});

describe("listRepos", () => {
  it("parses repo and cycle out of PROJECTS.md sections", async () => {
    const markdown = [
      "# Projects",
      "",
      "## wsaa-node",
      "",
      "- **Repo:** https://github.com/leanucci/wsaa-node",
      "- **Cycle:** agent",
      "",
      "## bravo",
      "",
      "- **Repo:** https://github.com/leanucci/bravo",
      "- **Cycle:** manual",
    ].join("\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ content: btoa(markdown) })),
    );

    const repos = await listRepos(env);

    expect(repos).toEqual([
      { name: "wsaa-node", repo: "leanucci/wsaa-node", cycle: "agent" },
      { name: "bravo", repo: "leanucci/bravo", cycle: "manual" },
    ]);
  });
});

describe("projectExists", () => {
  it("is false on a 404 and true otherwise", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(projectExists(env, "missing")).resolves.toBe(false);

    fetchMock.mockResolvedValue(jsonResponse({ id: 1 }));
    await expect(projectExists(env, "wsaa-node")).resolves.toBe(true);
  });
});
