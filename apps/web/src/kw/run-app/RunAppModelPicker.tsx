import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { DatabaseIcon } from "lucide-react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { useServerConfigs } from "~/state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import {
  resolveEffectiveRunAppModelChoice,
  supportsRunAppAgent,
  type RunAppModelChoice,
} from "./runAppModels.logic";

export function RunAppModelPicker(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly choice: RunAppModelChoice | null;
  readonly onChange: (choice: RunAppModelChoice) => void;
  readonly showLabel?: boolean;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(props.environmentId);
  const serverConfig = useServerConfigs().get(props.environmentId);
  const providers = useEnvironmentProvidersIgnoringCheckedAt().get(props.environmentId);
  const entries =
    serverConfig === undefined
      ? []
      : providerInstanceEntriesFor(providers ?? [], serverConfig.settings, props.projectId).filter(
          supportsRunAppAgent,
        );
  const effective = resolveEffectiveRunAppModelChoice(props.choice, entries);
  if (effective === null || entries.length === 0) return null;
  const providerSnapshots = entries.map((entry) => entry.snapshot);
  const label = gt`Agente de ambiente`;

  const picker = (
    <ProviderModelPicker
      environmentId={props.environmentId}
      activeInstanceId={effective.instanceId}
      model={effective.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={getCustomModelOptionsByInstance(
        settings,
        providerSnapshots,
        effective.instanceId,
        effective.model,
      )}
      size="xs"
      popupAlign="end"
      triggerClassName="size-6 shrink-0 p-0 [&>span:last-child]:hidden"
      triggerDetail={label}
      triggerIcon={<DatabaseIcon className="size-3.5" aria-hidden />}
      popupHeader={
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
          <DatabaseIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium">{label}</span>
          <span className="truncate text-xs text-muted-foreground">
            {gt`Prepara banco e sobe o app (Alt+R)`}
          </span>
        </div>
      }
      onInstanceModelChange={(instanceId, model) => props.onChange({ instanceId, model })}
    />
  );

  if (!props.showLabel) return picker;

  return (
    <div className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground">
      {picker}
      <span>{effective.model}</span>
    </div>
  );
}
