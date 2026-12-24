import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectScript } from "@t3tools/contracts/project";
import { useGT } from "gt-react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { useThreadActions } from "~/hooks/useThreadActions";
import { randomUUID } from "~/lib/utils";
import {
  BRANCH_AGENT_TERMINAL_PREFIX,
  isAgentWorking,
  notifyBranchAgentResult,
  truncateBranchName,
  watchBranchAgentTerminal,
} from "./branchAgentWatch";
import {
  branchAgentCommand,
  branchAgentEnv,
  type BranchAgentRequest,
} from "./ThreadDetailsBranch.logic";

type RunProjectScript = (
  script: ProjectScript,
  options: {
    env: Record<string, string>;
    preferNewTerminal: boolean;
    rememberAsLastInvoked: boolean;
    terminalId?: string;
  },
) => Promise<string | undefined>;

export function useBranchAgentRunner(
  threadRef: ScopedThreadRef | null,
  runProjectScript: RunProjectScript,
) {
  const gt = useGT();
  const { settleThread } = useThreadActions();
  const run = async (request: BranchAgentRequest) => {
    const push = request.action === "push-base" && threadRef !== null;
    const waitForAgent = push && isAgentWorking(threadRef);
    const terminalId = await runProjectScript(
      {
        id: "branch-agent",
        name: gt`Agente de branch`,
        command: branchAgentCommand(request.action),
        icon: "play",
        runOnWorktreeCreate: false,
      },
      {
        env: branchAgentEnv(request, waitForAgent),
        preferNewTerminal: true,
        rememberAsLastInvoked: false,
        ...(push
          ? { terminalId: `${BRANCH_AGENT_TERMINAL_PREFIX}${randomUUID().slice(0, 8)}` }
          : {}),
      },
    );
    if (!push || !terminalId) return;
    const branch = truncateBranchName(request.branch);
    const base = request.baseBranch;
    watchBranchAgentTerminal({
      threadRef,
      terminalId,
      waitForAgent,
      onSettle: (ok) => {
        if (!ok) {
          notifyBranchAgentResult({
            ok: false,
            title: gt`Falha ao mandar ${{ branch }} pra ${{ base }}`,
            description: gt`Veja o terminal da thread para o motivo.`,
          });
          return;
        }
        void settleThread(threadRef).then((result) => {
          const settled = result._tag === "Success";
          notifyBranchAgentResult({
            ok: true,
            title: gt`Branch ${{ branch }} mergeada em ${{ base }}`,
            description: settled ? gt`A thread foi para Concluídas.` : gt`Failed to settle thread`,
          });
        });
      },
    });
  };
  return useStableCallback((request: BranchAgentRequest) => {
    void run(request);
  });
}
