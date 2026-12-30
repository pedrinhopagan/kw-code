import { msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  INITIAL_TERMINAL_OUTPUT_CURSOR,
  readTerminalOutputUpdate,
  type TerminalOutputCursor,
} from "@t3tools/client-runtime/state/terminal";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isLoopbackHost } from "@t3tools/shared/preview";
import { useSyncExternalStore } from "react";

import {
  resolveExternalServerUrl,
  tunnelsEnvironmentLoopback,
} from "~/browser/browserTargetResolver";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readEnvironment } from "~/state/environments";
import { canForwardPorts, forwardPort, forwardedUrl } from "~/state/portForwards";
import { environmentPresentations } from "~/state/presentation";
import { previewEnvironment } from "~/state/preview";
import { terminalEnvironment } from "~/state/terminal";
import {
  extractPortFromUrl,
  extractTerminalCrashExcerpt,
  mergeServerUrlWithPath,
  parseRunAppTerminalMarkers,
  pickBestLiveServer,
  type RunAppErrorInfo,
  type RunAppTerminalMeta,
} from "./runApp.logic";

export type RunAppThreadState =
  | { readonly status: "idle" }
  | {
      readonly status: "running";
      readonly terminalId: string;
      readonly step: string;
    }
  | {
      readonly status: "ready";
      readonly terminalId: string | null;
      readonly url: string;
      readonly login?: string;
      readonly summary?: string;
    }
  | {
      readonly status: "error";
      readonly terminalId: string | null;
      readonly error: RunAppErrorInfo;
    };

const IDLE_STATE: RunAppThreadState = { status: "idle" };

const rememberedRouteByThread = new Map<string, string>();
const stateByThread = new Map<string, RunAppThreadState>();
const stateListeners = new Set<() => void>();

function notifyStateChange() {
  for (const listener of stateListeners) listener();
}

function subscribeState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function setRunAppThreadState(threadRef: ScopedThreadRef, next: RunAppThreadState): void {
  stateByThread.set(scopedThreadKey(threadRef), next);
  notifyStateChange();
}

export function clearRunAppThreadState(threadRef: ScopedThreadRef): void {
  const key = scopedThreadKey(threadRef);
  if (!stateByThread.has(key)) return;
  stateByThread.delete(key);
  notifyStateChange();
}

export function useRunAppThreadState(threadRef: ScopedThreadRef | null): RunAppThreadState {
  const key = threadRef ? scopedThreadKey(threadRef) : null;
  return useSyncExternalStore(
    subscribeState,
    () => (key ? (stateByThread.get(key) ?? IDLE_STATE) : IDLE_STATE),
    () => IDLE_STATE,
  );
}

export function getRememberedRunRoute(threadRef: ScopedThreadRef): string | null {
  return rememberedRouteByThread.get(scopedThreadKey(threadRef)) ?? null;
}

function rememberRunRoute(threadRef: ScopedThreadRef, urlOrPath: string): void {
  try {
    const parsed = /^https?:\/\//i.test(urlOrPath)
      ? new URL(urlOrPath)
      : new URL(urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`, "http://localhost");
    const route = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (route && route !== "/") {
      rememberedRouteByThread.set(scopedThreadKey(threadRef), route);
    }
  } catch {
    return;
  }
}

export function getActiveRunTerminalId(threadRef: ScopedThreadRef): string | null {
  const state = stateByThread.get(scopedThreadKey(threadRef));
  return state?.status === "running" ? state.terminalId : null;
}

function isRemoteEnvironment(environmentId: EnvironmentId): boolean {
  const target = readEnvironment(environmentId)?.entry.target;
  return tunnelsEnvironmentLoopback(target);
}

export async function openUrlInSystemBrowser(input: {
  readonly environmentId: EnvironmentId;
  readonly url: string;
  readonly messages: MessageResolver;
}): Promise<boolean> {
  const { environmentId, url, messages } = input;
  let targetUrl = url;
  const port = extractPortFromUrl(url);
  const remote = isRemoteEnvironment(environmentId);

  if (remote && port !== null) {
    const presentation = appAtomRegistry.get(
      environmentPresentations.presentationAtom(environmentId),
    );
    if (presentation?.connection.phase === "connected" && canForwardPorts(presentation)) {
      try {
        const forward = await forwardPort(environmentId, port, messages);
        targetUrl = forwardedUrl(forward, url);
      } catch (error) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: messages(msg`Não foi possível encaminhar a porta ${{ port }}`),
            description: thrownErrorMessage(error, messages) ?? String(error),
          }),
        );
        return false;
      }
    } else {
      targetUrl = resolveExternalServerUrl(environmentId, url);
      try {
        if (isLoopbackHost(new URL(targetUrl).hostname)) {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: messages(msg`Não foi possível abrir no navegador`),
              description: messages(
                msg`localhost:${{ port }} roda em outro ambiente e o encaminhamento de porta não está disponível.`,
              ),
            }),
          );
          return false;
        }
      } catch {
        return false;
      }
    }
  } else {
    targetUrl = resolveExternalServerUrl(environmentId, url);
  }

  const localApi = readLocalApi();
  if (localApi) {
    try {
      await localApi.shell.openExternal(targetUrl);
      return true;
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: messages(msg`Não foi possível abrir no navegador`),
          description: thrownErrorMessage(error, messages) ?? String(error),
        }),
      );
      return false;
    }
  }
  window.open(targetUrl, "_blank", "noopener,noreferrer");
  return true;
}

function buildReadyDescription(meta: RunAppTerminalMeta | null): string | undefined {
  if (!meta) return undefined;
  const parts: string[] = [];
  if (meta.login) parts.push(`Login: ${meta.login}`);
  if (meta.summary) parts.push(meta.summary);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function buildToastErrorDescription(error: RunAppErrorInfo): string | undefined {
  if (error.attempts.length > 0) {
    return error.attempts.slice(-2).join("\n");
  }
  if (error.detail) {
    return error.detail.split("\n").slice(-3).join("\n");
  }
  return undefined;
}

export function watchRunAppTerminal(input: {
  readonly threadRef: ScopedThreadRef;
  readonly terminalId: string;
  readonly fallbackPath: string | null;
  readonly messages: MessageResolver;
  readonly initialStep: string;
}): () => void {
  const { threadRef, terminalId, fallbackPath, messages, initialStep } = input;
  const { environmentId, threadId } = threadRef;
  const stops: Array<() => void> = [];
  let seenInMetadata = false;
  let stopped = false;
  let latestMeta: RunAppTerminalMeta | null = null;
  let latestStep = initialStep;
  let outputCursor: TerminalOutputCursor = INITIAL_TERMINAL_OUTPUT_CURSOR;
  let outputAccumulator = "";
  let pendingPortTimer: number | null = null;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (pendingPortTimer !== null) {
      window.clearTimeout(pendingPortTimer);
      pendingPortTimer = null;
    }
    for (const stop of stops.splice(0)) stop();
  };

  const cancel = () => {
    cleanup();
    if (getActiveRunTerminalId(threadRef) === terminalId) clearRunAppThreadState(threadRef);
  };

  const failWith = (rawError: RunAppErrorInfo) => {
    if (stopped) return;
    const error: RunAppErrorInfo = rawError.headline
      ? rawError
      : { ...rawError, headline: messages(msg`Falha ao preparar o ambiente`) };
    cleanup();
    setRunAppThreadState(threadRef, {
      status: "error",
      terminalId,
      error,
    });
    const description = buildToastErrorDescription(error);
    toastManager.add({
      type: "error",
      title: error.headline,
      ...(description ? { description } : {}),
    });
  };

  const openOnce = (url: string) => {
    if (stopped) return;
    rememberRunRoute(threadRef, url);
    cleanup();
    setRunAppThreadState(threadRef, {
      status: "ready",
      terminalId,
      url,
      ...(latestMeta?.login ? { login: latestMeta.login } : {}),
      ...(latestMeta?.summary ? { summary: latestMeta.summary } : {}),
    });
    const description = buildReadyDescription(latestMeta);
    void openUrlInSystemBrowser({ environmentId, url, messages }).then((ok) => {
      if (!ok) return;
      toastManager.add({
        type: "success",
        title: messages(msg`Abrindo ${{ url }}`),
        ...(description ? { description } : {}),
      });
    });
  };

  const findTerminalBestServer = () => {
    const result = appAtomRegistry.get(
      previewEnvironment.discoveredServers({ environmentId, input: {} }),
    );
    if (result._tag !== "Success") return null;
    const terminalServers = result.value.servers.filter(
      (server) =>
        server.terminal?.threadId === threadId && server.terminal.terminalId === terminalId,
    );
    return pickBestLiveServer(terminalServers);
  };

  const schedulePortCheck = () => {
    if (stopped || latestMeta === null || pendingPortTimer !== null) return;
    const best = findTerminalBestServer();
    if (!best) return;
    const expectedPort = latestMeta.url ? extractPortFromUrl(latestMeta.url) : null;
    const waitForProbe =
      latestMeta.mode === "agent" && expectedPort !== null && best.port === expectedPort;
    const delayMs = waitForProbe ? 2_500 : 350;
    pendingPortTimer = window.setTimeout(() => {
      pendingPortTimer = null;
      if (stopped || latestMeta === null) return;
      const latestBest = findTerminalBestServer();
      if (!latestBest) return;
      const desiredPath = latestMeta.url ?? latestMeta.path ?? fallbackPath;
      openOnce(mergeServerUrlWithPath(latestBest.url, desiredPath));
    }, delayMs);
  };

  stops.push(
    appAtomRegistry.subscribe(
      terminalEnvironment.observe({
        environmentId,
        input: { threadId, terminalId },
      }),
      (result) => {
        if (stopped || result._tag === "Initial") return;
        if (
          result._tag === "Failure" ||
          (result.value.version > 0 && result.value.status === "closed")
        ) {
          cancel();
          return;
        }
        const update = readTerminalOutputUpdate(result.value.output, outputCursor);
        outputCursor = update.cursor;
        if (update.type === "reset") {
          outputAccumulator = update.data;
        } else if (update.type === "append") {
          outputAccumulator += update.data;
        } else {
          return;
        }
        if (outputAccumulator.length > 65_536) {
          outputAccumulator = outputAccumulator.slice(-32_768);
        }
        const markers = parseRunAppTerminalMarkers(outputAccumulator);
        if (markers.step && markers.step !== latestStep) {
          latestStep = markers.step;
          setRunAppThreadState(threadRef, {
            status: "running",
            terminalId,
            step: latestStep,
          });
        }
        if (markers.meta) {
          latestMeta = markers.meta;
          schedulePortCheck();
        }
        if (markers.readyUrl) {
          openOnce(markers.readyUrl);
          return;
        }
        if (markers.error) {
          failWith(markers.error);
        }
      },
      { immediate: true },
    ),
  );

  stops.push(
    appAtomRegistry.subscribe(
      previewEnvironment.discoveredServers({ environmentId, input: {} }),
      () => {
        if (latestMeta !== null) schedulePortCheck();
      },
      { immediate: true },
    ),
  );

  stops.push(
    appAtomRegistry.subscribe(
      terminalEnvironment.metadata({ environmentId, input: null }),
      (result) => {
        if (stopped || result._tag !== "Success") return;
        const summary = result.value.find(
          (entry) => entry.threadId === threadId && entry.terminalId === terminalId,
        );
        if (!summary) {
          if (seenInMetadata) cancel();
          return;
        }
        seenInMetadata = true;
        if (summary.status !== "exited" && summary.status !== "error") return;
        if (summary.exitSignal || summary.exitCode === 130) {
          cancel();
          return;
        }
        const markers = parseRunAppTerminalMarkers(outputAccumulator);
        if (markers.error) {
          failWith(markers.error);
          return;
        }
        if (summary.status === "exited" && summary.exitCode === 0 && latestMeta?.url) {
          openOnce(latestMeta.url);
          return;
        }
        const excerpt = extractTerminalCrashExcerpt(outputAccumulator);
        const exitDetail =
          summary.exitCode !== null && summary.exitCode !== undefined
            ? `Código de saída ${summary.exitCode}`
            : "";
        failWith({
          kind: "runtime",
          headline: latestMeta?.command
            ? messages(msg`O servidor do app encerrou com erro`)
            : messages(msg`O terminal do app encerrou antes de abrir`),
          detail:
            excerpt || exitDetail || messages(msg`Veja o terminal da thread para o log completo.`),
          attempts: [],
        });
      },
      { immediate: true },
    ),
  );

  const safetyTimer = window.setTimeout(() => {
    if (stopped) return;
    failWith({
      kind: "runtime",
      headline: messages(msg`Tempo esgotado ao subir o ambiente`),
      detail:
        extractTerminalCrashExcerpt(outputAccumulator) ||
        messages(
          msg`O processo passou de 3 minutos sem responder em uma porta local. Confira o terminal.`,
        ),
      attempts: [],
    });
  }, 180_000);
  stops.push(() => window.clearTimeout(safetyTimer));

  if (stopped) for (const stop of stops.splice(0)) stop();
  return cancel;
}
