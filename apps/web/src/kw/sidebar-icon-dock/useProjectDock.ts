import { arrayMove } from "@dnd-kit/sortable";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "~/hooks/useLocalStorage";

const DockEntry = Schema.Struct({
  project: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  draftId: Schema.NullOr(Schema.String),
});
const DockEntries = Schema.Array(DockEntry);
export type DockEntry = typeof DockEntry.Type;
export type DockOpened = { threadId: string; draftId: string | null };

const PROJECT_DOCK_KEY = "t3code:sidebar:project-dock:v2";
export const SCRATCH_DOCK_ENTRY = "scratch";
const SEED_ENVIRONMENT = "b57fa5a9-e5fc-4d43-bd4c-d5ab04fc55cb";
const SEED_PROJECTS: ReadonlyArray<DockEntry> = [
  { project: SCRATCH_DOCK_ENTRY, threadId: null, draftId: null },
  ...[
    "mcp:bee2d1de-57e7-4f28-963b-f15b85c33ca9",
    "9434c321-020d-4727-8699-6c811e0ec148",
    "ba38730a-057f-4242-8a6f-da8f4228fd49",
    "mcp:5637ed1d-15bd-4736-a46d-df74c909781b",
    "8eed351a-76c0-46e3-9115-30dee0af0ad1",
    "3983948f-1299-442f-8457-08c8ee4e2357",
  ].map((id) => ({ project: `${SEED_ENVIRONMENT}:${id}`, threadId: null, draftId: null })),
];

export function useProjectDock() {
  const [entries, setEntries] = useLocalStorage(PROJECT_DOCK_KEY, SEED_PROJECTS, DockEntries);
  return {
    entries,
    has: (project: string) => entries.some((entry) => entry.project === project),
    track: (project: string, opened: DockOpened | null) =>
      setEntries((current) => {
        const entry = {
          project,
          threadId: opened?.threadId ?? null,
          draftId: opened?.draftId ?? null,
        };
        return current.some((existing) => existing.project === project)
          ? current.map((existing) => (existing.project === project ? entry : existing))
          : [...current, entry];
      }),
    unpin: (project: string) =>
      setEntries((current) => current.filter((entry) => entry.project !== project)),
    move: (project: string, over: string) =>
      setEntries((current) => {
        const from = current.findIndex((entry) => entry.project === project);
        const to = current.findIndex((entry) => entry.project === over);
        return from < 0 || to < 0 || from === to ? current : arrayMove([...current], from, to);
      }),
  };
}

export type ProjectDock = ReturnType<typeof useProjectDock>;

export function withoutDockDrafts<Id extends string>(
  draftIds: readonly Id[],
  entries: readonly DockEntry[],
): readonly Id[] {
  const docked = new Set(entries.flatMap((entry) => (entry.draftId ? [entry.draftId] : [])));
  return draftIds.some((draftId) => docked.has(draftId))
    ? draftIds.filter((draftId) => !docked.has(draftId))
    : draftIds;
}

export const ICON_DOCK_ATTRIBUTE = "data-kw-icon-dock";

export function pointerOverIconDock(point: { x: number; y: number }): boolean {
  return document.elementFromPoint(point.x, point.y)?.closest(`[${ICON_DOCK_ATTRIBUTE}]`) != null;
}
