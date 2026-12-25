import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fileBasename, foldSearchText } from "@t3tools/shared/path";

import type { ComposerCommandItem } from "~/components/chat/ComposerCommandMenu";

type ProjectItem = Extract<ComposerCommandItem, { type: "project" }>;

// A trigger query cannot hold spaces, so `&semdrama` and `&sem-drama` both find "Sem Drama".
const compact = (value: string) => foldSearchText(value).replace(/[\s_-]+/gu, "");

/** Projects on this environment, best match first. A bare `&` lists them all by name. */
export function matchProjectMentionItems(
  projects: ReadonlyArray<EnvironmentProject>,
  environmentId: EnvironmentId,
  rawQuery: string,
): ProjectItem[] {
  const query = compact(rawQuery);
  // `&&` in a shell command, or `&` before punctuation, names no project.
  if (query.length > 0 && !/[\p{L}\p{N}]/u.test(query)) return [];
  const rank = (project: EnvironmentProject) => {
    const names = [compact(project.title), compact(fileBasename(project.workspaceRoot))];
    if (names.includes(query)) return 0;
    if (names.some((name) => name.startsWith(query))) return 1;
    return names.some((name) => name.includes(query)) ? 2 : 3;
  };
  return projects
    .filter(
      (project) =>
        project.environmentId === environmentId && !project.archivedAt && !project.isScratch,
    )
    .map((project) => ({ project, rank: rank(project) }))
    .filter((match) => match.rank < 3)
    .toSorted(
      (left, right) =>
        left.rank - right.rank || left.project.title.localeCompare(right.project.title),
    )
    .map(({ project }) => ({
      id: `project-mention:${project.environmentId}:${project.id}`,
      type: "project",
      project,
      label: project.title,
      description: project.workspaceRoot,
    }));
}
