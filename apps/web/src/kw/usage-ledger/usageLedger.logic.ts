import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";

function resetMillis(window: ServerProviderUsageWindow): number | null {
  if (window.resetsAt === undefined) return null;
  const at = Date.parse(window.resetsAt);
  return Number.isFinite(at) ? at : null;
}

function windowExpired(window: ServerProviderUsageWindow, cutoff: number) {
  const at = resetMillis(window);
  return at !== null && at <= cutoff;
}

const isScoped = (window: ServerProviderUsageWindow) =>
  window.id.startsWith("seven_day_") ||
  window.modelIds !== undefined ||
  window.providerIds !== undefined;

function isGeneral(account: LimitAccount, window: ServerProviderUsageWindow) {
  if (account.driver === "claudeAgent") {
    return window.id === "five_hour" || window.id === "seven_day";
  }
  if (account.driver === "codex" && window.id === "individual") {
    return !account.limits.windows.some((w) => w.id === "primary" || w.id === "secondary");
  }
  return !isScoped(window);
}

// Antigravity meters Gemini apart from Claude and GPT: `gemini-weekly`, `3p-weekly`.
function modelFamily(account: LimitAccount, window: ServerProviderUsageWindow) {
  if (account.driver !== "antigravity") return window.id;
  const prefix = /^(.+)-[^-]+$/.exec(window.id)?.[1]?.toLowerCase();
  if (prefix) return prefix;
  return /claude|gpt/i.test(window.label) ? "3p" : "gemini";
}

function access(account: LimitAccount, expected: ReadonlySet<string> | undefined, now: number) {
  const cutoff = Math.max(now, Date.parse(account.limits.checkedAt));
  const general = account.limits.windows.filter((w) => isGeneral(account, w));
  const checks = general.length ? general : account.limits.windows;
  const incomplete =
    expected !== undefined &&
    !general.some((w) => w.kind === "monthly") &&
    ((expected.has("session") && !general.some((w) => w.kind === "session")) ||
      (expected.has("weekly") && !general.some((w) => w.kind === "weekly")));

  const independent =
    account.driver === "antigravity" ||
    account.driver === "cursor" ||
    (account.driver === "opencode" && !general.length);
  // Each family waits for its last blocker. The account can serve work as soon as any family can.
  const byFamily = independent ? new Map<string, number | "stale">() : null;
  const empty: ServerProviderUsageWindow[] = [];
  let stale = false;
  let blockedUntil = 0;
  for (const w of checks) {
    const expired = windowExpired(w, cutoff);
    const spent = !expired && w.usedPercent >= 100;
    if (spent) empty.push(w);
    const until = spent ? (resetMillis(w) ?? Infinity) : 0;
    if (byFamily && !(account.driver === "cursor" && w.id === "totalPercentUsed")) {
      const family = modelFamily(account, w);
      const previous = byFamily.get(family) ?? 0;
      byFamily.set(family, expired || previous === "stale" ? "stale" : Math.max(previous, until));
    } else {
      stale ||= expired;
      blockedUntil = Math.max(blockedUntil, until);
    }
  }
  let staleFamily = false;
  if (byFamily?.size) {
    const current = [...byFamily.values()].filter((at) => at !== "stale");
    stale ||= current.length === 0;
    staleFamily = current.length < byFamily.size;
    blockedUntil = Math.max(blockedUntil, Math.min(...current));
  }
  const partial = (staleFamily || empty.length > 0) && blockedUntil === 0;
  const status = stale
    ? "stale"
    : partial
      ? "partial"
      : empty.length
        ? "blocked"
        : incomplete || (!general.length && !independent)
          ? "unknown"
          : "ready";
  const readyAt = stale || incomplete || status === "unknown" ? Infinity : blockedUntil;
  return { cutoff, status, empty, readyAt, byFamily } as const;
}

function limitCell(
  account: LimitAccount,
  window: ServerProviderUsageWindow,
  row: ReturnType<typeof access>,
  now: number,
) {
  const at = resetMillis(window);
  const stale = windowExpired(window, row.cutoff);
  const scoped = account.driver === "claudeAgent" && isScoped(window);
  const blockers = row.empty.filter((empty) => {
    if (scoped) return true;
    if (account.driver === "opencode" && window.id === "go_rolling") {
      return empty.id === "go_weekly" || empty.id === "go_monthly";
    }
    if (window.kind !== "session" || empty.kind !== "weekly") return false;
    if (account.driver === "antigravity") {
      return modelFamily(account, empty) === modelFamily(account, window);
    }
    return account.driver === "codex" || account.driver === "claudeAgent";
  });
  const unlock = blockers.length ? Math.max(...blockers.map((w) => resetMillis(w) ?? Infinity)) : 0;
  const locked = !stale && unlock > 0 && window.usedPercent < 100;
  const late =
    at !== null &&
    window.windowDurationMins !== undefined &&
    at - now > window.windowDurationMins * 60_000;
  const timeLeft = stale || late ? null : paceRemainingPercent(window, now);
  const remaining = remainingPercent(window);
  const family = row.byFamily?.get(modelFamily(account, window)) ?? 0;
  const readyAt = family === "stale" ? Infinity : Math.max(row.readyAt, family);
  return {
    window,
    at,
    stale,
    late,
    timeLeft,
    remaining,
    locked,
    unlock,
    low: window.usedPercent >= 90 && window.usedPercent < 100,
    overPace:
      readyAt === 0 &&
      !locked &&
      timeLeft !== null &&
      remaining > 0 &&
      paceOf(window, now) === "ahead",
  };
}

export type LedgerCell = ReturnType<typeof limitCell>;

function ledgerRow(
  account: LimitAccount,
  windows: readonly LimitPoolWindow[],
  expected: ReadonlySet<string> | undefined,
  now: number,
) {
  const availability = access(account, expected, now);
  const cells = windows.map((pooled) => {
    const member = pooled.members.find((entry) => entry.account.key === account.key);
    if (!member) return null;
    // The pool rewrites a session that a spent weekly limit blocks. The row shows what was reported.
    const reported = account.limits.windows.find((w) => w.id === member.window.id) ?? member.window;
    return limitCell(account, reported, availability, now);
  });
  return { account, cells, ...availability };
}

export type LedgerRow = ReturnType<typeof ledgerRow>;

export function usageLedger(pool: LimitPool, now: number) {
  const windows = displayLimitWindows(pool);
  // Compare like plans only. A monthly-only plan need not have a session or weekly limit.
  const byPlan = new Map<string | undefined, Set<string>>();
  if (pool.driver === "codex" || pool.driver === "claudeAgent") {
    for (const account of pool.accounts) {
      const kinds = byPlan.get(account.plan) ?? new Set<string>();
      for (const w of account.limits.windows) if (isGeneral(account, w)) kinds.add(w.kind);
      byPlan.set(account.plan, kinds);
    }
  }
  const rows = pool.accounts.map((account) =>
    ledgerRow(account, windows, byPlan.get(account.plan), now),
  );
  // Two Infinity values subtract to NaN, so compare instead.
  rows.sort((a, b) => (a.readyAt === b.readyAt ? 0 : a.readyAt < b.readyAt ? -1 : 1));
  return { rows, windows };
}

function maskedEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "••••••";
  return `${local.slice(0, local.length > 3 ? 2 : 1)}•••@${domain[0]}•••`;
}

export function maskEmails(label: string) {
  return label.replace(/\S+@\S+/g, (email) => maskedEmail(email));
}

/** Numbers accounts that share a name in a fixed order, since rows move as limits reset. */
export function ledgerAccountNames(accounts: readonly LimitAccount[], fallback: string) {
  const groups = new Map<string, LimitAccount[]>();
  for (const account of accounts) {
    const name = account.displayName?.trim();
    const email = account.email ?? name;
    const label = name && !name.includes("@") ? name : email ? maskedEmail(email) : fallback;
    groups.set(label, [...(groups.get(label) ?? []), account]);
  }
  const names = new Map<string, string>();
  for (const [label, group] of groups) {
    group.sort(
      (a, b) => (a.email ?? "").localeCompare(b.email ?? "") || a.key.localeCompare(b.key),
    );
    group.forEach((account, index) =>
      names.set(account.key, group.length === 1 ? label : `${label} · ${index + 1}`),
    );
  }
  return names;
}
