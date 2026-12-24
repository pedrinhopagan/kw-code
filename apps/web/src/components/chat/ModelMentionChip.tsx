import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { isReasoningSelect } from "@t3tools/client-runtime/model-traits";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { getProviderOptionDescriptors } from "@t3tools/shared/model";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { useState, type CSSProperties, type ReactNode } from "react";

import { getProviderModelCapabilities } from "~/providerModels";
import { brandProviderInstanceEntries, deriveProviderInstanceEntries } from "~/providerInstances";
import { serverEnvironment } from "~/state/server";
import { contextChipAccentWithHueOf } from "~/themePalette";
import { ContextChip, ContextChipLabel } from "../ContextChip";
import { ContextChipPopover } from "../contextChipParts";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { composerFloatingLayerProps, useComposerMenuProps } from "./composerEventScope";
import {
  modelMentionAccounts,
  modelMentionEffortChoices,
  modelMentionModels,
  type ModelMentionSource,
} from "./composerModelMentions";
import { ProviderInstanceIcon, providerLogoColor } from "./ProviderInstanceIcon";
import { getDisplayModelName, getTriggerDisplayModelName } from "./providerIconUtils";

interface ModelMentionPresentation {
  readonly label: string;
  readonly fullLabel: string;
  readonly effortLabel: string | null;
  readonly providerLabel: string;
  readonly driverKind: ProviderDriverKind;
  readonly providerDisplayName: string;
  readonly accentColor: string | undefined;
  readonly acpRegistryAgentId: string | undefined;
  readonly acpRegistryIconUrl: string | undefined;
}

function presentationsEqual(left: ModelMentionPresentation, right: ModelMentionPresentation) {
  return (Object.keys(left) as Array<keyof ModelMentionPresentation>).every(
    (key) => left[key] === right[key],
  );
}

// Keyed per mention so provider status pushes don't rerender every message that names a model.
const modelMentionPresentationAtom = Atom.family((key: string) =>
  Atom.make((get): ModelMentionPresentation | null => {
    const [environmentId, instanceId, model, effort] = key.split("\u0000") as [
      string,
      string,
      string,
      string,
    ];
    if (!environmentId) return null;
    const config = get(serverEnvironment.configValueAtom(environmentId as EnvironmentId));
    const provider = config?.providers.find((candidate) => candidate.instanceId === instanceId);
    const option = provider?.models.find((candidate) => candidate.slug === model);
    if (!config || !provider || !option) return null;
    const [entry] = brandProviderInstanceEntries(
      deriveProviderInstanceEntries([provider]),
      config.settings,
    );
    if (!entry) return null;
    const reasoning = effort
      ? getProviderOptionDescriptors({
          caps: getProviderModelCapabilities(provider.models, model, entry.driverKind),
        }).find(isReasoningSelect)
      : undefined;
    const next: ModelMentionPresentation = {
      label: getTriggerDisplayModelName(option, entry.driverKind),
      fullLabel: getDisplayModelName(option),
      effortLabel: effort
        ? (reasoning?.options.find((choice) => choice.id === effort)?.label ?? effort)
        : null,
      providerLabel: option.subProvider ?? entry.displayName,
      driverKind: entry.driverKind,
      providerDisplayName: entry.displayName,
      accentColor: entry.accentColor,
      acpRegistryAgentId: entry.acpRegistryAgentId,
      acpRegistryIconUrl: entry.acpRegistryIconUrl,
    };
    const previous = Option.getOrNull(get.self<ModelMentionPresentation | null>());
    return previous && presentationsEqual(previous, next) ? previous : next;
  }).pipe(Atom.withLabel("model-mention-presentation")),
);

export function modelMentionKey(instanceId: string, model: string): string {
  return `${instanceId}\u0000${model}`;
}

// Keeps its identity until the environment's models change, so status pushes don't reconcile the composer.
export const modelMentionKeysAtom = Atom.family((environmentId: string) =>
  Atom.make((get): ReadonlySet<string> => {
    const config = environmentId
      ? get(serverEnvironment.configValueAtom(environmentId as EnvironmentId))
      : null;
    const next = new Set(
      config?.providers.flatMap((provider) =>
        provider.models.map((option) => modelMentionKey(provider.instanceId, option.slug)),
      ),
    );
    const previous = Option.getOrNull(get.self<ReadonlySet<string>>());
    return previous && previous.size === next.size && [...next].every((key) => previous.has(key))
      ? previous
      : next;
  }).pipe(Atom.withLabel("model-mention-keys")),
);

function logoAccent(driverKind: ProviderDriverKind): string | undefined {
  const color = providerLogoColor(driverKind);
  return (color && contextChipAccentWithHueOf("model", color)) || undefined;
}

export interface ModelMentionSelection {
  readonly instanceId: string;
  readonly model: string;
  readonly effort: string | null;
}

function AccountIcon(props: {
  readonly driverKind: ProviderDriverKind;
  readonly displayName: string;
  readonly accentColor: string | undefined;
  readonly acpRegistryAgentId: string | undefined;
  readonly acpRegistryIconUrl: string | undefined;
  readonly className?: string;
}) {
  return (
    <ProviderInstanceIcon
      driverKind={props.driverKind}
      displayName={props.displayName}
      accentColor={props.accentColor}
      acpRegistryAgentId={props.acpRegistryAgentId}
      acpRegistryIconUrl={props.acpRegistryIconUrl}
      showBadge
      className={props.className ?? "z-auto mr-0.5 size-4"}
      iconClassName="size-4"
      indicatorBackground="var(--contrast-input)"
      badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs shadow-none"
    />
  );
}

export function ModelMentionChip(props: {
  environmentId: EnvironmentId | null;
  instanceId: string;
  model: string;
  effort?: string | null;
  source: string;
  mentionSource?: () => ModelMentionSource;
  onChange?: (next: ModelMentionSelection) => void;
}) {
  const gt = useGT();
  const effort = props.effort ?? null;
  const presentation = useAtomValue(
    modelMentionPresentationAtom(
      `${props.environmentId ?? ""}\u0000${modelMentionKey(props.instanceId, props.model)}\u0000${effort ?? ""}`,
    ),
  );
  if (!presentation) return props.source;
  const accent = logoAccent(presentation.driverKind);
  const icon = <AccountIcon {...presentation} displayName={presentation.providerDisplayName} />;
  const accessibleLabel = presentation.effortLabel
    ? gt`Model ${{ label: presentation.fullLabel }}, ${{ effort: presentation.effortLabel }}, ${{ account: presentation.providerDisplayName }}`
    : gt`Model ${{ label: presentation.fullLabel }}, ${{ account: presentation.providerDisplayName }}`;
  if (props.onChange && props.mentionSource) {
    return (
      <ModelMentionMenu
        selection={{ instanceId: props.instanceId, model: props.model, effort }}
        source={props.source}
        accent={accent}
        accessibleLabel={accessibleLabel}
        mentionSource={props.mentionSource}
        onChange={props.onChange}
      >
        {icon}
        <ContextChipLabel>{presentation.label}</ContextChipLabel>
        {presentation.effortLabel ? (
          <span className="opacity-64">{presentation.effortLabel}</span>
        ) : null}
      </ModelMentionMenu>
    );
  }
  return (
    <ContextChipPopover
      kind="neutral"
      accent={accent}
      icon={icon}
      label={
        presentation.effortLabel
          ? `${presentation.label} ${presentation.effortLabel}`
          : presentation.label
      }
      accessibleLabel={accessibleLabel}
      copyMarkdown={props.source}
    >
      <div className="space-y-1 p-2 text-sm">
        <p className="font-medium">{presentation.fullLabel}</p>
        <p className="text-muted-foreground">{presentation.providerLabel}</p>
        <p className="font-mono text-xs text-muted-foreground">{props.source}</p>
      </div>
    </ContextChipPopover>
  );
}

function ModelMentionMenu(props: {
  selection: ModelMentionSelection;
  source: string;
  accent: string | undefined;
  accessibleLabel: string;
  mentionSource: () => ModelMentionSource;
  onChange: (next: ModelMentionSelection) => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const menuProps = useComposerMenuProps();
  const [open, setOpen] = useState(false);
  const source = open ? props.mentionSource() : null;
  const { instanceId, model, effort } = props.selection;
  const keepEffort = (nextInstanceId: string, nextModel: string) => {
    const choices = source
      ? modelMentionEffortChoices(
          source.instanceEntries,
          nextInstanceId as ProviderInstanceId,
          nextModel,
        )
      : [];
    if (choices.length === 0 || effort === null) return null;
    return choices.some((choice) => choice.id === effort)
      ? effort
      : (choices.find((choice) => choice.isDefault)?.id ?? null);
  };
  const accounts = source
    ? modelMentionAccounts(source, instanceId as ProviderInstanceId, model)
    : [];
  const models = source ? modelMentionModels(source, instanceId as ProviderInstanceId) : [];
  const efforts = source
    ? modelMentionEffortChoices(source.instanceEntries, instanceId as ProviderInstanceId, model)
    : [];
  const subPopupProps = { ...composerFloatingLayerProps, className: "max-h-80" };

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <ContextChip
            kind="neutral"
            style={
              props.accent
                ? ({ "--context-chip-accent": props.accent } as CSSProperties)
                : undefined
            }
            render={<button type="button" />}
            aria-label={props.accessibleLabel}
            data-markdown-copy={props.source}
            data-model-mention-menu-trigger=""
          />
        }
      >
        {props.children}
      </MenuTrigger>
      <MenuPopup side="top" align="start" {...menuProps}>
        <MenuSub>
          <MenuSubTrigger>{gt`Switch account`}</MenuSubTrigger>
          <MenuSubPopup {...subPopupProps}>
            <MenuRadioGroup
              value={instanceId}
              onValueChange={(next: string) =>
                props.onChange({ instanceId: next, model, effort: keepEffort(next, model) })
              }
            >
              {accounts.map((entry) => (
                <MenuRadioItem key={entry.instanceId} value={entry.instanceId} closeOnClick>
                  <span className="flex items-center gap-2">
                    <AccountIcon
                      driverKind={entry.driverKind}
                      displayName={entry.displayName}
                      accentColor={entry.accentColor}
                      acpRegistryAgentId={entry.acpRegistryAgentId}
                      acpRegistryIconUrl={entry.acpRegistryIconUrl}
                      className="text-base"
                    />
                    <span className="min-w-0 flex-1 truncate">{entry.displayName}</span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubPopup>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger>{gt`Switch model`}</MenuSubTrigger>
          <MenuSubPopup {...subPopupProps}>
            <MenuRadioGroup
              value={model}
              onValueChange={(next: string) =>
                props.onChange({ instanceId, model: next, effort: keepEffort(instanceId, next) })
              }
            >
              {models.map((option) => (
                <MenuRadioItem key={option.slug} value={option.slug} closeOnClick>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{getDisplayModelName(option)}</span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubPopup>
        </MenuSub>
        {efforts.length > 0 ? (
          <MenuSub>
            <MenuSubTrigger>{gt`Switch effort`}</MenuSubTrigger>
            <MenuSubPopup {...subPopupProps}>
              <MenuRadioGroup
                value={effort ?? ""}
                onValueChange={(next: string) =>
                  props.onChange({ instanceId, model, effort: next })
                }
              >
                {efforts.map((choice) => (
                  <MenuRadioItem key={choice.id} value={choice.id} closeOnClick>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
