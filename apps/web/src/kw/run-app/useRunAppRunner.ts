import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectScript } from "@t3tools/contracts/project";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { isSideChatShortcutTarget } from "~/components/chat/useChatShortcuts";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { randomUUID } from "~/lib/utils";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useServerConfigs } from "~/state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import { environmentThreadDetails } from "~/state/threads";
import { previewEnvironment } from "~/state/preview";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import {
  RUN_APP_TERMINAL_PREFIX,
  extractThreadRunContext,
  mergeServerUrlWithPath,
  pickBestLiveServer,
  pickSimpleRunScript,
  type RunAppMode,
} from "./runApp.logic";
import { readStoredRunAppModelChoice, resolveRunAppCandidateRuntimes } from "./runAppModels.logic";
import { buildRunAppTerminalEnv, runAppTerminalCommand } from "./runAppTerminal";
import {
  clearRunAppThreadState,
  getActiveRunTerminalId,
  setRunAppThreadState,
  getRememberedRunRoute,
  useOpenRunApp,
  watchRunAppTerminal,
} from "./runAppWatch";

type RunProjectScript = (
  script: ProjectScript,
  options: {
    env: Record<string, string>;
    preferNewTerminal: boolean;
    rememberAsLastInvoked: boolean;
    terminalId?: string;
  },
) => Promise<string | undefined>;

export interface RunAppRunnerInput {
  readonly enabled: boolean;
  readonly embedded: boolean;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly threadRef: ScopedThreadRef | null;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly activeProject: EnvironmentProject | null;
  readonly scripts: ReadonlyArray<ProjectScript>;
  readonly preferredScriptId: string | null;
  readonly runProjectScript: RunProjectScript;
}

function isInsideBlockingModal(target: EventTarget | null): boolean {
  if (!isElementOfAnyWindow(target)) return false;
  return target.closest('[data-slot="dialog-popup"], [data-slot="alert-dialog-popup"]') !== null;
}

export function useRunAppRunner(input: RunAppRunnerInput) {
  const gt = useGT();
  const messages = useMessages();
  const view = useOwnerWindow();
  const openUrl = useOpenRunApp(input.threadRef);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const serverConfigs = useServerConfigs();
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const storeEnsureTerminal = useTerminalUiStateStore((state) => state.ensureTerminal);

  const launch = async (mode: RunAppMode, scenario?: string, external = false) => {
    const {
      enabled,
      environmentId,
      threadId,
      threadRef,
      activeThread,
      activeProject,
      scripts,
      preferredScriptId,
      runProjectScript,
    } = input;
    if (!enabled || !threadRef || !activeProject) return;

    const runningTerminalId = getActiveRunTerminalId(threadRef);
    if (runningTerminalId) {
      storeEnsureTerminal(threadRef, runningTerminalId, { open: true, active: true });
      toastManager.add({
        type: "info",
        title: gt`Ambiente já está sendo preparado`,
        description: gt`Acompanhe o progresso no terminal aberto.`,
      });
      return;
    }

    const discoveredResult = appAtomRegistry.get(
      previewEnvironment.discoveredServers({ environmentId, input: {} }),
    );
    const allLiveServers =
      discoveredResult._tag === "Success" ? discoveredResult.value.servers : [];
    const threadServers = allLiveServers.filter(
      (server) => server.terminal?.threadId === threadId || server.agent?.threadId === threadId,
    );

    if (mode === "auto" && threadServers.length > 0) {
      const best = pickBestLiveServer(threadServers);
      if (best) {
        const rememberedRoute = getRememberedRunRoute(threadRef);
        const targetUrl = mergeServerUrlWithPath(best.url, rememberedRoute);
        const opened = await openUrl(targetUrl, external);
        if (opened) {
          toastManager.add({
            type: "info",
            title: gt`Abrindo ${{ url: targetUrl }}`,
            description: gt`Servidor já ativo nesta conversa.`,
          });
        }
        return;
      }
    }

    const turnItems = appAtomRegistry.get(environmentThreadDetails.visibleTurnItemsAtom(threadRef));
    const simpleScript = pickSimpleRunScript(scripts, preferredScriptId);
    const context = extractThreadRunContext({
      threadTitle: activeThread?.title ?? null,
      projectName: activeProject.title,
      projectRoot: activeProject.workspaceRoot,
      branch: activeThread?.branch ?? null,
      worktreePath: activeThread?.worktreePath ?? null,
      scripts,
      turnItems,
      livePortsOnMachine: allLiveServers,
      scenario,
    });

    const serverConfig = serverConfigs.get(environmentId);
    const providers = providersByEnvironment.get(environmentId) ?? [];
    const projectId: ProjectId | null = activeProject.id ?? null;
    const entries =
      serverConfig === undefined
        ? []
        : providerInstanceEntriesFor(providers, serverConfig.settings, projectId);
    const storedChoice = readStoredRunAppModelChoice(environmentId);
    const candidates =
      serverConfig === undefined
        ? []
        : resolveRunAppCandidateRuntimes(storedChoice, entries, serverConfig.settings);

    const fallbackPath =
      getRememberedRunRoute(threadRef) ??
      context.lastMentionedLocalPath ??
      simpleScript?.previewUrl ??
      null;

    const terminalId = `${RUN_APP_TERMINAL_PREFIX}${randomUUID().slice(0, 8)}`;
    const initialStep = gt`Iniciando preparação do ambiente…`;
    setRunAppThreadState(threadRef, { status: "running", terminalId, step: initialStep });
    const launched = await runProjectScript(
      {
        id: "kw-run-app",
        name: gt`Rodar app`,
        command: runAppTerminalCommand(),
        icon: "play",
        runOnWorktreeCreate: false,
        stopOnSettle: true,
      },
      {
        env: buildRunAppTerminalEnv({
          mode,
          candidates,
          simpleScript,
          simplePath: fallbackPath,
          contextMarkdown: context.contextMarkdown,
          hasThreadEnvActivity: context.hasThreadEnvActivity,
          scenario,
        }),
        preferNewTerminal: true,
        rememberAsLastInvoked: false,
        terminalId,
      },
    );
    if (!launched) {
      clearRunAppThreadState(threadRef);
      return;
    }

    watchRunAppTerminal({
      threadRef,
      terminalId,
      fallbackPath,
      openUrl: (url) => openUrl(url, external),
      messages,
      initialStep,
    });
  };

  const runAuto = useStableCallback((external?: boolean) => {
    void launch("auto", undefined, external);
  });

  const runWithScenario = useStableCallback((scenario: string) => {
    void launch("agent", scenario);
  });

  const openScenario = useStableCallback(() => {
    if (!input.enabled || !input.threadRef || !input.activeProject) return;
    if (getActiveRunTerminalId(input.threadRef)) {
      runAuto();
      return;
    }
    setScenarioOpen(true);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds Alt+R and Alt+Shift+R keyboard shortcuts to the owner window while mounted
  useEffect(() => {
    if (!input.enabled || input.embedded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.code !== "KeyR") return;
      if (isSideChatShortcutTarget(event.target) || isInsideBlockingModal(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        openScenario();
      } else {
        runAuto();
      }
    };
    view.addEventListener("keydown", onKeyDown);
    return () => {
      view.removeEventListener("keydown", onKeyDown);
    };
  }, [input.enabled, input.embedded, view, openScenario, runAuto]);

  return {
    runAuto,
    runWithScenario,
    openScenario,
    scenarioOpen,
    setScenarioOpen,
  };
}
