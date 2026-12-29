import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
import { formatComposerContextProviderPayload } from "@t3tools/shared/composerContextReferences";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { TextGenerationError } from "@t3tools/contracts/git";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import type { ComposerHandleRef } from "~/composerHandleContext";
import {
  type ComposerThreadTarget,
  composerDraftHasUserContent,
  readComposerDraftPrompt,
  resolveLiveComposerDraftTarget,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { pendingDraftWork } from "~/components/chat/pendingDraftWork";
import {
  countPreparingComposerImages,
  waitForPreparingComposerImages,
} from "~/components/chat/preparingComposerImages";
import { isSideChatShortcutTarget } from "~/components/chat/useChatShortcuts";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Spinner } from "~/components/ui/spinner";
import {
  startAttachmentUpload,
  refreshExpiredAttachmentUploads,
  getUploadedAttachments,
} from "~/lib/attachmentUploadQueue";
import { buildMessageContext, asKnownContextRecord } from "~/lib/composerContextRecords";
import { isEditableFocused } from "~/lib/editableFocus";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import type { ChatMessage } from "~/types";
import { usePromptCoachHistory } from "./promptCoachHistory";
import { PromptCoachActions } from "./PromptCoachActions";
import {
  type DecisionEditPlan,
  findDecisionSelection,
  isPromptCoachShortcut,
  mapAdviceAfterCorrections,
  normalizePromptCoachDecisions,
  promptCoachMessages,
  promptCoachSkills,
  promptCorrections,
} from "./promptCoach.logic";

const isTextGenerationError = Schema.is(TextGenerationError);

const isDraftEmpty = (target: ComposerThreadTarget) =>
  !composerDraftHasUserContent(useComposerDraftStore.getState().getComposerDraft(target));

const isWritingOutsideComposer = (target: EventTarget | null) =>
  isEditableFocused(target) &&
  !(isElementOfAnyWindow(target) && target.closest('[data-testid="composer-editor"]') !== null);

export function usePromptCoach(props: {
  readonly threadKey: string;
  readonly reveal: () => void;
  readonly environmentId: EnvironmentId;
  readonly draftTarget: ComposerThreadTarget;
  readonly draftKey: string;
  readonly composerRef: ComposerHandleRef;
  readonly provider: ServerProvider | null;
  readonly cwd: string | null;
  readonly projectTitle: string | null;
  readonly threadTitle: string | null;
  readonly messages: ReadonlyArray<ChatMessage>;
  readonly enabled: boolean;
  readonly embedded: boolean;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const coach = useAtomCommand(serverEnvironment.promptCoach, { reportFailure: false });
  const { current, history, record, archive, update, show, transient } = usePromptCoachHistory(
    props.threadKey,
    props.draftKey,
  );
  const close = () => {
    if (current && !transient) archive();
    show(null);
  };

  const run = async () => {
    if (!props.enabled) return;
    props.reveal();
    const composer = props.composerRef.current?.getSendContext();
    const { draftKey, draftTarget, environmentId, provider, cwd } = props;
    if (!composer || composer.answeringPendingUserInput) {
      show({
        kind: "failed",
        detail: composer
          ? gt`Conclua a resposta pendente antes de pedir dicas.`
          : gt`O campo de mensagem ainda não está disponível.`,
      });
      return;
    }
    const controller = new AbortController();
    show({ kind: "loading", controller });
    const staging = pendingDraftWork.has(draftKey) || countPreparingComposerImages(draftKey) > 0;
    if (staging) {
      await pendingDraftWork.wait(draftKey, controller.signal);
      await waitForPreparingComposerImages(draftKey, controller.signal);
      if (controller.signal.aborted) return;
    }
    const draft = useComposerDraftStore.getState().getComposerDraft(draftTarget);
    const input = staging && draft ? draft : composer;
    const { prompt, files, images } = input;
    if (!prompt.trim() && !composerDraftHasUserContent(draft)) {
      show({ kind: "empty" });
      return;
    }
    const media = [...images, ...files];
    for (const image of media) startAttachmentUpload({ environmentId, image, draftTarget });
    if (media.length) {
      await refreshExpiredAttachmentUploads({ environmentId, images: media, draftTarget });
      if (controller.signal.aborted) return;
    }
    const attachments = getUploadedAttachments({ environmentId, images: media });
    if (!attachments) {
      show({ kind: "failed", detail: gt`Confira os anexos e tente novamente.` });
      return;
    }
    const records =
      buildMessageContext({
        ...input,
        replyTo: draft?.replyTo ?? null,
        attachments: media.map((attachment, index) => ({
          attachment,
          attachmentId: attachments[index]?.id ?? attachment.id,
        })),
      })?.records ?? [];
    const context = records
      .flatMap((entry) => {
        const record = asKnownContextRecord(entry);
        return record
          ? [
              `${record.kind} (${record.contextId})\n${formatComposerContextProviderPayload(record)}`,
            ]
          : [];
      })
      .join("\n\n");
    const result = await coach(
      {
        environmentId,
        input: {
          prompt,
          attachments,
          context,
          cwd,
          projectTitle: props.projectTitle,
          threadTitle: props.threadTitle,
          messages: promptCoachMessages(props.messages),
          skills: provider
            ? promptCoachSkills(resolveProviderSkillsForCwd(provider, cwd), prompt)
            : [],
        },
      },
      { signal: controller.signal },
    );
    if (controller.signal.aborted) return;
    if (result._tag === "Success") {
      const live = resolveLiveComposerDraftTarget(draftTarget);
      const text = live && readComposerDraftPrompt(live);
      const corrections =
        text && text.startsWith(prompt) && promptCorrections(text, result.value.terms);
      let applied: ReadonlyMap<string, number> = new Map();
      if (live && text && corrections) {
        const editor = props.composerRef.current;
        if (editor?.getAttachmentTargetKey() === draftKey) {
          if (
            !editor.getSendContext().answeringPendingUserInput &&
            editor.editPrompt(text, 0, text.length, corrections.text, corrections.mapOffset)
          )
            applied = corrections.applied;
        } else {
          useComposerDraftStore.getState().setPrompt(live, corrections.text);
          applied = corrections.applied;
        }
      }
      const mapped =
        corrections && applied.size
          ? mapAdviceAfterCorrections(prompt, result.value, corrections)
          : result.value;
      record(mapped, applied);
      show(null);
      return;
    }
    const failure = squashAtomCommandFailure(result);
    show({
      kind: "failed",
      detail: isTextGenerationError(failure)
        ? failure.detail
        : gt`Não consegui falar com o servidor.`,
    });
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      !props.enabled ||
      !isPromptCoachShortcut(event) ||
      isSideChatShortcutTarget(event.target) !== props.embedded ||
      isTerminalFocused(view.document) ||
      isCommandPaletteOpen(view) ||
      isWritingOutsideComposer(event.target)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void run();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches this chat's Alt+R listener to its window
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    view.addEventListener("keydown", listener, true);
    return () => view.removeEventListener("keydown", listener, true);
  }, [view]);
  const onDraftChange = useEffectEvent(() => {
    if (pendingDraftWork.has(props.draftKey) || countPreparingComposerImages(props.draftKey))
      return;
    const empty = isDraftEmpty(props.draftTarget);
    if (current && empty) archive();
    if (transient && empty !== (transient.kind === "empty")) close();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches the draft store so advice ends with the draft it was written for
  useEffect(() => {
    if (!current && !transient) return;
    return useComposerDraftStore.subscribe(() => onDraftChange());
  }, [current, transient]);

  const applyEdit = (prompt: string, plan: DecisionEditPlan) => {
    const composer = props.composerRef.current;
    if (
      !props.enabled ||
      !current ||
      transient ||
      !composer ||
      composer.getSendContext().answeringPendingUserInput ||
      !composer.editPrompt(
        prompt,
        plan.start,
        plan.end,
        plan.replacement,
        undefined,
        plan.flashRange,
      )
    )
      return false;
    update(plan.applied);
    return true;
  };

  return {
    history,
    state:
      transient ??
      (current
        ? {
            kind: "ready" as const,
            advice: current.advice,
            applied: new Map(current.applied),
            draftTarget: props.draftTarget,
            applyEdit,
            at: current.at,
          }
        : null),
    enabled: props.enabled,
    run,
    close,
  };
}

export type PromptCoachController = ReturnType<typeof usePromptCoach>;

function revealGuide(node: HTMLElement | null) {
  const block = node?.closest<HTMLElement>("[data-thread-details-block]");
  if (!block) return;
  const view = block.ownerDocument.defaultView;
  if (!view) return;
  const frame = view.requestAnimationFrame(() => {
    if (!node?.isConnected) return;
    const viewport = block.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!viewport) return;
    block.scrollIntoView({
      block: block.offsetHeight > viewport.clientHeight ? "start" : "nearest",
      inline: "nearest",
    });
  });
  return () => view.cancelAnimationFrame(frame);
}

export function PromptCoachGuide({
  state,
  close,
}: {
  state: NonNullable<PromptCoachController["state"]>;
  close: () => void;
}) {
  const gt = useGT();
  const dismiss = (
    <Button
      variant="ghost-muted"
      size="icon-xs"
      aria-label={state.kind === "loading" ? gt`Cancelar análise` : gt`Fechar dicas`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={close}
    >
      <XIcon />
    </Button>
  );
  const decisions = state.kind === "ready" ? normalizePromptCoachDecisions(state.advice) : [];
  const legacy = state.kind === "ready" && !state.advice.decisions?.length;
  const answered =
    state.kind === "ready"
      ? decisions.filter((decision, index) =>
          Boolean(findDecisionSelection(index, decision, state.applied, legacy)),
        ).length
      : 0;
  const clear =
    state.kind === "ready" &&
    !decisions.length &&
    !state.advice.questions.length &&
    !state.advice.skills.length &&
    !state.advice.tips.length;
  const heading =
    state.kind !== "ready"
      ? ""
      : decisions.length === 1
        ? decisions[0]!.question
        : decisions.length > 1
          ? gt`${decisions.length} pontos para definir`
          : state.advice.goal || gt`Guia do prompt`;

  return (
    <div
      key={state.kind === "ready" ? state.at : state.kind}
      ref={revealGuide}
      data-prompt-coach={state.kind}
      aria-live="polite"
      className="mt-1 border-t border-foreground/10 pt-2 text-sm leading-relaxed wrap-anywhere"
    >
      {clear ? (
        <div className="flex items-center justify-between gap-2 ps-2 text-muted-foreground">
          {gt`O prompt está bem direcionado.`}
          {dismiss}
        </div>
      ) : state.kind === "ready" ? (
        <Collapsible defaultOpen>
          <div className="flex items-center gap-1 [&>button:hover]:border-foreground/20">
            <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-transparent px-2 py-1 text-start text-sm leading-snug font-medium outline-none hover:bg-foreground/5 focus-visible:border-ring active:bg-foreground/10">
              <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" />
              <span className="min-w-0 flex-1">{heading}</span>
              {decisions.length > 1 && answered > 0 && (
                <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                  {answered}/{decisions.length}
                </span>
              )}
            </CollapsibleTrigger>
            {dismiss}
          </div>
          <CollapsiblePanel>
            <PromptCoachActions
              advice={state.advice}
              draftTarget={state.draftTarget}
              applied={state.applied}
              applyEdit={state.applyEdit}
            />
          </CollapsiblePanel>
        </Collapsible>
      ) : (
        <div className="flex items-center gap-2 ps-2 text-xs text-muted-foreground [&>button:hover]:border-foreground/20">
          {state.kind === "loading" && (
            <span className="text-primary">
              <Spinner size="sm" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            {state.kind === "loading"
              ? gt`Analisando o prompt…`
              : state.kind === "empty"
                ? gt`Escreva algo antes de pedir dicas.`
                : state.detail}
          </span>
          {dismiss}
        </div>
      )}
    </div>
  );
}
