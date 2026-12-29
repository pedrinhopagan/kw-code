import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  DEFAULT_PROMPT_COACH_INSTRUCTIONS,
  DEFAULT_PROMPT_COACH_MODEL,
} from "@t3tools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { FilePenLineIcon } from "lucide-react";
import { useState } from "react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import { TraitsPicker } from "~/components/chat/TraitsPicker";
import { useSaveEnvironmentSettings } from "~/components/settings/SettingsItemRow";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { getTextGenerationModelOptionsByInstance } from "~/modelSelection";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { serverEnvironment } from "~/state/server";

import { PromptCoachHistoryButton } from "./PromptCoachHistoryButton";
import { PromptCoachGuide, type PromptCoachController } from "./PromptCoach";

export function ThreadDetailsPromptCoach({
  environmentId,
  coach,
}: {
  environmentId: EnvironmentId;
  coach: PromptCoachController;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const update = useUpdateEnvironmentSettings(environmentId);
  const save = useSaveEnvironmentSettings(environmentId);
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const entries = providerInstanceEntriesFor(providers ?? [], settings, null).filter(
    (entry) =>
      (entry.driverKind === "claudeAgent" || entry.driverKind === "codex") &&
      entry.snapshot.supportsTextGeneration !== false,
  );
  const selection = settings.promptCoachModelSelection ?? DEFAULT_PROMPT_COACH_MODEL;
  const active = entries.find((entry) => entry.instanceId === selection.instanceId);
  const instructions = settings.promptCoachInstructions ?? DEFAULT_PROMPT_COACH_INSTRUCTIONS;
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const text = draft?.trim();
    if (!text || saving) return;
    setSaving(true);
    const saved = await save({
      promptCoachInstructions: text === DEFAULT_PROMPT_COACH_INSTRUCTIONS ? null : text,
    });
    setSaving(false);
    if (saved) setDraft(null);
  };

  return (
    <div className="flex flex-col gap-1 px-2.5 py-2.5">
      <div className="flex items-center gap-2 ps-2 [&>button:enabled:hover]:border-foreground/20">
        <span className="text-xs font-medium">{gt`Instrutor`}</span>
        <button
          type="button"
          className="inline-flex cursor-pointer rounded border border-transparent outline-none hover:text-primary focus-visible:border-ring active:bg-foreground/10 disabled:pointer-events-none disabled:opacity-60"
          aria-label={gt`Analisar prompt`}
          disabled={!coach.enabled || coach.state?.kind === "loading"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={coach.run}
        >
          <Kbd>Alt+R</Kbd>
        </button>
        <span className="ms-auto" />
        <PromptCoachHistoryButton history={coach.history} />
        <Button variant="ghost-muted" size="xs" onClick={() => setDraft(instructions)}>
          <FilePenLineIcon className="size-3.5" />
          {gt`Instruções`}
        </Button>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-1 [&>button:enabled:hover]:border-foreground/20">
        <ProviderModelPicker
          environmentId={environmentId}
          activeInstanceId={selection.instanceId}
          model={selection.model}
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={getTextGenerationModelOptionsByInstance(
            settings,
            entries.map((entry) => entry.snapshot),
            selection.instanceId,
            selection.model,
          )}
          size="xs"
          popupAlign="end"
          triggerClassName="min-w-0 justify-start px-2"
          triggerAriaLabel={gt`Modelo do instrutor`}
          onInstanceModelChange={(instanceId, model) =>
            update({ promptCoachModelSelection: pickModelSelection(selection, instanceId, model) })
          }
        />
        {active && (
          <TraitsPicker
            size="xs"
            provider={active.driverKind}
            instanceId={active.instanceId}
            models={active.models}
            model={selection.model}
            modelOptions={selection.options ?? []}
            allowPromptInjectedEffort={false}
            triggerClassName="shrink-0 px-2"
            onModelOptionsChange={(options) =>
              update({
                promptCoachModelSelection: createModelSelection(
                  selection.instanceId,
                  selection.model,
                  options,
                ),
              })
            }
          />
        )}
      </div>
      {coach.state && <PromptCoachGuide state={coach.state} close={coach.close} />}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setDraft(null);
        }}
      >
        <DialogPopup className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{gt`Instruções do instrutor`}</DialogTitle>
            <DialogDescription>
              {gt`O Alt+R analisa o prompt inteiro, corrige a escrita e faz perguntas sobre o que faltou definir. Clique em uma opção ou escreva sua resposta para atualizar o rascunho; outro clique troca ou desfaz. Estas instruções valem para todo o ambiente.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Textarea
              aria-label={gt`Instruções do instrutor`}
              className="[&>textarea]:h-[min(50dvh,28rem)] [&>textarea]:max-h-none [&>textarea]:resize-none"
              value={draft ?? ""}
              readOnly={saving}
              onChange={(event) => setDraft(event.target.value)}
            />
          </DialogPanel>
          <DialogFooter variant="bare">
            <Button
              variant="ghost"
              className="sm:me-auto"
              disabled={saving || draft === DEFAULT_PROMPT_COACH_INSTRUCTIONS}
              onClick={() => setDraft(DEFAULT_PROMPT_COACH_INSTRUCTIONS)}
            >
              {gt`Restaurar padrão`}
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => setDraft(null)}>
              {gt`Cancelar`}
            </Button>
            <Button
              disabled={saving || !draft?.trim() || draft.trim() === instructions}
              onClick={submit}
            >
              {gt`Salvar`}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
