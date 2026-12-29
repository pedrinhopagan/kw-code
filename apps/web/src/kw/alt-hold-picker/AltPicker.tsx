import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import { providerModelKey, sortProviderModelItems } from "@t3tools/client-runtime/model-ordering";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ANTIGRAVITY_DEFAULT_MODEL } from "@t3tools/contracts/model";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { resolveSelectableModel } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName, type ModelEsque } from "~/components/chat/providerIconUtils";
import { type TraitsSelectionInput, useTraitsSelection } from "~/components/chat/TraitsPicker";
import { useEnvironmentModelPreferences } from "~/hooks/useSettings";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { registerModelPickerContent } from "~/modelPickerVisibility";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "~/providerInstances";
import { PickerCursorScope } from "~/kw/picker-cursor/PickerCursor";
import { type PickerColumn, pickerRows, rowBeside } from "~/kw/picker-cursor/pickerGrid";
import { useProviderOrder } from "~/kw/provider-order/useProviderOrder";
import { type PickerArrow, useAltPickerHandle } from "./altHoldPicker";

const MAX_ROWS = 10;
const ROW_UNITS = 6;
const COLUMN = "flex min-h-0 flex-col overflow-y-auto overscroll-contain p-1 scrollbar-none";
const ROW =
  "flex h-6 w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-left text-xs whitespace-nowrap text-foreground outline-none hover:bg-foreground/[0.07] disabled:cursor-not-allowed disabled:opacity-50";

interface AltPickerProps {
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
  const unconfirmedRef = useRef<{ column: PickerColumn; onlyPassing: boolean } | null>(null);
  const [shownInstanceId, setShownInstanceId] = useState(props.activeInstanceId);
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
  const shown = accounts.find(({ entry }) => entry.instanceId === shownInstanceId);
  const models = shown?.models ?? [];
  const keptModel =
    shown &&
    (resolveSelectableModel(
      shown.entry.driverKind,
      props.activeModel,
      props.modelOptionsByInstance
        .get(shownInstanceId)
        ?.filter((option) => models.some((model) => model.slug === option.slug)) ?? [],
    ) ??
      models[0]?.slug);
  const rowCount = Math.min(
    MAX_ROWS,
    Math.max(accounts.length, ...accounts.map((account) => account.models.length)),
  );
  const widestLabel = accounts
    .flatMap((account) => account.models)
    .reduce((widest, { label }) => (label.length > widest.length ? label : widest), "");

  const pick = (instanceId: ProviderInstanceId, model: string | undefined) => {
    unconfirmedRef.current = null;
    if (model === undefined) return;
    if (instanceId === props.activeInstanceId && model === props.activeModel) return;
    props.onPick(instanceId, model);
  };
  const land = (row: HTMLElement | null | undefined) => {
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };
  const showFocusedAccount = () => {
    const instanceId = rootRef.current?.ownerDocument.activeElement?.closest<HTMLElement>(
      "[data-model-picker-provider]",
    )?.dataset.modelPickerProvider;
    if (instanceId) flushSync(() => setShownInstanceId(instanceId as ProviderInstanceId));
  };
  const focusedRow = (root: HTMLElement) => {
    const active = root.ownerDocument.activeElement;
    for (const column of ["effort", "model", "account"] as const) {
      const row = pickerRows(root, column).find((candidate) => candidate === active);
      if (row) return { column, row };
    }
    return null;
  };

  const moveInside = (root: HTMLElement, column: PickerColumn, row: HTMLElement, step: 1 | -1) => {
    const rows = pickerRows(root, column);
    const next = rows[rows.indexOf(row) + step];
    if (!next) return;
    land(next);
    if (column === "effort") {
      unconfirmedRef.current = null;
      next.click();
      return;
    }
    unconfirmedRef.current = { column, onlyPassing: false };
    if (column === "account") showFocusedAccount();
  };
  const moveAcross = (root: HTMLElement, column: PickerColumn, row: HTMLElement, step: 1 | -1) => {
    if (column === "account") {
      if (step === -1) return;
      land(rowBeside(row, "model"));
      unconfirmedRef.current = {
        column: "model",
        onlyPassing: shownInstanceId === props.activeInstanceId,
      };
      return;
    }
    if (column === "effort") {
      if (step === 1) return;
      land(rowBeside(row, "model"));
      unconfirmedRef.current = { column: "model", onlyPassing: true };
      return;
    }
    if (step === -1) {
      const account = rowBeside(row, "account");
      if (!account) return;
      land(account);
      unconfirmedRef.current = { column: "account", onlyPassing: true };
      showFocusedAccount();
      return;
    }
    if (unconfirmedRef.current?.onlyPassing === false) flushSync(() => row.click());
    const effort = rowBeside(row, "effort");
    if (!effort) return;
    land(effort);
    unconfirmedRef.current = { column: "effort", onlyPassing: true };
  };

  useAltPickerHandle({
    navigate: (arrow: PickerArrow) => {
      const root = rootRef.current;
      if (!root) return;
      let from = focusedRow(root);
      if (!from) {
        land(altPickerEntryRow(root));
        from = focusedRow(root);
      }
      if (!from) return;
      root.querySelector("[data-picker-scope]")?.setAttribute("data-picker-keyboard", "");
      const step = arrow === "ArrowDown" || arrow === "ArrowRight" ? 1 : -1;
      const move = arrow === "ArrowUp" || arrow === "ArrowDown" ? moveInside : moveAcross;
      move(root, from.column, from.row, step);
    },
    pickNumber: (number) => {
      const model = models[number - 1];
      if (!model) return;
      flushSync(() => pick(model.instanceId, model.slug));
      if (rootRef.current) land(altPickerEntryRow(rootRef.current));
    },
    confirm: () => {
      const root = rootRef.current;
      const from = root && focusedRow(root);
      if (!from || unconfirmedRef.current?.column !== from.column) return false;
      if (from.column === "account") pick(shownInstanceId, keptModel);
      else from.row.click();
      return true;
    },
  });

  return (
    <div ref={rootRef} data-alt-picker>
      <PickerCursorScope className="flex max-w-(--available-width) divide-x divide-border/60">
        {accounts.length > 1 ? (
          <div
            data-model-picker-sidebar
            role="group"
            aria-label={gt`Providers`}
            className={COLUMN}
            style={{ maxHeight: `calc(var(--spacing) * ${MAX_ROWS * ROW_UNITS + 2})` }}
          >
            {accounts.map(({ entry }) => (
              <div
                key={entry.instanceId}
                data-model-picker-provider={entry.instanceId}
                data-current-account={entry.instanceId === props.activeInstanceId || undefined}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-pressed={entry.instanceId === shownInstanceId}
                  className={ROW}
                  onClick={() => setShownInstanceId(entry.instanceId)}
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
                  <span className="max-w-32 truncate">{entry.displayName}</span>
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div
          data-model-picker-content
          role="listbox"
          aria-label={gt`Models`}
          className={COLUMN}
          style={{
            minHeight: `calc(var(--spacing) * ${rowCount * ROW_UNITS + 2})`,
            maxHeight: `calc(var(--spacing) * ${MAX_ROWS * ROW_UNITS + 2})`,
          }}
        >
          {models.map((model) => (
            <button
              key={providerModelKey(model.instanceId, model.slug)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={model.slug === keptModel}
              data-selected={model.slug === keptModel || undefined}
              className={ROW}
              onClick={() => pick(model.instanceId, model.slug)}
            >
              <span className="max-w-44 truncate">{model.label}</span>
            </button>
          ))}
          <div aria-hidden="true" className="invisible h-0 shrink-0 overflow-hidden px-2 text-xs">
            <span className="block max-w-44 truncate">{widestLabel}</span>
          </div>
        </div>
        {props.traits ? <AltEffortColumn traits={props.traits} /> : null}
      </PickerCursorScope>
    </div>
  );
}

function AltEffortColumn(props: { traits: TraitsSelectionInput }) {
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
          label: option.label,
          checked: option.id === traits.selectValue(descriptor),
          choose: () => traits.changeSelect(descriptor, option.id),
        }))
      : [true, false].map((value) => ({
          id: String(value),
          label: value ? gt({ context: "option state" })`On` : gt({ context: "option state" })`Off`,
          checked: (descriptor.currentValue === true) === value,
          choose: () => traits.changeBoolean(descriptor.id, value),
        }));
  const locked =
    traits.ultrathinkInBodyText && descriptor.id === traits.primarySelectDescriptor?.id;
  return (
    <div
      data-model-picker-effort
      role="radiogroup"
      aria-label={descriptor.label}
      className={COLUMN}
    >
      {levels.map((level) => (
        <button
          key={level.id}
          type="button"
          role="radio"
          tabIndex={-1}
          aria-checked={level.checked}
          data-effort-row
          data-effort-level={level.label}
          disabled={locked}
          className={cn(ROW, "min-w-16")}
          onClick={level.checked ? undefined : level.choose}
        >
          {level.label}
        </button>
      ))}
    </div>
  );
}

export function altPickerEntryRow(root: ParentNode): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]:not(:disabled)') ??
    root.querySelector<HTMLElement>('[role="option"][data-selected]') ??
    root.querySelector<HTMLElement>('[role="option"]')
  );
}
