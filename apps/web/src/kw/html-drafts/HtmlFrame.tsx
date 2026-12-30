import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import {
  FILE_PREVIEW_SCROLL_SCRIPT,
  HTML_RENDER_ESCAPE_SCRIPT,
  HTML_RENDER_SELECTION_SCRIPT,
} from "@t3tools/shared/htmlRender";
import { HistoryIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState, type ComponentPropsWithoutRef, type RefObject } from "react";

import { toastManager } from "~/components/ui/toast";
import { randomUUID } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import sandbox from "./sandbox.js?raw";
import { openDraft } from "./store";

type Props = ComponentPropsWithoutRef<"iframe"> & {
  src: string;
  sandbox: "allow-scripts allow-forms" | "allow-scripts allow-forms allow-popups allow-downloads";
  ref: RefObject<HTMLIFrameElement | null>;
  scope: string | undefined;
};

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

export function HtmlFrame({ scope, ...props }: Props) {
  if (!scope || props.src.startsWith("data:")) return <iframe {...props} sandbox={props.sandbox} />;
  return <DraftFrame key={scope} scope={scope} {...props} />;
}

function DraftFrame({ scope, ref, onLoad, ...props }: Props & { scope: string }) {
  const gt = useGT();
  const [nonce, setNonce] = useState(randomUUID);
  const [fallback, setFallback] = useState(false);
  const [history, setHistory] = useState<{
    versions: { id: string; time: number }[];
    recover: (id: string) => Promise<void>;
  }>();
  const { src, title } = props;
  const srcDoc = '<!doctype html><script data-preview="' + nonce + '">' + sandbox + "</script>";
  const attach = (frame: HTMLIFrameElement | null) => {
    if (!frame) return;
    ref.current = frame;
    const view = frame.ownerDocument.defaultView ?? window;
    const controller = new AbortController();
    let warned = false;
    const failed = () => {
      if (warned) return;
      warned = true;
      toastManager.add({
        type: "error",
        timeout: 0,
        title: gt`Could not save HTML changes`,
        description: gt`Local storage is unavailable or full. Try again after freeing space or allowing storage.`,
      });
    };
    const start = async (port: MessagePort) => {
      const url = new URL(src, window.location.href);
      const response = await fetch(url, { signal: controller.signal, redirect: "error" });
      if (!response.ok || !/^text\/html\b/i.test(response.headers.get("content-type") ?? ""))
        throw new Error("HTML unavailable");
      const html = await response.text();
      const revision = fileContentRevision(original(html));
      const draft = await openDraft(scope, revision).catch(() => {
        failed();
        return null;
      });
      if (controller.signal.aborted) return;
      const conflict = () => {
        toastManager.add({
          type: "warning",
          timeout: 0,
          title: gt`Another window changed this review. Your changes were saved separately.`,
        });
      };
      draft?.connect(port, failed, conflict);
      frame.dataset.ready = "";
      port.postMessage({
        html: withBase(html, url),
        fragment: url.hash,
        values: draft?.values,
        enabled: !!draft,
      });
      if (draft && draft.previous.length > 0) {
        setHistory({
          versions: draft.previous,
          recover: async (id) => {
            try {
              await draft.recover(id);
              delete frame.dataset.ready;
              setHistory(undefined);
              setNonce(randomUUID());
            } catch {
              failed();
            }
          },
        });
      }
    };
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data !== nonce || !event.ports[0]) return;
      view.removeEventListener("message", receive);
      void start(event.ports[0]).catch(() => {
        if (controller.signal.aborted) return;
        failed();
        setFallback(true);
      });
    };
    view.addEventListener("message", receive);
    return () => {
      ref.current = null;
      controller.abort();
      view.removeEventListener("message", receive);
    };
  };
  return (
    <>
      <iframe
        {...props}
        sandbox={props.sandbox}
        ref={attach}
        srcDoc={fallback ? undefined : srcDoc}
        onLoad={(event) => {
          if (fallback || event.currentTarget.dataset.ready !== undefined) onLoad?.(event);
        }}
      />
      {history && !props.inert ? (
        <div className="absolute right-2 bottom-2">
          <Dialog>
            <DialogTrigger
              render={<Button variant="glass" size="icon-xs" aria-label={gt`Recover changes`} />}
            >
              <HistoryIcon />
            </DialogTrigger>
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>{gt`Recover changes`}</DialogTitle>
                <DialogDescription>{gt`Allow this version of ${{ file: title }} to read a saved copy’s answers and attachments? Choose a copy only if you trust the file. Your current changes will be kept separately.`}</DialogDescription>
              </DialogHeader>
              <div className="flex max-h-64 flex-col gap-1 overflow-auto">
                {history.versions.map(({ id, time }) => (
                  <Button key={id} variant="outline" onClick={() => void history.recover(id)}>
                    {new Date(time).toLocaleString()}
                  </Button>
                ))}
              </div>
            </DialogPopup>
          </Dialog>
        </div>
      ) : null}
    </>
  );
}
