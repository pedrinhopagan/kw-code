import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  getProviderOptionCurrentLabel,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
} from "@t3tools/shared/model";
import { useEffect } from "react";

const CAPACITY_STORAGE_PREFIX = "t3.contextCapacity.";

function readContextCapacity(key: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(CAPACITY_STORAGE_PREFIX + key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function rememberContextCapacity(key: string, maxTokens: number) {
  try {
    window.localStorage.setItem(CAPACITY_STORAGE_PREFIX + key, String(maxTokens));
  } catch {
    return;
  }
}

const KNOWN_CONTEXT_CAPACITY: Readonly<Record<string, number>> = {
  "gpt-6.2-sol": 500_000,
  "gpt-6.2-astra": 272_000,
  "gpt-6.1-terra": 500_000,
  "gpt-6.1-sol": 500_000,
  "gpt-reserve": 272_000,
  "gpt-6-astra": 272_000,
  "gpt-6-sol": 272_000,
  "gpt-6-luna": 272_000,
};

function parseContextCapacity(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d+(?:\.\d+)?)\s*([km])$/i.exec(value.trim());
  if (!match) return null;
  return Math.round(Number(match[1]) * (match[2]!.toLowerCase() === "m" ? 1_000_000 : 1_000));
}

function resolveContextCapacity(input: {
  readonly models: ReadonlyArray<ServerProvider["models"][number]>;
  readonly selection: ModelSelection;
  readonly rememberedKey: string;
}): number | null {
  const caps = input.models.find((model) => model.slug === input.selection.model)?.capabilities;
  const descriptor = caps
    ? getProviderOptionDescriptors({ caps, selections: input.selection.options }).find(
        (candidate) => candidate.id === "contextWindow",
      )
    : undefined;
  return (
    parseContextCapacity(getProviderOptionCurrentValue(descriptor)) ??
    parseContextCapacity(getProviderOptionCurrentLabel(descriptor)) ??
    readContextCapacity(input.rememberedKey) ??
    KNOWN_CONTEXT_CAPACITY[input.selection.model] ??
    null
  );
}

export function useContextCapacity(input: {
  readonly instanceId: string;
  readonly models: ReadonlyArray<ServerProvider["models"][number]>;
  readonly selection: ModelSelection;
  readonly observedMaxTokens: number | null;
}): number | null {
  const key = `${input.instanceId}:${input.selection.model}`;
  const observed = input.observedMaxTokens;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the per-model context capacity in localStorage for threads that have not reported usage yet
  useEffect(() => {
    if (observed !== null && observed > 0) rememberContextCapacity(key, observed);
  }, [key, observed]);
  return resolveContextCapacity({
    models: input.models,
    selection: input.selection,
    rememberedKey: key,
  });
}
