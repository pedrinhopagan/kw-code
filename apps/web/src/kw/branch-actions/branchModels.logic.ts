import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";

import type { ProviderInstanceEntry } from "~/providerInstances";

export type BranchModelTask = "commit" | "conflict";

export interface BranchModelChoice {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
}

export type BranchModelChoices = Readonly<Record<BranchModelTask, BranchModelChoice>>;

export interface BranchModelRuntime {
  readonly driver: string;
  readonly model: string;
  readonly home: string;
}

export type BranchModelRuntimes = Readonly<Record<BranchModelTask, BranchModelRuntime>>;

const DEFAULT_INSTANCE_ID = ProviderInstanceId.make("claudeAgent_pessoal_2");

const DEFAULT_CHOICES: BranchModelChoices = {
  commit: { instanceId: DEFAULT_INSTANCE_ID, model: "claude-haiku-5-5" },
  conflict: { instanceId: DEFAULT_INSTANCE_ID, model: "claude-sonnet-5-5" },
};

const HOME_VARIABLE_BY_DRIVER: Readonly<Record<string, string>> = {
  claudeAgent: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
};

export function supportsBranchTasks(entry: ProviderInstanceEntry): boolean {
  return Object.hasOwn(HOME_VARIABLE_BY_DRIVER, entry.driverKind);
}

function parseChoice(value: unknown, fallback: BranchModelChoice): BranchModelChoice {
  if (typeof value !== "object" || value === null) return fallback;
  const { instanceId, model } = value as Record<string, unknown>;
  if (typeof instanceId !== "string" || typeof model !== "string" || !instanceId || !model) {
    return fallback;
  }
  return { instanceId: ProviderInstanceId.make(instanceId), model };
}

export function parseBranchModelChoices(raw: string | null): BranchModelChoices {
  if (raw === null) return DEFAULT_CHOICES;
  try {
    const value = JSON.parse(raw) as Partial<Record<BranchModelTask, unknown>> | null;
    return {
      commit: parseChoice(value?.commit, DEFAULT_CHOICES.commit),
      conflict: parseChoice(value?.conflict, DEFAULT_CHOICES.conflict),
    };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function resolveBranchModelRuntime(
  choice: BranchModelChoice,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  settings: Pick<ServerSettings, "providerInstances">,
): BranchModelRuntime {
  const entry = entries.find((candidate) => candidate.instanceId === choice.instanceId);
  if (entry === undefined) return { driver: "", model: choice.model, home: "" };
  const instance = settings.providerInstances[choice.instanceId];
  const config = (instance?.config ?? {}) as Record<string, unknown>;
  const variable = instance?.environment?.find(
    ({ name }) => name === HOME_VARIABLE_BY_DRIVER[entry.driverKind],
  )?.value;
  const home = [config.shadowHomePath, config.homePath, variable].find(
    (candidate): candidate is string => typeof candidate === "string" && candidate.trim() !== "",
  );
  return { driver: entry.driverKind, model: choice.model, home: home?.trim() ?? "" };
}
