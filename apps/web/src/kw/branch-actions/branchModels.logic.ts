import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  parsePanelModelChoice,
  resolveDefaultRunAppModelChoice,
  type RunAppModelChoice,
  type RunAppModelRuntime,
} from "../run-app/runAppModels.logic";

import type { ProviderInstanceEntry } from "~/providerInstances";

export type BranchModelTask = "commit" | "conflict";

export type BranchModelChoice = RunAppModelChoice;

export type BranchModelChoices = Readonly<Record<BranchModelTask, BranchModelChoice>>;

export type BranchModelRuntimes = Readonly<Record<BranchModelTask, RunAppModelRuntime>>;

const DEFAULT_INSTANCE_ID = ProviderInstanceId.make("claudeAgent_pessoal_2");

const DEFAULT_CHOICES: BranchModelChoices = {
  commit: { instanceId: DEFAULT_INSTANCE_ID, model: "claude-haiku-5-5" },
  conflict: { instanceId: DEFAULT_INSTANCE_ID, model: "claude-sonnet-5-5" },
};

export function parseBranchModelChoices(raw: string | null): BranchModelChoices {
  if (raw === null) return DEFAULT_CHOICES;
  try {
    const value = JSON.parse(raw) as Partial<Record<BranchModelTask, unknown>> | null;
    return {
      commit: parsePanelModelChoice(value?.commit) ?? DEFAULT_CHOICES.commit,
      conflict: parsePanelModelChoice(value?.conflict) ?? DEFAULT_CHOICES.conflict,
    };
  } catch {
    return DEFAULT_CHOICES;
  }
}

export function resolveBranchModelChoices(
  choices: BranchModelChoices,
  entries: ReadonlyArray<ProviderInstanceEntry>,
): BranchModelChoices {
  const fallback = resolveDefaultRunAppModelChoice(entries);
  const resolve = (choice: BranchModelChoice) =>
    entries.some((entry) => entry.enabled && entry.instanceId === choice.instanceId)
      ? choice
      : (fallback ?? choice);
  return { commit: resolve(choices.commit), conflict: resolve(choices.conflict) };
}
