import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import {
  FILE_PREVIEW_SCROLL_SCRIPT,
  HTML_RENDER_ESCAPE_SCRIPT,
  HTML_RENDER_SELECTION_SCRIPT,
} from "@t3tools/shared/htmlRender";
import { isWebUrl } from "@t3tools/shared/url";

import type { useOpenLink } from "~/browser/useOpenLink";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { randomUUID } from "~/lib/utils";
import sandbox from "./sandbox.js?raw";
import { openDraft } from "./store";
import { transferReview } from "./transferReview";

export interface PageHistory {
  readonly versions: readonly { id: string; time: number }[];
  readonly recover: (id: string) => Promise<void>;
}

export interface PageHost {
  readonly composer: ComposerHandleRef | null;
  readonly openLink: ReturnType<typeof useOpenLink>;
  readonly onLoad: (frame: HTMLIFrameElement) => void;
  readonly onHistory: (history: PageHistory | undefined) => void;
  readonly onSaveFailed: () => void;
  readonly onConflict: () => void;
}

export interface PageSource {
  readonly id: string;
  readonly revision: string | undefined;
  readonly scope: string;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly src: string;
  readonly sandbox:
    | "allow-scripts allow-forms"
    | "allow-scripts allow-forms allow-popups allow-downloads";
  readonly allow: string | undefined;
  readonly loading: "eager" | "lazy" | undefined;
}

function original(html: string) {
  for (const script of [
    HTML_RENDER_SELECTION_SCRIPT,
    HTML_RENDER_ESCAPE_SCRIPT,
    FILE_PREVIEW_SCROLL_SCRIPT,
  ]) {
    if (html.endsWith(script)) html = html.slice(0, -script.length);
  }
  return html;
}

async function contentRevision(html: string) {
  if (!crypto.subtle) return fileContentRevision(html);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
  return `${html.length}:${hex.join("")}`;
}

function withBase(html: string, url: URL) {
  const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?(?:<\/script\s*>|$)/gi, "$1");
  if (
    url.protocol === "blob:" ||
    /<base\s[^>]*href=/i.test(markup) ||
    !/(?:\s(?:src|href|poster)\s*=\s*["']?|url\(\s*["']?)(?![a-z][\w+.-]*:|#|["'\s])/i.test(markup)
  )
    return html;
  const at =
    /^\s*(?:<!doctype[^>]*>\s*)?(?:<html\b[^>]*>\s*)?(?:<head\b[^>]*>)?/i.exec(html)?.[0].length ??
    0;
  const base = new URL(".", url).href.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return html.slice(0, at) + '<base href="' + base + '">' + html.slice(at);
}

async function download(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal, redirect: "error" });
  if (!response.ok || !/^text\/html\b/i.test(response.headers.get("content-type") ?? ""))
    throw new Error("HTML unavailable");
  const html = await response.text();
  return { html, revision: await contentRevision(original(html)) };
}

export type Page = ReturnType<typeof createPage>;

export function createPage(
  source: PageSource,
  doc: Document,
  firstHost: PageHost,
  onWrite: (page: { readonly id: string; readonly scope: string }) => void,
) {
  const { scope, threadRef } = source;
  const view = doc.defaultView ?? window;
  // oxlint-disable-next-line react/iframe-missing-sandbox -- the sandbox is set below, before the frame is attached
  const frame = doc.createElement("iframe");
  const url = new URL(source.src, window.location.href);
  let host = firstHost;
  let parked = false;
  let state: "loading" | "loaded" | "failed" = "loading";
  let warned = false;
  let history: PageHistory | undefined;
  let port: MessagePort | undefined;
  let controller = new AbortController();

  const saveFailed = () => {
    if (warned) return;
    warned = true;
    host.onSaveFailed();
  };
  const setHistory = (next: PageHistory | undefined) => {
    history = next;
    if (!parked) host.onHistory(next);
  };

  const onRequest = ({ data, ports }: MessageEvent) => {
    if (typeof data?.key === "string") return onWrite(source);
    if (!threadRef || (!data?.review && typeof data?.url !== "string")) return;
    if (
      frame.ownerDocument.activeElement !== frame ||
      frame.inert ||
      !view.navigator.userActivation.isActive
    ) {
      ports[0]?.postMessage("inactive", []);
      return;
    }
    if (data.review && ports[0]) {
      const reply = ports[0];
      void transferReview(data.review, threadRef, host.composer, frame).then(
        (error) => reply.postMessage(error, []),
        () => reply.postMessage("failed", []),
      );
      return;
    }
    if (typeof data.url !== "string" || !isWebUrl(data.url)) return;
    void host
      .openLink(data.url, { event: { metaKey: false, ctrlKey: data.external === true } })
      .catch(console.error);
  };

  const start = async (
    channel: MessagePort,
    contents: ReturnType<typeof download>,
    signal: AbortSignal,
  ) => {
    const { html, revision } = await contents;
    const draft = await openDraft(scope, revision).catch(() => {
      saveFailed();
      return null;
    });
    if (signal.aborted) return;
    port = channel;
    draft?.connect(channel, saveFailed, () => host.onConflict());
    channel.addEventListener("message", onRequest, { signal });
    channel.start();
    frame.dataset.ready = "";
    channel.postMessage(
      {
        html: withBase(html, url),
        fragment: url.hash,
        chat:
          threadRef && host.composer
            ? `t3code://threads/${encodeURIComponent(threadRef.environmentId)}/${encodeURIComponent(threadRef.threadId)}`
            : null,
        links: threadRef ? (source.sandbox.includes("allow-popups") ? "file" : "render") : null,
        values: draft?.values,
        enabled: !!draft,
      },
      [],
    );
    if (parked) channel.postMessage({ parked }, []);
    if (draft && draft.previous.length > 0) {
      setHistory({
        versions: draft.previous,
        recover: async (id) => {
          try {
            await draft.recover(id);
            setHistory(undefined);
            boot();
          } catch {
            saveFailed();
          }
        },
      });
    }
  };

  const boot = () => {
    controller.abort();
    controller = new AbortController();
    const { signal } = controller;
    const nonce = randomUUID();
    state = "loading";
    warned = false;
    port = undefined;
    delete frame.dataset.ready;
    let contents = source.loading === "lazy" ? undefined : download(url, signal);
    contents?.catch(() => undefined);
    const receive = (event: MessageEvent) => {
      const channel = event.ports[0];
      if (event.source !== frame.contentWindow || event.data !== nonce || !channel) return;
      view.removeEventListener("message", receive);
      contents ??= download(url, signal);
      void start(channel, contents, signal).catch(() => {
        if (signal.aborted) return;
        saveFailed();
        state = "failed";
        frame.removeAttribute("srcdoc");
      });
    };
    view.addEventListener("message", receive, { signal });
    frame.srcdoc = `<!doctype html><script data-preview="${nonce}">${sandbox}</script>`;
    frame.src = source.src;
  };

  frame.setAttribute("sandbox", source.sandbox);
  if (source.allow) frame.allow = source.allow;
  if (source.loading) frame.loading = source.loading;
  frame.addEventListener("load", () => {
    if (state !== "failed") {
      if (frame.dataset.ready === undefined) return;
      state = "loaded";
    }
    if (!parked) host.onLoad(frame);
  });
  boot();

  return {
    id: source.id,
    scope,
    revision: source.revision,
    src: source.src,
    frame,
    canPark: () => source.revision !== undefined && url.protocol !== "blob:" && state !== "failed",
    park() {
      parked = true;
      port?.postMessage({ parked }, []);
    },
    show(next: PageHost) {
      parked = false;
      host = next;
      port?.postMessage({ parked }, []);
      host.onHistory(history);
      if (state === "loaded") host.onLoad(frame);
    },
    setHost(next: PageHost) {
      host = next;
    },
    destroy() {
      controller.abort();
      port?.close();
      frame.remove();
    },
  };
}
