import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderResetCredits,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT } from "gt-react";
import { RotateCcwIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { Button } from "~/components/ui/button";
import { ResetCredits } from "~/components/usage/UsageLimits";
import { resolveThreadDetailsLimits } from "~/components/chat/ThreadDetailsUsage.logic";

const EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000;
const SNOOZE_MS = 2 * 60 * 60 * 1000;
const DISMISSED_AT_KEY = "t3.resetCreditBanner.dismissedAt";

function readDismissedAt(): number {
  const stored = Number(window.localStorage.getItem(DISMISSED_AT_KEY));
  return Number.isFinite(stored) ? stored : 0;
}

function soonestExpiry(credits: ServerProviderResetCredits): number | null {
  const dates = credits.options
    ? credits.options.flatMap((option) =>
        option.availableCount > 0 && option.expiresAt ? [Date.parse(option.expiresAt)] : [],
      )
    : credits.availableCount > 0 && credits.nextExpiresAt
      ? [Date.parse(credits.nextExpiresAt)]
      : [];
  const valid = dates.filter(Number.isFinite);
  return valid.length === 0 ? null : Math.min(...valid);
}

export function ResetCreditBanner(props: {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
}) {
  const gt = useGT();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const [dismissedAt, setDismissedAt] = useState(readDismissedAt);
  if (props.providerInstanceId === null || now - dismissedAt < SNOOZE_MS) return null;
  const limits = resolveThreadDetailsLimits(
    props.providerInstanceId,
    props.model,
    props.providers,
    props.sources,
    now,
  );
  const credits = limits?.kind === "instance" ? limits.limits.resetCredits : undefined;
  if (!credits) return null;
  const expiresAt = soonestExpiry(credits);
  if (expiresAt === null || expiresAt - now > EXPIRING_SOON_MS) return null;
  return (
    <div
      role="status"
      data-reset-credit-banner="true"
      className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-xs"
    >
      <span className="inline-flex items-center gap-1.5 font-medium text-warning-foreground">
        <RotateCcwIcon aria-hidden className="size-3.5 shrink-0" />
        {gt`Reset disponível e perto de expirar`}
      </span>
      <ResetCredits
        environmentId={props.environmentId}
        input={{ instanceId: props.providerInstanceId }}
        credits={credits}
        now={now}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={gt`Ocultar por 2 horas`}
        onClick={() => {
          const at = Date.now();
          window.localStorage.setItem(DISMISSED_AT_KEY, String(at));
          setDismissedAt(at);
        }}
      >
        <XIcon />
      </Button>
    </div>
  );
}
