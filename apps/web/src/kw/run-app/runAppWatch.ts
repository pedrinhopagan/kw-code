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
  mergeServerUrlWithPath,
  parseRunAppTerminalMarkers,
  pickBestLiveServer,
  type RunAppTerminalMeta,
} from "./runApp.logic";

const rememberedRouteByThread = new Map<string, string>();
const activeRunTerminalByThread = new Map<string, string>();

export function getRememberedRunRoute(threadRef: ScopedThreadRef): string | null {
  return rememberedRouteByThread.get(scopedThreadKey(threadRef)) ?? null;
}

export function rememberRunRoute(threadRef: ScopedThreadRef, urlOrPath: string): void {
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
  return activeRunTerminalByThread.get(scopedThreadKey(threadRef)) ?? null;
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

export function watchRunAppTerminal(input: {
  readonly threadRef: ScopedThreadRef;
  readonly terminalId: string;
  readonly fallbackPath: string | null;
  readonly messages: MessageResolver;
  readonly onSettled?: () => void;
}): () => void {
  const { threadRef, terminalId, fallbackPath, messages, onSettled } = input;
  const { environmentId, threadId } = threadRef;
  const threadKey = scopedThreadKey(threadRef);
  activeRunTerminalByThread.set(threadKey, terminalId);

  const stops: Array<() => void> = [];
  let opened = false;
  let stopped = false;
  let latestMeta: RunAppTerminalMeta | null = null;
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
    if (activeRunTerminalByThread.get(threadKey) === terminalId) {
      activeRunTerminalByThread.delete(threadKey);
    }
    for (const stop of stops.splice(0)) stop();
    onSettled?.();
  };

  const openOnce = (url: string) => {
    if (opened || stopped) return;
    opened = true;
    rememberRunRoute(threadRef, url);
    cleanup();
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
    if (opened || stopped || latestMeta === null || pendingPortTimer !== null) return;
    const best = findTerminalBestServer();
    if (!best) return;
    const expectedPort = latestMeta.url ? extractPortFromUrl(latestMeta.url) : null;
    const waitForProbe =
      latestMeta.mode === "agent" && expectedPort !== null && best.port === expectedPort;
    const delayMs = waitForProbe ? 2_500 : 350;
    pendingPortTimer = window.setTimeout(() => {
      pendingPortTimer = null;
      if (opened || stopped || latestMeta === null) return;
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
        if (stopped || result._tag !== "Success") return;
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
        if (markers.meta) {
          latestMeta = markers.meta;
          schedulePortCheck();
        }
        if (markers.readyUrl) {
          openOnce(markers.readyUrl);
          return;
        }
        if (markers.error && !opened) {
          const message = markers.error;
          cleanup();
          toastManager.add({
            type: "error",
            title: messages(msg`Falha ao preparar o ambiente`),
            description: message,
          });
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
        if (!summary || (summary.status !== "exited" && summary.status !== "error")) return;
        if (opened) {
          cleanup();
          return;
        }
        if (summary.status === "exited" && summary.exitCode === 0 && latestMeta?.url) {
          openOnce(latestMeta.url);
          return;
        }
        cleanup();
        toastManager.add({
          type: "error",
          title: messages(msg`O terminal do app encerrou antes de abrir`),
          description: messages(msg`Veja o terminal da thread para conferir o log.`),
        });
      },
      { immediate: true },
    ),
  );

  const safetyTimer = window.setTimeout(cleanup, 180_000);
  stops.push(() => window.clearTimeout(safetyTimer));

  return cleanup;
}
