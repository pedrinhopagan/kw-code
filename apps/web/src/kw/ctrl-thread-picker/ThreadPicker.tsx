import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { SidebarListItem } from "~/components/Sidebar.logic";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createThreadPicker,
  type ThreadPickerCommand,
  type ThreadPickerLists,
  type ThreadPickerRow,
} from "@t3tools/client-runtime/state/thread-list";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type RefObject, useRef, useState } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isRecentThreadSwitcherOpen } from "~/components/recentThreads/recentThreadVisitsStore";
import { useSidebar } from "~/components/ui/sidebar";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isPreviewFocused } from "~/lib/previewFocus";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { isInsideKeybindingCapture } from "~/shortcuts/dispatcher";

const pickerKeys = new Map<string, ThreadPickerCommand>([
  ["ArrowUp", "pickerUp"],
  ["ArrowDown", "pickerDown"],
  ["ArrowLeft", "pickerLeft"],
  ["ArrowRight", "pickerRight"],
  ["Escape", "pickerCancel"],
]);

export function inSidebarOrder(
  lists: ThreadPickerLists,
  rows: readonly SidebarListItem[],
  folders:
    | readonly {
        threads: readonly EnvironmentThreadShell[];
        hiddenThreads: readonly EnvironmentThreadShell[];
      }[]
    | null,
): ThreadPickerLists {
  const order = new Map<string, number>();
  for (const row of rows) if (row.kind === "thread") order.set(row.key, order.size);
  const rank = (thread: EnvironmentThreadShell) =>
    order.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))) ?? Infinity;
  const sorted = (threads: readonly EnvironmentThreadShell[]) =>
    threads.toSorted((a, b) => rank(a) - rank(b));
  return {
    pinnedThreads: sorted(lists.pinnedThreads),
    activeThreads: folders
      ? folders.flatMap((folder) => [...folder.threads, ...folder.hiddenThreads])
      : sorted(lists.activeThreads),
    workingThreads: sorted(lists.workingThreads),
    snoozedThreads: sorted(lists.snoozedThreads),
    settledThreads: lists.settledThreads,
  };
}

export function revealPickerRow(row: HTMLElement) {
  row.dataset.threadPicker = "true";
  const frame = requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
  return () => {
    cancelAnimationFrame(frame);
    delete row.dataset.threadPicker;
  };
}

export function ThreadPicker(props: {
  contentRef: RefObject<HTMLDivElement | null>;
  current: EnvironmentThreadShell | null;
  selected: ThreadPickerRow | null;
  read: () => ThreadPickerLists;
  show: (row: ThreadPickerRow | null) => void;
  onNavigate: (ref: ScopedThreadRef) => void;
  enabled: boolean;
}) {
  const { open, isMobile, openMobile, setOpen, setOpenMobile } = useSidebar();
  const [picker] = useState(createThreadPicker);
  const restore = useRef<((cancelled: boolean) => void) | null>(null);
  const read = useStableCallback(() => props.read());
  const show = useStableCallback((row: ThreadPickerRow | null) => {
    if (row && !props.selected) {
      const viewport = props.contentRef.current?.closest("[data-slot=scroll-area-viewport]");
      const scrollTop = viewport?.scrollTop ?? 0;
      const wasClosed = isMobile ? !openMobile : !open;
      const setVisible = isMobile ? setOpenMobile : setOpen;
      if (wasClosed) setVisible(true);
      restore.current = (cancelled) => {
        if (wasClosed) setVisible(false);
        if (cancelled) viewport?.scrollTo({ top: scrollTop });
      };
    }
    props.show(row);
  });
  const enabled = useStableCallback(() => props.enabled);
  const send = useStableCallback((command: ThreadPickerCommand) => {
    const ref = picker.handle(command, { current: props.current, read, show });
    if (command === "pickerCancel" || command === "pickerRelease") {
      restore.current?.(!ref);
      restore.current = null;
    }
    if (ref) props.onNavigate(ref);
  });
  const listen = useStableCallback((node: HTMLDivElement | null) => {
    const win = node?.ownerDocument.defaultView;
    if (!win) return;
    const doc = win.document;
    const cancel = () => {
      if (picker.active()) send("pickerCancel");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Control") {
        if (
          !enabled() ||
          event.repeat ||
          event.defaultPrevented ||
          event.isComposing ||
          event.altKey ||
          event.metaKey ||
          isInsideKeybindingCapture(event.target) ||
          isCommandPaletteOpen() ||
          isRecentThreadSwitcherOpen() ||
          isModelPickerOpen(doc) ||
          isTerminalFocused(doc) ||
          isPreviewFocused(doc) ||
          doc.activeElement?.closest('[role="dialog"],[role="alertdialog"],[role="menu"]')
        )
          return;
        send("pickerHold");
        return;
      }
      if (!picker.active()) return;
      if (event.key === "Shift" && event.ctrlKey) return;
      const command =
        event.shiftKey && event.key === "ArrowUp"
          ? "pickerLeft"
          : event.shiftKey && event.key === "ArrowDown"
            ? "pickerRight"
            : pickerKeys.get(event.key);
      if (
        !picker.isOpen() ||
        !command ||
        !event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.isComposing
      ) {
        cancel();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      send(command);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (picker.active() && event.key === "Control" && !event.ctrlKey) send("pickerRelease");
    };
    win.addEventListener("keydown", onKeyDown, true);
    win.addEventListener("keyup", onKeyUp, true);
    win.addEventListener("pointerdown", cancel, true);
    win.addEventListener("blur", cancel);
    return () => {
      picker.cancel();
      win.removeEventListener("keydown", onKeyDown, true);
      win.removeEventListener("keyup", onKeyUp, true);
      win.removeEventListener("pointerdown", cancel, true);
      win.removeEventListener("blur", cancel);
    };
  });

  return (
    <div ref={listen} aria-live="polite" aria-atomic="true" className="sr-only">
      {props.selected?.thread.title}
    </div>
  );
}
