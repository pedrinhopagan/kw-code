import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { filePreviewKind } from "@t3tools/shared/filePreview";
import { useGT } from "gt-react";

import { useFileUrl } from "~/components/files/useFileUrl";
import { toastManager } from "~/components/ui/toast";
import { ensureLocalApi } from "~/localApi";

export function browserMedia(name: string) {
  return ["image", "video", "audio", "pdf"].includes(filePreviewKind({ name }));
}

export function useOpenBrowserFile(environmentId: EnvironmentId | null) {
  const fileUrl = useFileUrl(environmentId);
  const gt = useGT();
  return (cwd: string, name: string, resolvePath: () => Promise<string>) => {
    if (!fileUrl || !browserMedia(name)) return;
    return () =>
      void resolvePath()
        .then((path) => fileUrl(cwd, path, "inline"))
        .then((url) => ensureLocalApi().shell.openExternal(url))
        .catch(() =>
          toastManager.add({ type: "error", title: gt`Unable to open file in browser` }),
        );
  };
}
