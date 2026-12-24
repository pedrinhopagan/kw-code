import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell } from "~/state/entities";
import { terminalEnvironment } from "~/state/terminal";
import { environmentThreadShells } from "~/state/threads";
import { toastManager } from "~/components/ui/toast";

export const BRANCH_AGENT_TERMINAL_PREFIX = "push-";

export function isBranchAgentTerminal(terminalId: string): boolean {
  return terminalId.startsWith(BRANCH_AGENT_TERMINAL_PREFIX);
}

export function isAgentWorking(threadRef: ScopedThreadRef): boolean {
  const shell = readThreadShell(threadRef);
  return shell !== null && isThreadWorking(shell);
}

export function watchBranchAgentTerminal(input: {
  readonly threadRef: ScopedThreadRef;
  readonly terminalId: string;
  readonly waitForAgent: boolean;
  readonly onSettle: (ok: boolean) => void;
}): void {
  const { environmentId, threadId } = input.threadRef;
  const stops: Array<() => void> = [];
  let settled = false;
  const stopAll = () => {
    for (const stop of stops.splice(0)) stop();
  };
  if (input.waitForAgent) {
    let released = false;
    stops.push(
      appAtomRegistry.subscribe(
        environmentThreadShells.threadShellAtom(input.threadRef),
        (shell) => {
          if (released || (shell !== null && isThreadWorking(shell))) return;
          released = true;
          void runAtomCommand(appAtomRegistry, terminalEnvironment.write, {
            environmentId,
            input: { threadId, terminalId: input.terminalId, data: "\r" },
          });
        },
        { immediate: true },
      ),
    );
  }
  stops.push(
    appAtomRegistry.subscribe(
      terminalEnvironment.metadata({ environmentId, input: null }),
      (metadata) => {
        if (settled || metadata._tag !== "Success") return;
        const summary = metadata.value.find(
          (entry) => entry.threadId === threadId && entry.terminalId === input.terminalId,
        );
        if (summary === undefined || (summary.status !== "exited" && summary.status !== "error")) {
          return;
        }
        settled = true;
        stopAll();
        input.onSettle(summary.status === "exited" && summary.exitCode === 0);
      },
      { immediate: true },
    ),
  );
  if (settled) stopAll();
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
