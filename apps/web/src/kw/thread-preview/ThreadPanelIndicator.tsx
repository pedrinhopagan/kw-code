import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, useMessages } from "gt-react";
import {
  BotIcon,
  FileDiffIcon,
  FileTextIcon,
  FolderOpenIcon,
  GlobeIcon,
  MessageSquareIcon,
  SmartphoneIcon,
  SquareTerminalIcon,
  WorkflowIcon,
} from "lucide-react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

const panels = {
  file: [FileTextIcon, msg("Files")],
  files: [FolderOpenIcon, msg("Files")],
  preview: [GlobeIcon, msg("Browser")],
  terminal: [SquareTerminalIcon, msg("Terminal")],
  device: [SmartphoneIcon, msg("Device")],
  diff: [FileDiffIcon, msg("Diff")],
  "pull-request": [PullRequestGlyph.pullRequest, msg("Pull request")],
  "pull-requests": [PullRequestGlyph.link, msg("Linked items")],
  issue: [PullRequestGlyph.link, msg("Linked items")],
  subagents: [BotIcon, msg("Subagents")],
  thread: [MessageSquareIcon, msg("Thread")],
  "linked-thread": [MessageSquareIcon, msg("Thread")],
  "workflow-run": [WorkflowIcon, msg("Workflow")],
} as const;

export function ThreadPanelIndicator({ threadRef }: { threadRef: ScopedThreadRef }) {
  const { isOpen, activeSurfaceId, surfaces } = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const m = useMessages();
  const selected = surfaces.find((surface) => surface.id === activeSurfaceId);
  const active = isOpen ? selected : undefined;
  const behind = active ? undefined : (selected ?? surfaces[0]);
  const Icon = active ? panels[active.kind][0] : MessageSquareIcon;
  const BehindIcon = behind ? panels[behind.kind][0] : MessageSquareIcon;
  const multiple = surfaces.length > 0;
  const chat = m(msg("Chat"));
  const label = multiple
    ? [active, behind, ...surfaces.filter((surface) => surface !== active && surface !== behind)]
        .map((surface) => {
          if (!surface) return chat;
          return surface.kind === "file" ? surface.relativePath : m(panels[surface.kind][1]);
        })
        .join(" · ")
    : chat;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground"
        />
      }
    >
      <span
        aria-hidden
        className={cn("relative flex size-4.5 items-center justify-center", multiple && "mr-2")}
      >
        {multiple ? (
          <BehindIcon className="absolute -right-2 top-0 size-3.5 text-muted-foreground/70 [clip-path:inset(0_0_0_42%)]" />
        ) : null}
        <span
          className={cn(
            "relative flex size-full items-center justify-center rounded",
            multiple ? "bg-info/12 text-info-foreground" : "text-muted-foreground/70",
          )}
        >
          <Icon className="size-3.5" />
        </span>
      </span>
      {surfaces.length > 1 ? (
        <span aria-hidden className="text-3xs font-medium tabular-nums">
          +{surfaces.length - 1}
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}
