import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { parseFileUrlHref, splitFilePathPosition } from "@t3tools/shared/fileLinks";
import { fileBasename } from "@t3tools/shared/path";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import { isTerminalUrl } from "@t3tools/terminal-ghostty/links";

import { openFileLinkFromChat } from "~/components/files/FilePreviewDialog";
import { useFileContextMenu } from "~/fileContextMenu";
import { isHtmlDocument } from "./html";
import { browserMedia, useOpenBrowserFile } from "./useOpenBrowserFile";

function terminalFile(target: string) {
  const uri = parseFileUrlHref(target);
  return uri
    ? { path: safeDecodeURIComponent(uri.path), line: splitFilePathPosition("", uri.hash).line }
    : splitFilePathPosition(target);
}

export function canMiddleClickTerminalLink(text: string) {
  if (isTerminalUrl(text)) return true;
  const { path } = terminalFile(text);
  return isHtmlDocument(path) || browserMedia(path);
}

export function useTerminalFileLink(threadRef: ScopedThreadRef, cwd: string) {
  const { environmentId } = threadRef;
  const menu = useFileContextMenu(environmentId);
  const openBrowserFile = useOpenBrowserFile(environmentId);
  return (target: string, event: MouseEvent) => {
    if (event.button !== 1 && (event.metaKey || event.ctrlKey)) return false;
    const { path, line } = terminalFile(target);
    if (event.button !== 1) {
      openFileLinkFromChat(threadRef, path, line);
    } else if (menu.capabilities.canOpenDefault) {
      if (isHtmlDocument(path)) {
        const filePath = fileBasename(path);
        void menu.activate("open", {
          environmentId,
          filePath,
          workspaceRoot: path.slice(0, -filePath.length),
        });
      } else {
        openBrowserFile(cwd, path, async () => path)?.();
      }
    }
    return true;
  };
}
