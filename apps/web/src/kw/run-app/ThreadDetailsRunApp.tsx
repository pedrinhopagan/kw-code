import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  PlayIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  TerminalSquareIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { focusTerminal } from "~/lib/terminalFocus";
import { useThreadDiscoveredPorts } from "~/portDiscoveryState";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import { RunAppModelPicker } from "./RunAppModelPicker";
import {
  clearRunAppThreadState,
  openUrlInSystemBrowser,
  useRunAppThreadState,
} from "./runAppWatch";
import { useRunAppModelChoice } from "./useRunAppModel";

export function ThreadDetailsRunApp(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId | null;
  readonly onRunApp: () => void;
  readonly onOpenRunAppScenario?: (() => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const [modelChoice, setModelChoice] = useRunAppModelChoice(props.environmentId);
  const [copiedKey, setCopiedKey] = useState<"login" | "error" | null>(null);
  const runState = useRunAppThreadState(threadRef);
  const liveServers = useThreadDiscoveredPorts({
    environmentId: props.environmentId,
    threadId: props.threadId,
  });
  const ensureTerminal = useTerminalUiStateStore((state) => state.ensureTerminal);

  const hasLiveServer = liveServers.length > 0;
  const isRunning = runState.status === "running";

  const openTerminal = (terminalId: string | null) => {
    if (!terminalId) return;
    ensureTerminal(threadRef, terminalId, { open: true, active: true });
    focusTerminal(threadRef, terminalId);
  };

  const copyText = (kind: "login" | "error", text: string) => {
    void writeTextToClipboard(text).then(() => {
      setCopiedKey(kind);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === kind ? null : current));
      }, 1_600);
    });
  };

  const primaryLabel = isRunning ? gt`Preparando…` : hasLiveServer ? gt`Abrir` : gt`Rodar`;

  const primaryTooltip = isRunning
    ? gt`Abrir o terminal para acompanhar a preparação do ambiente`
    : hasLiveServer
      ? gt`Abrir o servidor ativo desta conversa no navegador (Alt+R)`
      : gt`Rodar ou preparar ambiente e banco desta conversa (Alt+R)`;

  return (
    <ThreadDetailsSection
      headingId="thread-details-run-app-heading"
      title={gt`Ambiente`}
      actions={
        <RunAppModelPicker
          environmentId={props.environmentId}
          projectId={props.projectId}
          choice={modelChoice}
          onChange={setModelChoice}
          variant="pill"
        />
      }
      data-thread-details-compact-rows
    >
      <div className="flex flex-col gap-2 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <SharedTooltipTrigger
            render={
              <ThreadDetailsControl
                part="meta"
                tone="primary"
                className="h-6 min-w-0 flex-1 justify-center"
                aria-label={primaryTooltip}
                onClick={() => {
                  if (isRunning) {
                    openTerminal(runState.terminalId);
                    return;
                  }
                  props.onRunApp();
                }}
              />
            }
            label={primaryTooltip}
          >
            {isRunning ? (
              <Spinner className="size-3 shrink-0" aria-hidden />
            ) : hasLiveServer ? (
              <ExternalLinkIcon className="size-3 shrink-0" aria-hidden />
            ) : (
              <PlayIcon className="size-3 shrink-0" aria-hidden />
            )}
            <span className="truncate">{primaryLabel}</span>
            <span className="text-3xs text-muted-foreground/75">Alt+R</span>
          </SharedTooltipTrigger>

          {props.onOpenRunAppScenario ? (
            <SharedTooltipTrigger
              render={
                <ThreadDetailsControl
                  part="meta"
                  className="h-6 shrink-0"
                  aria-label={gt`Preparar cenário de dados (Alt+Shift+R)`}
                  onClick={props.onOpenRunAppScenario}
                />
              }
              label={gt`Pedir cenário de banco ou resemear (Alt+Shift+R)`}
            >
              <SlidersHorizontalIcon className="size-3 shrink-0" aria-hidden />
              <span>{gt`Cenário`}</span>
            </SharedTooltipTrigger>
          ) : null}
        </div>

        {runState.status === "running" ? (
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">{runState.step}</span>
            <ThreadDetailsControl
              part="meta"
              className="h-5 shrink-0"
              onClick={() => openTerminal(runState.terminalId)}
            >
              <TerminalSquareIcon className="size-3 shrink-0" aria-hidden />
              <span>{gt`Terminal`}</span>
            </ThreadDetailsControl>
          </div>
        ) : null}

        {runState.status === "ready" ? (
          <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left font-medium text-foreground hover:underline"
                onClick={() =>
                  void openUrlInSystemBrowser({
                    environmentId: props.environmentId,
                    url: runState.url,
                    messages,
                  })
                }
              >
                <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                <span dir="ltr" className="truncate font-mono text-2xs">
                  {runState.url}
                </span>
              </button>
              <ThreadDetailsControl
                part="icon"
                aria-label={gt`Dispensar resumo do ambiente`}
                onClick={() => clearRunAppThreadState(threadRef)}
              >
                <XIcon className="size-3 text-muted-foreground" aria-hidden />
              </ThreadDetailsControl>
            </div>
            {runState.login ? (
              <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                <span dir="ltr" className="min-w-0 flex-1 truncate font-mono text-foreground/85">
                  {runState.login}
                </span>
                <ThreadDetailsControl
                  part="icon"
                  aria-label={gt`Copiar login de teste`}
                  onClick={() => copyText("login", runState.login!)}
                >
                  {copiedKey === "login" ? (
                    <CheckIcon className="size-3 text-success" aria-hidden />
                  ) : (
                    <CopyIcon className="size-3 text-muted-foreground" aria-hidden />
                  )}
                </ThreadDetailsControl>
              </div>
            ) : null}
            {runState.summary ? (
              <p className="m-0 text-2xs leading-snug text-muted-foreground">{runState.summary}</p>
            ) : null}
          </div>
        ) : null}

        {runState.status === "error" ? (
          <div
            role="alert"
            className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-destructive/30 bg-destructive/8 px-2.5 py-2 text-xs"
          >
            <div className="flex min-w-0 items-start gap-1.5">
              <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
              <span className="min-w-0 flex-1 font-medium text-foreground">
                {runState.error.headline}
              </span>
              <ThreadDetailsControl
                part="icon"
                aria-label={gt`Fechar aviso de erro`}
                onClick={() => clearRunAppThreadState(threadRef)}
              >
                <XIcon className="size-3 text-muted-foreground" aria-hidden />
              </ThreadDetailsControl>
            </div>

            {runState.error.attempts.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-2xs text-muted-foreground">
                {runState.error.attempts.map((attempt) => (
                  <li key={attempt} className="break-words">
                    {attempt}
                  </li>
                ))}
              </ul>
            ) : null}

            {runState.error.detail ? (
              <pre
                dir="ltr"
                className="m-0 max-h-36 overflow-y-auto rounded bg-background/70 px-2 py-1.5 font-mono text-2xs leading-relaxed whitespace-pre-wrap break-words text-foreground/85"
              >
                {runState.error.detail}
              </pre>
            ) : null}

            <div className="flex items-center gap-1 pt-0.5">
              {runState.terminalId ? (
                <ThreadDetailsControl
                  part="meta"
                  className="h-5 shrink-0"
                  onClick={() => openTerminal(runState.terminalId)}
                >
                  <TerminalSquareIcon className="size-3 shrink-0" aria-hidden />
                  <span>{gt`Terminal`}</span>
                </ThreadDetailsControl>
              ) : null}
              <SharedTooltipTrigger
                render={
                  <ThreadDetailsControl
                    part="icon"
                    aria-label={copiedKey === "error" ? gt`Erro copiado` : gt`Copiar erro`}
                    onClick={() =>
                      copyText(
                        "error",
                        [runState.error.headline, ...runState.error.attempts, runState.error.detail]
                          .filter(Boolean)
                          .join("\n"),
                      )
                    }
                  />
                }
                label={copiedKey === "error" ? gt`Copiado` : gt`Copiar erro`}
              >
                {copiedKey === "error" ? (
                  <CheckIcon className="size-3 text-success" aria-hidden />
                ) : (
                  <CopyIcon className="size-3 text-muted-foreground" aria-hidden />
                )}
              </SharedTooltipTrigger>
              <ThreadDetailsControl
                part="meta"
                tone="primary"
                className="ms-auto h-5 shrink-0"
                onClick={props.onRunApp}
              >
                <RotateCcwIcon className="size-3 shrink-0" aria-hidden />
                <span>{gt`Tentar de novo`}</span>
              </ThreadDetailsControl>
            </div>
          </div>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}
