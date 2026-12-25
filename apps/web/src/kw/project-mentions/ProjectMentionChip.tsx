import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { parseComposerProjectLink } from "@t3tools/shared/composerTrigger";
import { useGT } from "gt-react";
import { FolderCodeIcon } from "lucide-react";

import { ContextChipPopover } from "~/components/contextChipParts";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { useProjects } from "~/state/entities";

/** Shows a `[&Name](/root)` project link as the project's logo and name. */
export function ProjectMentionChip(props: { environmentId: EnvironmentId | null; source: string }) {
  const gt = useGT();
  const projects = useProjects();
  const link = parseComposerProjectLink(props.source);
  if (!link) return props.source;
  const project = projects.find(
    (candidate) =>
      candidate.environmentId === props.environmentId &&
      candidate.workspaceRoot === link.workspaceRoot,
  );
  return (
    <ContextChipPopover
      kind="neutral"
      icon={
        project ? (
          <ProjectFavicon project={project} className="mr-0.5 size-4" />
        ) : (
          <FolderCodeIcon />
        )
      }
      label={link.title}
      accessibleLabel={gt`Project ${{ label: link.title }}`}
      copyMarkdown={props.source}
    >
      <div className="space-y-1 p-2 text-sm">
        <p className="font-medium">{link.title}</p>
        <p className="font-mono text-xs break-all text-muted-foreground" dir="ltr">
          {link.workspaceRoot}
        </p>
      </div>
    </ContextChipPopover>
  );
}
