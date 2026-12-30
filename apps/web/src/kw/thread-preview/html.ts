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
