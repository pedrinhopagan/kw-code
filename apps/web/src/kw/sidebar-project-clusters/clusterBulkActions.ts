import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

type Thread = EnvironmentThreadShell;

export const CLUSTER_BULK_IDS = {
  pin: "kw-cluster:pin",
  wake: "kw-cluster:wake",
  archive: "kw-cluster:archive",
} as const;

type ClusterBulkId = (typeof CLUSTER_BULK_IDS)[keyof typeof CLUSTER_BULK_IDS];

export const isClusterBulkId = (id: string): id is ClusterBulkId =>
  Object.values(CLUSTER_BULK_IDS).includes(id as ClusterBulkId);

export interface ClusterBulkExtras {
  pin: Thread[];
  wake: Thread[];
  archive: Thread[];
}

export function clusterBulkExtras(input: {
  threads: readonly Thread[];
  canUse: (thread: Thread) => boolean;
  isSnoozed: (thread: Thread) => boolean;
  canArchive: (thread: Thread) => boolean;
}): ClusterBulkExtras {
  const usable = input.threads.filter(input.canUse);
  return {
    pin: usable.filter((thread) => thread.pinnedAt == null),
    wake: usable.filter(input.isSnoozed),
    archive: input.threads.filter(input.canArchive),
  };
}

const refOf = (thread: Thread) => scopeThreadRef(thread.environmentId, thread.id);

export async function runClusterBulkAction(input: {
  action: ClusterBulkId;
  extras: ClusterBulkExtras;
  check: (threads: readonly Thread[], triage?: boolean) => boolean;
  pin: (threadRef: ScopedThreadRef) => void;
  wake: (threadRef: ScopedThreadRef) => void;
  archive: (threadRef: ScopedThreadRef) => Promise<AtomCommandResult<unknown, unknown>>;
  confirmArchive: ((count: number) => Promise<boolean>) | null;
  failed: (failures: number, error: unknown) => void;
}): Promise<void> {
  const { extras } = input;
  if (input.action === CLUSTER_BULK_IDS.pin) {
    if (input.check(extras.pin)) extras.pin.forEach((thread) => input.pin(refOf(thread)));
    return;
  }
  if (input.action === CLUSTER_BULK_IDS.wake) {
    if (input.check(extras.wake, true)) extras.wake.forEach((thread) => input.wake(refOf(thread)));
    return;
  }
  if (!input.check(extras.archive)) return;
  if (input.confirmArchive && !(await input.confirmArchive(extras.archive.length))) return;
  const results = await Promise.all(extras.archive.map((thread) => input.archive(refOf(thread))));
  const failures = results.flatMap((result) =>
    result._tag === "Failure" && !isAtomCommandInterrupted(result) ? [result] : [],
  );
  const first = failures[0];
  if (first) input.failed(failures.length, squashAtomCommandFailure(first));
}
