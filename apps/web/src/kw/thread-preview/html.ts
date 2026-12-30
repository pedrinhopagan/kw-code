import { filePreviewKind } from "@t3tools/shared/filePreview";

export function isHtmlDocument(file: string | { name: string; mimeType?: string }) {
  return filePreviewKind(typeof file === "string" ? { name: file } : file) === "html";
}
