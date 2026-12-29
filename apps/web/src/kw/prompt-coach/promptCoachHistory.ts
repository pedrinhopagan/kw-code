import { PromptCoachAdvice } from "@t3tools/contracts/git";
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";

type CoachState =
  | { kind: "loading"; controller: AbortController }
  | { kind: "empty" }
  | { kind: "failed"; detail: string };

const useRuns = create<ReadonlyMap<string, { draftKey: string; state: CoachState }>>(
  () => new Map(),
);

function clearRun(threadKey: string) {
  const runs = useRuns.getState();
  const previous = runs.get(threadKey);
  if (!previous) return;
  if (previous.state.kind === "loading") previous.state.controller.abort();
  const next = new Map(runs);
  next.delete(threadKey);
  useRuns.setState(next, true);
}

const Guide = Schema.Struct({
  at: Schema.Number,
  advice: PromptCoachAdvice,
  applied: Schema.Array(Schema.Tuple([Schema.String, Schema.Number])),
});

export type SavedGuide = typeof Guide.Type;

const Journal = Schema.NullOr(
  Schema.Struct({
    draftKey: Schema.NullOr(Schema.String),
    guides: Schema.Array(Guide),
  }),
);

const key = (threadKey: string) => `kw:prompt-coach:v1:${threadKey}`;

export function usePromptCoachHistory(threadKey: string, draftKey: string) {
  const run = useRuns((runs) => runs.get(threadKey));
  const [journal, save] = useLocalStorage(key(threadKey), null, Journal);
  const guides = journal?.guides ?? [];
  const current = journal?.draftKey === draftKey ? guides[0] : undefined;

  return {
    current,
    transient: run?.draftKey === draftKey ? run.state : null,
    show: (state: CoachState | null) => {
      clearRun(threadKey);
      if (state)
        useRuns.setState(new Map(useRuns.getState()).set(threadKey, { draftKey, state }), true);
    },
    history: current ? guides.slice(1) : guides,
    record: (advice: PromptCoachAdvice, applied: ReadonlyMap<string, number>) => {
      const guide = { at: Date.now(), advice, applied: [...applied] };
      save((prior) => ({ draftKey, guides: [guide, ...(prior?.guides ?? [])] }));
    },
    archive: () => {
      save((prior) => (prior?.draftKey === draftKey ? { ...prior, draftKey: null } : prior));
    },
    update: (applied: ReadonlyMap<string, number>) => {
      if (!current) return;
      save((prior) =>
        prior?.guides[0]?.at === current.at && prior.draftKey === draftKey
          ? { draftKey, guides: [{ ...current, applied: [...applied] }, ...prior.guides.slice(1)] }
          : prior,
      );
    },
  };
}

export function removePromptCoachHistory(threadKey: string) {
  clearRun(threadKey);
  writeLocalStorageValue(key(threadKey), null, null, Journal);
}
