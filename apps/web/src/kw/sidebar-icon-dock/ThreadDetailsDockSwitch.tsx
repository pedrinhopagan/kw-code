import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { PinIcon } from "lucide-react";

import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
  THREAD_DETAILS_PANEL_ROW_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { useProject, useServerConfigs } from "~/state/entities";
import { SCRATCH_DOCK_ENTRY, useProjectDock } from "./useProjectDock";

export function ThreadDetailsDockSwitch(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
}) {
  const gt = useGT();
  const dock = useProjectDock();
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const serverConfig = useServerConfigs().get(props.environmentId);
  const scratch =
    project !== null &&
    serverConfig !== undefined &&
    isScratchProject(project, serverConfig.scratchWorkspaceRoot);
  const key = scratch ? SCRATCH_DOCK_ENTRY : `${props.environmentId}:${props.projectId}`;
  const pinned = dock.has(key);
  return (
    <div className="border-b border-foreground/12 px-2 py-1.5">
      <label className={cn(THREAD_DETAILS_PANEL_ROW_CLASS, "flex cursor-pointer items-center")}>
        <PinIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        <span className={cn("min-w-0 flex-1 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
          {gt`Fixar projeto no topo`}
        </span>
        <Switch
          size="sm"
          checked={pinned}
          onCheckedChange={(checked) => (checked ? dock.track(key, null) : dock.unpin(key))}
        />
      </label>
    </div>
  );
}
