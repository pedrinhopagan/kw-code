import type { MouseEvent } from "react";
import { isElementOfAnyWindow } from "~/lib/ownerWindow";
import { HTML_RENDER_FULLSCREEN_PARAM } from "@t3tools/shared/htmlRender";
import { filePreviewKind } from "@t3tools/shared/filePreview";

export function isHtmlDocument(file: string | { name: string; mimeType?: string }) {
  return filePreviewKind(typeof file === "string" ? { name: file } : file) === "html";
}

export function pagePreviewUrl(src: string) {
  const url = URL.parse(src, window.location.href);
  if (!url || !url.pathname.includes("/api/assets/")) return src;
  url.searchParams.set(HTML_RENDER_FULLSCREEN_PARAM, "");
  return url.href;
}

export function middleClickedFilePath(event: MouseEvent) {
  if (event.button !== 1 || event.defaultPrevented) return;
  for (const node of event.nativeEvent.composedPath()) {
    if (!isElementOfAnyWindow(node)) continue;
    const path = node.getAttribute("data-item-path");
    if (path) return path;
  }
}
