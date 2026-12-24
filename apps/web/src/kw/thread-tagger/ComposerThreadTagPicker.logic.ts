import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";

export type TagThreadState = "working" | "idle" | "snoozed" | "settled";

export interface TagThreadRow {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly projectKey: string;
  readonly projectTitle: string | null;
  readonly state: TagThreadState;
  readonly pinned: boolean;
  readonly attention: boolean;
  readonly updatedAt: string;
}

export type TagQuickAction = "project" | "idle" | "working" | "snoozed" | "pinned";

export const TAG_QUICK_ACTIONS: readonly TagQuickAction[] = [
  "project",
  "idle",
  "working",
  "snoozed",
  "pinned",
];

export const TAG_STATE_ORDER: readonly TagThreadState[] = ["working", "idle", "snoozed", "settled"];

export function tagThreadKey(environmentId: EnvironmentId, threadId: ThreadId): string {
  return `${environmentId}:${threadId}`;
}

export function tagProjectKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

function resolveState(thread: EnvironmentThreadShell, now: string): TagThreadState {
  if (thread.settledOverride === "settled") return "settled";
  if (effectiveSnoozed(thread, { now })) return "snoozed";
  if (isThreadWorking(thread)) return "working";
  return "idle";
}

export function buildTagThreadRows(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly projects: readonly EnvironmentProject[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly excludeKey: string | null;
  readonly now: string;
}): TagThreadRow[] {
  const projectTitles = new Map(
    input.projects.map((project) => [
      tagProjectKey(project.environmentId, project.id),
      project.isScratch ? null : project.title,
    ]),
  );
  return filterVisibleThreadListThreads(input.threads, {
    delegatedUnderParent: input.delegatedUnderParent,
  })
    .filter((thread) => thread.deletedAt == null)
    .map((thread) => {
      const projectKey = tagProjectKey(thread.environmentId, thread.projectId);
      return {
        key: tagThreadKey(thread.environmentId, thread.id),
        environmentId: thread.environmentId,
        threadId: thread.id,
        title: thread.title,
        projectKey,
        projectTitle: projectTitles.get(projectKey) ?? null,
        state: resolveState(thread, input.now),
        pinned: thread.pinnedAt != null,
        attention: thread.hasPendingApprovals || thread.hasPendingUserInput,
        updatedAt: thread.updatedAt,
      };
    })
    .filter((row) => row.key !== input.excludeKey)
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function quickActionKeys(
  rows: readonly TagThreadRow[],
  action: TagQuickAction,
  currentProjectKey: string | null,
): string[] {
  const open = rows.filter((row) => row.state !== "settled");
  switch (action) {
    case "project":
      return currentProjectKey === null
        ? []
        : open.filter((row) => row.projectKey === currentProjectKey).map((row) => row.key);
    case "idle":
      return open.filter((row) => row.state === "idle").map((row) => row.key);
    case "working":
      return open.filter((row) => row.state === "working").map((row) => row.key);
    case "snoozed":
      return open.filter((row) => row.state === "snoozed").map((row) => row.key);
    case "pinned":
      return open.filter((row) => row.pinned).map((row) => row.key);
  }
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function filterTagThreadRows(rows: readonly TagThreadRow[], query: string): TagThreadRow[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return rows.filter((row) => row.state !== "settled");
  return rows.filter((row) => {
    const haystack = normalize(`${row.title} ${row.projectTitle ?? ""}`);
    return terms.every((term) => haystack.includes(term));
  });
}

export function groupTagThreadRows(
  rows: readonly TagThreadRow[],
): { readonly state: TagThreadState; readonly rows: readonly TagThreadRow[] }[] {
  return TAG_STATE_ORDER.flatMap((state) => {
    const matching = rows.filter((row) => row.state === state);
    return matching.length === 0 ? [] : [{ state, rows: matching }];
  });
}
