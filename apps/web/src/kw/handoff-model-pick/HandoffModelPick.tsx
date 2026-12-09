import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { createContext, use, type ReactNode } from "react";

import { WorkspaceMutationIdContext } from "~/components/chat/ChatMarkdownMedia";
import { ProviderInstanceIcon, providerTextColor } from "~/components/chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { ProviderInstanceEntry } from "~/providerInstances";

type PickModel = (instanceId: ProviderInstanceId, model: string) => void;

const HandoffModelPickContext = createContext<PickModel | null>(null);

export function TimelineContexts(props: {
  readonly workspaceMutationId: string | null | undefined;
  readonly pickModel: PickModel | null;
  readonly children: ReactNode;
}) {
  return (
    <WorkspaceMutationIdContext value={props.workspaceMutationId}>
      <HandoffModelPickContext value={props.pickModel}>{props.children}</HandoffModelPickContext>
    </WorkspaceMutationIdContext>
  );
}

export function useHandoffModelPick(): PickModel | null {
  return use(HandoffModelPickContext);
}

export function PickableHandoffEndpoint(props: {
  readonly entry: ProviderInstanceEntry | undefined;
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly label: string;
  readonly showBadge: boolean;
  readonly pickModel: PickModel;
}) {
  const gt = useGT();
  const { entry, instanceId, showBadge } = props;
  const driverKind = entry?.driverKind ?? ProviderDriverKind.make(instanceId);
  const labelColor = providerTextColor(driverKind);
  const tooltip = `${entry?.displayName ?? instanceId} · ${props.label}`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={tooltip}
          className="-mx-1 inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm px-1 underline decoration-dotted decoration-from-font underline-offset-2 transition-colors hover:bg-accent/60 hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => props.pickModel(instanceId, props.model)}
        >
          <ProviderInstanceIcon
            driverKind={driverKind}
            displayName={entry?.displayName ?? instanceId}
            accentColor={entry?.accentColor}
            acpRegistryAgentId={entry?.acpRegistryAgentId}
            acpRegistryIconUrl={entry?.acpRegistryIconUrl}
            showBadge={showBadge}
            size="compact"
            iconClassName={cn(showBadge && "opacity-60")}
            indicatorBackground="var(--background)"
          />
          <span
            className={cn("truncate font-medium", labelColor.className)}
            style={labelColor.style}
          >
            {props.label}
          </span>
        </button>
      }
      label={
        <>
          <div>{tooltip}</div>
          <div className="text-muted-foreground">{gt`Clique para usar este modelo`}</div>
        </>
      }
    />
  );
}
