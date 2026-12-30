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

export function expandProjectCluster(storedIds: readonly string[], clusterId: string) {
  if (!isProjectClusterCollapsed(storedIds, clusterId)) return storedIds;
  const id = projectClusterStoredId(clusterId);
  return clusterId.startsWith(SNOOZED_CLUSTER_PREFIX)
    ? [...storedIds, id]
    : storedIds.filter((stored) => stored !== id);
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

function clusterMembersByProject(input: {
  list: readonly EnvironmentThreadShell[];
  isOutlined: (threadKey: string) => boolean;
  projectOf: (thread: EnvironmentThreadShell) => string;
}): Map<string, EnvironmentThreadShell[]> {
  const members = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of input.list) {
    if (input.isOutlined(threadKeyOf(thread))) continue;
    const project = input.projectOf(thread);
    const group = members.get(project);
    if (group) group.push(thread);
    else members.set(project, [thread]);
  }
  return members;
}

export function clusteredProjects(input: {
  list: readonly EnvironmentThreadShell[];
  section: SidebarSection;
  isOutlined: (threadKey: string) => boolean;
  projectOf: (thread: EnvironmentThreadShell) => string;
}): string[] {
  return [...clusterMembersByProject(input)].flatMap(([project, members]) =>
    members.length < minProjectClusterThreads(input.section) ? [] : [project],
  );
}

export function clusterRowsByProject(input: {
  list: readonly EnvironmentThreadShell[];
  section: SidebarSection;
  isOutlined: (threadKey: string) => boolean;
  projectOf: (thread: EnvironmentThreadShell) => string;
  rowsOf: (list: readonly EnvironmentThreadShell[], section: SidebarSection) => SidebarListItem[];
  collapsedIds: ReadonlyArray<string>;
  routeRowThreadKey: string | null;
  rankOf?: (project: string) => number;
}): SidebarListItem[] {
  const { list, section, projectOf, rankOf } = input;
  const members = clusterMembersByProject(input);
  const clusters: { project: string; rows: SidebarListItem[] }[] = [];
  const loose: SidebarListItem[] = [];
  for (const thread of list) {
    const key = threadKeyOf(thread);
    if (input.isOutlined(key)) {
      loose.push(...input.rowsOf([thread], section));
      continue;
    }
    const project = projectOf(thread);
    const cluster = members.get(project)!;
    if (cluster.length < minProjectClusterThreads(section)) {
      loose.push({ kind: "thread", key, section });
      continue;
    }
    if (cluster[0] !== thread) continue;
    const clusterId = `${section}:${project}`;
    const collapsed = isProjectClusterCollapsed(input.collapsedIds, clusterId);
    const rows: SidebarListItem[] = [
      { kind: "marker", marker: `${PROJECT_MARKER_PREFIX}${clusterId}` },
      ...cluster.map((member): SidebarListItem => {
        const memberKey = threadKeyOf(member);
        return {
          kind: "thread",
          key: memberKey,
          section,
          ...(collapsed && memberKey !== input.routeRowThreadKey ? { hidden: true as const } : {}),
        };
      }),
    ];
    if (rankOf) clusters.push({ project, rows });
    else loose.push(...rows);
  }
  if (!rankOf) return loose;
  const ranked = clusters
    .map((cluster, index) => ({ ...cluster, rank: rankOf(cluster.project), index }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index);
  return [...ranked.flatMap((cluster) => cluster.rows), ...loose];
}

export function nextProjectClusterOrder(input: {
  order: ReadonlyArray<string>;
  clustered: ReadonlyArray<string>;
  ended: ReadonlyArray<string>;
}): ReadonlyArray<string> {
  const kept = input.order.filter((project) => !input.ended.includes(project));
  const added = input.clustered.filter((project) => !kept.includes(project));
  return kept.length === input.order.length && added.length === 0
    ? input.order
    : [...kept, ...added];
}

export function sectionProjectClusters(
  items: readonly SidebarListItem[],
  clusterId: string,
): { project: string; shown: string[] } {
  const section = clusterId.slice(0, clusterId.indexOf(":") + 1);
  return {
    project: clusterId.slice(section.length),
    shown: items.flatMap((item) =>
      item.kind === "marker" &&
      isProjectClusterMarker(item.marker) &&
      projectClusterId(item.marker).startsWith(section)
        ? [projectClusterId(item.marker).slice(section.length)]
        : [],
    ),
  };
}

export function moveProjectCluster(input: {
  order: ReadonlyArray<string>;
  items: readonly SidebarListItem[];
  clusterId: string;
  delta: -1 | 1;
}): ReadonlyArray<string> {
  const { project, shown } = sectionProjectClusters(input.items, input.clusterId);
  const index = shown.indexOf(project);
  const neighbor = index < 0 ? undefined : shown[index + input.delta];
  if (neighbor === undefined) return input.order;
  return input.order.map((entry) =>
    entry === project ? neighbor : entry === neighbor ? project : entry,
  );
}

export function projectClusterMembers(input: {
  items: readonly SidebarListItem[];
  markerIndex: number;
  threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  projectOf: (thread: EnvironmentThreadShell) => string;
  collapsedIds: ReadonlyArray<string>;
}): { threads: EnvironmentThreadShell[]; collapsed: boolean } {
  const marker = input.items[input.markerIndex];
  const threads: EnvironmentThreadShell[] = [];
  if (marker?.kind !== "marker" || !isProjectClusterMarker(marker.marker)) {
    return { threads, collapsed: false };
  }
  const clusterId = projectClusterId(marker.marker);
  const collapsed = isProjectClusterCollapsed(input.collapsedIds, clusterId);
  const clusterProject = clusterId.slice(clusterId.indexOf(":") + 1);
  for (const next of input.items.slice(input.markerIndex + 1)) {
    if (next.kind !== "thread" || next.group !== undefined) break;
    const thread = input.threadByKey.get(next.key);
    if (!thread || input.projectOf(thread) !== clusterProject) break;
    threads.push(thread);
  }
  return { threads, collapsed };
}
