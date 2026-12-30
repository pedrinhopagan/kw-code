import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { use, useState } from "react";

import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import { listenForPageDismissal } from "./dismissPage";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

export function usePageExplorer(threadRef: ScopedThreadRef, isHtml: boolean) {
  const fullPage = useRightPanelStore(
    (state) =>
      isHtml && selectThreadRightPanelState(state.byThreadKey, threadRef).maximized === true,
  );
  const [open, setOpen] = useState(false);
  const background = use(BackgroundThreadContext);
  const listen = (panel: HTMLDivElement | null) =>
    panel ? listenForPageDismissal(panel, threadRef) : undefined;
  return fullPage
    ? { open, toggle: () => setOpen((value) => !value), ref: background ? undefined : listen }
    : null;
}
