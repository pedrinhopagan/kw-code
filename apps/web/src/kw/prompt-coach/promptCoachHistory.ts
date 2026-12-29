import { PromptCoachAdvice } from "@t3tools/contracts/git";
import * as Schema from "effect/Schema";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";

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
  const [journal, save] = useLocalStorage(key(threadKey), null, Journal);
  const guides = journal?.guides ?? [];
  const current = journal?.draftKey === draftKey ? guides[0] : undefined;

  return {
    current,
    history: current ? guides.slice(1) : guides,
    record: (advice: PromptCoachAdvice) => {
      const guide = { at: Date.now(), advice, applied: [] };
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
  writeLocalStorageValue(key(threadKey), null, null, Journal);
}
