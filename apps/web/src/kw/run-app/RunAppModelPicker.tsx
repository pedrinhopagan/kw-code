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
  isRunAppEntryExhausted,
  resolveEffectiveRunAppModelChoice,
  supportsRunAppAgent,
  type RunAppModelChoice,
} from "./runAppModels.logic";

export function RunAppModelPicker(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly choice: RunAppModelChoice | null;
  readonly onChange: (choice: RunAppModelChoice) => void;
  readonly variant?: "pill" | "icon";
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
  const activeEntry = entries.find((entry) => entry.instanceId === effective.instanceId);
  const exhausted = activeEntry ? isRunAppEntryExhausted(activeEntry) : false;
  const providerSnapshots = entries.map((entry) => entry.snapshot);
  const label = gt`Agente de ambiente`;
  const variant = props.variant ?? "pill";

  return (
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
      triggerClassName={
        variant === "icon"
          ? "size-6 shrink-0 p-0 [&>span:last-child]:hidden"
          : "h-6 max-w-44 min-w-0 px-1.5 text-2xs"
      }
      triggerDetail={
        exhausted ? gt`Conta sem cota no momento; o Alt+R tenta outra conta automaticamente` : label
      }
      {...(variant === "icon"
        ? { triggerIcon: <DatabaseIcon className="size-3.5" aria-hidden /> }
        : {})}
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
}
