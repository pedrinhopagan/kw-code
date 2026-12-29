import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";

import type { ProviderInstanceEntry } from "~/providerInstances";

export interface RunAppModelChoice {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
}

export interface RunAppModelRuntime {
  readonly driver: string;
  readonly model: string;
  readonly home: string;
}

const HOME_VARIABLE_BY_DRIVER: Readonly<Record<string, string>> = {
  claudeAgent: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
};

const STORAGE_PREFIX = "t3.runAppModel.";

export function supportsRunAppAgent(entry: ProviderInstanceEntry): boolean {
  return Object.hasOwn(HOME_VARIABLE_BY_DRIVER, entry.driverKind);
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
  const preferred =
    models.find((item) => item.slug.includes("sonnet")) ??
    models.find((item) => item.slug.includes("haiku")) ??
    models[0];
  return preferred?.slug ?? "claude-sonnet-4-6";
}

export function resolveDefaultRunAppModelChoice(
  entries: ReadonlyArray<ProviderInstanceEntry>,
): RunAppModelChoice | null {
  const supported = entries.filter((entry) => entry.enabled && supportsRunAppAgent(entry));
  if (supported.length === 0) return null;
  const preferred =
    supported.find((entry) => entry.driverKind === "codex" && entry.isDefault) ??
    supported.find((entry) => entry.driverKind === "codex") ??
    supported.find((entry) => entry.driverKind === "claudeAgent" && entry.isDefault) ??
    supported[0];
  if (!preferred) return null;
  return {
    instanceId: preferred.instanceId,
    model: pickPreferredModel(preferred),
  };
}

export function parseRunAppModelChoice(raw: string | null): RunAppModelChoice | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (typeof value !== "object" || value === null) return null;
    const { instanceId, model } = value;
    if (typeof instanceId !== "string" || typeof model !== "string" || !instanceId || !model) {
      return null;
    }
    return { instanceId: ProviderInstanceId.make(instanceId), model };
  } catch {
    return null;
  }
}

export function readStoredRunAppModelChoice(environmentId: string): RunAppModelChoice | null {
  try {
    return parseRunAppModelChoice(window.localStorage.getItem(STORAGE_PREFIX + environmentId));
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
): RunAppModelChoice | null {
  if (stored !== null) {
    const match = entries.find(
      (entry) =>
        entry.instanceId === stored.instanceId && entry.enabled && supportsRunAppAgent(entry),
    );
    if (match !== undefined) return stored;
  }
  return resolveDefaultRunAppModelChoice(entries);
}

export function resolveRunAppModelRuntime(
  choice: RunAppModelChoice | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
  settings: Pick<ServerSettings, "providerInstances">,
): RunAppModelRuntime {
  if (choice === null) return { driver: "", model: "", home: "" };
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
