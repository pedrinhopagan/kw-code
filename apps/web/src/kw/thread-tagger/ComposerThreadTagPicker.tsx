import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import {
  AtSignIcon,
  CheckIcon,
  ChevronRightIcon,
  CirclePauseIcon,
  FolderIcon,
  LoaderIcon,
  MoonIcon,
  PinIcon,
  SearchIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { useDelegatedUnderParent, useProjects, useQuietThreadShells } from "~/state/entities";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import {
  TAG_QUICK_ACTIONS,
  buildTagThreadRows,
  filterTagThreadRows,
  groupTagThreadRows,
  quickActionKeys,
  tagProjectKey,
  tagThreadKey,
  type TagQuickAction,
  type TagThreadRow,
  type TagThreadState,
} from "./ComposerThreadTagPicker.logic";

export type TaggedThreadRef = ScopedThreadRef & { readonly title: string };

interface ComposerThreadTagPickerProps {
  readonly environmentId: EnvironmentId;
  readonly activeThreadId: ThreadId | null;
  readonly activeProjectId: ProjectId | null;
  readonly taggedThreadKeys: ReadonlySet<string>;
  readonly onTag: (refs: readonly TaggedThreadRef[]) => void;
}

const STATE_DOT: Record<TagThreadState, string> = {
  working: "bg-info",
  idle: "bg-success",
  snoozed: "bg-muted-foreground/70",
  settled: "bg-muted-foreground/30",
};

const QUICK_ICON: Record<TagQuickAction, ReactNode> = {
  project: <FolderIcon className="size-3.5" />,
  idle: <CirclePauseIcon className="size-3.5" />,
  working: <LoaderIcon className="size-3.5" />,
  snoozed: <MoonIcon className="size-3.5" />,
  pinned: <PinIcon className="size-3.5" />,
};

export function ComposerThreadTagPicker(props: ComposerThreadTagPickerProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt`Marcar conversas`}
                data-composer-thread-tag-trigger="true"
              />
            }
          />
        }
        label={gt`Marcar outras conversas`}
      >
        <AtSignIcon />
      </SharedTooltipTrigger>
      <PopoverPopup
        {...composerFloatingLayerProps}
        side="top"
        align="start"
        padding="none"
        className="before:hidden"
        collisionAvoidance={{ side: "shift", align: "shift" }}
        touchBackdrop
      >
        {open ? <TagPickerContent {...props} onDone={() => setOpen(false)} /> : null}
      </PopoverPopup>
    </Popover>
  );
}

function TagPickerContent(props: ComposerThreadTagPickerProps & { readonly onDone: () => void }) {
  const gt = useGT();
  const threads = useQuietThreadShells();
  const projects = useProjects();
  const delegatedUnderParent = useDelegatedUnderParent();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [snoozedOpen, setSnoozedOpen] = useState(false);

  const now = useNowMinute();
  const rows = buildTagThreadRows({
    threads,
    projects,
    delegatedUnderParent,
    excludeKey:
      props.activeThreadId === null
        ? null
        : tagThreadKey(props.environmentId, props.activeThreadId),
    now,
  });
  const currentProjectKey =
    props.activeProjectId === null
      ? null
      : tagProjectKey(props.environmentId, props.activeProjectId);
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  const projectsByKey = new Map(
    projects
      .filter((project) => !project.isScratch)
      .map((project) => [tagProjectKey(project.environmentId, project.id), project]),
  );
  const groups = groupTagThreadRows(filterTagThreadRows(rows, query));

  const quickLabels: Record<TagQuickAction, string> = {
    project: gt`Deste projeto`,
    idle: gt`Paradas`,
    working: gt`Trabalhando`,
    snoozed: gt`Adiadas`,
    pinned: gt`Fixadas`,
  };
  const stateLabels: Record<TagThreadState, string> = {
    working: gt`Trabalhando`,
    idle: gt`Paradas`,
    snoozed: gt`Adiadas`,
    settled: gt`Concluídas`,
  };

  const isTagged = (key: string) => props.taggedThreadKeys.has(key);
  const toggle = (key: string) => {
    if (isTagged(key)) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleGroup = (keys: readonly string[]) => {
    const candidates = keys.filter((key) => !isTagged(key));
    if (candidates.length === 0) return;
    setSelected((current) => {
      const next = new Set(current);
      const allSelected = candidates.every((key) => next.has(key));
      for (const key of candidates) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };
  const commit = (keys: Iterable<string>) => {
    const refs = [...keys].flatMap((key) => {
      const row = rowsByKey.get(key);
      return row && !isTagged(key)
        ? [{ environmentId: row.environmentId, threadId: row.threadId, title: row.title }]
        : [];
    });
    if (refs.length === 0) return;
    props.onTag(refs);
    props.onDone();
  };

  const selectedCount = selected.size;

  return (
    <div
      className="flex max-h-(--available-height) w-screen max-w-96 flex-col overflow-hidden bg-muted/40"
      data-composer-thread-tag-picker="true"
    >
      <div className="flex items-center gap-2 border-b border-border/70 px-3">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (selectedCount > 0) {
              commit(selected);
              return;
            }
            const first = groups[0]?.rows.find((row) => !isTagged(row.key));
            if (first) commit([first.key]);
          }}
          placeholder={gt`Buscar conversas…`}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
        />
      </div>

      <div className="flex items-center gap-1 border-b border-border/70 px-2.5 py-1.5">
        {TAG_QUICK_ACTIONS.map((action) => {
          const keys = quickActionKeys(rows, action, currentProjectKey).filter(
            (key) => !isTagged(key),
          );
          const active = keys.length > 0 && keys.every((key) => selected.has(key));
          return (
            <SharedTooltipTrigger
              key={action}
              label={quickLabels[action]}
              render={
                <button
                  type="button"
                  aria-label={quickLabels[action]}
                  aria-pressed={active}
                  disabled={keys.length === 0}
                  onClick={() => toggleGroup(keys)}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-xs transition-colors",
                    "disabled:cursor-not-allowed disabled:opacity-40",
                    active
                      ? "border-primary/50 bg-primary/12 text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-accent/70 hover:text-foreground",
                  )}
                />
              }
            >
              {active ? <CheckIcon className="size-3.5 text-primary" /> : QUICK_ICON[action]}
              <span className="tabular-nums">{keys.length}</span>
            </SharedTooltipTrigger>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1" style={{ maxHeight: "20rem" }}>
        {groups.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {query.trim() ? gt`Nenhuma conversa encontrada.` : gt`Nenhuma outra conversa aberta.`}
          </p>
        ) : (
          groups.map((group) => {
            const collapsible = group.state === "snoozed" && query.trim() === "";
            const collapsed = collapsible && !snoozedOpen;
            const heading = (
              <>
                <span className={cn("size-1.5 rounded-full", STATE_DOT[group.state])} />
                {stateLabels[group.state]}
                <span className="tabular-nums">{group.rows.length}</span>
              </>
            );
            return (
              <div key={group.state} className="pb-1">
                {collapsible ? (
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() => setSnoozedOpen((open) => !open)}
                    className="flex w-full items-center gap-2 px-3 pt-2 pb-1 text-left text-2xs font-medium tracking-wide text-muted-foreground/80 uppercase hover:text-foreground"
                  >
                    {heading}
                    <ChevronRightIcon
                      className={cn("size-3 transition-transform", !collapsed && "rotate-90")}
                    />
                  </button>
                ) : (
                  <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-2xs font-medium tracking-wide text-muted-foreground/80 uppercase">
                    {heading}
                  </div>
                )}
                {collapsed
                  ? null
                  : group.rows.map((row) => (
                      <TagRow
                        key={row.key}
                        row={row}
                        checked={selected.has(row.key)}
                        tagged={isTagged(row.key)}
                        project={projectsByKey.get(row.projectKey) ?? null}
                        taggedLabel={gt`já marcada`}
                        onToggle={() => toggle(row.key)}
                      />
                    ))}
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-border/70 bg-background/40 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {selectedCount === 0
            ? gt`Clique para escolher · Enter marca a primeira`
            : selectedCount === 1
              ? gt`1 conversa selecionada`
              : gt`${selectedCount} conversas selecionadas`}
        </span>
        {selectedCount > 0 ? (
          <Button type="button" variant="ghost" size="xs" onClick={() => setSelected(new Set())}>
            {gt`Limpar`}
          </Button>
        ) : null}
        <Button
          type="button"
          size="xs"
          disabled={selectedCount === 0}
          onClick={() => commit(selected)}
        >
          <AtSignIcon />
          {selectedCount > 1 ? gt`Marcar ${selectedCount}` : gt`Marcar`}
        </Button>
      </div>
    </div>
  );
}

function TagRow(props: {
  readonly row: TagThreadRow;
  readonly checked: boolean;
  readonly tagged: boolean;
  readonly project: EnvironmentProject | null;
  readonly taggedLabel: string;
  readonly onToggle: () => void;
}) {
  const { row, checked, tagged } = props;
  const on = checked || tagged;
  return (
    <button
      type="button"
      disabled={tagged}
      onClick={props.onToggle}
      className={cn(
        "group mx-1 flex w-[calc(100%-0.5rem)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors",
        "hover:bg-accent/70 disabled:cursor-default disabled:hover:bg-transparent",
        checked && "bg-primary/8",
      )}
    >
      <span
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
          on
            ? "border-primary bg-primary text-primary-foreground"
            : "border-input bg-background group-hover:border-foreground/40",
          tagged && "opacity-50",
        )}
      >
        {on ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("flex min-w-0 items-center gap-1.5", tagged && "opacity-60")}>
          {props.project ? (
            <ProjectFavicon project={props.project} className="size-3.5 shrink-0" />
          ) : null}
          {row.attention ? <span className="size-1.5 shrink-0 rounded-full bg-warning" /> : null}
          <span className="truncate text-sm leading-snug">{row.title}</span>
          {row.pinned ? <PinIcon className="size-3 shrink-0 text-muted-foreground/70" /> : null}
        </span>
      </span>
      {tagged ? (
        <span className="shrink-0 text-2xs text-muted-foreground/80">{props.taggedLabel}</span>
      ) : null}
    </button>
  );
}
