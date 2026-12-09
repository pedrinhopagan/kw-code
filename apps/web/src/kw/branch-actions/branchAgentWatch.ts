import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { terminalEnvironment } from "~/state/terminal";
import { toastManager } from "~/components/ui/toast";

export function watchTerminalExit(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly terminalId: string;
  readonly onExit: (exitCode: number | null) => void;
}): void {
  const atom = terminalEnvironment.metadata({ environmentId: input.environmentId, input: null });
  let settled = false;
  let stop: (() => void) | null = null;
  stop = appAtomRegistry.subscribe(
    atom,
    (metadata) => {
      if (settled || metadata._tag !== "Success") return;
      const summary = metadata.value.find(
        (entry) => entry.threadId === input.threadId && entry.terminalId === input.terminalId,
      );
      if (summary === undefined || (summary.status !== "exited" && summary.status !== "error")) {
        return;
      }
      settled = true;
      stop?.();
      input.onExit(summary.status === "exited" ? summary.exitCode : null);
    },
    { immediate: true },
  );
  if (settled) stop();
}

export function truncateBranchName(branch: string, max = 32): string {
  return branch.length <= max ? branch : `${branch.slice(0, max - 1)}…`;
}

export function notifyBranchAgentResult(input: {
  readonly ok: boolean;
  readonly title: string;
  readonly description: string;
}): void {
  toastManager.add({
    type: input.ok ? "success" : "error",
    title: input.title,
    description: input.description,
  });
  if (
    (document.visibilityState === "visible" && document.hasFocus()) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return;
  }
  try {
    const notification = new Notification(input.title, { body: input.description });
    notification.addEventListener("click", () => {
      notification.close();
      window.focus();
      void window.desktopBridge?.revealWindow().catch(() => undefined);
    });
  } catch {
    return;
  }
}
