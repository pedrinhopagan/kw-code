import {
  filterComposerModelMentions,
  formatComposerModelMention,
  rankComposerModelMentions,
} from "@t3tools/client-runtime/composer-model-mentions";
import {
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { getProviderOptionDescriptors } from "@t3tools/shared/model";

import { getProviderModelCapabilities } from "../../providerModels";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import type { ComposerCommandItem } from "./ComposerCommandMenu";
import { resolveEffortGlyph } from "./EffortGlyph";
import { getDisplayModelName, type ModelEsque } from "./providerIconUtils";

type ComposerModelItem = Extract<ComposerCommandItem, { type: "model" }>;
type ComposerModelEffortItem = Extract<ComposerCommandItem, { type: "model-effort" }>;

export interface ModelMentionSource {
  readonly instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  readonly modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
}

function mentionCandidates(input: ModelMentionSource) {
  const candidates: Array<{ entry: ProviderInstanceEntry; option: ModelEsque }> = [];
  for (const entry of input.instanceEntries) {
    if (!isProviderInstancePickerReady(entry)) continue;
    for (const option of input.modelOptionsByInstance.get(entry.instanceId) ?? []) {
      // The picker hides legacy models by default; skip them so they don't fill the result cap.
      if (option.isLegacy || option.isUnavailable) continue;
      candidates.push({ entry, option });
    }
  }
  return candidates;
}

function toSearchable({ entry, option }: { entry: ProviderInstanceEntry; option: ModelEsque }) {
  return {
    name: option.name,
    slug: option.slug,
    ...(option.shortName ? { shortName: option.shortName } : {}),
    ...(option.subProvider ? { subProvider: option.subProvider } : {}),
    driverKind: entry.driverKind,
    providerDisplayName: entry.displayName,
  };
}

function toModelItem({
  entry,
  option,
}: {
  entry: ProviderInstanceEntry;
  option: ModelEsque;
}): ComposerModelItem {
  return {
    id: `model:${entry.instanceId}:${option.slug}`,
    type: "model",
    instanceId: entry.instanceId,
    model: option.slug,
    driverKind: entry.driverKind,
    providerDisplayName: entry.displayName,
    acpRegistryAgentId: entry.acpRegistryAgentId,
    acpRegistryIconUrl: entry.acpRegistryIconUrl,
    label: getDisplayModelName(option),
    description: option.subProvider ?? entry.displayName,
  };
}

export function matchComposerModelItems(
  input: ModelMentionSource & { readonly query: string },
): ComposerModelItem[] {
  return rankComposerModelMentions(mentionCandidates(input), input.query, toSearchable).map(
    toModelItem,
  );
}

export function composerModelEffortDescriptor(
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>,
  instanceId: ProviderInstanceId,
  model: string,
) {
  const entry = instanceEntries.find((candidate) => candidate.instanceId === instanceId);
  if (!entry) return null;
  const caps = getProviderModelCapabilities(entry.models, model, entry.driverKind);
  return getProviderOptionDescriptors({ caps }).find(isReasoningSelect) ?? null;
}

export function formatComposerModelEffortPrefix(instanceId: string, model: string): string {
  return `%${instanceId}/${model}:`;
}

export function formatComposerModelEffortMention(
  instanceId: string,
  model: string,
  effort: string | null,
): string {
  const mention = formatComposerModelMention(instanceId, model);
  return effort === null ? `${mention} ` : `${mention} effort:${effort} `;
}

export function matchComposerModelEffortItems(
  input: ModelMentionSource & { readonly query: string },
): Array<ComposerModelItem | ComposerModelEffortItem> {
  const candidates = mentionCandidates(input);
  const picked = candidates
    .filter(({ entry, option }) =>
      `%${input.query}`.startsWith(formatComposerModelEffortPrefix(entry.instanceId, option.slug)),
    )
    .toSorted((left, right) => right.option.slug.length - left.option.slug.length)[0];
  if (!picked) {
    return filterComposerModelMentions(candidates, input.query, toSearchable).map(toModelItem);
  }
  const { entry, option } = picked;
  const descriptor = composerModelEffortDescriptor(
    input.instanceEntries,
    entry.instanceId,
    option.slug,
  );
  if (!descriptor) return [];
  const effortQuery = `%${input.query}`
    .slice(formatComposerModelEffortPrefix(entry.instanceId, option.slug).length)
    .toLowerCase();
  const modelItem = toModelItem(picked);
  return selectableProviderOptionChoices(descriptor)
    .filter(
      (choice) =>
        choice.id.toLowerCase().startsWith(effortQuery) ||
        choice.label.toLowerCase().startsWith(effortQuery),
    )
    .map((choice) => {
      const glyph = resolveEffortGlyph(descriptor, choice.id);
      return {
        ...modelItem,
        id: `model-effort:${entry.instanceId}:${option.slug}:${choice.id}`,
        type: "model-effort" as const,
        effort: choice.id,
        effortGlyph: glyph && glyph.special === null ? glyph : null,
        label: choice.label,
        description: `${modelItem.label} · ${entry.displayName}`,
      };
    });
}

export function modelMentionAccounts(
  input: ModelMentionSource,
  instanceId: ProviderInstanceId,
  model: string,
): ReadonlyArray<ProviderInstanceEntry> {
  const current = input.instanceEntries.find((entry) => entry.instanceId === instanceId);
  if (!current) return [];
  return mentionCandidates(input)
    .filter(({ entry, option }) => entry.driverKind === current.driverKind && option.slug === model)
    .map(({ entry }) => entry);
}

export function modelMentionModels(
  input: ModelMentionSource,
  instanceId: ProviderInstanceId,
): ReadonlyArray<ModelEsque> {
  return mentionCandidates(input)
    .filter(({ entry }) => entry.instanceId === instanceId)
    .map(({ option }) => option);
}

export function modelMentionEffortChoices(
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>,
  instanceId: ProviderInstanceId,
  model: string,
) {
  const descriptor = composerModelEffortDescriptor(instanceEntries, instanceId, model);
  return descriptor ? selectableProviderOptionChoices(descriptor) : [];
}
