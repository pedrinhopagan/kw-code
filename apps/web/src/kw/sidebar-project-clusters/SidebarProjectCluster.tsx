import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ChevronRightIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { SortableSidebarMarker } from "~/components/sidebar/SidebarListMarkers";
import { cn } from "~/lib/utils";
import { type ProjectClusterMarker, threadKeyOf } from "./projectClusters.logic";
import {
  type ProjectClusterSnoozeProps,
  SidebarProjectClusterSnooze,
} from "./SidebarProjectClusterSnooze";

type FaviconProject = ComponentProps<typeof ProjectFavicon>["project"];

export function SidebarProjectCluster(props: {
  marker: ProjectClusterMarker;
  threads: readonly EnvironmentThreadShell[];
  collapsed: boolean;
  projectByKey: ReadonlyMap<string, FaviconProject>;
  displayNameByKey: ReadonlyMap<string, string>;
  iconFallbacksByKey: ReadonlyMap<string, ReadonlyArray<FaviconProject>>;
  localLastVisitedAtById: Readonly<Record<string, string>>;
  onToggle: () => void;
  onContextMenu: (position: { x: number; y: number }, source: ContextMenuSource) => void;
  snooze: Omit<ProjectClusterSnoozeProps, "snoozed">;
}) {
  const first = props.threads[0];
  if (!first) return null;
  const scope = `${first.environmentId}:${first.projectId}`;
  const project = props.projectByKey.get(scope);
  const fallbackProjects = props.iconFallbacksByKey.get(scope);
  return (
    <SidebarProjectClusterHeader
      marker={props.marker}
      label={props.displayNameByKey.get(scope) ?? project?.title ?? ""}
      icon={
        project ? (
          <ProjectFavicon
            project={project}
            {...(fallbackProjects ? { fallbackProjects } : {})}
            className="size-3.5 shrink-0"
          />
        ) : null
      }
      count={props.threads.length}
      collapsed={props.collapsed}
      dot={resolveSidebarFolderDot(
        props.threads.map((thread) => ({
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(
            thread.lastVisitedAt,
            props.localLastVisitedAtById[threadKeyOf(thread)],
          ),
        })),
      )}
      onToggle={props.onToggle}
      onContextMenu={(event) => {
        event.preventDefault();
        props.onContextMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
      }}
      snooze={
        <SidebarProjectClusterSnooze
          {...props.snooze}
          snoozed={props.marker.startsWith("project:snoozed:")}
          threads={props.threads}
        />
      }
    />
  );
}

function SidebarProjectClusterHeader(props: {
  marker: ProjectClusterMarker;
  label: string;
  icon: ReactNode;
  count: number;
  collapsed: boolean;
  dot: "attention" | "failed" | "unread" | "working" | null;
  onToggle: () => void;
  onContextMenu: (event: MouseEvent) => void;
  snooze: ReactNode;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      className="group/cluster relative"
      data-testid="sidebar-project-cluster"
    >
      <button
        type="button"
        data-sidebar-row={props.marker}
        aria-expanded={!props.collapsed}
        onClick={props.onToggle}
        onContextMenu={props.onContextMenu}
        className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-sidebar-foreground/70 transition-transform",
            !props.collapsed && "rotate-90",
          )}
        />
        {props.icon}
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-sidebar-foreground/90">
          {props.label}
        </span>
        {props.collapsed && props.dot ? (
          <span
            className={cn("size-1.5 shrink-0 rounded-full", CLUSTER_DOT_CLASS_NAME[props.dot])}
          />
        ) : null}
        <span className="shrink-0 text-xs tabular-nums text-sidebar-muted-foreground group-hover/cluster:invisible group-has-data-popup-open/cluster:invisible">
          {props.count}
        </span>
      </button>
      {props.snooze}
    </SortableSidebarMarker>
  );
}

const CLUSTER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;
