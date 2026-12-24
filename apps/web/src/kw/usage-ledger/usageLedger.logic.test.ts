import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { collectLimitPools, type LimitAccount } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import { ledgerAccountNames, usageLedger } from "./usageLedger.logic";

const now = Date.parse("2026-01-01T00:00:00.000Z");
const HOUR = 3_600_000;

function limit(
  id: string,
  kind: ServerProviderUsageWindow["kind"],
  usedPercent: number,
  hours: number,
): ServerProviderUsageWindow {
  return {
    id,
    kind,
    label: id,
    usedPercent,
    resetsAt: new Date(now + hours * HOUR).toISOString(),
    windowDurationMins: kind === "session" ? 300 : 7 * 24 * 60,
  };
}

function account(
  key: string,
  driver: string,
  windows: ServerProviderUsageWindow[],
  extra: Partial<LimitAccount> = {},
): LimitAccount {
  return {
    key,
    driver: ProviderDriverKind.make(driver),
    displayName: key,
    email: `${key}@example.com`,
    plan: "Max",
    accentColor: undefined,
    environments: [{ environmentId: EnvironmentId.make("local"), label: "Local" }],
    sourceLabel: null,
    redeem: null,
    limits: { checkedAt: new Date(now).toISOString(), windows },
    ...extra,
  };
}

const ledger = (...accounts: LimitAccount[]) =>
  usageLedger(collectLimitPools(accounts, now)[0]!, now);

describe("usageLedger", () => {
  it("shows a session's own balance as locked while the weekly limit is spent", () => {
    const { rows, windows } = ledger(
      account("a", "claudeAgent", [
        limit("five_hour", "session", 20, 2),
        limit("seven_day", "weekly", 100, 48),
      ]),
    );
    const session = rows[0]!.cells[windows.findIndex((w) => w.id === "five_hour")]!;
    expect(rows[0]!.status).toBe("blocked");
    expect(session).toMatchObject({ remaining: 80, locked: true, unlock: now + 48 * HOUR });
  });

  it("lists usable accounts first, then by when they come back", () => {
    const weekly = (used: number, hours: number) => [
      limit("five_hour", "session", 0, 1),
      limit("seven_day", "weekly", used, hours),
    ];
    const { rows } = ledger(
      account("late", "claudeAgent", weekly(100, 90)),
      account("soon", "claudeAgent", weekly(100, 10)),
      account("ready", "claudeAgent", weekly(40, 50)),
    );
    expect(rows.map((row) => row.account.key)).toEqual(["ready", "soon", "late"]);
  });

  it("asks for a refresh once a reported reset has passed", () => {
    const { rows } = ledger(
      account("a", "claudeAgent", [
        limit("five_hour", "session", 100, -1),
        limit("seven_day", "weekly", 10, 48),
      ]),
    );
    expect(rows[0]!.status).toBe("stale");
  });

  it("keeps Antigravity usable while one model family has quota", () => {
    const { rows, windows } = ledger(
      account("a", "antigravity", [
        limit("gemini-5h", "session", 0, 3),
        limit("gemini-weekly", "weekly", 100, 48),
        limit("3p-5h", "session", 0, 3),
        limit("3p-weekly", "weekly", 10, 48),
      ]),
    );
    const locked = windows.flatMap((w, index) => (rows[0]!.cells[index]?.locked ? [w.id] : []));
    expect(rows[0]!.status).toBe("partial");
    expect(locked).toEqual(["gemini-5h"]);
  });
});

it("masks emails and numbers accounts that share a name", () => {
  const names = ledgerAccountNames(
    [
      account("b", "codex", [], { displayName: "Codex" }),
      account("a", "codex", [], { displayName: "Codex" }),
      account("mail", "codex", [], { displayName: null, email: "someone@example.com" }),
    ],
    "Account",
  );
  expect([...names]).toEqual([
    ["a", "Codex · 1"],
    ["b", "Codex · 2"],
    ["mail", "so•••@e•••"],
  ]);
});
