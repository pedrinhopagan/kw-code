import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useSyncExternalStore } from "react";

import {
  readStoredRunAppModelChoice,
  writeStoredRunAppModelChoice,
  type RunAppModelChoice,
} from "./runAppModels.logic";

const listeners = new Set<() => void>();
const snapshotCache = new Map<
  string,
  { readonly raw: string | null; readonly choice: RunAppModelChoice | null }
>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readCachedChoice(environmentId: EnvironmentId): RunAppModelChoice | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(`t3.runAppModel.${environmentId}`);
  } catch {
    return null;
  }
  const cached = snapshotCache.get(environmentId);
  if (cached && cached.raw === raw) return cached.choice;
  const choice = readStoredRunAppModelChoice(environmentId);
  snapshotCache.set(environmentId, { raw, choice });
  return choice;
}

export function useRunAppModelChoice(
  environmentId: EnvironmentId,
): [RunAppModelChoice | null, (choice: RunAppModelChoice) => void] {
  const choice = useSyncExternalStore(
    subscribe,
    () => readCachedChoice(environmentId),
    () => null,
  );

  const update = (next: RunAppModelChoice) => {
    writeStoredRunAppModelChoice(environmentId, next);
    snapshotCache.delete(environmentId);
    for (const listener of listeners) listener();
  };

  return [choice, update];
}
