import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, CloudIcon, GitBranchIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { filterBranchBaseOptions, type BranchBaseOption } from "./ThreadDetailsBranch.logic";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";

interface ThreadDetailsBranchBasePickerProps {
  readonly baseBranch: string;
  readonly autoBaseBranch: string | null;
  readonly prBaseBranch: string | null;
  readonly options: ReadonlyArray<BranchBaseOption>;
  readonly disabled: boolean;
  readonly onSelect: (branch: string | null) => void;
}

export function ThreadDetailsBranchBasePicker(props: ThreadDetailsBranchBasePickerProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const overridden = props.autoBaseBranch !== null && props.baseBranch !== props.autoBaseBranch;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={props.disabled}
        render={
          <ThreadDetailsControl
            part="meta"
            tone="muted"
            className="max-w-[45%] min-w-0 shrink justify-start"
            aria-label={gt`Escolher a branch base`}
          />
        }
      >
        <GitBranchIcon className="size-3 shrink-0" aria-hidden />
        <span className="truncate">{props.baseBranch}</span>
        {overridden ? <span className="size-1 shrink-0 rounded-full bg-info" aria-hidden /> : null}
        <ChevronDownIcon className="size-3 shrink-0 opacity-60" aria-hidden />
      </PopoverTrigger>
      <PopoverPopup
        side="bottom"
        align="start"
        padding="none"
        className="before:hidden"
        collisionAvoidance={{ side: "shift", align: "shift" }}
      >
        {open ? (
          <BasePickerContent
            {...props}
            onDone={(branch) => {
              setOpen(false);
              if (branch !== undefined) props.onSelect(branch);
            }}
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}

function BasePickerContent(
  props: ThreadDetailsBranchBasePickerProps & {
    readonly onDone: (branch: string | null | undefined) => void;
  },
) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rows = filterBranchBaseOptions(props.options, query);
  const local = rows.filter((row) => !row.remoteOnly);
  const remote = rows.filter((row) => row.remoteOnly);
  const ordered = [...local, ...remote];
  const active = Math.min(activeIndex, Math.max(ordered.length - 1, 0));

  const choose = (name: string) => {
    props.onDone(name === props.autoBaseBranch ? null : name);
  };

  const renderRow = (row: BranchBaseOption) => {
    const index = ordered.indexOf(row);
    const selected = row.name === props.baseBranch;
    return (
      <button
        key={`${row.remoteOnly ? "remote" : "local"}:${row.name}`}
        type="button"
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => choose(row.name)}
        className={cn(
          "mx-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
          index === active ? "bg-accent text-foreground" : "text-foreground/85",
        )}
      >
        {row.remoteOnly ? (
          <CloudIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        ) : (
          <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate">{row.name}</span>
        {row.name === props.prBaseBranch ? (
          <span className="shrink-0 text-2xs text-muted-foreground/80">{gt`PR`}</span>
        ) : null}
        {row.isDefault ? (
          <span className="shrink-0 text-2xs text-muted-foreground/80">{gt`Padrão`}</span>
        ) : null}
        <CheckIcon
          className={cn("size-3.5 shrink-0", selected ? "text-foreground" : "invisible")}
          aria-hidden
        />
      </button>
    );
  };

  return (
    <div className="flex max-h-(--available-height) w-72 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border/70 px-3">
        <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActiveIndex(Math.min(Math.max(active + step, 0), ordered.length - 1));
              return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            const row = ordered[active];
            if (row) choose(row.name);
          }}
          placeholder={gt`Buscar branches…`}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1" style={{ maxHeight: "18rem" }}>
        {ordered.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {gt`Nenhuma branch encontrada.`}
          </p>
        ) : (
          <>
            {local.length > 0 ? (
              <BranchGroup label={gt`Locais`} count={local.length}>
                {local.map(renderRow)}
              </BranchGroup>
            ) : null}
            {remote.length > 0 ? (
              <BranchGroup label={gt`Só no remoto`} count={remote.length}>
                {remote.map(renderRow)}
              </BranchGroup>
            ) : null}
          </>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-border/70 px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {gt`↑↓ navega · Enter escolhe`}
        </span>
        {props.autoBaseBranch !== null && props.baseBranch !== props.autoBaseBranch ? (
          <Button type="button" variant="ghost" size="xs" onClick={() => props.onDone(null)}>
            {gt`Voltar para ${{ base: props.autoBaseBranch }}`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function BranchGroup(props: {
  readonly label: string;
  readonly count: number;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="pb-1">
      <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-2xs font-medium tracking-wide text-muted-foreground/80 uppercase">
        {props.label}
        <span className="tabular-nums">{props.count}</span>
      </div>
      {props.children}
    </div>
  );
}
