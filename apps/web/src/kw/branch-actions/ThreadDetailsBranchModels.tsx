import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { ChevronDownIcon, GitCommitHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import type { ProviderInstanceEntry } from "~/providerInstances";
import {
  parseBranchModelChoices,
  type BranchModelChoice,
  type BranchModelChoices,
  type BranchModelTask,
} from "./branchModels.logic";

const TASK_ICONS = { commit: GitCommitHorizontalIcon, conflict: PullRequestGlyph.merged };
const TASKS: ReadonlyArray<BranchModelTask> = ["commit", "conflict"];

export function ThreadDetailsBranchModels(props: {
  readonly environmentId: EnvironmentId;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly choices: BranchModelChoices;
  readonly onChange: (task: BranchModelTask, choice: BranchModelChoice) => void;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(props.environmentId);
  const providers = props.entries.map((entry) => entry.snapshot);

  return (
    <div className="grid min-w-0 grid-cols-2 gap-1">
      {TASKS.map((task) => {
        const choice = props.choices[task];
        const Icon = TASK_ICONS[task];
        const label = task === "commit" ? gt`Commit` : gt`Conflito`;
        return (
          <ProviderModelPicker
            key={task}
            environmentId={props.environmentId}
            activeInstanceId={choice.instanceId}
            model={choice.model}
            lockedProvider={null}
            instanceEntries={props.entries}
            modelOptionsByInstance={getCustomModelOptionsByInstance(
              settings,
              providers,
              choice.instanceId,
              choice.model,
            )}
            size="xs"
            popupAlign="end"
            triggerClassName="h-7 w-full min-w-0 px-1.5 [&>span:last-child]:hidden"
            triggerDetail={label}
            triggerIcon={
              <span className="flex items-center gap-1.5 text-xs">
                <Icon className="size-3.5" aria-hidden />
                {label}
                <ChevronDownIcon className="size-3" aria-hidden />
              </span>
            }
            popupHeader={
              <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
                <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="text-sm font-medium">{label}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {task === "commit"
                    ? gt`Modelo que escreve a mensagem`
                    : gt`Modelo que resolve o merge`}
                </span>
              </div>
            }
            onInstanceModelChange={(instanceId, model) =>
              props.onChange(task, { instanceId, model })
            }
          />
        );
      })}
    </div>
  );
}

const BRANCH_MODELS_STORAGE_PREFIX = "t3.branchModels.";

function readBranchModelChoices(environmentId: EnvironmentId): BranchModelChoices {
  try {
    return parseBranchModelChoices(
      window.localStorage.getItem(BRANCH_MODELS_STORAGE_PREFIX + environmentId),
    );
  } catch {
    return parseBranchModelChoices(null);
  }
}

export function useBranchModelChoices(
  environmentId: EnvironmentId,
): [BranchModelChoices, (task: BranchModelTask, choice: BranchModelChoice) => void] {
  const [state, setState] = useState(() => ({
    environmentId,
    choices: readBranchModelChoices(environmentId),
  }));
  const choices =
    state.environmentId === environmentId ? state.choices : readBranchModelChoices(environmentId);
  const update = (task: BranchModelTask, choice: BranchModelChoice) => {
    const next = { ...choices, [task]: choice };
    setState({ environmentId, choices: next });
    try {
      window.localStorage.setItem(
        BRANCH_MODELS_STORAGE_PREFIX + environmentId,
        JSON.stringify(next),
      );
    } catch {
      return;
    }
  };
  return [choices, update];
}
