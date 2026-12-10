import * as Schema from "effect/Schema";
import { useEffect, useRef } from "react";
import type { SidebarListItem } from "~/components/Sidebar.logic";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { moveProjectCluster, nextProjectClusterOrder } from "./projectClusters.logic";

const PROJECT_CLUSTER_ORDER_KEY = "t3code:sidebar:project-cluster-order";
const NO_PROJECT_CLUSTER_ORDER: ReadonlyArray<string> = [];
const ProjectClusterOrder = Schema.Array(Schema.String);

export function useProjectClusterOrder(input: {
  clustered: ReadonlyArray<string>;
  open: ReadonlySet<string> | null;
}) {
  const [order, setOrder] = useLocalStorage(
    PROJECT_CLUSTER_ORDER_KEY,
    NO_PROJECT_CLUSTER_ORDER,
    ProjectClusterOrder,
  );
  const previousOpen = useRef<ReadonlySet<string> | null>(null);
  const { clustered, open } = input;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists first-seen cluster order to localStorage so later renders keep groups in place
  useEffect(() => {
    if (open === null) return;
    const before = previousOpen.current;
    previousOpen.current = open;
    const ended = before ? [...before].filter((project) => !open.has(project)) : [];
    const next = nextProjectClusterOrder({ order, clustered, ended });
    if (next !== order) setOrder(next);
  }, [clustered, open, order, setOrder]);
  const rank = new Map(order.map((project, index) => [project, index]));
  return {
    rankOf: (project: string) => rank.get(project) ?? Number.MAX_SAFE_INTEGER,
    move: (items: readonly SidebarListItem[], clusterId: string, delta: -1 | 1) =>
      setOrder((current) => moveProjectCluster({ order: current, items, clusterId, delta })),
  };
}
