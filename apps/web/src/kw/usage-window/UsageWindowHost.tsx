import { useAtomValue } from "@effect/atom-react";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { UsageLimitsSection } from "~/components/usage/UsageLimits";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { ThreadNotices } from "./ThreadNotices";
import { closeUsageWindow, useUsageWindowStore } from "./usageWindowStore";

const NO_HIDDEN_PROVIDERS: ReadonlySet<never> = new Set();

function useLimitsRefresh() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [refreshedAt, setRefreshedAt] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const connected = [...presentations].flatMap(([environmentId, presentation]) =>
    presentation.connection.phase === "connected" && presentation.serverConfig !== null
      ? [environmentId]
      : [],
  );
  const connectedKey = environmentIdsKey(connected);

  const refresh = (automatic: boolean) =>
    Promise.all(
      connected.map((environmentId) =>
        refreshUsageLimits(
          environmentId,
          () => refreshProviders({ environmentId, input: { limitsOnly: true, fresh: !automatic } }),
          automatic,
        ),
      ),
    ).finally(() => setRefreshedAt(Date.now()));

  const refreshAutomatically = useEffectEvent(() => void refresh(true));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server for limits as time passes and environments connect; refreshUsageLimits holds automatic reads to one every five minutes
  useEffect(() => {
    if (!connectedKey) return;
    refreshAutomatically();
    return minuteTick.subscribe(() => refreshAutomatically());
  }, [connectedKey]);

  return {
    refreshedAt,
    refreshing,
    refreshNow: () => {
      setRefreshing(true);
      void refresh(false).finally(() => setRefreshing(false));
    },
  };
}

function UsageWindowPage() {
  const gt = useGT();
  const { refreshedAt, refreshing, refreshNow } = useLimitsRefresh();
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <title>{gt`Usage`}</title>
      <header className="drag-region flex h-(--workspace-topbar-height) shrink-0 items-center gap-2 border-b border-border px-5 wco:pr-(--workspace-native-controls-inset)">
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
          <T>Usage</T>
        </h1>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Refresh limits`}
          aria-busy={refreshing}
          disabled={refreshing}
          onClick={refreshNow}
        >
          <RefreshIcon size="sm" refreshing={refreshing} />
        </Button>
      </header>
      <ScrollArea className="min-h-0 flex-1" observeContent>
        <div className="flex min-w-0 flex-col gap-6 px-5 pt-5 pb-6">
          <UsageLimitsSection
            selectedEnvironmentIds={null}
            hiddenProviders={NO_HIDDEN_PROVIDERS}
            now={refreshedAt}
          />
          <ThreadNotices />
        </div>
      </ScrollArea>
    </div>
  );
}

export function UsageWindowHost() {
  const current = useUsageWindowStore((state) => state.current);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the native window when the app shell that draws it unmounts
  useEffect(() => closeUsageWindow, []);
  if (current === null) return null;
  return createPortal(
    <OwnerWindowContext value={current.window}>
      <PortalContainerContext value={current.popups}>
        <SharedTooltipProvider>
          <UsageWindowPage />
        </SharedTooltipProvider>
      </PortalContainerContext>
    </OwnerWindowContext>,
    current.page,
  );
}
