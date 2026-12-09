import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { SidebarListItem, SidebarSection } from "~/components/Sidebar.logic";

export type ProjectClusterMarker = `project:${string}`;

const MIN_PROJECT_CLUSTER_THREADS = 2;
const SNOOZED_CLUSTER_PREFIX = "snoozed:";
const PROJECT_MARKER_PREFIX = "project:";

function minProjectClusterThreads(section: SidebarSection): number {
  return section === "snoozed" ? 1 : MIN_PROJECT_CLUSTER_THREADS;
}

export function projectClusterStoredId(clusterId: string): string {
  return clusterId.startsWith(SNOOZED_CLUSTER_PREFIX) ? `open:${clusterId}` : clusterId;
}

function isProjectClusterCollapsed(storedIds: ReadonlyArray<string>, clusterId: string): boolean {
  const toggled = storedIds.includes(projectClusterStoredId(clusterId));
  return clusterId.startsWith(SNOOZED_CLUSTER_PREFIX) ? !toggled : toggled;
}

export const isProjectClusterMarker = (marker: string): marker is ProjectClusterMarker =>
  marker.startsWith(PROJECT_MARKER_PREFIX);

export function projectClusterId(marker: ProjectClusterMarker): string {
  return marker.slice(PROJECT_MARKER_PREFIX.length);
}

export function threadProjectKey(
  thread: EnvironmentThreadShell,
  logicalProjectKeys: ReadonlyMap<string, string>,
): string {
  const scope = `${thread.environmentId}:${thread.projectId}`;
  return logicalProjectKeys.get(scope) ?? scope;
}

export const threadKeyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function clusterRowsByProject(input: {
  list: readonly EnvironmentThreadShell[];
  section: SidebarSection;
  isOutlined: (threadKey: string) => boolean;
  projectOf: (thread: EnvironmentThreadShell) => string;
  rowsOf: (list: readonly EnvironmentThreadShell[], section: SidebarSection) => SidebarListItem[];
  collapsedIds: ReadonlyArray<string>;
  routeRowThreadKey: string | null;
}): SidebarListItem[] {
  const { list, section, projectOf } = input;
  const members = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of list) {
    if (input.isOutlined(threadKeyOf(thread))) continue;
    const project = projectOf(thread);
    members.set(project, [...(members.get(project) ?? []), thread]);
  }
  const listed = new Set<string>();
  return list.flatMap((thread): SidebarListItem[] => {
    const key = threadKeyOf(thread);
    if (input.isOutlined(key)) return input.rowsOf([thread], section);
    const project = projectOf(thread);
    const cluster = members.get(project)!;
    if (cluster.length < minProjectClusterThreads(section)) {
      return [{ kind: "thread", key, section }];
    }
    if (listed.has(project)) return [];
    listed.add(project);
    const clusterId = `${section}:${project}`;
    const hidden =
      isProjectClusterCollapsed(input.collapsedIds, clusterId) &&
      !cluster.some((member) => threadKeyOf(member) === input.routeRowThreadKey);
    return [
      { kind: "marker", marker: `${PROJECT_MARKER_PREFIX}${clusterId}` },
      ...cluster.map((member): SidebarListItem => ({
        kind: "thread",
        key: threadKeyOf(member),
        section,
        ...(hidden ? { hidden: true as const } : {}),
      })),
    ];
  });
}

export function projectClusterMembers(input: {
  items: readonly SidebarListItem[];
  markerIndex: number;
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  projectOf: (thread: EnvironmentThreadShell) => string;
}): { threads: EnvironmentThreadShell[]; collapsed: boolean } {
  const marker = input.items[input.markerIndex];
  const threads: EnvironmentThreadShell[] = [];
  let collapsed = false;
  if (marker?.kind !== "marker" || !isProjectClusterMarker(marker.marker)) {
    return { threads, collapsed };
  }
  const clusterId = projectClusterId(marker.marker);
  const clusterProject = clusterId.slice(clusterId.indexOf(":") + 1);
  for (const next of input.items.slice(input.markerIndex + 1)) {
    if (next.kind !== "thread" || next.group !== undefined) break;
    const thread = input.threadByKey.get(next.key);
    if (!thread || input.projectOf(thread) !== clusterProject) break;
    collapsed = next.hidden === true;
    threads.push(thread);
  }
  return { threads, collapsed };
}
