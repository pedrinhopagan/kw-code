import type { ProjectScript, ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { useThreadActions } from "~/hooks/useThreadActions";
import { notifyBranchAgentResult, truncateBranchName, watchTerminalExit } from "./branchAgentWatch";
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
  },
) => Promise<string | undefined>;

export function useBranchAgentRunner(
  threadRef: ScopedThreadRef | null,
  runProjectScript: RunProjectScript,
) {
  const gt = useGT();
  const { archiveThread } = useThreadActions();
  const run = async (request: BranchAgentRequest) => {
    const terminalId = await runProjectScript(
      {
        id: "branch-agent",
        name: gt`Agente de branch`,
        command: branchAgentCommand(request.action),
        icon: "play",
        runOnWorktreeCreate: false,
      },
      {
        env: branchAgentEnv(request),
        preferNewTerminal: true,
        rememberAsLastInvoked: false,
      },
    );
    if (request.action !== "push-base" || !terminalId || !threadRef) return;
    const branch = truncateBranchName(request.branch);
    const base = request.baseBranch;
    watchTerminalExit({
      environmentId: threadRef.environmentId,
      threadId: threadRef.threadId,
      terminalId,
      onExit: (exitCode) => {
        if (exitCode !== 0) {
          notifyBranchAgentResult({
            ok: false,
            title: gt`Falha ao mandar ${{ branch }} pra ${{ base }}`,
            description: gt`Veja o terminal da thread para o motivo.`,
          });
          return;
        }
        void archiveThread(threadRef).then((result) => {
          const archived = result._tag !== "Failure";
          notifyBranchAgentResult({
            ok: true,
            title: gt`Branch ${{ branch }} mergeada em ${{ base }}`,
            description: archived
              ? gt`A thread foi encerrada.`
              : gt`A thread não foi encerrada porque o agente dela ainda está rodando.`,
          });
        });
      },
    });
  };
  return useStableCallback((request: BranchAgentRequest) => {
    void run(request);
  });
}
