import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { isShownUnderParent } from "@t3tools/client-runtime/state/threads";

const NOTICE_LIMIT = 20;
const ATTENTION_STATUSES: ReadonlySet<ThreadListStatus> = new Set([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);

export interface ThreadNotice {
  readonly thread: EnvironmentThreadShell;
  readonly status: ThreadListStatus;
  readonly unread: boolean;
  readonly at: string;
}

export function collectThreadNotices(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  delegatedUnderParent: ReadonlySet<string>,
  now: string,
): ReadonlyArray<ThreadNotice> {
  return threads
    .flatMap((thread): ThreadNotice[] => {
      if (
        thread.archivedAt !== null ||
        thread.settledOverride === "settled" ||
        effectiveSnoozed(thread, { now }) ||
        isShownUnderParent(
          { environmentId: thread.environmentId, threadId: thread.id },
          thread.lineage,
          delegatedUnderParent,
        )
      ) {
        return [];
      }
      const status = resolveThreadListRowStatus(thread);
      const unread = status === "ready" && hasUnseenCompletion(thread);
      if (!unread && !ATTENTION_STATUSES.has(status)) return [];
      return [{ thread, status, unread, at: thread.latestRun?.completedAt ?? thread.updatedAt }];
    })
    .sort(
      (left, right) =>
        Number(left.unread) - Number(right.unread) || Date.parse(right.at) - Date.parse(left.at),
    )
    .slice(0, NOTICE_LIMIT);
}
