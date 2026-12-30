import { DEFAULT_MODEL_BY_PROVIDER, ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";

import type { ProviderInstanceEntry } from "~/providerInstances";

export interface RunAppModelChoice {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly effort?: ProviderOptionSelection | undefined;
}

export interface RunAppModelRuntime {
  readonly instanceId: string;
  readonly label: string;
  readonly driver: string;
  readonly model: string;
  readonly home: string;
  readonly binary: string;
  readonly effort: string;
}

const HOME_VARIABLE_BY_DRIVER: Readonly<Record<string, string>> = {
  claudeAgent: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
};

const STORAGE_PREFIX = "t3.runAppModel.";
const isEffort = Schema.is(ProviderOptionSelection);

function isWindowActive(resetsAt: string | null | undefined, nowMs: number): boolean {
  if (!resetsAt) return true;
  const ts = Date.parse(resetsAt);
  return Number.isNaN(ts) || ts > nowMs;
}

export function isRunAppEntryExhausted(entry: ProviderInstanceEntry, nowMs = Date.now()): boolean {
  const limits = entry.snapshot.usageLimits;
  if (!limits) return false;
  if (limits.zeroSpendCap) return true;
  for (const window of limits.windows) {
    if (!isWindowActive(window.resetsAt, nowMs)) continue;
    if (window.usedPercent >= 99) return true;
  }
  return false;
}

function entryHeadroomScore(entry: ProviderInstanceEntry, nowMs = Date.now()): number {
  if (!entry.isAvailable || entry.snapshot.status === "error") return -100;
  if (isRunAppEntryExhausted(entry, nowMs)) return -50;
  const limits = entry.snapshot.usageLimits;
  if (!limits || limits.windows.length === 0) return 50;
  let maxUsed = 0;
  for (const window of limits.windows) {
    if (!isWindowActive(window.resetsAt, nowMs)) continue;
    if (window.usedPercent > maxUsed) maxUsed = window.usedPercent;
  }
  return 100 - maxUsed;
}

function pickPreferredModel(entry: ProviderInstanceEntry): string {
  const models = entry.models;
  if (entry.driverKind === "codex") {
    const preferred =
      models.find((item) => item.slug.includes("sol")) ??
      models.find((item) => !item.slug.includes("spark")) ??
      models[0];
    return preferred?.slug ?? "gpt-5.3-codex";
  }
  if (entry.driverKind !== "claudeAgent") {
    return models[0]?.slug ?? DEFAULT_MODEL_BY_PROVIDER[entry.driverKind] ?? "default";
  }
  const preferred =
    models.find((item) => item.slug.includes("sonnet")) ??
    models.find((item) => item.slug.includes("haiku")) ??
    models[0];
  return preferred?.slug ?? "claude-sonnet-4-6";
}

function sortHealthyEntries(
  entries: ReadonlyArray<ProviderInstanceEntry>,
  nowMs = Date.now(),
): ReadonlyArray<ProviderInstanceEntry> {
  return entries
    .filter((entry) => entry.enabled)
    .toSorted((left, right) => {
      const scoreDiff = entryHeadroomScore(right, nowMs) - entryHeadroomScore(left, nowMs);
      if (Math.abs(scoreDiff) >= 5) return scoreDiff;
      const driverRank = (driver: string) => (driver === "codex" ? 1 : 0);
      const driverDiff = driverRank(right.driverKind) - driverRank(left.driverKind);
      if (driverDiff !== 0) return driverDiff;
      return Number(right.isDefault) - Number(left.isDefault);
    });
}

export function resolveDefaultRunAppModelChoice(
  entries: ReadonlyArray<ProviderInstanceEntry>,
  nowMs = Date.now(),
): RunAppModelChoice | null {
  const sorted = sortHealthyEntries(entries, nowMs);
  const preferred = sorted[0];
  if (!preferred) return null;
  return {
    instanceId: preferred.instanceId,
    model: pickPreferredModel(preferred),
  };
}

export function parsePanelModelChoice(value: unknown): RunAppModelChoice | null {
  if (typeof value !== "object" || value === null) return null;
  const { instanceId, model, effort } = value as Record<string, unknown>;
  if (typeof instanceId !== "string" || typeof model !== "string" || !instanceId || !model)
    return null;
  const choice = { instanceId: ProviderInstanceId.make(instanceId), model };
  return isEffort(effort) ? { ...choice, effort } : choice;
}

export function readStoredRunAppModelChoice(environmentId: string): RunAppModelChoice | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + environmentId);
    return raw ? parsePanelModelChoice(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeStoredRunAppModelChoice(
  environmentId: string,
  choice: RunAppModelChoice,
): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + environmentId, JSON.stringify(choice));
  } catch {
    return;
  }
}

export function resolveEffectiveRunAppModelChoice(
  stored: RunAppModelChoice | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  nowMs = Date.now(),
): RunAppModelChoice | null {
  if (stored !== null) {
    const match = entries.find((entry) => entry.instanceId === stored.instanceId && entry.enabled);
    if (match !== undefined) return stored;
  }
  return resolveDefaultRunAppModelChoice(entries, nowMs);
}

export function resolveRunAppModelRuntime(
  choice: RunAppModelChoice | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  settings: Pick<ServerSettings, "providerInstances">,
): RunAppModelRuntime {
  if (choice === null)
    return { instanceId: "", label: "", driver: "", model: "", home: "", binary: "", effort: "" };
  const entry = entries.find((candidate) => candidate.instanceId === choice.instanceId);
  if (!entry?.enabled) {
    return {
      instanceId: choice.instanceId,
      label: choice.instanceId,
      driver: "",
      model: choice.model,
      home: "",
      binary: "",
      effort: "",
    };
  }
  const instance = settings.providerInstances[choice.instanceId];
  const config = (instance?.config ?? {}) as Record<string, unknown>;
  const variable = instance?.environment?.find(
    ({ name }) => name === HOME_VARIABLE_BY_DRIVER[entry.driverKind],
  )?.value;
  const home = [config.shadowHomePath, config.homePath, variable].find(
    (candidate): candidate is string => typeof candidate === "string" && candidate.trim() !== "",
  );
  const binary =
    typeof config.binaryPath === "string" && config.binaryPath.trim() !== ""
      ? config.binaryPath.trim()
      : "";
  return {
    instanceId: choice.instanceId,
    label: entry.displayName || choice.instanceId,
    driver: entry.driverKind,
    model: choice.model,
    home: home?.trim() ?? "",
    binary,
    effort: !choice.effort
      ? ""
      : entry.driverKind === "codex" || entry.driverKind === "claudeAgent"
        ? String(choice.effort.value)
        : `${choice.effort.id}=${choice.effort.value}`,
  };
}

export function resolveRunAppCandidateRuntimes(
  stored: RunAppModelChoice | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  settings: Pick<ServerSettings, "providerInstances">,
  nowMs = Date.now(),
): ReadonlyArray<RunAppModelRuntime> {
  const sorted = sortHealthyEntries(entries, nowMs);
  const choices: RunAppModelChoice[] = [];
  const seen = new Set<string>();

  const pushChoice = (choice: RunAppModelChoice) => {
    const key = `${choice.instanceId}:${choice.model}`;
    if (seen.has(key)) return;
    seen.add(key);
    choices.push(choice);
  };

  if (stored !== null) {
    const storedEntry = sorted.find((entry) => entry.instanceId === stored.instanceId);
    if (storedEntry && !isRunAppEntryExhausted(storedEntry, nowMs)) {
      pushChoice(stored);
    }
  }

  for (const entry of sorted) {
    if (isRunAppEntryExhausted(entry, nowMs)) continue;
    pushChoice({ instanceId: entry.instanceId, model: pickPreferredModel(entry) });
  }

  if (stored !== null) {
    const storedEntry = sorted.find((entry) => entry.instanceId === stored.instanceId);
    if (storedEntry) pushChoice(stored);
  }

  for (const entry of sorted) {
    pushChoice({ instanceId: entry.instanceId, model: pickPreferredModel(entry) });
  }

  return choices.slice(0, 4).map((choice) => resolveRunAppModelRuntime(choice, entries, settings));
}
