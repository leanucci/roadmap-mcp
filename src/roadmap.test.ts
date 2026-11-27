import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoadmapIssue, DependenciesOpenError, hold, IssueHeldError, markReady, setPriority } from "./roadmap.js";
import type { Env } from "./types.js";

const env: Env = { GITHUB_TOKEN: "test-token", MCP_TOKEN: "unused" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function issuePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    number: 1,
    title: "Issue",
    state: "open",
    labels: [],
    html_url: "u1",
    body: "",
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createRoadmapIssue", () => {
  it("builds a spec-shaped body, a priority label, and sub-issue links", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/issues") && init?.method === "POST") {
        return Promise.resolve(jsonResponse(issuePayload({ number: 5, html_url: "u5" })));
      }
      if (url.includes("/issues/7/sub_issues")) return Promise.resolve(new Response(null, { status: 404 }));
      if (url.includes("/issues/7")) {
        return Promise.resolve(jsonResponse(issuePayload({ id: 777, number: 7 })));
      }
      if (url.includes("/issues/5/sub_issues")) return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const issue = await createRoadmapIssue(env, "wsaa-go", {
      title: "Add the client",
      summary: "A summary.",
      requirements: ["Does X."],
      acceptanceCriteria: ["Given A, when B, then C."],
      release: "minor",
      humanApproval: "not required",
      priority: "now",
      dependsOn: [7],
    });

    expect(issue.number).toBe(5);

    const createCall = calls.find((c) => c.url.endsWith("/issues") && c.init?.method === "POST");
    const body = JSON.parse(createCall?.init?.body as string);
    expect(body.title).toBe("Add the client");
    expect(body.body).toContain("- **Release:** minor");
    expect(body.body).toContain("- **Human approval:** not required");
    expect(body.body).toContain("1. Does X.");
    expect(body.body).toContain("1. Given A, when B, then C.");

    const labelCall = calls.find((c) => c.url.includes("/issues/5/labels"));
    expect(JSON.parse(labelCall?.init?.body as string)).toEqual({ labels: ["priority:now"] });

    const linkCall = calls.find((c) => c.url.includes("/issues/5/sub_issues"));
    expect(JSON.parse(linkCall?.init?.body as string)).toEqual({ sub_issue_id: 777 });
  });
});

describe("markReady", () => {
  it("refuses when a sub-issue (dependency) is still open", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/sub_issues")) {
        return Promise.resolve(jsonResponse([issuePayload({ number: 2, state: "open" })]));
      }
      return Promise.resolve(jsonResponse(issuePayload()));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(markReady(env, "wsaa-go", 1)).rejects.toBeInstanceOf(DependenciesOpenError);
  });

  it("refuses when held and override is not set, but succeeds and clears held when it is", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/sub_issues")) return Promise.resolve(jsonResponse([]));
      if (url.endsWith("/1")) return Promise.resolve(jsonResponse(issuePayload({ labels: ["held"] })));
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(markReady(env, "wsaa-go", 1)).rejects.toBeInstanceOf(IssueHeldError);

    await markReady(env, "wsaa-go", 1, true);
    expect(calls.some((c) => c.includes("DELETE") && c.includes("/labels/held"))).toBe(true);
    expect(calls.some((c) => c.includes("POST") && c.includes("/labels"))).toBe(true);
  });

  it("marks ready directly when there is nothing open and nothing held", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/sub_issues")) return Promise.resolve(jsonResponse([]));
      if (url.endsWith("/1")) return Promise.resolve(jsonResponse(issuePayload()));
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await markReady(env, "wsaa-go", 1);

    const labelCall = calls.find((c) => c.includes("POST") && c.includes("/labels"));
    expect(labelCall).toBeDefined();
  });
});

describe("hold", () => {
  it("comments, labels held, and clears ready", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await hold(env, "wsaa-go", 1, "Waiting on the release train.");

    expect(calls[0]?.url).toContain("/issues/1/comments");
    expect(calls[0]?.body).toEqual({ body: "Held: Waiting on the release train." });
    expect(calls[1]?.body).toEqual({ labels: ["held"] });
    expect(calls[2]?.url).toContain("/labels/ready");
  });
});

describe("setPriority", () => {
  it("removes an existing priority label before adding the new one", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/sub_issues")) return Promise.resolve(new Response(null, { status: 404 }));
      if (url.endsWith("/1")) return Promise.resolve(jsonResponse(issuePayload({ labels: ["priority:normal"] })));
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await setPriority(env, "wsaa-go", 1, "now");

    expect(calls.some((c) => c.includes("DELETE") && c.includes("/labels/priority%3Anormal"))).toBe(
      true,
    );
    expect(calls.some((c) => c.includes("POST") && c.includes("/labels"))).toBe(true);
  });
});
