import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderResetCredits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";

import "~/index.css";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import { UsageLedgerLimits } from "./UsageLedgerLimits";

const now = Date.parse("2099-01-01T00:00:00.000Z");
const HOUR = 3_600_000;

function limit(
  id: string,
  kind: ServerProviderUsageWindow["kind"],
  label: string,
  usedPercent: number,
  hours: number,
): ServerProviderUsageWindow {
  return {
    id,
    kind,
    label,
    usedPercent,
    resetsAt: new Date(now + hours * HOUR).toISOString(),
    windowDurationMins: kind === "session" ? 300 : 7 * 24 * 60,
  };
}

function provider(
  driver: string,
  instanceId: string,
  displayName: string,
  windows: ServerProviderUsageWindow[],
  resetCredits?: ServerProviderResetCredits,
): ServerProvider {
  const checkedAt = new Date(now).toISOString();
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: `${instanceId}@example.com` },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: { checkedAt, windows, ...(resetCredits ? { resetCredits } : {}) },
  };
}

it("gives each account its own row with balances and reset times", async () => {
  const providers = [
    provider(
      "codex",
      "codex",
      "Pessoal",
      [
        limit("primary", "session", "Session", 0, 0.6),
        limit("secondary", "weekly", "Weekly", 84, 53),
      ],
      { availableCount: 1 },
    ),
    provider("codex", "codex_2", "Dogama", [
      limit("primary", "session", "Session", 0, 3),
      limit("secondary", "weekly", "Weekly", 100, 53),
    ]),
    provider("claudeAgent", "claudeAgent", "Dogama", [
      limit("five_hour", "session", "Session", 10, 2),
      limit("seven_day", "weekly", "Weekly", 100, 56),
      limit("seven_day_fable", "weekly", "Weekly · Fable", 0, 56),
    ]),
    provider("claudeAgent", "claudeAgent_2", "Dogama", [
      limit("five_hour", "session", "Session", 40, 4),
      limit("seven_day", "weekly", "Weekly", 17, 142),
      limit("seven_day_fable", "weekly", "Weekly · Fable", 0, 142),
    ]),
    provider("antigravity", "antigravity", "Antigravity", [
      limit("gemini-5h", "session", "Session", 0, 4.9),
      limit("gemini-weekly", "weekly", "Weekly", 49, 52),
      limit("3p-5h", "session", "Claude and GPT session", 0, 4.9),
      limit("3p-weekly", "weekly", "Claude and GPT weekly", 95, 52),
    ]),
  ];
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <SharedTooltipProvider>
        <div data-testid="ledger" className="w-240 bg-background p-6 text-foreground">
          <UsageLedgerLimits
            now={now}
            presentations={
              new Map([
                [
                  EnvironmentId.make("primary"),
                  { entry: { target: { label: "Local" } }, serverConfig: { providers } },
                ],
              ])
            }
          />
        </div>
      </SharedTooltipProvider>
    </RegistryContext.Provider>,
  );

  const codex = screen.getByRole("table", { name: "Codex" });
  await expect.element(codex.getByRole("row", { name: /Pessoal.*16% left/ })).toBeVisible();
  await expect
    .element(codex.getByRole("row", { name: /Dogama.*Weekly limit reached.*100% locked/ }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("table", { name: "Claude Code" }).getByText("Dogama · 2"))
    .toBeVisible();
  await expect.element(codex.getByRole("button", { name: "Use reset" })).toBeVisible();
});
