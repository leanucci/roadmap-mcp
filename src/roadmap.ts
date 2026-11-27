import type { Env } from "./types.js";
import {
  addComment,
  addLabels,
  createIssue,
  getIssue,
  type IssueSummary,
  linkSubIssue,
  removeLabel,
} from "./github.js";

/** Builds an issue body in the same shape `specs/TEMPLATE.md` uses. */
function buildIssueBody(input: {
  summary: string;
  requirements: string[];
  acceptanceCriteria: string[];
  release: "major" | "minor" | "patch" | "none";
  humanApproval: "required" | "not required";
}): string {
  const requirements = input.requirements.map((line, i) => `${i + 1}. ${line}`).join("\n");
  const criteria = input.acceptanceCriteria.map((line, i) => `${i + 1}. ${line}`).join("\n");
  return [
    `- **Release:** ${input.release}`,
    `- **Human approval:** ${input.humanApproval}`,
    "",
    "## Summary",
    "",
    input.summary,
    "",
    "## Requirements",
    "",
    requirements,
    "",
    "## Acceptance Criteria",
    "",
    criteria,
  ].join("\n");
}

/** Creates a roadmap issue, with a priority label and sub-issue links to its dependencies. */
export async function createRoadmapIssue(
  env: Env,
  repo: string,
  input: {
    title: string;
    summary: string;
    requirements: string[];
    acceptanceCriteria: string[];
    release: "major" | "minor" | "patch" | "none";
    humanApproval: "required" | "not required";
    priority?: string;
    dependsOn?: number[];
  },
): Promise<IssueSummary> {
  const body = buildIssueBody(input);
  const issue = await createIssue(env, repo, input.title, body);

  if (input.priority) {
    await addLabels(env, repo, issue.number, [`priority:${input.priority}`]);
  }
  for (const dep of input.dependsOn ?? []) {
    const depIssue = await getIssue(env, repo, dep);
    await linkSubIssue(env, repo, issue.number, depIssue.id);
  }
  return issue;
}

/** Raised when mark_ready's dependency check finds an open dependency. */
export class DependenciesOpenError extends Error {
  constructor(open: number[]) {
    super(`Issue still depends on open issue(s): ${open.join(", ")}.`);
    this.name = "DependenciesOpenError";
  }
}

/** Raised when mark_ready finds the issue held, and override was not set. */
export class IssueHeldError extends Error {
  constructor(number: number) {
    super(`Issue #${number} is held. Pass override to mark it ready anyway.`);
    this.name = "IssueHeldError";
  }
}

/**
 * Marks an issue ready to build. Always refuses when a dependency (a sub-issue) is still
 * open. Refuses when the issue is held, unless `override` is set, which clears the hold.
 */
export async function markReady(
  env: Env,
  repo: string,
  number: number,
  override = false,
): Promise<void> {
  const issue = await getIssue(env, repo, number);

  const openDeps = issue.subIssues.filter((dep) => dep.state !== "closed").map((dep) => dep.number);
  if (openDeps.length > 0) throw new DependenciesOpenError(openDeps);

  const held = issue.labels.includes("held");
  if (held && !override) throw new IssueHeldError(number);

  if (held) await removeLabel(env, repo, number, "held");
  await addLabels(env, repo, number, ["ready"]);
}

/** Holds an issue: comments with the reason, labels it held, and clears ready if set. */
export async function hold(env: Env, repo: string, number: number, reason: string): Promise<void> {
  await addComment(env, repo, number, `Held: ${reason}`);
  await addLabels(env, repo, number, ["held"]);
  await removeLabel(env, repo, number, "ready");
}

/** Sets an issue's priority label, replacing any priority label it already has. */
export async function setPriority(
  env: Env,
  repo: string,
  number: number,
  priority: string,
): Promise<void> {
  const issue = await getIssue(env, repo, number);
  for (const label of issue.labels) {
    if (label.startsWith("priority:") && label !== `priority:${priority}`) {
      await removeLabel(env, repo, number, label);
    }
  }
  await addLabels(env, repo, number, [`priority:${priority}`]);
}
