import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react";
import { use, type ReactNode } from "react";

import { ProviderInstanceIcon, providerTextColor } from "~/components/chat/ProviderInstanceIcon";
import { ThreadWorkspaceMutationIdProvider } from "~/components/chat/ThreadWorkspaceReaders";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { ThreadWorkspace } from "~/hooks/useWorkspaceRevision";
import { cn } from "~/lib/utils";
import { KeptByThread } from "~/kw/kept-threads/KeptByThread";
import type { ProviderInstanceEntry } from "~/providerInstances";

import { HandoffModelPickContext, type PickModel } from "./handoffModelPickContext";

export function TimelineContexts(props: {
  readonly workspace: ThreadWorkspace;
  readonly pickModel: PickModel | null;
  readonly threadKey: string;
  readonly embedded: boolean;
  readonly children: ReactNode;
}) {
  return (
    <ThreadWorkspaceMutationIdProvider workspace={props.workspace}>
      <HandoffModelPickContext value={props.pickModel}>
        <KeptByThread threadKey={props.threadKey} embedded={props.embedded}>
          {props.children}
        </KeptByThread>
      </HandoffModelPickContext>
    </ThreadWorkspaceMutationIdProvider>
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
