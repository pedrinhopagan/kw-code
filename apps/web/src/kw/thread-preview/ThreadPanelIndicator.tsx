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
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";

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
  const surface = useRightPanelStore((state) =>
    selectActiveRightPanelSurface(state.byThreadKey, threadRef),
  );
  const m = useMessages();
  if (!surface) return null;

  const [Icon, name] = panels[surface.kind];
  const label = surface.kind === "file" ? surface.relativePath : m(name);
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="inline-flex size-4.5 shrink-0 items-center justify-center rounded bg-info/12 text-info-foreground"
        />
      }
    >
      <Icon aria-hidden className="size-3.5" />
    </SharedTooltipTrigger>
  );
}
