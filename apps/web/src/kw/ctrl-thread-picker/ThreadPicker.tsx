import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createThreadPicker,
  type ThreadPickerCommand,
  type ThreadPickerLists,
  type ThreadPickerView,
} from "@t3tools/client-runtime/state/thread-list";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isRecentThreadSwitcherOpen } from "~/components/recentThreads/recentThreadVisitsStore";
import type { SidebarListItem } from "~/components/Sidebar.logic";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { usePortalContainer } from "~/components/ui/portal-container";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isPreviewFocused } from "~/lib/previewFocus";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { isInsideKeybindingCapture } from "~/shortcuts/dispatcher";
import { textDirection } from "~/textDirection";

const pickerKeys = new Map<string, ThreadPickerCommand>([
  ["ArrowUp", "pickerUp"],
  ["ArrowDown", "pickerDown"],
  ["ArrowLeft", "pickerLeft"],
  ["ArrowRight", "pickerRight"],
  ["Escape", "pickerCancel"],
]);

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function inSidebarOrder(lists: ThreadPickerLists, rows: readonly SidebarListItem[]) {
  const order = new Map<string, number>();
  for (const row of rows) if (row.kind === "thread") order.set(row.key, order.size);
  const sorted = (threads: readonly EnvironmentThreadShell[]) =>
    threads.every((thread) => order.has(keyOf(thread)))
      ? threads.toSorted((a, b) => order.get(keyOf(a))! - order.get(keyOf(b))!)
      : threads;
  return {
    pinnedThreads: sorted(lists.pinnedThreads),
    activeThreads: sorted(lists.activeThreads),
    workingThreads: sorted(lists.workingThreads),
    snoozedThreads: sorted(lists.snoozedThreads),
    settledThreads: lists.settledThreads,
  };
}

export function ThreadPicker(
  props: ThreadPickerLists & {
    current: EnvironmentThreadShell | null;
    rows: readonly SidebarListItem[];
    projectTitle: (thread: EnvironmentThreadShell) => string | null;
    onNavigate: (ref: ScopedThreadRef) => void;
  },
) {
  const gt = useGT();
  const container = usePortalContainer();
  const [picker] = useState(createThreadPicker);
  const [view, show] = useState<ThreadPickerView | null>(null);
  const read = useStableCallback(() => inSidebarOrder(props, props.rows));
  const send = useStableCallback((command: ThreadPickerCommand) => {
    const ref = picker.handle(command, {
      current: props.current,
      now: new Date().toISOString(),
      read,
      show,
    });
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
          event.repeat ||
          event.defaultPrevented ||
          event.isComposing ||
          event.altKey ||
          event.metaKey ||
          event.shiftKey ||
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
      const command = pickerKeys.get(event.key);
      if (
        !picker.isOpen() ||
        !command ||
        !event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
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

  const labels = {
    idle: gt`Idle`,
    working: gt({ context: "sidebar section" })`Working`,
    snoozed: gt({ context: "sidebar section" })`Snoozed`,
    settled: gt({ context: "sidebar section" })`Settled`,
  };
  const start = view ? Math.max(0, Math.min(view.index - 3, view.group.threads.length - 7)) : 0;
  return (
    <>
      <div ref={listen} aria-live="polite" aria-atomic="true" className="sr-only">
        {view && `${labels[view.group.status]} · ${view.thread.title}`}
      </div>
      {view &&
        createPortal(
          <div className="pointer-events-none fixed inset-0 z-[130] grid grid-cols-1 place-items-center bg-black/15 p-3">
            <div className="w-full max-w-md overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl">
              <div className="flex items-center gap-1 border-b p-2 text-xs font-medium">
                {view.groups.map(({ status, threads }) => (
                  <div
                    key={status}
                    className={cn(
                      "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1 py-1.5 text-muted-foreground",
                      status === view.group.status && "bg-primary/10 text-primary",
                      threads.length === 0 && "opacity-45",
                    )}
                  >
                    <span className="truncate">{labels[status]}</span>
                    <span className="text-2xs tabular-nums opacity-70">{threads.length}</span>
                  </div>
                ))}
              </div>
              <div role="listbox" aria-label={labels[view.group.status]} className="p-1.5">
                {view.group.threads.slice(start, start + 7).map((thread, offset) => {
                  const key = keyOf(thread);
                  const selected = offset + start === view.index;
                  return (
                    <div
                      key={key}
                      role="option"
                      aria-selected={selected}
                      aria-posinset={start + offset + 1}
                      aria-setsize={view.group.threads.length}
                      className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm aria-selected:bg-primary/20 aria-selected:font-medium aria-selected:inset-ring-1 aria-selected:inset-ring-primary/60"
                    >
                      <span className="size-3.5 shrink-0 text-primary">
                        {props.current && key === keyOf(props.current) && (
                          <CheckIcon className="size-3.5" />
                        )}
                      </span>
                      <span dir={textDirection(thread.title)} className="truncate">
                        {thread.title}
                      </span>
                      <span
                        dir="auto"
                        className="ms-auto max-w-1/3 truncate text-xs font-normal text-muted-foreground"
                      >
                        {props.projectTitle(thread)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Kbd>Ctrl</Kbd>
                  <T>Release to open</T>
                </div>
                <div className="flex items-center gap-1.5">
                  <KbdGroup>
                    <Kbd>←</Kbd>
                    <Kbd>→</Kbd>
                  </KbdGroup>
                  <span className="hidden sm:inline">{gt`Status`}</span>
                </div>
                <span className="tabular-nums">
                  {view.index + 1} / {view.group.threads.length}
                </span>
              </div>
            </div>
          </div>,
          container ?? document.body,
        )}
    </>
  );
}
