import type { Env } from "./types.js";

const ORG = "leanucci";
const API = "https://api.github.com";

/** Raised when the GitHub REST API returns an error status. */
export class GitHubError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

/** Calls the GitHub REST API with the Worker's installation token. */
async function githubFetch(env: Env, path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "roadmap-mcp",
      ...init?.headers,
    },
  });
  if (!response.ok && response.status !== 404) {
    const body = await response.text();
    throw new GitHubError(response.status, `GitHub ${path} failed: ${response.status} ${body}`);
  }
  return response;
}

export interface IssueSummary {
  number: number;
  title: string;
  state: string;
  labels: string[];
  url: string;
}

function toIssueSummary(issue: {
  number: number;
  title: string;
  state: string;
  labels: Array<string | { name?: string }>;
  html_url: string;
}): IssueSummary {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    labels: issue.labels.map((label) => (typeof label === "string" ? label : (label.name ?? ""))),
    url: issue.html_url,
  };
}

/** Lists issues in one managed repo, optionally filtered by state and label. */
export async function listIssues(
  env: Env,
  repo: string,
  options: { state?: "open" | "closed" | "all"; label?: string } = {},
): Promise<IssueSummary[]> {
  const params = new URLSearchParams({ state: options.state ?? "open", per_page: "100" });
  if (options.label) params.set("labels", options.label);
  const response = await githubFetch(env, `/repos/${ORG}/${repo}/issues?${params.toString()}`);
  const issues = (await response.json()) as Parameters<typeof toIssueSummary>[0][];
  return issues.filter((issue) => !("pull_request" in issue)).map(toIssueSummary);
}

export interface IssueDetail extends IssueSummary {
  body: string;
  subIssues: IssueSummary[];
}

/** Gets one issue's full body and labels, with its sub-issues when GitHub reports any. */
export async function getIssue(env: Env, repo: string, number: number): Promise<IssueDetail> {
  const response = await githubFetch(env, `/repos/${ORG}/${repo}/issues/${number}`);
  const issue = (await response.json()) as Parameters<typeof toIssueSummary>[0] & {
    body: string | null;
  };

  const subResponse = await githubFetch(env, `/repos/${ORG}/${repo}/issues/${number}/sub_issues`);
  const subIssues =
    subResponse.status === 404
      ? []
      : ((await subResponse.json()) as Parameters<typeof toIssueSummary>[0][]).map(toIssueSummary);

  return { ...toIssueSummary(issue), body: issue.body ?? "", subIssues };
}

export interface ManagedRepo {
  name: string;
  repo: string;
  cycle: string;
}

/** Reads the managed repo list from leanucci/portfolio's PROJECTS.md. */
export async function listRepos(env: Env): Promise<ManagedRepo[]> {
  const response = await githubFetch(env, `/repos/${ORG}/portfolio/contents/PROJECTS.md`);
  const file = (await response.json()) as { content: string };
  const text = atob(file.content.replace(/\n/g, ""));

  const repos: ManagedRepo[] = [];
  for (const section of text.split(/^## /m).slice(1)) {
    const name = section.split("\n", 1)[0]?.trim() ?? "";
    const repoMatch = section.match(/\*\*Repo:\*\*\s*https:\/\/github\.com\/([^/\s]+\/[^/\s]+)/);
    const cycleMatch = section.match(/\*\*Cycle:\*\*\s*(\S+)/);
    if (name && repoMatch) {
      repos.push({ name, repo: repoMatch[1] ?? "", cycle: cycleMatch?.[1] ?? "unknown" });
    }
  }
  return repos;
}

/** Checks whether a repo named `leanucci/<name>` exists on GitHub. */
export async function projectExists(env: Env, name: string): Promise<boolean> {
  const response = await githubFetch(env, `/repos/${ORG}/${name}`);
  return response.status !== 404;
}
