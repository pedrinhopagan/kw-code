import "./ready.css";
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
import { createPortal } from "react-dom";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isRecentThreadSwitcherOpen } from "~/components/recentThreads/recentThreadVisitsStore";
import { useSidebar } from "~/components/ui/sidebar";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isPreviewFocused } from "~/lib/previewFocus";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { isInsideKeybindingCapture } from "~/shortcuts/dispatcher";

const CTRL_HOLD_MS = 350;

type PreCommand = "settle" | "delete";
const preCommands = new Map<string, PreCommand>([
  ["Tab", "settle"],
  ["Escape", "delete"],
] as const);

const pickerKeys = new Map<string, ThreadPickerCommand>([
  ["ArrowUp", "pickerUp"],
  ["ArrowDown", "pickerDown"],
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
  if (folders) {
    return {
      ...lists,
      activeThreads: folders.flatMap((folder) => [...folder.threads, ...folder.hiddenThreads]),
    };
  }
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const list of [
    lists.pinnedThreads,
    lists.activeThreads,
    lists.workingThreads,
    lists.snoozedThreads,
  ]) {
    for (const thread of list) {
      byKey.set(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)), thread);
    }
  }
  const ordered: Record<"pinned" | "active" | "working" | "snoozed", EnvironmentThreadShell[]> = {
    pinned: [],
    active: [],
    working: [],
    snoozed: [],
  };
  for (const row of rows) {
    if (row.kind !== "thread" || row.section === "settled") continue;
    const thread = byKey.get(row.key);
    if (thread) ordered[row.section].push(thread);
  }
  return {
    pinnedThreads: ordered.pinned,
    activeThreads: ordered.active,
    workingThreads: ordered.working,
    snoozedThreads: ordered.snoozed,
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
  onCommand: (command: PreCommand, thread: EnvironmentThreadShell) => void;
  onNavigate: (ref: ScopedThreadRef) => void;
  enabled: boolean;
}) {
  const { open, isMobile, openMobile, setOpen, setOpenMobile } = useSidebar();
  const [picker] = useState(createThreadPicker);
  const restore = useRef<((cancelled: boolean) => void) | null>(null);
  const show = useStableCallback((row: ThreadPickerRow | null) => {
    if (row && !restore.current) {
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
  const current = useStableCallback(() => props.current);
  const runCommand = useStableCallback(props.onCommand);
  const enabled = useStableCallback(() => props.enabled);
  const send = useStableCallback((command: ThreadPickerCommand) => {
    const ref = picker.handle(command, { current: props.current, read: props.read, show });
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
    let readyAt: number | null = null;
    let consumed: string | null = null;
    let timer: number | undefined;
    let cue: HTMLElement | null = null;
    const available = () =>
      enabled() &&
      !isInsideKeybindingCapture(doc.activeElement) &&
      !isCommandPaletteOpen() &&
      !isRecentThreadSwitcherOpen() &&
      !isModelPickerOpen(doc) &&
      !isTerminalFocused(doc) &&
      !isPreviewFocused(doc) &&
      !doc.activeElement?.closest('[role="dialog"],[role="alertdialog"],[role="menu"]');
    const showCue = () => {
      if (!available()) return;
      const panel = doc.querySelector<HTMLElement>('[data-slot="sidebar-inset"]');
      const field = panel?.querySelector<HTMLElement>('[data-slot="composer-host"]');
      cue = field?.checkVisibility() ? field : panel;
      cue?.setAttribute("data-thread-picker-ready", "");
    };
    const clearReady = () => {
      readyAt = null;
      win.clearTimeout(timer);
      cue?.removeAttribute("data-thread-picker-ready");
      cue = null;
    };
    const cancel = () => {
      clearReady();
      if (picker.isOpen()) send("pickerCancel");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat && consumed === event.key) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.key === "Control") {
        if (
          !event.repeat &&
          !event.defaultPrevented &&
          !event.isComposing &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          enabled() &&
          !picker.isOpen()
        ) {
          clearReady();
          readyAt = event.timeStamp + CTRL_HOLD_MS;
          timer = win.setTimeout(showCue, Math.max(0, readyAt - win.performance.now()));
        }
        return;
      }
      if (!picker.isOpen()) {
        if (readyAt === null) return;
        const ready = event.timeStamp >= readyAt;
        const command = cue?.isConnected ? preCommands.get(event.key) : undefined;
        clearReady();
        if (
          !ready ||
          !event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.metaKey ||
          event.repeat ||
          event.defaultPrevented ||
          event.isComposing ||
          !available()
        )
          return;
        const thread = command && current();
        if (command && thread) {
          event.preventDefault();
          event.stopImmediatePropagation();
          consumed = event.key;
          runCommand(command, thread);
          return;
        }
        if (event.key !== "ArrowLeft") return;
        send("pickerEnter");
        if (picker.isOpen()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      if (event.key === "Shift" && event.ctrlKey) return;
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.isComposing &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === "ArrowRight") {
          send("pickerCancel");
          readyAt = event.timeStamp;
          showCue();
        }
        return;
      }
      const command =
        event.shiftKey && event.key === "ArrowUp"
          ? "pickerLeft"
          : event.shiftKey && event.key === "ArrowDown"
            ? "pickerRight"
            : pickerKeys.get(event.key);
      if (!command || !event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
        cancel();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      send(command);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === consumed) consumed = null;
      if (event.key !== "Control" || event.ctrlKey) return;
      clearReady();
      if (picker.isOpen()) send("pickerRelease");
    };
    win.addEventListener("keydown", onKeyDown, true);
    win.addEventListener("keyup", onKeyUp, true);
    win.addEventListener("pointerdown", cancel, true);
    win.addEventListener("blur", cancel);
    return () => {
      clearReady();
      picker.cancel();
      win.removeEventListener("keydown", onKeyDown, true);
      win.removeEventListener("keyup", onKeyUp, true);
      win.removeEventListener("pointerdown", cancel, true);
      win.removeEventListener("blur", cancel);
    };
  });

  return (
    <>
      <div ref={listen} aria-live="polite" aria-atomic="true" className="sr-only">
        {props.selected?.thread.title}
      </div>
      <PickerVeil open={props.selected !== null} />
    </>
  );
}

function PickerVeil({ open }: { readonly open: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const layout = anchor?.closest('[data-slot="sidebar-wrapper"]');
  return (
    <span ref={setAnchor} hidden>
      {layout
        ? createPortal(
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none fixed inset-y-0 right-0 left-(--sidebar-width) z-50 bg-background/10 backdrop-blur-xs transition-[opacity,visibility] duration-150 ease-out motion-reduce:transition-none",
                open ? "invisible opacity-0 md:visible md:opacity-100" : "invisible opacity-0",
              )}
            />,
            layout,
          )
        : null}
    </span>
  );
}
