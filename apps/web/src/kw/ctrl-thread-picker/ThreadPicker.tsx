import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createThreadPicker,
  threadPickerWindow,
  type ThreadPickerCommand,
  type ThreadPickerLists,
  type ThreadPickerView,
} from "@t3tools/client-runtime/state/thread-list";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";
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
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { SidebarThreadRow } from "~/components/sidebar/SidebarThreadRow";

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

type RowProps = Pick<
  ComponentProps<typeof SidebarThreadRow>,
  | "layout"
  | "project"
  | "projectDisplayName"
  | "projectIconFallbacks"
  | "environmentLabel"
  | "environmentMachine"
  | "providerEntryByInstanceId"
  | "multiplePullRequestsSupported"
  | "timestampFormat"
  | "wokeAt"
>;

const noop = () => {};
const noPanel = () => false;
const reveal = (node: HTMLDivElement | null) => node?.scrollIntoView({ block: "center" });

export function ThreadPicker(
  props: ThreadPickerLists & {
    current: EnvironmentThreadShell | null;
    rows: readonly SidebarListItem[];
    projectOf: (thread: EnvironmentThreadShell) => string;
    rankOf: (project: string) => number;
    rowProps: (thread: EnvironmentThreadShell) => RowProps;
    onNavigate: (ref: ScopedThreadRef) => void;
  },
) {
  const gt = useGT();
  const container = usePortalContainer();
  const [picker] = useState(createThreadPicker);
  const [view, show] = useState<ThreadPickerView | null>(null);
  const read = useStableCallback(() => ({
    ...inSidebarOrder(props, props.rows),
    projectOf: props.projectOf,
    rankOf: props.rankOf,
  }));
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
  const currentKey = props.current && keyOf(props.current);
  const snoozed = view?.group.status === "snoozed";
  const settled = view?.group.status === "settled";
  return (
    <>
      <div ref={listen} aria-live="polite" aria-atomic="true" className="sr-only">
        {view && `${labels[view.group.status]} · ${view.thread.title}`}
      </div>
      {view &&
        createPortal(
          <div className="pointer-events-none fixed inset-0 z-[130] grid grid-cols-1 place-items-center bg-black/15 p-3">
            <div className="flex h-[34rem] max-h-[calc(100dvh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl">
              <div className="flex shrink-0 items-center gap-1 border-b p-2 text-xs font-medium">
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
              <div
                key={view.group.status}
                role="listbox"
                aria-label={labels[view.group.status]}
                className="min-h-0 flex-1 overflow-hidden bg-sidebar px-2 pb-1.5 text-sidebar-foreground"
              >
                {threadPickerWindow(view, snoozed || settled ? 29 : 15).map(
                  ({ key, start, count, threads }) => {
                    const first = props.rowProps(threads[0]!);
                    const title = first.projectDisplayName ?? first.project?.title;
                    return (
                      <div key={key} role="group" aria-label={title} className="not-first:mt-1">
                        {title && (
                          <div className="sticky top-0 z-20 flex h-8 items-center gap-1.5 bg-sidebar px-(--sidebar-row-content-inset) text-xs font-medium">
                            {first.project && (
                              <ProjectFavicon
                                project={first.project}
                                fallbackProjects={first.projectIconFallbacks ?? []}
                                className="size-3.5 shrink-0"
                              />
                            )}
                            <span dir="auto" className="min-w-0 truncate">
                              {title}
                            </span>
                            <span className="ms-auto font-normal tabular-nums text-sidebar-muted-foreground">
                              {count}
                            </span>
                          </div>
                        )}
                        {threads.map((thread, offset) => {
                          const index = start + offset;
                          const selected = index === view.index;
                          const current = currentKey === keyOf(thread);
                          return (
                            <div
                              key={keyOf(thread)}
                              ref={selected ? reveal : undefined}
                              role="option"
                              aria-label={thread.title}
                              aria-selected={selected}
                              aria-current={current || undefined}
                              aria-posinset={index + 1}
                              aria-setsize={view.group.threads.length}
                              className="relative scroll-mt-8 rounded-lg ps-5 aria-selected:after:absolute aria-selected:after:inset-0 aria-selected:after:z-10 aria-selected:after:rounded-lg aria-selected:after:bg-primary/10 aria-selected:after:inset-ring-1 aria-selected:after:inset-ring-primary/55"
                            >
                              {current && (
                                <CheckIcon className="absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-primary" />
                              )}
                              <ul
                                inert
                                className="[&_[data-sidebar-row]]:bg-transparent [&_[data-sidebar-row]]:ring-0"
                              >
                                <SidebarThreadRow
                                  {...(offset === 0 ? first : props.rowProps(thread))}
                                  preview
                                  thread={thread}
                                  variant={snoozed || settled ? "slim" : "card"}
                                  variantAction={
                                    snoozed ? "unsnooze" : settled ? "unsettle" : "settle"
                                  }
                                  settlementSupported={false}
                                  snoozeSupported={false}
                                  pinningSupported={false}
                                  isPinned={thread.pinnedAt != null}
                                  dropVerb={null}
                                  dragOverPinned={false}
                                  sweepAction={null}
                                  snoozedUntil={snoozed ? (thread.snoozedUntil ?? null) : null}
                                  isActive={selected}
                                  isRouteThread={current}
                                  readOpensPullRequestsInRightPanel={noPanel}
                                  jumpLabel={null}
                                  onThreadClick={noop}
                                  onThreadActivate={noop}
                                  onStartRename={noop}
                                  onRenameTitleChange={noop}
                                  onCommitRename={noop}
                                  onCancelRename={noop}
                                  isRenaming={false}
                                  renamingTitle=""
                                  onContextMenu={noop}
                                  onSettle={noop}
                                  onActionSweepStart={noop}
                                  onUnsettle={noop}
                                  onSnooze={noop}
                                  onUnsnooze={noop}
                                  onUnpin={noop}
                                  onAcknowledgeWoke={noop}
                                />
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    );
                  },
                )}
              </div>
              <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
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
