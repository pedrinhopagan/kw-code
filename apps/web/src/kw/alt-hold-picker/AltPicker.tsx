import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import { providerModelKey, sortProviderModelItems } from "@t3tools/client-runtime/model-ordering";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ANTIGRAVITY_DEFAULT_MODEL, type ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { resolveSelectableModel } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { rememberedModelOptions } from "~/components/chat/useComposerSelection";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName, type ModelEsque } from "~/components/chat/providerIconUtils";
import { type TraitsSelectionInput, useTraitsSelection } from "~/components/chat/TraitsPicker";
import { useEnvironmentModelPreferences } from "~/hooks/useSettings";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { registerModelPickerContent } from "~/modelPickerVisibility";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "~/providerInstances";
import { PickerCursorScope } from "~/kw/picker-cursor/PickerCursor";
import { useProviderOrder } from "~/kw/provider-order/useProviderOrder";
import { isArrow, type PickerArrow, useAltPickerHandle } from "./altHoldPicker";

type PickerColumn = "account" | "model" | "effort";

const COLUMNS: ReadonlyArray<PickerColumn> = ["account", "model", "effort"];
const ROWS: Record<PickerColumn, string> = {
  account: "[data-model-picker-provider] button",
  model: "[role='option']",
  effort: "[data-effort-level]:not(:disabled)",
};
const CHOSEN: Record<PickerColumn, string> = {
  account: "[aria-pressed='true']",
  model: "[data-selected]",
  effort: "[aria-checked='true']",
};
const COLUMN = "flex flex-col overflow-y-auto overscroll-contain p-1 scrollbar-none";
const ROW =
  "flex h-6 w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-left text-xs whitespace-nowrap text-foreground outline-none hover:bg-foreground/[0.07] disabled:cursor-not-allowed disabled:opacity-50";

export interface PanelEffort {
  selected: ProviderOptionSelection | undefined;
  onPick: (
    instanceId: ProviderInstanceId,
    model: string,
    effort: ProviderOptionSelection | undefined,
  ) => void;
}

interface AltPickerProps {
  panelEffort?: PanelEffort | undefined;
  environmentId: EnvironmentId | null;
  activeInstanceId: ProviderInstanceId;
  activeModel: string;
  lockedProvider: ProviderDriverKind | null;
  lockedContinuationGroupKey: string | null;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>;
  traits: TraitsSelectionInput | null;
  getModelDisabledReason:
    | ((instanceId: ProviderInstanceId, model: string) => string | null)
    | undefined;
  onPick: (instanceId: ProviderInstanceId, model: string) => void;
}

export function AltPicker(props: AltPickerProps) {
  const gt = useGT();
  const view = useOwnerWindow();
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{
    instanceId: ProviderInstanceId;
    model: string;
  } | null>(null);
  const { favorites } = useEnvironmentModelPreferences(props.environmentId);
  const providerOrder = useProviderOrder();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes this picker's mount to global keydown handlers
  useLayoutEffect(() => registerModelPickerContent(view.document), [view]);

  const favoriteKeys = new Set(
    favorites.map((item) => providerModelKey(item.provider, item.model)),
  );
  const modelsOf = (entry: ProviderInstanceEntry) =>
    sortProviderModelItems(
      (props.modelOptionsByInstance.get(entry.instanceId) ?? []).flatMap((model) => {
        const inUse =
          entry.instanceId === props.activeInstanceId && model.slug === props.activeModel;
        const offered =
          model.slug !== ANTIGRAVITY_DEFAULT_MODEL &&
          !model.isUnavailable &&
          !props.getModelDisabledReason?.(entry.instanceId, model.slug) &&
          (!model.isLegacy || favoriteKeys.has(providerModelKey(entry.instanceId, model.slug)));
        return inUse || offered
          ? [
              {
                instanceId: entry.instanceId,
                slug: model.slug,
                label: getTriggerDisplayModelName(model, entry.driverKind),
              },
            ]
          : [];
      }),
      { favoriteModelKeys: favoriteKeys, groupFavorites: true },
    );
  const accounts = providerOrder
    .sort(props.instanceEntries)
    .filter(
      (entry) =>
        entry.instanceId === props.activeInstanceId ||
        (props.panelEffort && entry.enabled) ||
        (isProviderInstancePickerReady(entry) &&
          (props.lockedProvider === null ||
            (entry.driverKind === props.lockedProvider &&
              (!props.lockedContinuationGroupKey ||
                entry.continuationGroupKey === props.lockedContinuationGroupKey)))),
    )
    .map((entry) => ({ entry, models: modelsOf(entry) }))
    .filter(
      ({ entry, models }) => entry.instanceId === props.activeInstanceId || models.length > 0,
    );
  const chosen = draft ?? { instanceId: props.activeInstanceId, model: props.activeModel };
  const shown = accounts.find(({ entry }) => entry.instanceId === chosen.instanceId);
  const models = shown?.models ?? [];
  const isPending =
    chosen.instanceId !== props.activeInstanceId || chosen.model !== props.activeModel;
  const traits: TraitsSelectionInput | null =
    props.panelEffort && shown
      ? {
          provider: shown.entry.driverKind,
          instanceId: chosen.instanceId,
          model: chosen.model,
          models: shown.entry.models,
          allowPromptInjectedEffort: false,
          modelOptions:
            !isPending && props.panelEffort.selected ? [props.panelEffort.selected] : undefined,
        }
      : props.traits && shown && isPending
        ? {
            ...props.traits,
            provider: shown.entry.driverKind,
            instanceId: chosen.instanceId,
            model: chosen.model,
            models: shown.entry.models,
            modelOptions: rememberedModelOptions(chosen.instanceId, chosen.model),
            reportedModelSelection: null,
          }
        : props.traits;

  const chooseAccount = (instanceId: ProviderInstanceId) => {
    const account = accounts.find(({ entry }) => entry.instanceId === instanceId);
    if (!account) return;
    const sameModel = resolveSelectableModel(
      account.entry.driverKind,
      props.activeModel,
      props.modelOptionsByInstance
        .get(instanceId)
        ?.filter((option) => account.models.some((model) => model.slug === option.slug)) ?? [],
    );
    const model = sameModel ?? account.models[0]?.slug;
    if (model !== undefined) setDraft({ instanceId, model });
  };
  const pick = (instanceId: ProviderInstanceId, model: string) => {
    setDraft({ instanceId, model });
    if (instanceId === props.activeInstanceId && model === props.activeModel) return;
    props.onPick(instanceId, model);
  };
  const pickPending = () => {
    if (isPending) pick(chosen.instanceId, chosen.model);
  };
  const land = (row: HTMLElement | null | undefined) => {
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };

  const navigate = (arrow: PickerArrow) => {
    const root = rootRef.current;
    if (!root) return;
    const active = root.ownerDocument.activeElement;
    if (!root.contains(active)) land(altPickerEntryRow(root));
    const from = root.ownerDocument.activeElement;
    const column = COLUMNS.find((candidate) => from?.matches(ROWS[candidate]));
    if (!from || !column) return;
    root.querySelector("[data-picker-scope]")?.setAttribute("data-picker-keyboard", "");
    const step = arrow === "ArrowDown" || arrow === "ArrowRight" ? 1 : -1;
    if (arrow === "ArrowLeft" || arrow === "ArrowRight") {
      const beside = COLUMNS[COLUMNS.indexOf(column) + step];
      if (beside) land(chosenRow(root, beside));
      return;
    }
    const rows = [...root.querySelectorAll<HTMLElement>(ROWS[column])];
    const next = rows[rows.indexOf(from as HTMLElement) + step];
    if (!next) return;
    land(next);
    if (column === "account") {
      const instanceId = next.closest<HTMLElement>("[data-model-picker-provider]")?.dataset
        .modelPickerProvider;
      flushSync(() => chooseAccount(instanceId as ProviderInstanceId));
    } else if (column === "model") {
      const model = models[rows.indexOf(next)];
      if (model) flushSync(() => setDraft({ instanceId: model.instanceId, model: model.slug }));
    } else {
      next.click();
    }
  };
  useAltPickerHandle({
    navigate,
    pickNumber: (number) => {
      const model = models[number - 1];
      if (!model) return;
      flushSync(() => pick(model.instanceId, model.slug));
      if (rootRef.current) land(altPickerEntryRow(rootRef.current));
    },
    confirm: () => {
      pickPending();
      return isPending;
    },
  });

  return (
    <div
      ref={rootRef}
      data-alt-picker
      onKeyDown={(event) => {
        if (
          !props.panelEffort ||
          !isArrow(event.key) ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        navigate(event.key);
      }}
    >
      <PickerCursorScope className="flex h-44 w-74 divide-x divide-border/60">
        {accounts.length > 1 ? (
          <div
            data-model-picker-sidebar
            role="group"
            aria-label={gt`Providers`}
            className={cn(COLUMN, "w-26 shrink-0")}
          >
            {accounts.map(({ entry }) => (
              <div
                key={entry.instanceId}
                data-model-picker-provider={entry.instanceId}
                data-current-account={entry.instanceId === chosen.instanceId || undefined}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-pressed={entry.instanceId === chosen.instanceId}
                  className={ROW}
                  onClick={() => chooseAccount(entry.instanceId)}
                >
                  <ProviderInstanceIcon
                    driverKind={entry.driverKind}
                    displayName={entry.displayName}
                    accentColor={entry.accentColor}
                    acpRegistryAgentId={entry.acpRegistryAgentId}
                    acpRegistryIconUrl={entry.acpRegistryIconUrl}
                    className="size-3.5"
                    iconClassName="size-3.5"
                  />
                  <span className="truncate">{entry.displayName}</span>
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div
          data-model-picker-content
          role="listbox"
          aria-label={gt`Models`}
          className={cn(COLUMN, "min-w-0 flex-1")}
        >
          {models.map((model) => (
            <button
              key={providerModelKey(model.instanceId, model.slug)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={model.slug === chosen.model}
              data-selected={model.slug === chosen.model || undefined}
              className={ROW}
              onClick={() => pick(model.instanceId, model.slug)}
            >
              <span className="truncate">{model.label}</span>
            </button>
          ))}
        </div>
        {traits ? (
          <AltEffortLevels
            traits={traits}
            onChoose={pickPending}
            onPickEffort={
              props.panelEffort
                ? (effort) => props.panelEffort?.onPick(chosen.instanceId, chosen.model, effort)
                : undefined
            }
          />
        ) : null}
      </PickerCursorScope>
    </div>
  );
}

function AltEffortLevels(props: {
  traits: TraitsSelectionInput;
  onChoose: () => void;
  onPickEffort?: ((effort: ProviderOptionSelection | undefined) => void) | undefined;
}) {
  const gt = useGT();
  const traits = useTraitsSelection(props.traits);
  const descriptor = [...traits.selectDescriptors, ...traits.booleanDescriptors].find(
    isReasoningControl,
  );
  if (!descriptor || traits.modelIsUnavailable) return null;
  const levels =
    descriptor.type === "select"
      ? selectableProviderOptionChoices(descriptor).map((option) => ({
          id: option.id,
          value: option.id,
          label: option.label,
          checked: option.id === traits.selectValue(descriptor),
          choose: () => traits.changeSelect(descriptor, option.id),
        }))
      : [true, false].map((value) => ({
          id: String(value),
          value,
          label: value ? gt({ context: "option state" })`On` : gt({ context: "option state" })`Off`,
          checked: (descriptor.currentValue === true) === value,
          choose: () => traits.changeBoolean(descriptor.id, value),
        }));
  const automatic = props.onPickEffort && !props.traits.modelOptions?.length;
  const locked =
    traits.ultrathinkInBodyText && descriptor.id === traits.primarySelectDescriptor?.id;
  return (
    <div
      data-model-picker-effort
      className={cn(COLUMN, "w-21 shrink-0")}
      role="radiogroup"
      aria-label={descriptor.label}
    >
      {props.onPickEffort ? (
        <button
          type="button"
          role="radio"
          tabIndex={-1}
          aria-checked={automatic}
          data-effort-row
          data-effort-level="auto"
          className={ROW}
          onClick={() => props.onPickEffort?.(undefined)}
        >{gt`Auto`}</button>
      ) : null}
      {levels.map((level) => (
        <button
          key={level.id}
          type="button"
          role="radio"
          tabIndex={-1}
          aria-checked={!automatic && level.checked}
          data-effort-row
          data-effort-level={level.label}
          disabled={locked}
          className={ROW}
          onClick={() => {
            if (props.onPickEffort) {
              props.onPickEffort({ id: descriptor.id, value: level.value });
              return;
            }
            props.onChoose();
            if (!level.checked) level.choose();
          }}
        >
          {level.label}
        </button>
      ))}
    </div>
  );
}

function chosenRow(root: ParentNode, column: PickerColumn): HTMLElement | null {
  const rows = [...root.querySelectorAll<HTMLElement>(ROWS[column])];
  return rows.find((row) => row.matches(CHOSEN[column])) ?? rows[0] ?? null;
}

export function altPickerEntryRow(root: ParentNode): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>(`${ROWS.effort}${CHOSEN.effort}`) ?? chosenRow(root, "model")
  );
}
