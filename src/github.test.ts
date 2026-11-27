import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addComment,
  addLabels,
  createIssue,
  GitHubError,
  getIssue,
  linkSubIssue,
  listIssues,
  listRepos,
  projectExists,
  removeLabel,
  WriteScopeError,
} from "./github.js";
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
        { id: 101, number: 1, title: "A spec", state: "open", labels: [{ name: "ready" }], html_url: "u1" },
        { id: 102, number: 2, title: "A PR", state: "open", labels: [], html_url: "u2", pull_request: {} },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const issues = await listIssues(env, "wsaa-node");

    expect(issues).toEqual([
      { id: 101, number: 1, title: "A spec", state: "open", labels: ["ready"], url: "u1" },
    ]);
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
        jsonResponse({
          id: 101,
          number: 1,
          title: "A spec",
          state: "open",
          labels: [],
          html_url: "u1",
          body: "Body",
        }),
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

describe("write-scope allow-list", () => {
  it("refuses a write on a repo that is not writable, before calling GitHub", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(createIssue(env, "wsaa-node", "Title", "Body")).rejects.toBeInstanceOf(
      WriteScopeError,
    );
    await expect(addLabels(env, "wsaa-node", 1, ["ready"])).rejects.toBeInstanceOf(WriteScopeError);
    await expect(removeLabel(env, "wsaa-node", 1, "ready")).rejects.toBeInstanceOf(WriteScopeError);
    await expect(addComment(env, "wsaa-node", 1, "hi")).rejects.toBeInstanceOf(WriteScopeError);
    await expect(linkSubIssue(env, "wsaa-node", 1, 101)).rejects.toBeInstanceOf(WriteScopeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("createIssue", () => {
  it("posts the title and body, and allows the write on wsaa-go", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ id: 201, number: 5, title: "New", state: "open", labels: [], html_url: "u5" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const issue = await createIssue(env, "wsaa-go", "New", "Body text");

    expect(issue).toEqual({ id: 201, number: 5, title: "New", state: "open", labels: [], url: "u5" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/repos/leanucci/wsaa-go/issues");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ title: "New", body: "Body text" });
  });
});

describe("linkSubIssue", () => {
  it("posts the sub-issue id to the parent's sub_issues endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await linkSubIssue(env, "wsaa-go", 5, 101);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/repos/leanucci/wsaa-go/issues/5/sub_issues");
    expect(JSON.parse(init.body as string)).toEqual({ sub_issue_id: 101 });
  });
});
