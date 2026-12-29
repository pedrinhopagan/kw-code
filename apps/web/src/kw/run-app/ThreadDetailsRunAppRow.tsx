import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { ExternalLinkIcon, PlayIcon, SlidersHorizontalIcon } from "lucide-react";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { useThreadDiscoveredPorts } from "~/portDiscoveryState";
import { RunAppModelPicker } from "./RunAppModelPicker";
import { useRunAppModelChoice } from "./useRunAppModel";

export function ThreadDetailsRunAppRow(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId | null;
  readonly onRunApp?: (() => void) | undefined;
  readonly onOpenRunAppScenario?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [modelChoice, setModelChoice] = useRunAppModelChoice(props.environmentId);
  const liveServers = useThreadDiscoveredPorts({
    environmentId: props.environmentId,
    threadId: props.threadId,
  });

  if (!props.onRunApp) return null;

  const hasLiveServer = liveServers.length > 0;
  const label = hasLiveServer ? gt`Abrir ambiente` : gt`Rodar ambiente`;
  const tooltip = hasLiveServer
    ? gt`Abrir o servidor ativo desta conversa no navegador (Alt+R)`
    : gt`Rodar ou preparar ambiente e banco desta conversa (Alt+R)`;

  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <SharedTooltipTrigger
        render={
          <ThreadDetailsControl
            size="xs"
            variant="ghost"
            part="row"
            panel
            className="min-w-0 flex-1"
            aria-label={label}
            onClick={props.onRunApp}
          />
        }
        label={tooltip}
      >
        {hasLiveServer ? (
          <ExternalLinkIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        ) : (
          <PlayIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        )}
        <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>{label}</span>
        <span className="ms-auto shrink-0 text-3xs text-muted-foreground/70">Alt+R</span>
      </SharedTooltipTrigger>
      {props.onOpenRunAppScenario ? (
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              part="icon"
              aria-label={gt`Preparar cenário de dados (Alt+Shift+R)`}
              onClick={props.onOpenRunAppScenario}
            />
          }
          label={gt`Preparar banco ou cenário específico (Alt+Shift+R)`}
        >
          <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" aria-hidden />
        </SharedTooltipTrigger>
      ) : null}
      <RunAppModelPicker
        environmentId={props.environmentId}
        projectId={props.projectId}
        choice={modelChoice}
        onChange={setModelChoice}
      />
    </div>
  );
}
