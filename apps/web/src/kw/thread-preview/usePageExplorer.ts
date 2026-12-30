import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useState } from "react";

import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

export function usePageExplorer(threadRef: ScopedThreadRef, isHtml: boolean) {
  const fullPage = useRightPanelStore(
    (state) =>
      isHtml && selectThreadRightPanelState(state.byThreadKey, threadRef).maximized === true,
  );
  const [open, setOpen] = useState(false);
  return fullPage ? { open, toggle: () => setOpen((value) => !value) } : null;
}
