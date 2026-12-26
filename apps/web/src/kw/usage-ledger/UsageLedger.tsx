import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import type { ServerProviderResetCredits } from "@t3tools/contracts/providerUsageLimits";
import {
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import {
  cursorUsageWindowDetails,
  formatDuration,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import { AlertTriangleIcon, LockKeyholeIcon, TrendingUpIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ResetCreditDialog, barColor, useResetCredit } from "~/components/usage/UsageLimits";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import {
  type LedgerCell,
  type LedgerRow,
  ledgerAccountNames,
  maskEmails,
  usageLedger,
} from "./usageLedger.logic";

function windowLabel(window: Pick<LimitPoolWindow, "id" | "label" | "kind">) {
  if (window.id === "five_hour") return "5h";
  return window.id.startsWith("seven_day_") ? window.label.replace(/^Weekly · /, "") : window.label;
}

function useCountdown(now: number) {
  const gt = useGT();
  const m = useMessages();
  return (at: number | null) => {
    if (at === null || !Number.isFinite(at)) return null;
    if (at <= now) return gt`Refresh needed`;
    const duration = formatDuration(Math.max(at - now, 60_000), m);
    return gt`in ${{ duration }}`;
  };
}

function LimitValue({
  cell,
  label,
  now,
  color,
  zeroCap,
}: {
  readonly cell: LedgerCell | null;
  readonly label: string;
  readonly now: number;
  readonly color: string;
  readonly zeroCap: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const countdown = useCountdown(now);
  const used = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const heading = (
    <span className="text-muted-foreground [overflow-wrap:anywhere] @2xl/ledger:hidden">
      {label}
    </span>
  );
  if (!cell) {
    return (
      <div
        role="cell"
        className="flex min-h-5 flex-wrap items-center gap-x-2 text-xs text-muted-foreground"
      >
        {heading}
        {zeroCap ? gt`$0 cap` : gt`Not reported`}
      </div>
    );
  }
  const { window, remaining, low, overPace, stale, locked, timeLeft } = cell;
  const value = usageLimitDisplayPercent(remaining, used);
  const tick = overPace && timeLeft !== null ? usageLimitDisplayPercent(timeLeft, used) : null;
  const muted = stale || locked;
  const warning = muted ? null : low ? gt`Low` : overPace ? gt`Over pace` : null;
  const fill = muted ? "var(--muted-foreground)" : warning ? "var(--warning-foreground)" : color;
  const balance = locked
    ? gt`${{ percent: remaining }}% locked`
    : used
      ? gt`${{ used: value }}% used`
      : gt`${{ remaining }}% left`;
  const unlocksIn = locked ? countdown(cell.unlock) : null;
  const refillsIn = locked && window.usedPercent > 0 ? countdown(cell.at) : null;
  const timing = stale
    ? gt`Last reported`
    : (formatResetsIn(window, now, m) ??
      (window.usedPercent === 0 || window.id === "monthly_spend" ? null : gt`Reset time unknown`));
  return (
    <div role="cell" className="@container/value grid min-w-0 gap-1.5 text-xs tabular-nums">
      <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 @min-[14rem]/value:gap-x-2">
        {heading}
        <span
          className={cn(
            "inline-flex items-center gap-1 text-sm font-medium",
            remaining === 0 && "text-destructive",
            low && "text-warning-foreground",
            muted && "text-muted-foreground",
          )}
        >
          {locked && <LockKeyholeIcon className="size-3" />}
          {balance}
        </span>
        {warning && (
          <SharedTooltipTrigger
            render={<span className="inline-flex items-center gap-1 text-warning-foreground" />}
            label={warning}
          >
            {low ? <AlertTriangleIcon className="size-3" /> : <TrendingUpIcon className="size-3" />}
            <span className="sr-only @min-[16rem]/value:not-sr-only">{warning}</span>
          </SharedTooltipTrigger>
        )}
        {!locked && timing && (
          <span className="ms-auto text-end text-muted-foreground">{timing}</span>
        )}
      </div>
      <div className="relative h-1 rounded-sm bg-foreground/15" aria-hidden>
        <div
          className="absolute inset-y-0 start-0 rounded-sm"
          style={{ width: `${locked && !used ? 0 : value}%`, backgroundColor: fill }}
        />
        {locked && (
          <div
            className="absolute inset-y-0"
            style={{
              insetInlineStart: `${used ? value : 0}%`,
              width: `${remaining}%`,
              backgroundImage: `repeating-linear-gradient(135deg, transparent 0 3px, ${fill} 3px 4px)`,
            }}
          />
        )}
        {tick !== null && (
          <span
            className="absolute -inset-y-0.5 w-px bg-foreground ring-1 ring-background"
            style={{ insetInlineStart: `clamp(1px,${tick}%,calc(100% - 1px))` }}
          />
        )}
      </div>
      {locked && (
        <div className="flex flex-wrap gap-x-3 text-muted-foreground">
          <span>{unlocksIn ? gt`Unlocks ${{ time: unlocksIn }}` : gt`Unlock time unknown`}</span>
          {refillsIn && <span>{gt`Refills ${{ time: refillsIn }}`}</span>}
        </div>
      )}
      {cell.late && <span className="text-muted-foreground">{gt`Reset later than usual`}</span>}
    </div>
  );
}

function RowStatus({ row }: { readonly row: LedgerRow }) {
  const gt = useGT();
  switch (row.status) {
    case "ready":
      return null;
    case "stale":
      return <span className="text-info-foreground">{gt`Refresh needed`}</span>;
    case "unknown":
      return <span>{gt`Incomplete reading`}</span>;
    case "partial":
      return <span>{gt`Some models available`}</span>;
    case "blocked":
      return (
        <span className="text-destructive">
          {gt`${{ limit: windowLabel(row.empty[0]!) }} limit reached`}
        </span>
      );
  }
}

function AccountName({
  row,
  name,
  showPlan,
  showMachine,
}: {
  readonly row: LedgerRow;
  readonly name: string;
  readonly showPlan: boolean;
  readonly showMachine: boolean;
}) {
  const { account } = row;
  const machines = account.environments.map((environment) => environment.label);
  const source = machines.length > 0 ? machines.join(", ") : account.sourceLabel;
  return (
    <div
      role="rowheader"
      className="grid min-w-0 gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]"
    >
      <span className="text-sm font-medium text-foreground">{name}</span>
      <RowStatus row={row} />
      {showPlan && account.plan && <span>{account.plan}</span>}
      {showMachine && source && <span>{maskEmails(source)}</span>}
    </div>
  );
}

function LedgerResetCredits({
  name,
  redeemAt,
  credits,
  now,
}: {
  readonly name: string;
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
  readonly credits: ServerProviderResetCredits;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const redeem = useResetCredit(redeemAt.environmentId);
  if (credits.availableCount === 0 && redeem.status === null) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="@2xl/ledger:hidden">{gt`Reset credits`}</span>
      {credits.availableCount > 0 &&
        resetCreditChoices(credits, redeemAt.input, now, true, m).map((choice) => (
          <div key={choice.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="tabular-nums">{choice.summary}</span>
            {choice.availableCount > 0 && (
              <Button
                size="xs"
                variant="outline"
                disabled={redeem.busyKey !== null || !redeem.canManageProviders}
                // The row, not the dialog, shows the account, so name it before a credit is spent.
                onClick={() =>
                  redeem.confirm({
                    ...choice,
                    confirmDescription: `${name}: ${choice.confirmDescription}`,
                  })
                }
              >
                {redeem.busyKey === choice.key ? gt`Using…` : choice.actionLabel}
              </Button>
            )}
          </div>
        ))}
      {redeem.status && <span className="text-foreground">{redeem.status}</span>}
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
    </div>
  );
}

function CreditsCell({
  account,
  name,
  now,
}: {
  readonly account: LimitAccount;
  readonly name: string;
  readonly now: number;
}) {
  const gt = useGT();
  const banked = account.limits.resetCredits;
  return (
    <div role="cell" className="min-w-0 text-xs text-muted-foreground empty:hidden">
      {banked && account.redeem ? (
        <LedgerResetCredits
          // A new login on the same instance must drop an open confirmation.
          key={JSON.stringify([account.email, account.redeem.environmentId, account.redeem.input])}
          name={name}
          redeemAt={account.redeem}
          credits={banked}
          now={now}
        />
      ) : banked?.availableCount ? (
        <span>
          {gt`Reset credits`} · {banked.availableCount}
        </span>
      ) : null}
    </div>
  );
}

export function UsageLedger({
  pool,
  now,
  showMachine,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly showMachine: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { rows, windows } = usageLedger(pool, now);
  const names = ledgerAccountNames(pool.accounts, gt`Account`);
  const fields = windows.map((window) => {
    const details = pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, m) : null;
    return {
      key: `${window.kind}:${window.id}`,
      window,
      label: details?.label ?? windowLabel(window),
      description: details?.description,
    };
  });
  const label =
    pool.driver === "claudeAgent"
      ? "Claude Code"
      : (providerClients.get(pool.driver)?.label ?? String(pool.driver));
  const color =
    pool.driver === "codex"
      ? "light-dark(#3976bf,#8bbafa)"
      : pool.driver === "claudeAgent"
        ? "light-dark(#c45a37,#fa9079)"
        : barColor(pool.driver);
  const showPlan = rows.some(({ account }) => account.plan !== rows[0]?.account.plan);
  const hasCredits = rows.some(({ account }) =>
    Boolean(account.limits.resetCredits?.availableCount),
  );
  // Spending the last credit must not take away the column that shows the result.
  const [showCredits, setShowCredits] = useState(hasCredits);
  if (hasCredits && !showCredits) setShowCredits(true);
  const count = fields.length + Number(showCredits);
  return (
    <section className={cn("min-w-0", count <= 4 && "@container/ledger")}>
      <div
        role="table"
        aria-label={label}
        className="grid grid-cols-1 gap-x-4 @2xl/ledger:grid-cols-(--ledger-columns) @4xl/ledger:gap-x-8"
        style={
          {
            "--ledger-columns": `minmax(8rem, 19%) repeat(${count}, minmax(0, 1fr))`,
          } as CSSProperties
        }
      >
        <div
          role="row"
          className="sticky top-0 z-10 col-span-full -mt-2.5 grid grid-cols-subgrid items-center border-b border-border/70 bg-background py-2.5 text-xs font-medium text-muted-foreground"
        >
          <div role="columnheader">
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ProviderInstanceIcon
                driverKind={pool.driver}
                displayName={label}
                indicatorBackground="var(--background)"
                className="size-5 shrink-0"
                iconClassName="size-5"
              />
              {label}
            </h2>
          </div>
          {fields.map((field) => (
            <div
              key={field.key}
              role="columnheader"
              className="hidden [overflow-wrap:anywhere] @2xl/ledger:block"
            >
              {field.label}
            </div>
          ))}
          {showCredits && (
            <div role="columnheader" className="hidden @2xl/ledger:block">{gt`Reset credits`}</div>
          )}
        </div>
        {rows.map((row) => {
          const { account } = row;
          const name = names.get(account.key)!;
          return (
            <div
              key={account.key}
              role="row"
              className="col-span-full grid grid-cols-subgrid items-start gap-y-3 border-b border-border/70 py-3 last:border-b-0"
            >
              <AccountName row={row} name={name} showPlan={showPlan} showMachine={showMachine} />
              {fields.map((field, index) => (
                <LimitValue
                  key={field.key}
                  cell={row.cells[index] ?? null}
                  label={field.label}
                  now={now}
                  color={normalizeProviderAccentColor(account.accentColor) ?? color}
                  zeroCap={field.window.kind === "monthly" && Boolean(account.limits.zeroSpendCap)}
                />
              ))}
              {showCredits && <CreditsCell account={account} name={name} now={now} />}
            </div>
          );
        })}
      </div>
      {fields.map((field) =>
        field.description ? (
          <p key={field.key} className="pb-2 text-xs text-muted-foreground">
            {field.description}
          </p>
        ) : null,
      )}
    </section>
  );
}
