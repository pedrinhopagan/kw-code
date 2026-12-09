import * as Schema from "effect/Schema";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { projectClusterStoredId } from "./projectClusters.logic";

const COLLAPSED_PROJECT_CLUSTERS_KEY = "t3code:sidebar:collapsed-project-clusters";
const NO_COLLAPSED_PROJECT_CLUSTERS: ReadonlyArray<string> = [];
const MAX_COLLAPSED_PROJECT_CLUSTERS = 200;
const CollapsedProjectClusterIds = Schema.Array(Schema.String);

export function useCollapsedProjectClusters() {
  const [collapsedIds, setCollapsedIds] = useLocalStorage(
    COLLAPSED_PROJECT_CLUSTERS_KEY,
    NO_COLLAPSED_PROJECT_CLUSTERS,
    CollapsedProjectClusterIds,
  );
  const toggle = (clusterId: string) => {
    const storedId = projectClusterStoredId(clusterId);
    setCollapsedIds((ids) =>
      ids.includes(storedId)
        ? ids.filter((id) => id !== storedId)
        : [...ids, storedId].slice(-MAX_COLLAPSED_PROJECT_CLUSTERS),
    );
  };
  return { collapsedIds, toggle };
}
