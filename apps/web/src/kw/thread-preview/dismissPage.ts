import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { readHtmlRenderKeyDown } from "@t3tools/shared/htmlRender";

import { ESCAPE_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { postMessageFrom } from "~/components/files/BrowserDocumentFrame";
import { closeRightPanel } from "~/lib/closeRightPanel";
import { requestWorkspaceContentFocus } from "~/lib/workspaceFocus";

export function listenForPageDismissal(panel: HTMLElement, threadRef: ScopedThreadRef) {
  const doc = panel.ownerDocument;
  const view = doc.defaultView;
  if (!view) return;
  const dismiss = (event: Event) => {
    if (event.defaultPrevented || doc.fullscreenElement || doc.querySelector(ESCAPE_LAYER_SELECTOR))
      return;
    event.preventDefault();
    closeRightPanel(threadRef, null);
    requestWorkspaceContentFocus(doc);
  };
  const onKey = (event: KeyboardEvent) => {
    if (
      event.key === "Escape" &&
      !event.isComposing &&
      event.keyCode !== 229 &&
      !event.repeat &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      dismiss(event);
    }
  };
  const onMouse = (event: MouseEvent) => {
    if (event.button === 3) dismiss(event);
  };
  const onMessage = (event: MessageEvent) => {
    const key = readHtmlRenderKeyDown(event.data)?.key;
    if (key !== "Escape" && key !== "BrowserBack") return;
    const frame = panel.querySelector<HTMLIFrameElement>("iframe:not([inert])");
    if (!frame || event.source !== frame.contentWindow) return;
    if (key === "Escape" && doc.activeElement !== frame) return;
    dismiss(event);
  };
  const setBack = (enabled: boolean) => {
    for (const frame of panel.querySelectorAll("iframe")) {
      if (frame.contentWindow)
        postMessageFrom(view, frame.contentWindow, { method: "kw/page-back", enabled });
    }
  };
  const onLoad = (event: Event) => {
    if (event.target instanceof view.HTMLIFrameElement) setBack(true);
  };
  doc.addEventListener("keydown", onKey);
  view.addEventListener("mouseup", onMouse);
  view.addEventListener("message", onMessage);
  panel.addEventListener("load", onLoad, true);
  setBack(true);
  return () => {
    setBack(false);
    panel.removeEventListener("load", onLoad, true);
    view.removeEventListener("message", onMessage);
    view.removeEventListener("mouseup", onMouse);
    doc.removeEventListener("keydown", onKey);
  };
}
