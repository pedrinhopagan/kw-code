import type { ProjectScript } from "@t3tools/contracts/project";
import type { T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";
import { useGT } from "gt-react";
import { DownloadIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { ScriptIcon } from "~/components/projectScriptEditor";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

export function PanelScriptsList(props: {
  scripts: readonly ProjectScript[];
  importableScripts: readonly T3ProjectFileScript[];
  onRunScript: ((script: ProjectScript) => void) | undefined;
  onEditScript: (script: ProjectScript) => void;
  onImportScript: (script: T3ProjectFileScript) => void;
  onAddScript: () => void;
}) {
  const gt = useGT();
  return (
    <div
      role="group"
      aria-label={gt`Project scripts`}
      className="flex max-h-28 flex-col overflow-y-auto overscroll-contain"
    >
      {props.scripts.map((script) => (
        <div key={script.id} className="group/script relative flex min-w-0">
          <SharedTooltipTrigger
            render={
              <ThreadDetailsControl
                size="xs"
                variant="ghost"
                part="row"
                panel
                aria-label={gt`Run ${{ name: script.name }}`}
                aria-disabled={!props.onRunScript || undefined}
                onClick={() => props.onRunScript?.(script)}
              />
            }
            label={
              props.onRunScript
                ? gt`Run ${{ name: script.name }}`
                : gt`Pair this client again with permission to run terminal commands.`
            }
          >
            <ScriptIcon icon={script.icon} className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
              {script.name}
            </span>
          </SharedTooltipTrigger>
          <span className="pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 transition-opacity group-hover/script:pointer-events-auto group-hover/script:opacity-100 group-focus-within/script:pointer-events-auto group-focus-within/script:opacity-100">
            <ThreadDetailsControl
              part="icon"
              aria-label={gt`Edit ${{ name: script.name }}`}
              onClick={() => props.onEditScript(script)}
            >
              <SettingsIcon className="size-3.5 text-muted-foreground" />
            </ThreadDetailsControl>
          </span>
        </div>
      ))}
      {props.importableScripts.map((fileScript) => (
        <ThreadDetailsControl
          key={`${fileScript.name} ${fileScript.command}`}
          size="xs"
          variant="ghost"
          part="row"
          panel
          tone="muted"
          aria-label={gt({ context: "verb, import an action from t3.json" })`Import`}
          onClick={() => props.onImportScript(fileScript)}
        >
          <DownloadIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
          <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
            {fileScript.name}
          </span>
        </ThreadDetailsControl>
      ))}
      <ThreadDetailsControl
        size="xs"
        variant="ghost"
        part="row"
        panel
        tone="muted"
        aria-label={gt`Add project script`}
        onClick={props.onAddScript}
      >
        <PlusIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span className={cn("min-w-0 truncate", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
          {gt`Add project script`}
        </span>
      </ThreadDetailsControl>
    </div>
  );
}
