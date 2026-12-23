import { create } from "zustand";

import { isElectron } from "~/env";
import {
  createPopoutContainer,
  makeNodesWithThisDocument,
  mirrorDocumentStyles,
  stylesLoaded,
  trackWindowButtons,
} from "~/threadPopoutStore";

interface UsageWindow {
  readonly name: string;
  readonly window: Window;
  readonly page: HTMLElement;
  readonly popups: HTMLElement;
  readonly stopMirroringStyles: () => void;
}

export const usageWindowSupported = isElectron;

export const useUsageWindowStore = create<{ readonly current: UsageWindow | null }>(() => ({
  current: null,
}));

let openedWindows = 0;
let opening = false;

export async function openUsageWindow(): Promise<boolean> {
  const { current } = useUsageWindowStore.getState();
  if (current !== null) {
    void window.desktopBridge?.revealThreadPopout(current.name);
    return true;
  }
  if (opening) return true;
  opening = true;
  try {
    openedWindows += 1;
    const name = `kw-usage-window:${openedWindows}`;
    await window.desktopBridge?.allowThreadPopout(name);
    const child = window.open("about:blank", name, "popup");
    if (child === null) return false;
    makeNodesWithThisDocument(child.document);
    const stopMirroringDocument = mirrorDocumentStyles(child.document);
    const stopTrackingWindowButtons = trackWindowButtons(child.document, name);
    const stopMirroringStyles = () => {
      stopMirroringDocument();
      stopTrackingWindowButtons();
    };
    const closed = new Promise<void>((resolve) => {
      child.addEventListener("pagehide", () => resolve(), { once: true });
    });
    await Promise.race([stylesLoaded(child.document), closed]);
    if (child.closed) {
      stopMirroringStyles();
      return true;
    }
    child.addEventListener("pagehide", closeUsageWindow);
    useUsageWindowStore.setState({
      current: {
        name,
        window: child,
        page: createPopoutContainer(child.document),
        popups: createPopoutContainer(child.document),
        stopMirroringStyles,
      },
    });
    return true;
  } finally {
    opening = false;
  }
}

export function closeUsageWindow(): void {
  const { current } = useUsageWindowStore.getState();
  if (current === null) return;
  useUsageWindowStore.setState({ current: null });
  current.stopMirroringStyles();
  current.window.close();
}
