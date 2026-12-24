import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement } from "@dnd-kit/modifiers";
import { rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { CircleCheckIcon, MonitorIcon, SquarePenIcon } from "lucide-react";
import {
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";
import {
  THREAD_CONTEXT_DROP_EVENT,
  threadContextDropTargetProps,
} from "~/components/chat/threadContextDrag";
import type { ThreadContextDropRef } from "~/components/chat/threadContextDrop.logic";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { draftPenClassName } from "~/components/sidebar/SidebarThreadRow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { composerDraftHasUserContent, DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import {
  ICON_DOCK_ATTRIBUTE,
  SCRATCH_DOCK_ENTRY,
  type DockEntry,
  type ProjectDock,
} from "./useProjectDock";

type FaviconProject = ComponentProps<typeof ProjectFavicon>["project"] & {
  environmentId: ScopedProjectRef["environmentId"];
  id: ScopedProjectRef["projectId"];
  title: string;
  isScratch?: true;
};

const DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

export function SidebarIconDock(props: {
  dock: ProjectDock;
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  settledThreadKeys: ReadonlySet<string>;
  activeThreadKey: string | null;
  activeDraftId: string | null;
  dragging: boolean;
  projectByKey: ReadonlyMap<string, FaviconProject>;
  iconFallbacksByKey: ReadonlyMap<string, ReadonlyArray<FaviconProject>>;
  localLastVisitedAtById: Readonly<Record<string, string>>;
  onNavigate: (threadRef: ScopedThreadRef) => void;
  onSettle: (threadKey: string) => void;
}) {
  const gt = useGT();
  const router = useRouter();
  const newThread = useNewThreadHandler();
  const scratch = useScratchProject();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const scratchProject =
    [...props.projectByKey.values()].find(
      (project) => project.isScratch && project.environmentId === primaryEnvironmentId,
    ) ?? null;
  const ref = useRef<HTMLDivElement>(null);
  const drafts = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const filledDraftIds = useComposerDraftStore((store) =>
    props.dock.entries
      .flatMap((entry) => (entry.draftId ? [entry.draftId] : []))
      .filter((draftId) =>
        composerDraftHasUserContent(store.getComposerDraft(DraftId.make(draftId))),
      )
      .join("\n"),
  ).split("\n");
  const handleDrop = useEffectEvent((refs: ReadonlyArray<ThreadContextDropRef>) => {
    for (const dropped of refs) {
      const thread = props.threadByKey.get(scopedThreadKey(dropped));
      if (!thread) continue;
      const projectKey = `${thread.environmentId}:${thread.projectId}`;
      const isScratch = props.projectByKey.get(projectKey)?.isScratch === true;
      props.dock.track(isScratch ? SCRATCH_DOCK_ENTRY : projectKey, {
        threadId: thread.id,
        draftId: null,
      });
    }
  });
  const entries = props.dock.entries;
  const empty = entries.length === 0;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const reorder = (event: DragEndEvent) => {
    if (event.over === null) return;
    props.dock.move(String(event.active.id), String(event.over.id));
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the dock element to thread drops from the sidebar list
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    const listener = (event: Event) =>
      handleDrop((event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail);
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    return () => target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
  }, []);
  const release = useEffectEvent((project: string) => props.dock.track(project, null));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a draft sent to a worktree is created with no worktree path and finalized away, so only the send moment shows it left the current checkout
  useEffect(() => {
    for (const entry of entries) {
      const draft = entry.draftId ? drafts[entry.draftId] : undefined;
      if (draft?.promotedTo == null) continue;
      if (draft.envMode === "local" && draft.worktreePath == null) continue;
      release(entry.project);
    }
  }, [drafts, entries]);

  const openNew = async (
    entry: DockEntry,
    project: FaviconProject | null,
    independent: boolean,
  ) => {
    const scratchEnvironmentId = project ? null : scratch.scratchEnvironmentId(null);
    const target =
      project ??
      (scratchEnvironmentId ? await scratch.openScratchProject(scratchEnvironmentId) : null);
    if (!target) return;
    const projectRef = scopeProjectRef(target.environmentId, target.id);
    if (independent) {
      const opened = await newThread(projectRef);
      if (opened?.draftId === entry.draftId) props.dock.track(entry.project, null);
      return;
    }
    const opened = await newThread(projectRef);
    if (opened) props.dock.track(entry.project, opened);
  };

  return (
    <div
      ref={ref}
      {...{ [ICON_DOCK_ATTRIBUTE]: "true" }}
      {...threadContextDropTargetProps()}
      className={cn(
        "mt-1 grid min-h-10 grid-cols-[repeat(auto-fit,minmax(2.25rem,1fr))] gap-1 rounded-lg transition-colors",
        empty && !props.dragging && "hidden",
        props.dragging &&
          "outline-1 -outline-offset-1 outline-dashed outline-sidebar-border data-thread-context-over:bg-sidebar-row-hover data-thread-context-over:outline-primary",
      )}
    >
      {empty ? (
        <div className="col-span-full flex h-10 items-center justify-center text-xs text-sidebar-muted-foreground">
          {gt`Solte aqui para fixar o projeto`}
        </div>
      ) : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToParentElement]}
        onDragEnd={reorder}
      >
        <SortableContext
          items={entries.map((entry) => entry.project)}
          strategy={rectSortingStrategy}
        >
          {entries.map((entry) => {
            const isScratch = entry.project === SCRATCH_DOCK_ENTRY;
            const project = isScratch
              ? scratchProject
              : (props.projectByKey.get(entry.project) ?? null);
            if (!project && !isScratch) return null;
            const environmentId = project?.environmentId ?? primaryEnvironmentId;
            const threadRef =
              entry.threadId && environmentId
                ? scopeThreadRef(environmentId, ThreadId.make(entry.threadId))
                : null;
            const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
            const thread = threadKey ? props.threadByKey.get(threadKey) : undefined;
            const draft = entry.draftId ? drafts[entry.draftId] : undefined;
            const openDraftId = !thread && draft && draft.promotedTo == null ? entry.draftId : null;
            const filledDraft = openDraftId !== null && filledDraftIds.includes(openDraftId);
            const open = thread
              ? (isScratch || thread.worktreePath == null) &&
                !props.settledThreadKeys.has(threadKey ?? "")
              : filledDraft || (openDraftId !== null && props.activeDraftId === openDraftId);
            const active =
              open &&
              ((thread !== undefined && props.activeThreadKey === threadKey) ||
                (openDraftId !== null && props.activeDraftId === openDraftId));
            const dot =
              thread && open
                ? resolveSidebarFolderDot([
                    {
                      ...thread,
                      lastVisitedAt: resolveThreadLastVisitedAt(
                        thread.lastVisitedAt,
                        props.localLastVisitedAtById[threadKey ?? ""],
                      ),
                    },
                  ])
                : null;
            const fallbackProjects = props.iconFallbacksByKey.get(entry.project);
            const title = isScratch ? gt`Sem projeto` : (project?.title ?? "");
            const activate = (event: ReactMouseEvent) => {
              if (event.ctrlKey || event.metaKey) void openNew(entry, project, true);
              else if (open && thread && threadRef) props.onNavigate(threadRef);
              else if (open && openDraftId)
                void router.navigate({ to: "/draft/$draftId", params: { draftId: openDraftId } });
              else void openNew(entry, project, false);
            };
            const close = () => {
              if (!open) return;
              if (thread && threadKey) props.onSettle(threadKey);
              else props.dock.track(entry.project, null);
            };
            const showMenu = async (position: { x: number; y: number }, event: ReactMouseEvent) => {
              const api = readLocalApi();
              if (!api) return;
              const clicked = await settlePromise(() =>
                api.contextMenu.show(
                  [
                    { id: "new", label: gt`Nova thread independente` },
                    ...(open ? [{ id: "close" as const, label: gt`Fechar thread` }] : []),
                    { id: "unpin", label: gt`Remover do topo`, icon: "pin-off" },
                  ],
                  position,
                  contextMenuSourceOf(event),
                ),
              );
              if (clicked._tag === "Failure") return;
              if (clicked.value === "new") void openNew(entry, project, true);
              if (clicked.value === "close") close();
              if (clicked.value === "unpin") props.dock.unpin(entry.project);
            };
            return (
              <SortableDockItem key={entry.project} id={entry.project}>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={title}
                        aria-current={active ? "page" : undefined}
                        onClick={activate}
                        onMouseDown={(event) => {
                          if (event.button === 1) event.preventDefault();
                        }}
                        onAuxClick={(event) => {
                          if (event.button !== 1) return;
                          event.preventDefault();
                          close();
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          void showMenu({ x: event.clientX, y: event.clientY }, event);
                        }}
                        className={cn(
                          "relative flex h-10 w-full cursor-pointer [&_img]:pointer-events-none items-center justify-center rounded-lg outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          open && "bg-sidebar-control-surface",
                          active && "bg-sidebar-row-active ring-1 ring-inset ring-sidebar-border",
                          dot === "unread" && "ring-1 ring-inset ring-success",
                        )}
                      />
                    }
                  >
                    {project ? (
                      <ProjectFavicon
                        project={project}
                        {...(fallbackProjects ? { fallbackProjects } : {})}
                        className={cn("size-4.5 shrink-0", !open && "opacity-50 grayscale")}
                      />
                    ) : (
                      <MonitorIcon
                        className={cn(
                          "size-4.5 shrink-0 text-sidebar-foreground",
                          !open && "opacity-50",
                        )}
                      />
                    )}
                    {open ? (
                      <span className="absolute bottom-1 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-sidebar-foreground/50" />
                    ) : null}
                    {filledDraft ? (
                      <SquarePenIcon
                        aria-hidden
                        className={cn(draftPenClassName, "absolute top-0.5 right-0.5")}
                      />
                    ) : null}
                    {dot === "unread" ? (
                      <CircleCheckIcon
                        aria-hidden
                        className="absolute top-0.5 right-0.5 size-3 text-success-foreground"
                      />
                    ) : dot ? (
                      <span
                        className={cn(
                          "absolute top-1.5 right-1.5 size-1.5 rounded-full",
                          DOT_CLASS_NAME[dot],
                        )}
                      />
                    ) : null}
                  </TooltipTrigger>
                  <TooltipPopup side="bottom" sideOffset={6}>
                    {open && thread ? `${title} · ${thread.title}` : title}
                  </TooltipPopup>
                </Tooltip>
              </SortableDockItem>
            );
          })}
        </SortableContext>
      </DndContext>
    </div>
  );
}

function SortableDockItem(props: { id: string; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn("min-w-0", isDragging && "relative z-40 opacity-80")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {props.children}
    </div>
  );
}
